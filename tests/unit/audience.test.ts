// tests/unit/audience.test.ts
// Unit tests for audience configuration and modifiers

import { describe, it, expect } from "vitest";
import {
  PRESET_AUDIENCES,
  getPresetAudience,
  getAllPresetAudiences,
  DEFAULT_AUDIENCE,
  calculateAudienceModifiers,
  type AudienceProfile,
  type AudienceTraits,
} from "@/lib/ml/audience";

describe("audience", () => {
  describe("PRESET_AUDIENCES", () => {
    it("has expected number of presets", () => {
      expect(PRESET_AUDIENCES.length).toBe(9);
    });

    it("includes all expected preset IDs", () => {
      const ids = PRESET_AUDIENCES.map(a => a.id);
      expect(ids).toContain("friend");
      expect(ids).toContain("spouse");
      expect(ids).toContain("family");
      expect(ids).toContain("coworker");
      expect(ids).toContain("boss");
      expect(ids).toContain("client");
      expect(ids).toContain("stranger");
      expect(ids).toContain("acquaintance");
      expect(ids).toContain("groupchat");
    });

    it("all presets have required properties", () => {
      for (const audience of PRESET_AUDIENCES) {
        expect(audience).toHaveProperty("id");
        expect(audience).toHaveProperty("name");
        expect(audience).toHaveProperty("type");
        expect(audience).toHaveProperty("description");
        expect(audience).toHaveProperty("traits");
        expect(audience.type).toBe("preset");
      }
    });

    it("all presets have valid traits", () => {
      for (const audience of PRESET_AUDIENCES) {
        const t = audience.traits;
        expect(["very_casual", "casual", "neutral", "formal", "very_formal"]).toContain(t.formality);
        expect(["very_indirect", "indirect", "balanced", "direct", "very_direct"]).toContain(t.directness);
        expect(["none", "low", "moderate", "high", "edgy"]).toContain(t.humorTolerance);
        expect(["low", "moderate", "high"]).toContain(t.vulnerabilityTolerance);
        expect(["equal", "you_senior", "they_senior", "varies"]).toContain(t.powerDynamic);
        expect(["stranger", "acquaintance", "colleague", "friend", "close_friend", "family", "partner", "varies"]).toContain(t.emotionalCloseness);

        // Sensitivity values should be 0-1
        for (const key of Object.keys(t.sensitivity) as Array<keyof typeof t.sensitivity>) {
          expect(t.sensitivity[key]).toBeGreaterThanOrEqual(0);
          expect(t.sensitivity[key]).toBeLessThanOrEqual(1);
        }

        // Appreciation values should be 0-1
        for (const key of Object.keys(t.appreciationFor) as Array<keyof typeof t.appreciationFor>) {
          expect(t.appreciationFor[key]).toBeGreaterThanOrEqual(0);
          expect(t.appreciationFor[key]).toBeLessThanOrEqual(1);
        }
      }
    });
  });

  describe("getPresetAudience", () => {
    it("returns audience for valid ID", () => {
      const friend = getPresetAudience("friend");
      expect(friend).toBeDefined();
      expect(friend?.id).toBe("friend");
    });

    it("returns undefined for invalid ID", () => {
      const result = getPresetAudience("nonexistent");
      expect(result).toBeUndefined();
    });
  });

  describe("getAllPresetAudiences", () => {
    it("returns all presets", () => {
      const all = getAllPresetAudiences();
      expect(all.length).toBe(9);
      expect(all).toEqual(PRESET_AUDIENCES);
    });
  });

  describe("DEFAULT_AUDIENCE", () => {
    it("is the friend preset", () => {
      expect(DEFAULT_AUDIENCE.id).toBe("friend");
    });
  });

  describe("calculateAudienceModifiers", () => {
    it("returns modifiers for friend audience", () => {
      const modifiers = calculateAudienceModifiers(PRESET_AUDIENCES[0].traits);

      expect(modifiers).toHaveProperty("categoryMultipliers");
      expect(modifiers).toHaveProperty("severityAdjustment");
      expect(modifiers).toHaveProperty("verdictThresholdAdjustment");
    });

    it("returns modifiers for boss audience", () => {
      // boss is at index 4 (0=friend, 1=spouse, 2=family, 3=coworker, 4=boss)
      const modifiers = calculateAudienceModifiers(PRESET_AUDIENCES[4].traits);

      expect(modifiers.categoryMultipliers).toBeDefined();
      // Boss should have higher multipliers for negative categories
      expect(modifiers.categoryMultipliers["aggressive"]).toBeGreaterThan(1);
      expect(modifiers.categoryMultipliers["rude"]).toBeGreaterThan(1);
      // Boss should have stricter verdict threshold (formal + they_senior = 0.2)
      expect(modifiers.verdictThresholdAdjustment).toBeGreaterThan(0);
    });

    it("returns modifiers for client audience", () => {
      // client is at index 5
      const modifiers = calculateAudienceModifiers(PRESET_AUDIENCES[5].traits);

      // Client is most formal - highest multipliers
      expect(modifiers.categoryMultipliers["sarcastic"]).toBeGreaterThan(2);
      // profanity maps to rude/aggressive categories
      expect(modifiers.categoryMultipliers["rude"]).toBeGreaterThan(2);
      expect(modifiers.categoryMultipliers["aggressive"]).toBeGreaterThan(2);
      expect(modifiers.verdictThresholdAdjustment).toBeGreaterThan(0.1);
    });

    it("applies sensitivity mapping correctly", () => {
      const testTraits: AudienceTraits = {
        formality: "neutral",
        directness: "balanced",
        humorTolerance: "moderate",
        vulnerabilityTolerance: "moderate",
        sensitivity: {
          sarcasm: 1.0,
          criticism: 0.5,
          abbreviations: 0,
          caps: 0,
          profanity: 0,
          emotionalExpression: 0,
          hedging: 0,
          commands: 0,
        },
        appreciationFor: {
          politeness: 0,
          clarity: 0,
          warmth: 0,
          thoroughness: 0,
          brevity: 0,
          empathy: 0,
        },
        powerDynamic: "equal",
        emotionalCloseness: "stranger",
      };

      const modifiers = calculateAudienceModifiers(testTraits);

      // High sarcasm sensitivity should increase sarcasm-related categories
      expect(modifiers.categoryMultipliers["sarcastic"]).toBeGreaterThan(1.5);
      expect(modifiers.categoryMultipliers["mocking_politeness"]).toBeGreaterThan(1.5);
      expect(modifiers.categoryMultipliers["gaslighting"]).toBeGreaterThan(1.5);
    });

    it("applies appreciation mapping correctly", () => {
      const testTraits: AudienceTraits = {
        formality: "neutral",
        directness: "balanced",
        humorTolerance: "moderate",
        vulnerabilityTolerance: "moderate",
        sensitivity: {
          sarcasm: 0,
          criticism: 0,
          abbreviations: 0,
          caps: 0,
          profanity: 0,
          emotionalExpression: 0,
          hedging: 0,
          commands: 0,
        },
        appreciationFor: {
          politeness: 1.0,
          clarity: 1.0,
          warmth: 1.0,
          thoroughness: 1.0,
          brevity: 1.0,
          empathy: 1.0,
        },
        powerDynamic: "equal",
        emotionalCloseness: "stranger",
      };

      const modifiers = calculateAudienceModifiers(testTraits);

      // High appreciation should reduce severity for positive categories
      expect(modifiers.categoryMultipliers["polite"]).toBeLessThan(1);
      expect(modifiers.categoryMultipliers["collaborative"]).toBeLessThan(1);
      expect(modifiers.categoryMultipliers["empathetic"]).toBeLessThan(1);
      expect(modifiers.categoryMultipliers["validating"]).toBeLessThan(1);
    });

    it("applies professional context multiplier for formal audiences", () => {
      const formalTraits: AudienceTraits = {
        formality: "formal",
        directness: "balanced",
        humorTolerance: "low",
        vulnerabilityTolerance: "low",
        sensitivity: {
          sarcasm: 0,
          criticism: 0,
          abbreviations: 0,
          caps: 0,
          profanity: 0,
          emotionalExpression: 0,
          hedging: 0,
          commands: 0,
        },
        appreciationFor: {
          politeness: 0,
          clarity: 0,
          warmth: 0,
          thoroughness: 0,
          brevity: 0,
          empathy: 0,
        },
        powerDynamic: "they_senior",
        emotionalCloseness: "acquaintance",
      };

      const modifiers = calculateAudienceModifiers(formalTraits);

      // Formal + they_senior should amplify negative categories
      expect(modifiers.categoryMultipliers["aggressive"]).toBeGreaterThan(2);
      expect(modifiers.categoryMultipliers["rude"]).toBeGreaterThan(2);
      expect(modifiers.verdictThresholdAdjustment).toBeGreaterThan(0.1);
    });

    it("applies emotional closeness adjustment", () => {
      const closeTraits: AudienceTraits = {
        formality: "very_casual",
        directness: "very_direct",
        humorTolerance: "high",
        vulnerabilityTolerance: "high",
        sensitivity: {
          sarcasm: 0,
          criticism: 0,
          abbreviations: 0,
          caps: 0,
          profanity: 0,
          emotionalExpression: 0,
          hedging: 0,
          commands: 0,
        },
        appreciationFor: {
          politeness: 0,
          clarity: 0,
          warmth: 0,
          thoroughness: 0,
          brevity: 0,
          empathy: 0,
        },
        powerDynamic: "equal",
        emotionalCloseness: "partner",
      };

      const modifiers = calculateAudienceModifiers(closeTraits);

      // Close relationship should reduce severity
      expect(modifiers.severityAdjustment).toBeLessThan(0);
    });

    it("returns multipliers for all negative categories", () => {
      const modifiers = calculateAudienceModifiers(PRESET_AUDIENCES[3].traits); // coworker

      const negativeCategories = [
        "aggressive", "rude", "dismissive", "passive_aggressive", "blaming",
        "threatening", "sarcastic", "negative_critical", "gaslighting",
        "guilt_tripping", "stonewalling", "deflection", "condescending",
      ];

      for (const cat of negativeCategories) {
        expect(modifiers.categoryMultipliers[cat]).toBeDefined();
        expect(modifiers.categoryMultipliers[cat]).toBeGreaterThan(0);
      }
    });
  });
});