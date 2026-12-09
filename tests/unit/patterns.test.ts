// tests/unit/patterns.test.ts
// Unit tests for pattern rules

import { describe, it, expect } from "vitest";
import {
  ALL_PATTERNS,
  NEGATIVE_PATTERNS,
  POSITIVE_PATTERNS,
  PRESSURE_PATTERNS,
  NEGATIVE_CATEGORIES,
  POSITIVE_CATEGORIES,
  getPatternsByCategory,
  type PatternRule,
} from "@/lib/ml/rules/patterns";

describe("patterns", () => {
  describe("PatternRule structure", () => {
    it("has required properties for all patterns", () => {
      for (const pattern of ALL_PATTERNS) {
        expect(pattern).toHaveProperty("category");
        expect(pattern).toHaveProperty("label");
        expect(pattern).toHaveProperty("patterns");
        expect(pattern).toHaveProperty("weight");
        expect(typeof pattern.category).toBe("string");
        expect(typeof pattern.label).toBe("string");
        expect(Array.isArray(pattern.patterns)).toBe(true);
        expect(pattern.patterns.length).toBeGreaterThan(0);
        expect(typeof pattern.weight).toBe("number");
        expect(pattern.weight).toBeGreaterThanOrEqual(0);
        expect(pattern.weight).toBeLessThanOrEqual(1);
      }
    });

    it("has valid regex patterns", () => {
      for (const pattern of ALL_PATTERNS) {
        for (const regex of pattern.patterns) {
          expect(regex).toBeInstanceOf(RegExp);
        }
      }
    });
  });

  describe("NEGATIVE_PATTERNS", () => {
    it("contains expected negative categories", () => {
      const categories = NEGATIVE_PATTERNS.map(p => p.category);
      expect(categories).toContain("aggressive");
      expect(categories).toContain("rude");
      expect(categories).toContain("dismissive");
      expect(categories).toContain("passive_aggressive");
      expect(categories).toContain("blaming");
      expect(categories).toContain("threatening");
      expect(categories).toContain("sarcastic");
      expect(categories).toContain("gaslighting");
      expect(categories).toContain("guilt_tripping");
      expect(categories).toContain("stonewalling");
      expect(categories).toContain("deflection");
      expect(categories).toContain("condescending");
      expect(categories).toContain("backhanded_compliment");
      expect(categories).toContain("victim_playing");
      expect(categories).toContain("minimizing");
      expect(categories).toContain("love_bombing");
      expect(categories).toContain("sealioning");
      expect(categories).toContain("concern_trolling");
      expect(categories).toContain("negging");
      expect(categories).toContain("emotional_blackmail");
      expect(categories).toContain("tone_policing");
      expect(categories).toContain("projection");
      expect(categories).toContain("moving_goalposts");
      expect(categories).toContain("mocking_politeness");
      expect(categories).toContain("feigned_ignorance");
      expect(categories).toContain("false_alignment");
      expect(categories).toContain("weaponized_helpfulness");
      expect(categories).toContain("performative_empathy");
      expect(categories).toContain("condescending_praise");
      expect(categories).toContain("fake_reasonableness");
      expect(categories).toContain("veiled_threat");
      expect(categories).toContain("dismissive_just");
      expect(categories).toContain("triangulation");
      expect(categories).toContain("dismissive_abbreviation");
      expect(categories).toContain("uncertain_typing");
      expect(categories).toContain("emphatic_repetition");
      expect(categories).toContain("shouting_caps");
      expect(categories).toContain("excessive_punctuation");
      expect(categories).toContain("keyboard_smash");
      expect(categories).toContain("lazy_typing");
      expect(categories).toContain("over_apologetic");
      expect(categories).toContain("hedging");
      expect(categories).toContain("demanding_brevity");
      expect(categories).toContain("performative_thinking");
      expect(categories).toContain("inappropriate_familiarity");
      expect(categories).toContain("flirtatious_language");
      expect(categories).toContain("praise_stacking");
    });

    it("has negative categories list", () => {
      expect(NEGATIVE_CATEGORIES.length).toBe(NEGATIVE_PATTERNS.length);
      expect(NEGATIVE_CATEGORIES).toEqual(
        NEGATIVE_PATTERNS.map(p => p.category)
      );
    });
  });

  describe("POSITIVE_PATTERNS", () => {
    it("contains expected positive categories", () => {
      const categories = POSITIVE_PATTERNS.map(p => p.category);
      expect(categories).toContain("polite");
      expect(categories).toContain("collaborative");
      expect(categories).toContain("empathetic");
      expect(categories).toContain("constructive");
      expect(categories).toContain("validating");
    });

    it("has positive categories list", () => {
      expect(POSITIVE_CATEGORIES.length).toBe(POSITIVE_PATTERNS.length);
      expect(POSITIVE_CATEGORIES).toEqual(
        POSITIVE_PATTERNS.map(p => p.category)
      );
    });
  });

  describe("PRESSURE_PATTERNS", () => {
    it("contains urgent category", () => {
      const categories = PRESSURE_PATTERNS.map(p => p.category);
      expect(categories).toContain("urgent");
    });
  });

  describe("getPatternsByCategory", () => {
    it("returns patterns for valid category", () => {
      const aggressive = getPatternsByCategory("aggressive");
      expect(aggressive.length).toBe(1);
      expect(aggressive[0].category).toBe("aggressive");
    });

    it("returns empty array for unknown category", () => {
      const result = getPatternsByCategory("nonexistent");
      expect(result).toEqual([]);
    });
  });

  describe("ALL_PATTERNS", () => {
    it("includes all patterns from all categories", () => {
      expect(ALL_PATTERNS.length).toBe(
        NEGATIVE_PATTERNS.length + POSITIVE_PATTERNS.length + PRESSURE_PATTERNS.length
      );
    });
  });

  describe("pattern regex structure", () => {
    it("aggressive patterns have valid regexes", () => {
      const aggressive = getPatternsByCategory("aggressive")[0];
      expect(aggressive.patterns.length).toBeGreaterThan(0);
      aggressive.patterns.forEach(p => expect(p).toBeInstanceOf(RegExp));
    });

    it("rude patterns have valid regexes", () => {
      const rude = getPatternsByCategory("rude")[0];
      expect(rude.patterns.length).toBeGreaterThan(0);
      rude.patterns.forEach(p => expect(p).toBeInstanceOf(RegExp));
    });

    it("gaslighting patterns have valid regexes", () => {
      const gaslighting = getPatternsByCategory("gaslighting")[0];
      expect(gaslighting.patterns.length).toBeGreaterThan(0);
      gaslighting.patterns.forEach(p => expect(p).toBeInstanceOf(RegExp));
    });

    it("shouting_caps patterns have valid regexes", () => {
      const shouting = getPatternsByCategory("shouting_caps")[0];
      expect(shouting.patterns.length).toBeGreaterThan(0);
      shouting.patterns.forEach(p => expect(p).toBeInstanceOf(RegExp));
    });

    it("excessive_punctuation patterns have valid regexes", () => {
      const excessive = getPatternsByCategory("excessive_punctuation")[0];
      expect(excessive.patterns.length).toBeGreaterThan(0);
      excessive.patterns.forEach(p => expect(p).toBeInstanceOf(RegExp));
    });

    it("keyboard_smash patterns have valid regexes", () => {
      const smash = getPatternsByCategory("keyboard_smash")[0];
      expect(smash.patterns.length).toBeGreaterThan(0);
      smash.patterns.forEach(p => expect(p).toBeInstanceOf(RegExp));
    });

    it("polite patterns have valid regexes", () => {
      const polite = getPatternsByCategory("polite")[0];
      expect(polite.patterns.length).toBeGreaterThan(0);
      polite.patterns.forEach(p => expect(p).toBeInstanceOf(RegExp));
    });

    it("empathetic patterns have valid regexes", () => {
      const empathetic = getPatternsByCategory("empathetic")[0];
      expect(empathetic.patterns.length).toBeGreaterThan(0);
      empathetic.patterns.forEach(p => expect(p).toBeInstanceOf(RegExp));
    });
  });
});