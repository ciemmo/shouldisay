// src/lib/ml/explainability.ts
// Explainability module for model predictions
// Provides feature attributions, counterfactuals, and evidence tracking

import type { CategoryScore } from "./pipeline";

export interface ExplainabilityInput {
  text: string;
  categories: CategoryScore[];
  severity: { level: number; label: string };
  verdict: "OK" | "CAUTION" | "NOT_OK" | "UNCERTAIN";
  confidence: number;
  modelOutputs: {
    sentiment: { label: string; score: number };
    emotions: Array<{ label: string; score: number }>;
    toneResults: Array<{ label: string; score: number }>;
    sarcasmResult: { isSarcastic: boolean; confidence: number; label: string };
    crossEncoderResults: Array<{ category: string; label: string; score: number }>;
    heuristicCategories: CategoryScore[];
  };
}

/**
 * Generate explainability output for an analysis
 */
export function generateExplanation(input: ExplainabilityInput): {
  topFeatures: Array<{ feature: string; contribution: number; description: string }>;
  counterfactuals: Array<{ change: string; newVerdict: "OK" | "CAUTION" | "NOT_OK" }>;
  categoryEvidence: Record<string, {
    sources: string[];
    scores: number[];
    matchedPatterns?: string[];
  }>;
} {
  const { text, categories, severity, verdict, confidence, modelOutputs } = input;

  // 1. Top contributing features
  const topFeatures = extractTopFeatures(modelOutputs, categories, severity);

  // 2. Counterfactual explanations
  const counterfactuals = generateCounterfactuals(text, modelOutputs, verdict, severity);

  // 3. Per-category evidence tracking
  const categoryEvidence = buildCategoryEvidence(modelOutputs, categories);

  return { topFeatures, counterfactuals, categoryEvidence };
}

/**
 * Extract top contributing features with descriptions
 */
function extractTopFeatures(
  modelOutputs: ExplainabilityInput["modelOutputs"],
  categories: CategoryScore[],
  severity: { level: number; label: string }
): Array<{ feature: string; contribution: number; description: string }> {
  const features: Array<{ feature: string; contribution: number; description: string }> = [];

  // Sentiment contribution
  if (modelOutputs.sentiment.label === "NEGATIVE") {
    features.push({
      feature: "sentiment_negative",
      contribution: modelOutputs.sentiment.score * 0.3,
      description: `Negative sentiment detected (${Math.round(modelOutputs.sentiment.score * 100)}% confidence)`,
    });
  } else if (modelOutputs.sentiment.label === "POSITIVE") {
    features.push({
      feature: "sentiment_positive",
      contribution: -modelOutputs.sentiment.score * 0.2,
      description: `Positive sentiment detected (${Math.round(modelOutputs.sentiment.score * 100)}% confidence)`,
    });
  }

  // Top emotions
  for (const emotion of modelOutputs.emotions.slice(0, 3)) {
    const isNegative = ["anger", "annoyance", "disapproval", "disgust", "disappointment", "grief", "remorse", "sadness", "fear", "nervousness", "embarrassment", "confusion"]
      .includes(emotion.label.toLowerCase());
    const isPositive = ["joy", "love", "excitement", "admiration", "approval", "gratitude", "pride", "optimism", "relief", "amusement", "caring"]
      .includes(emotion.label.toLowerCase());

    features.push({
      feature: `emotion_${emotion.label.toLowerCase()}`,
      contribution: emotion.score * (isNegative ? 0.25 : isPositive ? -0.15 : 0.1),
      description: `${emotion.label} emotion (${Math.round(emotion.score * 100)}%)`,
    });
  }

  // Top tone categories (fine-tuned model)
  for (const tone of modelOutputs.toneResults.slice(0, 5)) {
    features.push({
      feature: `tone_${tone.label.toLowerCase()}`,
      contribution: tone.score * 0.3,
      description: `Fine-tuned model: ${tone.label} (${Math.round(tone.score * 100)}%)`,
    });
  }

  // Sarcasm
  if (modelOutputs.sarcasmResult.isSarcastic) {
    features.push({
      feature: "sarcasm_detected",
      contribution: modelOutputs.sarcasmResult.confidence * 0.25,
      description: `Sarcasm/irony detected (${Math.round(modelOutputs.sarcasmResult.confidence * 100)}% confidence)`,
    });
  }

  // Cross-encoder top matches
  for (const ce of modelOutputs.crossEncoderResults.slice(0, 3)) {
    features.push({
      feature: `crossencoder_${ce.category}`,
      contribution: ce.score * 0.2,
      description: `Semantic match: ${ce.label} (${Math.round(ce.score * 100)}%)`,
    });
  }

  // Heuristic patterns
  for (const cat of modelOutputs.heuristicCategories.slice(0, 3)) {
    features.push({
      feature: `heuristic_${cat.category}`,
      contribution: cat.score * 0.2,
      description: `Pattern detected: ${cat.label} (${Math.round(cat.score * 100)}%)`,
    });
  }

  // Sort by absolute contribution
  features.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));

  return features.slice(0, 10); // Top 10
}

