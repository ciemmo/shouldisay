// tests/unit/feedback.test.ts
// Unit tests for implicit feedback collection

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock Prisma at module level
vi.mock("@/lib/db", () => ({
  prisma: {
    analysis: {
      update: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
    feedbackEvent: {
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}));

import { prisma } from "@/lib/db";
import {
  FeedbackType,
  recordFeedback,
  computeUserPreferences,
  getPersonalizedAudienceModifiers,
  generateTrainingDataFromFeedback,
  handleFeedbackRequest,
  FEEDBACK_TYPES,
  type FeedbackEvent,
  type UserPreferenceSignal,
} from "@/lib/ml/feedback";

beforeEach(() => {
  vi.clearAllMocks();
  // Setup default mocks
  vi.mocked(prisma.analysis.update).mockResolvedValue({});
  vi.mocked(prisma.analysis.findMany).mockResolvedValue([]);
  vi.mocked(prisma.feedbackEvent.create).mockResolvedValue({});
  vi.mocked(prisma.feedbackEvent.findMany).mockResolvedValue([]);
});

describe("feedback", () => {
  describe("FeedbackType", () => {
    it("includes all expected feedback types", () => {
      const types: FeedbackType[] = [
        "EDIT",
        "DISMISS",
        "COPY_SUGGESTION",
        "RE_ANALYZE",
        "THUMB_UP",
        "THUMB_DOWN",
        "SHARE",
        "SAVE",
        "IGNORE",
      ];

      expect(types).toHaveLength(9);
    });
  });

  describe("FEEDBACK_TYPES", () => {
    it("exports all feedback types as constants", () => {
      expect(FEEDBACK_TYPES.EDIT).toBe("EDIT");
      expect(FEEDBACK_TYPES.DISMISS).toBe("DISMISS");
      expect(FEEDBACK_TYPES.COPY_SUGGESTION).toBe("COPY_SUGGESTION");
      expect(FEEDBACK_TYPES.RE_ANALYZE).toBe("RE_ANALYZE");
      expect(FEEDBACK_TYPES.THUMB_UP).toBe("THUMB_UP");
      expect(FEEDBACK_TYPES.THUMB_DOWN).toBe("THUMB_DOWN");
      expect(FEEDBACK_TYPES.SHARE).toBe("SHARE");
      expect(FEEDBACK_TYPES.SAVE).toBe("SAVE");
      expect(FEEDBACK_TYPES.IGNORE).toBe("IGNORE");
    });
  });

  describe("recordFeedback", () => {
    it("accepts valid feedback event", async () => {
      const event: FeedbackEvent = {
        analysisId: "test-123",
        userId: "user-456",
        type: "EDIT",
        metadata: {
          originalText: "You're an idiot",
          editedText: "I disagree with you",
        },
        timestamp: new Date(),
      };

      await expect(recordFeedback(event)).resolves.not.toThrow();
    });

    it("accepts feedback with minimal metadata", async () => {
      const event: FeedbackEvent = {
        analysisId: "test-123",
        userId: "user-456",
        type: "THUMB_UP",
        timestamp: new Date(),
      };

      await expect(recordFeedback(event)).resolves.not.toThrow();
    });

    it("accepts all feedback types", async () => {
      const types: FeedbackType[] = [
        "EDIT",
        "DISMISS",
        "COPY_SUGGESTION",
        "RE_ANALYZE",
        "THUMB_UP",
        "THUMB_DOWN",
        "SHARE",
        "SAVE",
        "IGNORE",
      ];

      for (const type of types) {
        const event: FeedbackEvent = {
          analysisId: "test-123",
          userId: "user-456",
          type,
          timestamp: new Date(),
        };
        await expect(recordFeedback(event)).resolves.not.toThrow();
      }
    });
  });

  describe("computeUserPreferences", () => {
    it("returns default preferences when no data", async () => {
      const prefs = await computeUserPreferences("user-123");

      expect(prefs).toHaveProperty("userId", "user-123");
      expect(prefs).toHaveProperty("prefersDirectness", 0);
      expect(prefs).toHaveProperty("prefersFormality", 0);
      expect(prefs).toHaveProperty("prefersBrevity", 0);
      expect(prefs).toHaveProperty("sensitivityToSarcasm", 0);
      expect(prefs).toHaveProperty("sensitivityToCriticism", 0);
      expect(prefs).toHaveProperty("categoryDisagreements");
      expect(prefs).toHaveProperty("updatedAt");
      expect(typeof prefs.categoryDisagreements).toBe("object");
    });

    it("returns preferences with correct structure", async () => {
      const prefs = await computeUserPreferences("user-123");

      expect(prefs.userId).toBe("user-123");
      expect(typeof prefs.prefersDirectness).toBe("number");
      expect(typeof prefs.prefersFormality).toBe("number");
      expect(typeof prefs.prefersBrevity).toBe("number");
      expect(typeof prefs.sensitivityToSarcasm).toBe("number");
      expect(typeof prefs.sensitivityToCriticism).toBe("number");
      expect(prefs.updatedAt).toBeInstanceOf(Date);
    });
  });

  describe("getPersonalizedAudienceModifiers", () => {
    it("returns modifiers with correct structure", async () => {
      const modifiers = await getPersonalizedAudienceModifiers("user-123");

      expect(modifiers).toHaveProperty("categoryMultipliers");
      expect(modifiers).toHaveProperty("severityAdjustment");
      expect(modifiers).toHaveProperty("verdictThresholdAdjustment");
      expect(typeof modifiers.categoryMultipliers).toBe("object");
      expect(typeof modifiers.severityAdjustment).toBe("number");
      expect(typeof modifiers.verdictThresholdAdjustment).toBe("number");
    });

    it("returns zero adjustments for new user", async () => {
      const modifiers = await getPersonalizedAudienceModifiers("new-user");

      expect(modifiers.severityAdjustment).toBe(0);
      expect(modifiers.verdictThresholdAdjustment).toBe(0);
      expect(Object.keys(modifiers.categoryMultipliers).length).toBe(0);
    });
  });

  describe("generateTrainingDataFromFeedback", () => {
    it("returns training data array", async () => {
      const data = await generateTrainingDataFromFeedback(10);

      expect(Array.isArray(data)).toBe(true);
      expect(data.length).toBeLessThanOrEqual(10);
    });

    it("returns correctly structured training examples", async () => {
      const data = await generateTrainingDataFromFeedback(5);

      for (const example of data) {
        expect(example).toHaveProperty("features");
        expect(example).toHaveProperty("severity");

        expect(example.features).toHaveProperty("sentimentScore");
        expect(example.features).toHaveProperty("emotionScores");
        expect(example.features).toHaveProperty("toneCategories");
        expect(example.features).toHaveProperty("heuristicCategories");
        expect(example.features).toHaveProperty("redFlags");
        expect(example.features).toHaveProperty("textLength");
        expect(example.features).toHaveProperty("wordCount");
        expect(example.features).toHaveProperty("capsRatio");
        expect(example.features).toHaveProperty("punctuationRatio");

        expect(typeof example.severity).toBe("number");
        expect(example.severity).toBeGreaterThanOrEqual(1);
        expect(example.severity).toBeLessThanOrEqual(5);
      }
    });

    it("respects limit parameter", async () => {
      const data10 = await generateTrainingDataFromFeedback(10);
      const data5 = await generateTrainingDataFromFeedback(5);

      expect(data10.length).toBeLessThanOrEqual(10);
      expect(data5.length).toBeLessThanOrEqual(5);
    });
  });

  describe("handleFeedbackRequest", () => {
    it("handles valid feedback request", async () => {
      const result = await handleFeedbackRequest(
        "user-123",
        "analysis-456",
        "EDIT",
        { originalText: "old", editedText: "new" }
      );

      expect(result).toEqual({ success: true });
    });

    it("handles all feedback types", async () => {
      const types: FeedbackType[] = [
        "EDIT",
        "DISMISS",
        "COPY_SUGGESTION",
        "RE_ANALYZE",
        "THUMB_UP",
        "THUMB_DOWN",
        "SHARE",
        "SAVE",
        "IGNORE",
      ];

      for (const type of types) {
        const result = await handleFeedbackRequest(
          "user-123",
          "analysis-456",
          type
        );
        expect(result).toEqual({ success: true });
      }
    });

    it("handles request without metadata", async () => {
      const result = await handleFeedbackRequest(
        "user-123",
        "analysis-456",
        "THUMB_UP"
      );

      expect(result).toEqual({ success: true });
    });
  });
});