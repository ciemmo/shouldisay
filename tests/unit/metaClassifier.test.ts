// tests/unit/metaClassifier.test.ts
// Unit tests for meta-classifier (learned ensemble)

import { describe, it, expect } from "vitest";
import {
  extractMetaFeatures,
  applyMetaClassifier,
  probabilityToSeverity,
  trainMetaClassifier,
  DEFAULT_META_WEIGHTS,
  type MetaFeatures,
} from "@/lib/ml/metaClassifier";

describe("metaClassifier", () => {
  describe("DEFAULT_META_WEIGHTS", () => {
    it("has correct number of features", () => {
      expect(DEFAULT_META_WEIGHTS.weights.length).toBe(DEFAULT_META_WEIGHTS.featureNames.length);
      expect(DEFAULT_META_WEIGHTS.weights.length).toBe(31);
    });

    it("has expected feature names", () => {
      const names = DEFAULT_META_WEIGHTS.featureNames;
      expect(names).toContain("sentimentNegative");
      expect(names).toContain("sentimentPositive");
      expect(names).toContain("manipulationToneScore");
      expect(names).toContain("redFlagCount");
      expect(names).toContain("capsRatio");
    });

    it("has positive weights for negative signals", () => {
      const weights = DEFAULT_META_WEIGHTS.weights;
      const names = DEFAULT_META_WEIGHTS.featureNames;

      // Negative signals should have positive weights
      const negIdx = names.indexOf("sentimentNegative");
      expect(weights[negIdx]).toBeGreaterThan(0);

      const redFlagIdx = names.indexOf("redFlagCount");
      expect(weights[redFlagIdx]).toBeGreaterThan(0);

      const manipIdx = names.indexOf("manipulationToneScore");
      expect(weights[manipIdx]).toBeGreaterThan(0);
    });

    it("has negative weights for positive signals", () => {
      const weights = DEFAULT_META_WEIGHTS.weights;
      const names = DEFAULT_META_WEIGHTS.featureNames;

      // Positive signals should have negative weights (reduce severity)
      const posIdx = names.indexOf("sentimentPositive");
      expect(weights[posIdx]).toBeLessThan(0);

      const posToneIdx = names.indexOf("positiveToneScore");
      expect(weights[posToneIdx]).toBeLessThan(0);
    });
  });

  describe("extractMetaFeatures", () => {
    function createMockInputs() {
      return {
        sentiment: { label: "NEGATIVE", score: 0.8 },
        emotions: [
          { label: "anger", score: 0.7 },
          { label: "annoyance", score: 0.5 },
          { label: "joy", score: 0.1 },
        ],
        toneResults: [
          { label: "aggressive", score: 0.8 },
          { label: "rude", score: 0.6 },
          { label: "polite", score: 0.3 },
        ],
        sarcasmResult: { isSarcastic: true, confidence: 0.85, label: "SARCASM" },
        crossEncoderResults: [
          { category: "aggressive", label: "Aggressive", score: 0.75 },
          { category: "polite", label: "Polite", score: 0.2 },
        ],
        heuristicCategories: [
          { category: "aggressive", score: 0.7, label: "Aggressive" },
          { category: "rude", score: 0.5, label: "Rude" },
          { category: "polite", score: 0.3, label: "Polite" },
        ],
        redFlagCount: 0,
        text: "You must do this now! This is terrible!",
      };
    }

    it("extracts all required features", () => {
      const inputs = createMockInputs();
      const features = extractMetaFeatures(
        inputs.sentiment,
        inputs.emotions,
        inputs.toneResults,
        inputs.sarcasmResult,
        inputs.crossEncoderResults,
        inputs.heuristicCategories,
        inputs.redFlagCount,
        inputs.text
      );

      expect(features).toHaveProperty("sentimentNegative");
      expect(features).toHaveProperty("sentimentPositive");
      expect(features).toHaveProperty("topEmotionScores");
      expect(features).toHaveProperty("negativeEmotionSum");
      expect(features).toHaveProperty("positiveEmotionSum");
      expect(features).toHaveProperty("toneCategoryCount");
      expect(features).toHaveProperty("maxToneScore");
      expect(features).toHaveProperty("manipulationToneScore");
      expect(features).toHaveProperty("sarcasmToneScore");
      expect(features).toHaveProperty("typingQuirkScore");
      expect(features).toHaveProperty("workplaceToneScore");
      expect(features).toHaveProperty("positiveToneScore");
      expect(features).toHaveProperty("sarcasmConfidence");
      expect(features).toHaveProperty("isSarcastic");
      expect(features).toHaveProperty("crossEncoderCategoryCount");
      expect(features).toHaveProperty("maxCrossEncoderScore");
      expect(features).toHaveProperty("crossEncoderScoresSum");
      expect(features).toHaveProperty("heuristicCategoryCount");
      expect(features).toHaveProperty("maxHeuristicScore");
      expect(features).toHaveProperty("negativeHeuristicSum");
      expect(features).toHaveProperty("positiveHeuristicSum");
      expect(features).toHaveProperty("redFlagCount");
      expect(features).toHaveProperty("textLength");
      expect(features).toHaveProperty("wordCount");
      expect(features).toHaveProperty("capsRatio");
      expect(features).toHaveProperty("punctuationRatio");
    });

    it("computes sentiment features correctly", () => {
      const inputs = createMockInputs();
      const features = extractMetaFeatures(
        inputs.sentiment,
        inputs.emotions,
        inputs.toneResults,
        inputs.sarcasmResult,
        inputs.crossEncoderResults,
        inputs.heuristicCategories,
        inputs.redFlagCount,
        inputs.text
      );

      expect(features.sentimentNegative).toBe(0.8);
      expect(features.sentimentPositive).toBe(0);
    });

    it("computes emotion features correctly", () => {
      const inputs = createMockInputs();
      const features = extractMetaFeatures(
        inputs.sentiment,
        inputs.emotions,
        inputs.toneResults,
        inputs.sarcasmResult,
        inputs.crossEncoderResults,
        inputs.heuristicCategories,
        inputs.redFlagCount,
        inputs.text
      );

      // Top 5 emotions padded to 5
      expect(features.topEmotionScores.length).toBe(5);
      expect(features.topEmotionScores[0]).toBe(0.7);
      expect(features.topEmotionScores[1]).toBe(0.5);
      expect(features.topEmotionScores[2]).toBe(0.1);
      expect(features.topEmotionScores[3]).toBe(0);
      expect(features.topEmotionScores[4]).toBe(0);

      // anger and annoyance are negative emotions
      expect(features.negativeEmotionSum).toBeGreaterThan(0);
      // joy is positive emotion
      expect(features.positiveEmotionSum).toBe(0.1);
    });

    it("computes tone features correctly", () => {
      const inputs = createMockInputs();
      const features = extractMetaFeatures(
        inputs.sentiment,
        inputs.emotions,
        inputs.toneResults,
        inputs.sarcasmResult,
        inputs.crossEncoderResults,
        inputs.heuristicCategories,
        inputs.redFlagCount,
        inputs.text
      );

      expect(features.toneCategoryCount).toBe(3);
      expect(features.maxToneScore).toBe(0.8);
      expect(features.toneScoresSum).toBeCloseTo(1.7, 1);

      // aggressive and rude are not in manipulation/sarcasm/typing/workplace/positive groups
      // So manipulationToneScore should be 0
      expect(features.manipulationToneScore).toBe(0);
      expect(features.sarcasmToneScore).toBe(0);
      expect(features.typingQuirkScore).toBe(0);
      expect(features.workplaceToneScore).toBe(0);
      // polite is in positiveToneLabels
      expect(features.positiveToneScore).toBe(0.3);
    });

    it("computes sarcasm features correctly", () => {
      const inputs = createMockInputs();
      const features = extractMetaFeatures(
        inputs.sentiment,
        inputs.emotions,
        inputs.toneResults,
        inputs.sarcasmResult,
        inputs.crossEncoderResults,
        inputs.heuristicCategories,
        inputs.redFlagCount,
        inputs.text
      );

      expect(features.sarcasmConfidence).toBe(0.85);
      expect(features.isSarcastic).toBe(1);
    });

    it("computes cross-encoder features correctly", () => {
      const inputs = createMockInputs();
      const features = extractMetaFeatures(
        inputs.sentiment,
        inputs.emotions,
        inputs.toneResults,
        inputs.sarcasmResult,
        inputs.crossEncoderResults,
        inputs.heuristicCategories,
        inputs.redFlagCount,
        inputs.text
      );

      expect(features.crossEncoderCategoryCount).toBe(2);
      expect(features.maxCrossEncoderScore).toBe(0.75);
      expect(features.crossEncoderScoresSum).toBe(0.95);
    });

    it("computes heuristic features correctly", () => {
      const inputs = createMockInputs();
      const features = extractMetaFeatures(
        inputs.sentiment,
        inputs.emotions,
        inputs.toneResults,
        inputs.sarcasmResult,
        inputs.crossEncoderResults,
        inputs.heuristicCategories,
        inputs.redFlagCount,
        inputs.text
      );

      expect(features.heuristicCategoryCount).toBe(3);
      expect(features.maxHeuristicScore).toBe(0.7);
      // aggressive and rude are negative heuristic categories
      expect(features.negativeHeuristicSum).toBe(1.2);
      // polite is positive heuristic category
      expect(features.positiveHeuristicSum).toBe(0.3);
    });

    it("computes text features correctly", () => {
      const inputs = createMockInputs();
      const features = extractMetaFeatures(
        inputs.sentiment,
        inputs.emotions,
        inputs.toneResults,
        inputs.sarcasmResult,
        inputs.crossEncoderResults,
        inputs.heuristicCategories,
        inputs.redFlagCount,
        inputs.text
      );

      expect(features.redFlagCount).toBe(0);
      expect(features.textLength).toBe(inputs.text.length);
      expect(features.wordCount).toBe(inputs.text.split(/\s+/).length);
      // "THIS IS" in "THIS IS TERRIBLE" - has caps
      expect(features.capsRatio).toBeGreaterThan(0);
      expect(features.punctuationRatio).toBeGreaterThan(0);
    });

    it("handles empty arrays gracefully", () => {
      const features = extractMetaFeatures(
        { label: "POSITIVE", score: 0.9 },
        [],
        [],
        { isSarcastic: false, confidence: 0, label: "NOT_SARCASM" },
        [],
        [],
        0,
        "Hello world"
      );

      expect(features.toneCategoryCount).toBe(0);
      expect(features.maxToneScore).toBe(0);
      expect(features.topEmotionScores).toEqual([0, 0, 0, 0, 0]);
      expect(features.crossEncoderCategoryCount).toBe(0);
      expect(features.heuristicCategoryCount).toBe(0);
      expect(features.negativeHeuristicSum).toBe(0);
      expect(features.positiveHeuristicSum).toBe(0);
    });
  });

  describe("applyMetaClassifier", () => {
    it("returns probability between 0 and 1", () => {
      const features: MetaFeatures = {
        sentimentNegative: 0.5,
        sentimentPositive: 0,
        topEmotionScores: [0.5, 0, 0, 0, 0],
        negativeEmotionSum: 0.5,
        positiveEmotionSum: 0,
        toneCategoryCount: 1,
        maxToneScore: 0.5,
        toneScoresSum: 0.5,
        manipulationToneScore: 0,
        sarcasmToneScore: 0,
        typingQuirkScore: 0,
        workplaceToneScore: 0,
        positiveToneScore: 0,
        sarcasmConfidence: 0,
        isSarcastic: 0,
        crossEncoderCategoryCount: 1,
        maxCrossEncoderScore: 0.5,
        crossEncoderScoresSum: 0.5,
        heuristicCategoryCount: 1,
        maxHeuristicScore: 0.5,
        negativeHeuristicSum: 0.5,
        positiveHeuristicSum: 0,
        redFlagCount: 0,
        textLength: 100,
        wordCount: 20,
        capsRatio: 0,
        punctuationRatio: 0,
      };

      const prob = applyMetaClassifier(features);
      expect(prob).toBeGreaterThanOrEqual(0);
      expect(prob).toBeLessThanOrEqual(1);
    });

    it("returns high probability for severe negative features", () => {
      const features: MetaFeatures = {
        sentimentNegative: 1.0,
        sentimentPositive: 0,
        topEmotionScores: [1, 1, 1, 1, 1],
        negativeEmotionSum: 5,
        positiveEmotionSum: 0,
        toneCategoryCount: 10,
        maxToneScore: 1,
        toneScoresSum: 10,
        manipulationToneScore: 3,
        sarcasmToneScore: 1,
        typingQuirkScore: 1,
        workplaceToneScore: 1,
        positiveToneScore: 0,
        sarcasmConfidence: 1,
        isSarcastic: 1,
        crossEncoderCategoryCount: 10,
        maxCrossEncoderScore: 1,
        crossEncoderScoresSum: 10,
        heuristicCategoryCount: 10,
        maxHeuristicScore: 1,
        negativeHeuristicSum: 10,
        positiveHeuristicSum: 0,
        redFlagCount: 2,
        textLength: 500,
        wordCount: 100,
        capsRatio: 0.5,
        punctuationRatio: 0.3,
      };

      const prob = applyMetaClassifier(features);
      expect(prob).toBeGreaterThan(0.5);
    });

    it("returns low probability for positive features", () => {
      const features: MetaFeatures = {
        sentimentNegative: 0,
        sentimentPositive: 1,
        topEmotionScores: [0, 0, 0, 0, 0],
        negativeEmotionSum: 0,
        positiveEmotionSum: 5,
        toneCategoryCount: 5,
        maxToneScore: 0.3,
        toneScoresSum: 1,
        manipulationToneScore: 0,
        sarcasmToneScore: 0,
        typingQuirkScore: 0,
        workplaceToneScore: 0,
        positiveToneScore: 3,
        sarcasmConfidence: 0,
        isSarcastic: 0,
        crossEncoderCategoryCount: 2,
        maxCrossEncoderScore: 0.2,
        crossEncoderScoresSum: 0.4,
        heuristicCategoryCount: 3,
        maxHeuristicScore: 0.2,
        negativeHeuristicSum: 0,
        positiveHeuristicSum: 2,
        redFlagCount: 0,
        textLength: 100,
        wordCount: 20,
        capsRatio: 0,
        punctuationRatio: 0,
      };

      const prob = applyMetaClassifier(features);
      expect(prob).toBeLessThan(0.5);
    });

    it("returns high probability with red flags", () => {
      const features: MetaFeatures = {
        sentimentNegative: 0,
        sentimentPositive: 0,
        topEmotionScores: [0, 0, 0, 0, 0],
        negativeEmotionSum: 0,
        positiveEmotionSum: 0,
        toneCategoryCount: 0,
        maxToneScore: 0,
        toneScoresSum: 0,
        manipulationToneScore: 0,
        sarcasmToneScore: 0,
        typingQuirkScore: 0,
        workplaceToneScore: 0,
        positiveToneScore: 0,
        sarcasmConfidence: 0,
        isSarcastic: 0,
        crossEncoderCategoryCount: 0,
        maxCrossEncoderScore: 0,
        crossEncoderScoresSum: 0,
        heuristicCategoryCount: 0,
        maxHeuristicScore: 0,
        negativeHeuristicSum: 0,
        positiveHeuristicSum: 0,
        redFlagCount: 2,
        textLength: 100,
        wordCount: 20,
        capsRatio: 0,
        punctuationRatio: 0,
      };

      const prob = applyMetaClassifier(features);
      // Red flags have weight 3.0, bias -1.5 -> logit = 4.5, prob ~0.99
      expect(prob).toBeGreaterThan(0.9);
    });
  });

  describe("probabilityToSeverity", () => {
    it("maps probability to correct severity levels", () => {
      expect(probabilityToSeverity(0.9).level).toBe(5);
      expect(probabilityToSeverity(0.7).level).toBe(4);
      expect(probabilityToSeverity(0.5).level).toBe(3);
      expect(probabilityToSeverity(0.2).level).toBe(2);
      expect(probabilityToSeverity(0.05).level).toBe(1);
    });

    it("returns correct labels", () => {
      expect(probabilityToSeverity(0.9).label).toBe("Severe");
      expect(probabilityToSeverity(0.7).label).toBe("High");
      expect(probabilityToSeverity(0.5).label).toBe("Moderate");
      expect(probabilityToSeverity(0.2).label).toBe("Low");
      expect(probabilityToSeverity(0.05).label).toBe("Minimal");
    });

    it("handles boundary values", () => {
      // Exact boundaries
      expect(probabilityToSeverity(0.8).level).toBe(5);
      expect(probabilityToSeverity(0.6).level).toBe(4);
      expect(probabilityToSeverity(0.35).level).toBe(3);
      expect(probabilityToSeverity(0.15).level).toBe(2);
    });
  });

  describe("trainMetaClassifier", () => {
    it("returns weights with correct structure", () => {
      const trainingData = [
        {
          features: createTestFeatures({ negativeHeuristicSum: 2, redFlagCount: 0 }),
          severity: 4,
        },
        {
          features: createTestFeatures({ negativeHeuristicSum: 0, positiveHeuristicSum: 2, redFlagCount: 0 }),
          severity: 1,
        },
        {
          features: createTestFeatures({ negativeHeuristicSum: 1, redFlagCount: 1 }),
          severity: 5,
        },
        {
          features: createTestFeatures({ positiveHeuristicSum: 1, redFlagCount: 0 }),
          severity: 2,
        },
      ];

      const trained = trainMetaClassifier(trainingData);

      expect(trained).toHaveProperty("weights");
      expect(trained).toHaveProperty("bias");
      expect(trained).toHaveProperty("featureNames");
      expect(trained.weights.length).toBe(DEFAULT_META_WEIGHTS.weights.length);
      expect(trained.featureNames).toEqual(DEFAULT_META_WEIGHTS.featureNames);
    });

    it("can train with more data", () => {
      const trainingData = Array.from({ length: 20 }, (_, i) => ({
        features: createTestFeatures({
          negativeHeuristicSum: i % 3,
          positiveHeuristicSum: (i + 1) % 3,
          redFlagCount: i % 2,
        }),
        severity: (i % 5) + 1,
      }));

      const trained = trainMetaClassifier(trainingData);
      expect(trained.weights.length).toBe(31);
    });
  });
});

function createTestFeatures(overrides: Partial<{
  negativeHeuristicSum: number;
  positiveHeuristicSum: number;
  redFlagCount: number;
}> = {}): MetaFeatures {
  return {
    sentimentNegative: 0,
    sentimentPositive: 0,
    topEmotionScores: [0, 0, 0, 0, 0],
    negativeEmotionSum: 0,
    positiveEmotionSum: 0,
    toneCategoryCount: 0,
    maxToneScore: 0,
    toneScoresSum: 0,
    manipulationToneScore: 0,
    sarcasmToneScore: 0,
    typingQuirkScore: 0,
    workplaceToneScore: 0,
    positiveToneScore: 0,
    sarcasmConfidence: 0,
    isSarcastic: 0,
    crossEncoderCategoryCount: 0,
    maxCrossEncoderScore: 0,
    crossEncoderScoresSum: 0,
    heuristicCategoryCount: 0,
    maxHeuristicScore: 0,
    negativeHeuristicSum: overrides.negativeHeuristicSum || 0,
    positiveHeuristicSum: overrides.positiveHeuristicSum || 0,
    redFlagCount: overrides.redFlagCount || 0,
    textLength: 100,
    wordCount: 20,
    capsRatio: 0,
    punctuationRatio: 0,
  };
}