/**
 * Generate counterfactual explanations: what would change the verdict
 */
function generateCounterfactuals(
  text: string,
  modelOutputs: ExplainabilityInput["modelOutputs"],
  verdict: "OK" | "CAUTION" | "NOT_OK" | "UNCERTAIN",
  severity: { level: number; label: string }
): Array<{ change: string; newVerdict: "OK" | "CAUTION" | "NOT_OK" }> {
  const counterfactuals: Array<{ change: string; newVerdict: "OK" | "CAUTION" | "NOT_OK" }> = [];

  if (verdict === "NOT_OK" || verdict === "CAUTION") {
    // What would make it OK?

    // Remove top negative tone
    const topNegativeTone = modelOutputs.toneResults.find(t =>
      ["gaslighting", "guilt_tripping", "stonewalling", "aggressive", "rude", "dismissive", "threatening", "sarcastic"]
        .includes(t.label.toLowerCase())
    );
    if (topNegativeTone) {
      counterfactuals.push({
        change: `Remove "${topNegativeTone.label}" language`,
        newVerdict: severity.level <= 3 ? "OK" : "CAUTION",
      });
    }

    // Remove sarcasm
    if (modelOutputs.sarcasmResult.isSarcastic) {
      counterfactuals.push({
        change: "Remove sarcastic/ironic tone",
        newVerdict: "CAUTION",
      });
    }

    // Reduce caps/shouting
    if (text.match(/\b[A-Z]{4,}\b/)) {
      counterfactuals.push({
        change: "Use normal capitalization instead of ALL CAPS",
        newVerdict: "CAUTION",
      });
    }

    // Add polite language
    if (!text.match(/\b(please|thank you|thanks|appreciate)\b/i)) {
      counterfactuals.push({
        change: "Add polite language (please, thank you)",
        newVerdict: "CAUTION",
      });
    }

    // Use collaborative language
    if (!text.match(/\b(we can|let's|together|our|what do you think)\b/i)) {
      counterfactuals.push({
        change: "Use more collaborative language (let's, we, what do you think)",
        newVerdict: "OK",
      });
    }
  } else if (verdict === "OK") {
    // What would make it NOT_OK? (for edge case awareness)
    if (!modelOutputs.sarcasmResult.isSarcastic) {
      counterfactuals.push({
        change: "Add sarcastic tone (e.g., 'Oh great, another meeting')",
        newVerdict: "CAUTION",
      });
    }
    if (!text.match(/\b(you (must|need to|have to|should))\b/i)) {
      counterfactuals.push({
        change: "Add demanding language (you must, you need to)",
        newVerdict: "NOT_OK",
      });
    }
  } else if (verdict === "UNCERTAIN") {
    // For uncertain verdicts, show what would make it clearly OK or clearly NOT_OK
    if (!modelOutputs.sarcasmResult.isSarcastic) {
      counterfactuals.push({
        change: "Add sarcastic tone (e.g., 'Oh great, another meeting')",
        newVerdict: "CAUTION",
      });
    }
    if (!text.match(/\b(you (must|need to|have to|should))\b/i)) {
      counterfactuals.push({
        change: "Add demanding language (you must, you need to)",
        newVerdict: "NOT_OK",
      });
    }
    // What would make it clearly OK?
    if (!text.match(/\b(please|thank you|thanks|appreciate)\b/i)) {
      counterfactuals.push({
        change: "Add polite language (please, thank you)",
        newVerdict: "OK",
      });
    }
    if (!text.match(/\b(we can|let's|together|our|what do you think)\b/i)) {
      counterfactuals.push({
        change: "Use more collaborative language (let's, we, what do you think)",
        newVerdict: "OK",
      });
    }
  }

  return counterfactuals.slice(0, 5);
}

/**
 * Build per-category evidence from all sources
 */
function buildCategoryEvidence(
  modelOutputs: ExplainabilityInput["modelOutputs"],
  categories: CategoryScore[]
): Record<string, {
  sources: string[];
  scores: number[];
  matchedPatterns?: string[];
}> {
  const evidence: Record<string, {
    sources: string[];
    scores: number[];
    matchedPatterns?: string[];
  }> = {};

  // Helper to add evidence
  const addEvidence = (category: string, source: string, score: number, pattern?: string) => {
    if (!evidence[category]) {
      evidence[category] = { sources: [], scores: [], matchedPatterns: [] };
    }
    evidence[category].sources.push(source);
    evidence[category].scores.push(score);
    if (pattern) evidence[category].matchedPatterns!.push(pattern);
  };

  // Sentiment evidence
  if (modelOutputs.sentiment.label === "NEGATIVE") {
    addEvidence("negative_tone", "sentiment", modelOutputs.sentiment.score);
  } else if (modelOutputs.sentiment.label === "POSITIVE") {
    addEvidence("positive_tone", "sentiment", modelOutputs.sentiment.score);
  }

  // Emotion evidence
  for (const emotion of modelOutputs.emotions) {
    const category = mapEmotionToCategory(emotion.label);
    if (category) {
      addEvidence(category, "emotion", emotion.score, emotion.label);
    }
  }

  // Fine-tuned tone evidence
  for (const tone of modelOutputs.toneResults) {
    const category = tone.label.toLowerCase();
    addEvidence(category, "tone", tone.score);
  }

  // Sarcasm evidence
  if (modelOutputs.sarcasmResult.isSarcastic) {
    addEvidence("sarcastic", "sarcasm", modelOutputs.sarcasmResult.confidence);
  }

  // Cross-encoder evidence
  for (const ce of modelOutputs.crossEncoderResults) {
    addEvidence(ce.category, "crossEncoder", ce.score);
  }

  // Heuristic evidence
  for (const cat of modelOutputs.heuristicCategories) {
    // Heuristics don't have pattern details in this context
    addEvidence(cat.category, "heuristics", cat.score);
  }

  return evidence;
}

function mapEmotionToCategory(emotionLabel: string): string | null {
  const mapping: Record<string, string> = {
    anger: "negative_tone",
    annoyance: "negative_tone",
    disapproval: "negative_tone",
    disgust: "negative_tone",
    disappointment: "negative_tone",
    grief: "negative_tone",
    remorse: "negative_tone",
    sadness: "negative_tone",
    fear: "negative_tone",
    nervousness: "negative_tone",
    embarrassment: "negative_tone",
    confusion: "negative_tone",
    joy: "positive_tone",
    love: "positive_tone",
    excitement: "positive_tone",
    admiration: "positive_tone",
    approval: "positive_tone",
    gratitude: "positive_tone",
    pride: "positive_tone",
    optimism: "positive_tone",
    relief: "positive_tone",
    amusement: "positive_tone",
    caring: "positive_tone",
    curiosity: "neutral_tone",
    desire: "neutral_tone",
    realization: "neutral_tone",
    surprise: "neutral_tone",
    neutral: "neutral_tone",
  };
  return mapping[emotionLabel.toLowerCase()] || null;
}

/**
 * Calculate confidence interval using bootstrap or analytic approximation
 * Returns 95% confidence interval for the confidence score
 */
export function calculateConfidenceInterval(
  confidence: number,
  numModels: number, // Number of independent models contributing
  sampleSize: number = 100 // Effective sample size
): { lower: number; upper: number } {
  // Wilson score interval for binomial proportion
  // Or simplified normal approximation for continuous confidence
  const z = 1.96; // 95% CI

  // Standard error approximation
  const se = Math.sqrt(confidence * (1 - confidence) / Math.max(sampleSize, 1));

  const lower = Math.max(0, confidence - z * se);
  const upper = Math.min(1, confidence + z * se);

  return { lower: Math.round(lower * 1000) / 1000, upper: Math.round(upper * 1000) / 1000 };
}

/**
 * Determine if verdict is uncertain (confidence interval spans decision boundary)
 */
export function checkUncertainVerdict(
  verdict: "OK" | "CAUTION" | "NOT_OK",
  confidence: number,
  confidenceInterval: { lower: number; upper: number }
): "OK" | "CAUTION" | "NOT_OK" | "UNCERTAIN" {
  // If confidence interval crosses 0.5 or severity boundary, mark as UNCERTAIN
  // Simplified: if CI width > 0.3 or confidence near boundary
  const ciWidth = confidenceInterval.upper - confidenceInterval.lower;

  if (ciWidth > 0.3) return "UNCERTAIN";
  if (confidence < 0.6 && confidence > 0.4) return "UNCERTAIN";

  return verdict;
}