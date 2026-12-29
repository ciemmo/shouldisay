// ML Pipeline - orchestrates tone, emotion, and severity analysis
// Uses Transformers.js models for context-aware analysis with rule-based fallback

import { getPipeline } from "./models/registry";
import type { TextClassificationOutput } from "@xenova/transformers";
import { analyzeWithHeuristics, checkRedFlags } from "./rules/heuristics";
import { analyzeContext as analyzeContextML } from "./classifiers/context";
import { runSarcasmAnalysis } from "./classifiers/sarcasm";
import { runCrossEncoderScoring } from "./classifiers/crossEncoder"; // RE-ENABLED: Optimized with batch processing + caching
import { calibrateAllModelOutputs, DEFAULT_CALIBRATION } from "./calibration";
import { extractMetaFeatures, applyMetaClassifier, probabilityToSeverity, TRAINED_META_WEIGHTS } from "./metaClassifier";
import { getPersonalizedAudienceModifiers } from "./feedback";
import { generateExplanation, calculateConfidenceInterval, checkUncertainVerdict } from "./explainability";
import { getCachedAnalysisAsync, setCachedAnalysis, getQuantizationInfo } from "./cache";
import { extractMessageContext, generateDynamicExplanation, generateDynamicSuggestions } from "./rules/dynamicFeedback";
import { AudienceProfile, calculateAudienceModifiers, DEFAULT_AUDIENCE, getPresetAudience } from "./audience";
import { getCircuitBreaker, CircuitState, initializeAnalysisQueue, getAnalysisQueue, healthChecker } from "./health";
import { getExperimentConfig, getExperimentAssignments } from "./abTesting";

// Mock mode for testing - returns instant fake results
const MOCK_MODE = process.env.ML_MOCK_MODE === "true";

// Request deduplication: in-flight analysis requests keyed by input hash
// When multiple identical requests arrive concurrently, only the first runs the ML pipeline;
// others wait for and reuse the result.
const inFlightAnalysis = new Map<string, Promise<AnalysisResult>>();

function hashAnalysisInput(text: string, audience?: AudienceProfile | string): string {
  let hash = 0;
  const str = text + JSON.stringify(audience);
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return `analysis_${Math.abs(hash).toString(36)}`;
}

export interface AnalysisInput {
  text: string;
  conversationHistory?: string[];
  audience?: AudienceProfile | string; // AudienceProfile object or preset ID
  userId?: string; // For personalized feedback-based adjustments
  sessionId?: string; // For session-based experiment assignment
  experimentConfig?: Record<string, unknown>; // Pre-resolved A/B test config
  experimentAssignments?: Record<string, { variantId: string; config: Record<string, unknown> }>; // A/B test variant tracking
}

/**
 * Resolve audience from input (preset ID string or full profile object)
 */
function resolveAudience(audience?: AudienceProfile | string): AudienceProfile {
  if (!audience) return DEFAULT_AUDIENCE;
  if (typeof audience === "string") {
    return getPresetAudience(audience) || DEFAULT_AUDIENCE;
  }
  return audience;
}

export interface CategoryScore {
  category: string;
  score: number;
  label: string;
}

export interface SeverityResult {
  level: 1 | 2 | 3 | 4 | 5;
  label: string;
}

export interface FeedbackResult {
  explanation: string;
  suggestions: string[];
}

export interface AnalysisResult {
  verdict: "OK" | "CAUTION" | "NOT_OK" | "UNCERTAIN";
  confidence: number;
  confidenceInterval?: { lower: number; upper: number }; // 95% CI
  severity: SeverityResult;
  categories: CategoryScore[];
  feedback: FeedbackResult;
  explanation?: ExplainabilityResult; // Feature attributions
  contextAnalysis?: {
    flow: "positive" | "neutral" | "negative" | "escalating";
    patterns: string[];
    recommendations: string[];
    metrics?: {
      avgSimilarity: number;
      similarityTrend: number[];
      sentimentTrend: number[];
      topicDriftScore: number;
      repetitionScore: number;
    };
    deEscalationDetected: boolean;
    powerShiftDetected: boolean;
    topicShifts: Array<{ from: number; to: number; description: string }>;
  };
  metadata: {
    modelVersion: string;
    processingTime: number;
    charCount: number;
    audienceId?: string;
    audienceName?: string;
    cacheHit?: boolean;
    quantized?: boolean;
    experiments?: Record<string, string>; // experimentId -> variantId
  };
}

export interface ExplainabilityResult {
  // Top contributing features for the verdict
  topFeatures: Array<{ feature: string; contribution: number; description: string }>;
  // Counterfactual: what would change the verdict
  counterfactuals: Array<{ change: string; newVerdict: "OK" | "CAUTION" | "NOT_OK" }>;
  // Per-category evidence
  categoryEvidence: Record<string, {
    sources: string[]; // "sentiment", "emotion", "tone", "sarcasm", "crossEncoder", "heuristics"
    scores: number[];
    matchedPatterns?: string[];
  }>;
}

/**
 * Main analysis function - runs ML classifiers AND rule-based analysis in parallel
 * Combines both for richer, more specific results
 */
export async function analyzeText(input: AnalysisInput): Promise<AnalysisResult> {
  const startTime = Date.now();
  const { text, conversationHistory, audience, userId } = input;

  // Mock mode for testing - returns instant fake results that vary by input
  if (MOCK_MODE) {
    console.log("[ML] Mock mode enabled - returning simulated analysis result");
    const hasConversation = conversationHistory && conversationHistory.length > 0;

    // Simple heuristic to vary results based on text content
    const lowerText = text.toLowerCase();
    const hasNegative = /\b(idiot|stupid|hate|dumb|shut up|fuck|shit|damn|asshole|bitch|kill|die|worst|terrible|awful|horrible|suck|garbage|trash)\b/.test(lowerText);
    const hasPositive = /\b(great|awesome|amazing|excellent|fantastic|wonderful|love|thank|appreciate|good job|well done|impressed|proud|happy|glad)\b/.test(lowerText);
    const hasSarcasm = /\b(whatever|oh great|yeah right|sure|nice job|real smooth|good one)\b/.test(lowerText);
    const hasPassiveAggressive = /(fine\.?$|whatever\.?$|do what you want|it'?s fine|not like it matters|doesn'?t matter|i guess|if you say so|it'?s not like|not that it matters|whatever you say|sure, whatever|fine, whatever)/.test(lowerText);
    const hasConstructive = /\b(think we should|consider|suggest|propose|recommend|maybe we could|what if|how about)\b/.test(lowerText);
    const hasFriendly = /\b(friendly|constructive|helpful|supportive|kind|nice|pleasant)\b/.test(lowerText);
    const isShort = text.length < 20;
    const hasCaps = /[A-Z]{3,}/.test(text);
    const hasExcessivePunct = /[!?]{2,}/.test(text);

    let verdict: "OK" | "CAUTION" | "NOT_OK" | "UNCERTAIN" = "OK";
    let severity: SeverityResult = { level: 1, label: "Minimal" };
    let confidence = 0.85;
    let categories: CategoryScore[] = [];
    let explanation = "";
    let suggestions: string[] = [];

    if (hasNegative) {
      verdict = "NOT_OK";
      severity = { level: 4, label: "High" };
      confidence = 0.92;
      categories = [
        { category: "aggressive", score: 0.85, label: "Aggressive" },
        { category: "rude", score: 0.78, label: "Rude" },
        { category: "negative_tone", score: 0.82, label: "Negative Tone" },
      ];
      explanation = "This message contains hostile or abusive language that could be hurtful or offensive.";
      suggestions = [
        "Avoid insults and aggressive language",
        "Express frustration without attacking the other person",
        "Consider: 'I'm feeling frustrated about...' instead"
      ];
    } else if (hasPassiveAggressive || hasSarcasm) {
      verdict = "CAUTION";
      severity = { level: 3, label: "Moderate" };
      confidence = 0.78;
      categories = [
        { category: "passive_aggressive", score: 0.72, label: "Passive-Aggressive" },
        { category: "sarcastic", score: 0.68, label: "Sarcastic/Ironic" },
        { category: "dismissive", score: 0.65, label: "Dismissive" },
      ];
      explanation = "This message comes across as passive-aggressive or sarcastic, which can undermine productive communication.";
      suggestions = [
        "Try being more direct about your concerns",
        "Avoid dismissive phrases like 'whatever' or 'fine'",
        "Express what you actually mean clearly"
      ];
    } else if (hasPositive && hasConstructive) {
      verdict = "OK";
      severity = { level: 1, label: "Minimal" };
      confidence = 0.9;
      categories = [
        { category: "positive_tone", score: 0.88, label: "Positive Tone" },
        { category: "constructive", score: 0.82, label: "Constructive" },
        { category: "collaborative", score: 0.75, label: "Collaborative" },
      ];
      explanation = "Your message is positive, constructive, and collaborative. Great communication!";
      suggestions = ["Keep up the good work!"];
    } else if (hasPositive) {
      verdict = "OK";
      severity = { level: 1, label: "Minimal" };
      confidence = 0.88;
      categories = [
        { category: "positive_tone", score: 0.85, label: "Positive Tone" },
        { category: "constructive", score: 0.6, label: "Constructive" },
      ];
      explanation = "This message comes across as friendly and positive.";
      suggestions = ["Consider adding more specific details to make it more constructive"];
    } else if (hasConstructive) {
      verdict = "OK";
      severity = { level: 2, label: "Low" };
      confidence = 0.82;
      categories = [
        { category: "constructive", score: 0.78, label: "Constructive" },
        { category: "collaborative", score: 0.65, label: "Collaborative" },
        { category: "neutral_tone", score: 0.55, label: "Neutral" },
      ];
      explanation = "Your message is constructive and suggests alternatives without being negative.";
      suggestions = ["Consider adding a positive opening to build rapport"];
    } else if (hasCaps || hasExcessivePunct) {
      verdict = "CAUTION";
      severity = { level: 3, label: "Moderate" };
      confidence = 0.75;
      categories = [
        { category: "shouting_caps", score: hasCaps ? 0.8 : 0.4, label: "Shouting (All Caps)" },
        { category: "excessive_punctuation", score: hasExcessivePunct ? 0.75 : 0.4, label: "Excessive Punctuation" },
        { category: "emphatic_repetition", score: 0.5, label: "Emphatic Repetition" },
      ];
      explanation = "Using ALL CAPS or excessive punctuation can come across as aggressive or emotional.";
      suggestions = [
        "Use normal capitalization for emphasis",
        "Limit exclamation marks to one per sentence",
        "Try: 'I strongly feel...' instead of caps"
      ];
    } else if (isShort) {
      verdict = "OK";
      severity = { level: 2, label: "Low" };
      confidence = 0.7;
      categories = [
        { category: "neutral_tone", score: 0.6, label: "Neutral" },
        { category: "constructive", score: 0.4, label: "Constructive" },
      ];
      explanation = "This brief message is neutral but could benefit from more context.";
      suggestions = [
        "Add more detail to clarify your intent",
        "Consider explaining your reasoning"
      ];
    } else {
      verdict = "OK";
      severity = { level: 2, label: "Low" };
      confidence = 0.8;
      categories = [
        { category: "neutral_tone", score: 0.65, label: "Neutral" },
        { category: "constructive", score: 0.5, label: "Constructive" },
      ];
      explanation = "This message appears to be neutral and reasonably constructive.";
      suggestions = ["Consider adding more specific details or positive framing"];
    }

    // Sort categories by score descending
    categories.sort((a, b) => b.score - a.score);

    return {
      verdict,
      confidence,
      severity,
      categories,
      feedback: { explanation, suggestions },
      contextAnalysis: hasConversation ? {
        flow: verdict === "NOT_OK" ? "negative" : verdict === "CAUTION" ? "escalating" : "positive",
        patterns: verdict === "NOT_OK" ? ["Hostile language detected"] : verdict === "CAUTION" ? ["Passive-aggressive patterns"] : ["Constructive dialogue"],
        recommendations: suggestions.slice(0, 2),
        metrics: {
          avgSimilarity: 0.7,
          similarityTrend: [0.6, 0.65, 0.7, 0.72],
          sentimentTrend: verdict === "NOT_OK" ? [-0.5, -0.6, -0.7, -0.8] : [0.1, 0.15, 0.2, 0.25],
          topicDriftScore: 0.15,
          repetitionScore: 0.1,
        },
        deEscalationDetected: verdict === "CAUTION",
        powerShiftDetected: false,
        topicShifts: [],
      } : undefined,
      metadata: {
        modelVersion: "mock-v2",
        processingTime: 3,
        charCount: text.length,
        cacheHit: false,
      },
    };
  }

  // Resolve audience profile
  const audienceProfile = resolveAudience(audience);

  // Calculate base audience modifiers
  const audienceModifiers = calculateAudienceModifiers(audienceProfile.traits);

  // If userId provided, get personalized modifiers from implicit feedback
  if (userId) {
    try {
      const personalizedModifiers = await getPersonalizedAudienceModifiers(userId);

      // Merge personalized modifiers with base modifiers
      // Category multipliers: personalized overrides base
      audienceModifiers.categoryMultipliers = {
        ...audienceModifiers.categoryMultipliers,
        ...personalizedModifiers.categoryMultipliers,
      };
      // Severity/verdict adjustments: additive
      audienceModifiers.severityAdjustment += personalizedModifiers.severityAdjustment;
      audienceModifiers.verdictThresholdAdjustment += personalizedModifiers.verdictThresholdAdjustment;
    } catch (error) {
      console.warn("[ML] Failed to get personalized modifiers:", error);
    }
  }

  // Resolve A/B test experiment config and assignments
  const { sessionId, experimentConfig: inputExperimentConfig, experimentAssignments: inputExperimentAssignments } = input;
  let experimentConfig: Record<string, unknown>;
  let experimentAssignments: Record<string, { variantId: string; config: Record<string, unknown> }>;

  if (inputExperimentConfig) {
    experimentConfig = inputExperimentConfig;
  } else {
    experimentConfig = getExperimentConfig(userId, sessionId);
  }

  if (inputExperimentAssignments) {
    experimentAssignments = inputExperimentAssignments;
  } else {
    experimentAssignments = getExperimentAssignments(userId, sessionId);
  }

  // Extract variant-specific config
  const crossEncoderWeight = (experimentConfig.crossEncoderWeight as number) ?? 0.3;
  const useCalibration = (experimentConfig.useCalibration as boolean) ?? true;
  const severityThresholds = (experimentConfig.severityThresholds as number[]) ?? [0.15, 0.35, 0.6, 0.8];

  // Check for red flags first (always run, even before ML)
  const redFlags = checkRedFlags(text);

  let analysisResult: AnalysisResult;
  let modelVersion = "transformers.js-v1";
  let cacheHit = false;

  // Check cache first
  const cacheOptions = { audience: audienceProfile.id, userId };
  const cachedResult = await getCachedAnalysisAsync(text, cacheOptions);
  if (cachedResult) {
    cacheHit = true;
    console.log("[ML] Cache hit for analysis");
    return {
      ...cachedResult,
      metadata: {
        ...cachedResult.metadata,
        cacheHit: true,
        processingTime: Date.now() - startTime,
      },
    };
  }

  // Request deduplication: register a promise before slow ML work so concurrent
  // identical requests reuse the same in-flight result instead of duplicating inference.
  const dedupKey = hashAnalysisInput(text, audience);
  let dedupResolve: (val: AnalysisResult) => void;
  const dedupPromise = new Promise<AnalysisResult>((res) => {
    dedupResolve = res;
  });
  const existing = inFlightAnalysis.get(dedupKey);
  if (existing) {
    return existing;
  }
  inFlightAnalysis.set(dedupKey, dedupPromise);

  // Check circuit breakers before attempting ML analysis
  const circuitBreakers = {
    sentiment: getCircuitBreaker("sentiment"),
    emotion: getCircuitBreaker("emotion"),
    tone: getCircuitBreaker("tone"),
    sarcasm: getCircuitBreaker("sarcasm"),
    crossEncoder: getCircuitBreaker("crossEncoder"),
    embedding: getCircuitBreaker("embedding"),
  };

  const isAnyCircuitOpen = Object.values(circuitBreakers).some(b => b.getState() === "open");
  if (isAnyCircuitOpen) {
    console.warn("[ML] One or more circuit breakers open, falling back to heuristics");
    // Skip ML analysis and go directly to fallback
    inFlightAnalysis.delete(dedupKey);
    throw new Error("Circuit breaker open - using fallback");
  }

  try {
    // Run ML-based analysis AND rule-based analysis in parallel
    // Includes fine-tuned DistilBERT for tone category detection + sarcasm detection + cross-encoder
    const [sentimentResult, emotionResult, toneResult, sarcasmResult, crossEncoderResult, heuristicResult] = await Promise.all([
      runSentimentAnalysis(text),
      runEmotionAnalysis(text),
      runToneAnalysis(text), // Fine-tuned DistilBERT for 40+ tone categories
      runSarcasmAnalysis(text), // Dedicated sarcasm/irony detection
      runCrossEncoderScoring(text), // Cross-encoder for semantic similarity (batched + cached)
      // Run heuristics in parallel - provides specific linguistic patterns
      Promise.resolve(analyzeWithHeuristics(text, redFlags)),
    ]);

    // Calibrate model outputs using temperature scaling
    // Ensures confidence scores are well-calibrated probabilities
    // Can be disabled via A/B test experiment (useCalibration=false)
    let calibrated: ReturnType<typeof calibrateAllModelOutputs>;
    if (useCalibration) {
      calibrated = calibrateAllModelOutputs(
        sentimentResult,
        emotionResult,
        toneResult,
        sarcasmResult,
        crossEncoderResult,
        DEFAULT_CALIBRATION
      );
    } else {
      // Use raw model outputs without calibration
      calibrated = {
        sentiment: sentimentResult,
        emotions: emotionResult,
        toneResults: toneResult,
        sarcasmResult: sarcasmResult,
        crossEncoderResults: crossEncoderResult,
      };
    }

    // Combine ML results (broad sentiment/emotion + fine-tuned tone categories + sarcasm)
    const mlCategories = combineCategories(
      calibrated.sentiment,
      calibrated.emotions,
      calibrated.toneResults,
      calibrated.sarcasmResult
    );

    // Cross-encoder results now integrated (weighted by A/B test experiment config)
    const weightedCrossEncoderResults = crossEncoderWeight > 0
      ? calibrated.crossEncoderResults.map(c => ({
          ...c,
          score: Math.min(1, c.score * crossEncoderWeight),
        }))
      : [];

    const allCategories = [...mlCategories, ...weightedCrossEncoderResults, ...heuristicResult.categories];

    // Deduplicate categories by category key (keep highest score)
    let dedupedCategories = Object.values(
      allCategories.reduce((acc, cat) => {
        if (!acc[cat.category] || cat.score > acc[cat.category].score) {
          acc[cat.category] = cat;
        }
        return acc;
      }, {} as Record<string, CategoryScore>)
    );

    // Apply audience category multipliers
    dedupedCategories = dedupedCategories.map(cat => ({
      ...cat,
      score: Math.min(1, cat.score * (audienceModifiers.categoryMultipliers[cat.category] || 1.0)),
    }));

    // Calculate severity using learned meta-classifier
    // Extract features from all model signals
    const metaFeatures = extractMetaFeatures(
      calibrated.sentiment,
      calibrated.emotions,
      calibrated.toneResults,
      calibrated.sarcasmResult,
      calibrated.crossEncoderResults, // Cross-encoder results now included
      heuristicResult.categories,
      redFlags.length,
      text
    );

    // Apply meta-classifier (logistic regression) to get calibrated severity probability
    // Use trained weights for better accuracy
    const severityProbability = applyMetaClassifier(metaFeatures, TRAINED_META_WEIGHTS);

    // Convert probability to severity level (1-5)
    // Uses custom thresholds from A/B test experiment config if provided
    const metaSeverity = probabilityToSeverityWithThresholds(severityProbability, severityThresholds);

    // Apply audience severity adjustment
    const adjustedSeverityLevel = Math.max(1, Math.min(5, metaSeverity.level + Math.round(audienceModifiers.severityAdjustment * 4))) as SeverityResult["level"];
    const severityLabels = { 1: "Minimal", 2: "Low", 3: "Moderate", 4: "High", 5: "Severe" };
    const adjustedSeverity: SeverityResult = { level: adjustedSeverityLevel, label: severityLabels[adjustedSeverityLevel] };

    // Red flags always force NOT_OK verdict and maximum severity
    let verdict = determineVerdict(adjustedSeverity.level, sentimentResult, audienceModifiers.verdictThresholdAdjustment);
    let finalSeverity = adjustedSeverity;
    if (redFlags.length > 0) {
      verdict = "NOT_OK";
      finalSeverity = { level: 5, label: "Severe" };
    }

    // Confidence based on both ML and rule-based signals (including fine-tuned tone model + sarcasm)
    // Also incorporate meta-classifier certainty (distance from 0.5)
    const baseConfidence = calculateConfidence(sentimentResult, emotionResult, heuristicResult, toneResult, sarcasmResult);
    const metaCertainty = Math.abs(severityProbability - 0.5) * 2; // 0 to 1
    const confidence = Math.min(0.95, baseConfidence * 0.7 + metaCertainty * 0.3);

    // Calculate 95% confidence interval
    const confidenceInterval = calculateConfidenceInterval(confidence, 7); // 7 models contributing (added cross-encoder)

    // Check for uncertain verdict (confidence interval spans decision boundary)
    const finalVerdict = checkUncertainVerdict(verdict, confidence, confidenceInterval);

    // Generate explainability (feature attributions, counterfactuals, evidence)
    const explainability = generateExplanation({
      text,
      categories: dedupedCategories,
      severity: finalSeverity,
      verdict: finalVerdict,
      confidence,
      modelOutputs: {
        sentiment: calibrated.sentiment,
        emotions: calibrated.emotions,
        toneResults: calibrated.toneResults,
        sarcasmResult: calibrated.sarcasmResult,
        crossEncoderResults: calibrated.crossEncoderResults,
        heuristicCategories: heuristicResult.categories,
      },
    });

    // Generate feedback using ALL detected categories (ML + rules)
    const feedback = generateFeedback(text, dedupedCategories, finalSeverity, finalVerdict, redFlags, audienceProfile);

    analysisResult = {
      verdict: finalVerdict,
      confidence,
      confidenceInterval,
      severity: finalSeverity,
      categories: dedupedCategories,
      feedback,
      explanation: explainability,
      metadata: {
        modelVersion,
        processingTime: Date.now() - startTime,
        charCount: text.length,
        audienceId: audienceProfile.id,
        audienceName: audienceProfile.name,
        cacheHit,
        quantized: true, // All models are INT8 quantized
        experiments: Object.fromEntries(
          Object.entries(experimentAssignments).map(([expId, { variantId }]) => [expId, variantId])
        ),
      },
    };

    // Cache the result
    setCachedAnalysis(text, analysisResult, cacheOptions);
  } catch (mlError) {
    inFlightAnalysis.delete(dedupKey);
    // Fallback to rule-based analysis only
    console.warn("[ML] Transformers.js failed, falling back to heuristics:", mlError);
    modelVersion = "heuristics-fallback-v1";

    // Pass red flags to heuristic analysis so feedback accounts for them
    const heuristicResult = analyzeWithHeuristics(text, redFlags);

    // Apply audience modifiers to fallback result too
    const adjustedCategories = heuristicResult.categories.map(cat => ({
      ...cat,
      score: Math.min(1, cat.score * (audienceModifiers.categoryMultipliers[cat.category] || 1.0)),
    }));

    // Recalculate severity with audience adjustments for fallback
    const fallbackSeverityScore = Math.max(0, Math.min(1,
      (heuristicResult.severity.severityScore || 0) + audienceModifiers.severityAdjustment
    ));
    const fallbackSeverityLevel = Math.max(1, Math.min(5, Math.round(fallbackSeverityScore * 4) + 1)) as SeverityResult["level"];
    const severityLabels = { 1: "Minimal", 2: "Low", 3: "Moderate", 4: "High", 5: "Severe" };
    const adjustedFallbackSeverity: SeverityResult = { level: fallbackSeverityLevel, label: severityLabels[fallbackSeverityLevel] };

    // Determine verdict with audience threshold adjustment
    let fallbackVerdict = determineVerdict(fallbackSeverityLevel, { label: "NEUTRAL", score: 0.5 }, audienceModifiers.verdictThresholdAdjustment);
    if (redFlags.length > 0) {
      fallbackVerdict = "NOT_OK";
    }

    analysisResult = {
      verdict: fallbackVerdict,
      confidence: heuristicResult.confidence,
      confidenceInterval: calculateConfidenceInterval(heuristicResult.confidence, 1),
      severity: adjustedFallbackSeverity,
      categories: adjustedCategories,
      feedback: {
        explanation: heuristicResult.explanation,
        suggestions: heuristicResult.suggestions,
      },
      explanation: {
        topFeatures: [],
        counterfactuals: [],
        categoryEvidence: {},
      },
      metadata: {
        modelVersion,
        processingTime: Date.now() - startTime,
        charCount: text.length,
        audienceId: audienceProfile.id,
        audienceName: audienceProfile.name,
        cacheHit: false,
        quantized: false,
        experiments: Object.fromEntries(
          Object.entries(experimentAssignments).map(([expId, { variantId }]) => [expId, variantId])
        ),
      },
    };
  }

  // Context analysis if conversation history provided (works with both ML and fallback)
  // NOTE: Tier gating is enforced in the API route (src/app/api/analyze/route.ts).
  // This function only runs when conversationHistory is explicitly provided.
  // Free tier users will never have conversationHistory passed to analyzeText().
  let contextAnalysis: AnalysisResult["contextAnalysis"];
  if (input.conversationHistory && input.conversationHistory.length > 0) {
    try {
      // Use embedding-based ML context analyzer
      const ctx = await analyzeContextML([...input.conversationHistory, text]);
      contextAnalysis = {
        flow: ctx.flow,
        patterns: ctx.patterns,
        recommendations: ctx.recommendations,
        metrics: {
          avgSimilarity: ctx.metrics.avgSimilarity,
          similarityTrend: ctx.metrics.similarityTrend,
          sentimentTrend: ctx.metrics.sentimentTrend,
          topicDriftScore: ctx.metrics.topicDriftScore,
          repetitionScore: ctx.metrics.repetitionScore,
        },
        deEscalationDetected: ctx.deEscalationDetected,
        powerShiftDetected: ctx.powerShiftDetected,
        topicShifts: ctx.topicShifts,
      };
    } catch (ctxError) {
      // Fallback to simple pattern-based context analysis
      console.warn("[ML] Context analysis failed, using fallback:", ctxError);
      contextAnalysis = await analyzeContextFallback(text, input.conversationHistory);
    }
  }

  const result = {
    ...analysisResult,
    contextAnalysis,
  };
  dedupResolve!(result);
  return result;
}

/**
 * Fallback context analysis using simple pattern detection
 * Used when embedding model fails
 */
async function analyzeContextFallback(
  currentText: string,
  history: string[]
): Promise<AnalysisResult["contextAnalysis"]> {
  // Simple pattern detection
  const recentMessages = history.slice(-5);
  const allText = [...recentMessages, currentText].join(" ");

  // Check for escalation
  const negativeWords = ["angry", "frustrated", "upset", "annoyed", "furious"];
  const negativeCount = negativeWords.filter(w => allText.toLowerCase().includes(w)).length;

  // Check for repetition
  const words = currentText.toLowerCase().split(/\s+/);
  const uniqueWords = new Set(words);
  const repetitionRatio = uniqueWords.size / words.length;

  let flow: NonNullable<AnalysisResult["contextAnalysis"]>["flow"] = "neutral";
  const patterns: string[] = [];
  const recommendations: string[] = [];

  if (negativeCount >= 2) {
    flow = "escalating";
    patterns.push("Increasing negative language detected");
    recommendations.push("Consider pausing the conversation to de-escalate");
  } else if (negativeCount === 1) {
    flow = "negative";
    patterns.push("Negative tone in recent messages");
  }

  if (repetitionRatio < 0.5 && words.length > 10) {
    patterns.push("Repetitive language detected");
    recommendations.push("Try varying your phrasing to communicate more clearly");
  }

  if (flow === "neutral" && patterns.length === 0) {
    flow = "positive";
    patterns.push("Conversation appears constructive");
  }

  return {
    flow,
    patterns,
    recommendations,
    deEscalationDetected: false,
    powerShiftDetected: false,
    topicShifts: [],
  };
}

/**
 * Run sentiment analysis using DistilBERT SST-2
 * Returns positive/negative with confidence
 */
export async function runSentimentAnalysis(text: string): Promise<{ label: string; score: number }> {
  const breaker = getCircuitBreaker("sentiment");

  // Mock mode for testing
  if (MOCK_MODE) {
    const lowerText = text.toLowerCase();
    const negativeWords = ["stupid", "idiot", "hate", "dumb", "shut up", "fuck", "shit", "damn", "asshole", "bitch", "kill", "die", "worst", "terrible", "awful", "horrible", "suck", "garbage", "trash"];
    const positiveWords = ["great", "awesome", "amazing", "excellent", "fantastic", "wonderful", "love", "thank", "appreciate", "good job", "well done", "impressed", "proud", "happy", "glad"];

    const hasNegative = negativeWords.some(w => lowerText.includes(w));
    const hasPositive = positiveWords.some(w => lowerText.includes(w));

    if (hasNegative && !hasPositive) {
      return { label: "NEGATIVE", score: 0.95 };
    } else if (hasPositive && !hasNegative) {
      return { label: "POSITIVE", score: 0.95 };
    } else {
      return { label: "POSITIVE", score: 0.6 }; // Default slightly positive
    }
  }

  try {
    const pipe = await getPipeline("sentiment");
    if (!pipe) throw new Error("Sentiment model not available");
    const result = await pipe(text) as TextClassificationOutput | TextClassificationOutput[];
    const top = normalizeClassificationOutput(result)[0];
    if (!top) throw new Error("Sentiment analysis returned no predictions");
    breaker.recordSuccess();
    return { label: top.label, score: top.score };
  } catch (error) {
    breaker.recordFailure(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

/**
 * Run emotion classification using GoEmotions model (28 fine-grained emotions, multi-label)
 * Returns array of emotions with scores above threshold
 */
export async function runEmotionAnalysis(text: string): Promise<Array<{ label: string; score: number }>> {
  const breaker = getCircuitBreaker("emotion");

  // Mock mode for testing
  if (MOCK_MODE) {
    const lowerText = text.toLowerCase();
    const mockEmotions: Array<{ label: string; score: number }> = [];

    // Simple keyword-based mock emotions
    if (/\b(angry|furious|mad|hate)\b/.test(lowerText)) mockEmotions.push({ label: "anger", score: 0.9 });
    if (/\b(annoyed|irritated|bothered)\b/.test(lowerText)) mockEmotions.push({ label: "annoyance", score: 0.8 });
    if (/\b(disappointed|let down)\b/.test(lowerText)) mockEmotions.push({ label: "disappointment", score: 0.8 });
    if (/\b(sad|unhappy|depressed)\b/.test(lowerText)) mockEmotions.push({ label: "sadness", score: 0.8 });
    if (/\b(happy|joy|glad)\b/.test(lowerText)) mockEmotions.push({ label: "joy", score: 0.9 });
    if (/\b(love|adore)\b/.test(lowerText)) mockEmotions.push({ label: "love", score: 0.9 });
    if (/\b(excited|thrilled)\b/.test(lowerText)) mockEmotions.push({ label: "excitement", score: 0.8 });
    if (/\b(grateful|thankful)\b/.test(lowerText)) mockEmotions.push({ label: "gratitude", score: 0.8 });
    if (/\b(proud)\b/.test(lowerText)) mockEmotions.push({ label: "pride", score: 0.7 });
    if (/\b(afraid|scared|fear)\b/.test(lowerText)) mockEmotions.push({ label: "fear", score: 0.8 });
    if (/\b(surprised|shocked)\b/.test(lowerText)) mockEmotions.push({ label: "surprise", score: 0.8 });
    if (/\b(confused|unsure)\b/.test(lowerText)) mockEmotions.push({ label: "confusion", score: 0.7 });
    if (/\b(approve|agree)\b/.test(lowerText)) mockEmotions.push({ label: "approval", score: 0.7 });
    if (/\b(care|concern)\b/.test(lowerText)) mockEmotions.push({ label: "caring", score: 0.7 });
    if (/\b(admire|impressed)\b/.test(lowerText)) mockEmotions.push({ label: "admiration", score: 0.7 });
    if (/\b(amused|funny)\b/.test(lowerText)) mockEmotions.push({ label: "amusement", score: 0.7 });
    if (/\b(optimistic|hopeful)\b/.test(lowerText)) mockEmotions.push({ label: "optimism", score: 0.7 });
    if (/\b(relieved)\b/.test(lowerText)) mockEmotions.push({ label: "relief", score: 0.7 });
    if (/\b(embarrassed)\b/.test(lowerText)) mockEmotions.push({ label: "embarrassment", score: 0.7 });
    if (/\b(remorse|regret|sorry)\b/.test(lowerText)) mockEmotions.push({ label: "remorse", score: 0.7 });
    if (/\b(disgust|gross)\b/.test(lowerText)) mockEmotions.push({ label: "disgust", score: 0.8 });
    if (/\b(desire|want)\b/.test(lowerText)) mockEmotions.push({ label: "desire", score: 0.7 });
    if (/\b(curious|wonder)\b/.test(lowerText)) mockEmotions.push({ label: "curiosity", score: 0.7 });
    if (/\b(realized|realize)\b/.test(lowerText)) mockEmotions.push({ label: "realization", score: 0.6 });
    if (/\b(nervous|anxious)\b/.test(lowerText)) mockEmotions.push({ label: "nervousness", score: 0.7 });
    if (/\b(grief|mourning)\b/.test(lowerText)) mockEmotions.push({ label: "grief", score: 0.7 });
    if (/\b(disapprove)\b/.test(lowerText)) mockEmotions.push({ label: "disapproval", score: 0.8 });

    // Default neutral if nothing matched
    if (mockEmotions.length === 0) {
      mockEmotions.push({ label: "neutral", score: 0.5 });
    }

    return mockEmotions.sort((a, b) => b.score - a.score);
  }

  try {
    const pipe = await getPipeline("emotion");
    if (!pipe) {
      console.warn("[ML] Emotion model not available, returning empty");
      return [];
    }
    // GoEmotions is multi-label: get all predictions, filter by threshold
    const result = await pipe(text) as TextClassificationOutput | TextClassificationOutput[];

    const normalized = normalizeClassificationOutput(result);
    // Filter by threshold (0.1) and sort by score descending
    const output = normalized
      .filter(e => e.score >= 0.1)
      .sort((a, b) => b.score - a.score);
    breaker.recordSuccess();
    return output;
  } catch (error) {
    breaker.recordFailure(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

/**
 * Run tone classification using fine-tuned DistilBERT (40+ tone categories, multi-label)
 * Returns array of tone categories with scores above threshold
 * Categories include: manipulation tactics, sarcasm types, typing quirks, workplace patterns, etc.
 */
export async function runToneAnalysis(text: string): Promise<Array<{ label: string; score: number }>> {
  const breaker = getCircuitBreaker("tone");

  // Mock mode for testing
  if (MOCK_MODE) {
    const lowerText = text.toLowerCase();
    const mockTones: Array<{ label: string; score: number }> = [];

    // Simple keyword-based mock tone categories
    if (/\b(never happened|imagining|crazy|insane)\b/.test(lowerText)) mockTones.push({ label: "gaslighting", score: 0.85 });
    if (/\b(after all i|you owe|how you repay)\b/.test(lowerText)) mockTones.push({ label: "guilt_tripping", score: 0.85 });
    if (/\b(done talking|conversation over|not discussing)\b/.test(lowerText)) mockTones.push({ label: "stonewalling", score: 0.8 });
    if (/\b(what about when|but you said|your issues)\b/.test(lowerText)) mockTones.push({ label: "deflection", score: 0.75 });
    if (/\b(let me explain|simple|wouldn't understand)\b/.test(lowerText)) mockTones.push({ label: "condescending", score: 0.8 });
    if (/\b(smart for|not bad for|surprisingly)\b/.test(lowerText)) mockTones.push({ label: "backhanded_compliment", score: 0.8 });
    if (/\b(why does this|nobody understands|poor me)\b/.test(lowerText)) mockTones.push({ label: "victim_playing", score: 0.75 });
    if (/\b(not a big deal|overreacting|stop being dramatic)\b/.test(lowerText)) mockTones.push({ label: "minimizing", score: 0.8 });
    if (/\b(perfect|never met|soulmates|meant to be)\b/.test(lowerText)) mockTones.push({ label: "love_bombing", score: 0.75 });
    if (/\b(just asking|but why exactly|define that|source or proof)\b/.test(lowerText)) mockTones.push({ label: "sealioning", score: 0.7 });
    if (/\b(concerned for your|don't you think|worried about)\b/.test(lowerText)) mockTones.push({ label: "concern_trolling", score: 0.7 });
    if (/\b(bold choice|interesting choice|confident for)\b/.test(lowerText)) mockTones.push({ label: "negging", score: 0.75 });
    if (/\b(kill myself|hurt myself|responsible if)\b/.test(lowerText)) mockTones.push({ label: "emotional_blackmail", score: 0.95 });
    if (/\b(calm down|watch your tone|how you said)\b/.test(lowerText)) mockTones.push({ label: "tone_policing", score: 0.75 });
    if (/\b(you're the one|pot calling|look in the mirror)\b/.test(lowerText)) mockTones.push({ label: "projection", score: 0.8 });
    if (/\b(not what i meant|i meant something|one more thing)\b/.test(lowerText)) mockTones.push({ label: "moving_goalposts", score: 0.7 });
    if (/\b(everyone agrees|people are saying|others have noticed)\b/.test(lowerText)) mockTones.push({ label: "triangulation", score: 0.75 });

    // Sarcasm types
    if (/\b(great job buddy|sure thing pal|thanks champ|oh wonderful)\b/.test(lowerText)) mockTones.push({ label: "mocking_politeness", score: 0.8 });
    if (/\b(don't know what|what problem|don't see it|don't understand)\b/.test(lowerText)) mockTones.push({ label: "feigned_ignorance", score: 0.75 });
    if (/\b(i agree but|yes but|sure however|on your side but)\b/.test(lowerText)) mockTones.push({ label: "false_alignment", score: 0.8 });
    if (/\b(just trying to help|don't shoot|only trying)\b/.test(lowerText)) mockTones.push({ label: "weaponized_helpfulness", score: 0.75 });
    if (/\b(understand but|hear you but|upset but)\b/.test(lowerText)) mockTones.push({ label: "performative_empathy", score: 0.7 });
    if (/\b(good for you|happy for you|way to go|finally did)\b/.test(lowerText)) mockTones.push({ label: "condescending_praise", score: 0.7 });
    if (/\b(being reasonable|just being honest|looking objectively|the fact is)\b/.test(lowerText)) mockTones.push({ label: "fake_reasonableness", score: 0.75 });
    if (/\b(shame if|unfortunate if|hope nothing|just saying)\b/.test(lowerText)) mockTones.push({ label: "veiled_threat", score: 0.85 });
    if (/\b(just a joke|only a joke|don't take seriously)\b/.test(lowerText)) mockTones.push({ label: "dismissive_just", score: 0.7 });

    // Typing quirks
    if (/^k$|^kk$|^idk$|^idc$|^idgaf$|^nvm$|^dw$/.test(lowerText)) mockTones.push({ label: "dismissive_abbreviation", score: 0.8 });
    if (/\b(i guess|i suppose|maybe|idk|hmm|uhm|probably|perhaps)\b/.test(lowerText)) mockTones.push({ label: "uncertain_typing", score: 0.6 });
    if (/sooooo|yesssss|noooo|okkkkk|yeahhhh/.test(lowerText)) mockTones.push({ label: "emphatic_repetition", score: 0.7 });
    if (/[A-Z]{3,}/.test(text)) mockTones.push({ label: "shouting_caps", score: 0.85 });
    if (/[?!]{2,}/.test(text)) mockTones.push({ label: "excessive_punctuation", score: 0.8 });
    if (/asdfghjkl|qwerty|zxcvbnm|aaaa|sdfghjkl/.test(lowerText)) mockTones.push({ label: "keyboard_smash", score: 0.7 });
    if (/^u$|^r$|^ur$|^y$|^ya$|^thx$|^pls$/.test(lowerText)) mockTones.push({ label: "lazy_typing", score: 0.6 });
    if (/\b(sorry sorry|so sorry|i'm so stupid|forgive me)\b/.test(lowerText)) mockTones.push({ label: "over_apologetic", score: 0.7 });
    if (/\b(just wondering|might be wrong|not sure|don't quote|just curious)\b/.test(lowerText)) mockTones.push({ label: "hedging", score: 0.5 });
    if (/\b(tl;dr|too long|get to the point|bottom line|long story short)\b/.test(lowerText)) mockTones.push({ label: "demanding_brevity", score: 0.7 });
    if (/\b(hmmmmm|interesting....|let me think|hmm...)\b/.test(lowerText)) mockTones.push({ label: "performative_thinking", score: 0.5 });

    // Workplace
    if (/\b(sweetie|honey|babe|dear|cutie|lovely colleague)\b/.test(lowerText)) mockTones.push({ label: "inappropriate_familiarity", score: 0.8 });
    if (/\b(coworker~|sweet lovely|wink|amazing~)\b/.test(lowerText)) mockTones.push({ label: "flirtatious_language", score: 0.8 });
    if (/\b(awesome sweet|wonderful fantastic|perfect brilliant)\b/.test(lowerText)) mockTones.push({ label: "praise_stacking", score: 0.7 });

    // Positive/Constructive
    if (/\b(could be better|needs more|room for improvement|take it to the next level|like.*but)\b/.test(lowerText)) mockTones.push({ label: "constructive_critique", score: 0.75 });
    if (/\b(please|thank you|could you|would you|kindly|when you have|appreciate)\b/.test(lowerText)) mockTones.push({ label: "polite", score: 0.8 });
    if (/\b(we can|let's|together|our|what do you think|how can we|i'd love)\b/.test(lowerText)) mockTones.push({ label: "collaborative", score: 0.8 });
    if (/\b(i understand|i see|that makes sense|valid point|i appreciate|sorry to hear)\b/.test(lowerText)) mockTones.push({ label: "empathetic", score: 0.8 });
    if (/\b(suggest|recommend|propose|let's try|what if we|improve|fix|moving forward)\b/.test(lowerText)) mockTones.push({ label: "constructive", score: 0.75 });
    if (/\b(you're right|good point|fair enough|i agree|that's true|makes sense|glad you)\b/.test(lowerText)) mockTones.push({ label: "validating", score: 0.8 });

    // Pressure
    if (/\b(asap|immediately|right now|urgent|deadline today|no time|running out)\b/.test(lowerText)) mockTones.push({ label: "urgent", score: 0.8 });

    // Default neutral if nothing matched
    if (mockTones.length === 0) {
      mockTones.push({ label: "neutral_tone", score: 0.5 });
    }

    return mockTones.sort((a, b) => b.score - a.score);
  }

  try {
    const pipe = await getPipeline("tone");
    if (!pipe) {
      console.warn("[ML] Fine-tuned tone model not available, skipping");
      return [];
    }
    // Fine-tuned model is multi-label: get all predictions, filter by threshold
    const result = await pipe(text) as TextClassificationOutput | TextClassificationOutput[];

    const normalized = normalizeClassificationOutput(result);
    // Filter by threshold (0.15 - slightly higher for more precision) and sort by score descending
    const output = normalized
      .filter(e => e.score >= 0.15)
      .sort((a, b) => b.score - a.score);
    breaker.recordSuccess();
    return output;
  } catch (error) {
    // Fine-tuned model not available yet (e.g., not exported to ONNX)
    // Silently return empty array - pipeline will fall back to heuristics + GoEmotions
    console.warn("[ML] Fine-tuned tone model not available, skipping:", error);
    breaker.recordFailure(error instanceof Error ? error.message : String(error));
    return [];
  }
}

function isBatchedOutput(
  output: TextClassificationOutput | TextClassificationOutput[]
): output is TextClassificationOutput[] {
  return Array.isArray(output[0]);
}

function normalizeClassificationOutput(
  output: TextClassificationOutput | TextClassificationOutput[]
): TextClassificationOutput {
  return isBatchedOutput(output) ? output[0] ?? [] : output;
}

/**
 * Combine sentiment, emotion, fine-tuned tone, and sarcasm results into unified categories
 * Maps GoEmotions 28 fine-grained emotions + fine-tuned 40+ categories + sarcasm to our tone categories
 */
function combineCategories(
  sentiment: { label: string; score: number },
  emotions: Array<{ label: string; score: number }>,
  toneResults: Array<{ label: string; score: number }> = [],
  sarcasmResult?: { isSarcastic: boolean; confidence: number; label: string }
): CategoryScore[] {
  const categories: CategoryScore[] = [];

  // Map GoEmotions 28 labels to our tone categories
  // GoEmotions labels: admiration, amusement, anger, annoyance, approval, caring, confusion,
  // curiosity, desire, disappointment, disapproval, disgust, embarrassment, excitement,
  // fear, gratitude, grief, joy, love, nervousness, optimism, pride, realization, relief,
  // remorse, sadness, surprise, neutral
  const emotionToCategory: Record<string, { category: string; label: string; weight: number }> = {
    // Negative emotions -> negative tone categories
    anger: { category: "negative_tone", label: "Anger", weight: 1.0 },
    annoyance: { category: "negative_tone", label: "Annoyance", weight: 0.9 },
    disapproval: { category: "negative_tone", label: "Disapproval", weight: 0.95 },
    disgust: { category: "negative_tone", label: "Disgust", weight: 1.0 },
    disappointment: { category: "negative_tone", label: "Disappointment", weight: 0.85 },
    grief: { category: "negative_tone", label: "Grief", weight: 0.7 },
    remorse: { category: "negative_tone", label: "Remorse", weight: 0.7 },
    sadness: { category: "negative_tone", label: "Sadness", weight: 0.7 },
    fear: { category: "negative_tone", label: "Fear", weight: 0.6 },
    nervousness: { category: "negative_tone", label: "Nervousness", weight: 0.5 },
    embarrassment: { category: "negative_tone", label: "Embarrassment", weight: 0.5 },
    confusion: { category: "negative_tone", label: "Confusion", weight: 0.4 },

    // Positive emotions -> positive tone categories
    joy: { category: "positive_tone", label: "Joy", weight: 1.0 },
    love: { category: "positive_tone", label: "Love", weight: 0.95 },
    excitement: { category: "positive_tone", label: "Excitement", weight: 0.9 },
    admiration: { category: "positive_tone", label: "Admiration", weight: 0.85 },
    approval: { category: "positive_tone", label: "Approval", weight: 0.8 },
    gratitude: { category: "positive_tone", label: "Gratitude", weight: 0.8 },
    pride: { category: "positive_tone", label: "Pride", weight: 0.75 },
    optimism: { category: "positive_tone", label: "Optimism", weight: 0.7 },
    relief: { category: "positive_tone", label: "Relief", weight: 0.65 },
    amusement: { category: "positive_tone", label: "Amusement", weight: 0.6 },
    caring: { category: "positive_tone", label: "Caring", weight: 0.7 },

    // Neutral/Complex emotions
    curiosity: { category: "neutral_tone", label: "Curiosity", weight: 0.5 },
    desire: { category: "neutral_tone", label: "Desire", weight: 0.5 },
    realization: { category: "neutral_tone", label: "Realization", weight: 0.5 },
    surprise: { category: "neutral_tone", label: "Surprise", weight: 0.5 },
    neutral: { category: "neutral_tone", label: "Neutral", weight: 0.3 },
  };

  // Add emotion-based categories with weight-adjusted scores (GoEmotions)
  for (const emotion of emotions) {
    const mapping = emotionToCategory[emotion.label.toLowerCase()];
    if (mapping && emotion.score >= 0.1) {
      categories.push({
        category: mapping.category,
        score: emotion.score * mapping.weight,
        label: mapping.label,
      });
    }
  }

  // Add fine-tuned tone categories directly (they already map to our category taxonomy)
  // Fine-tuned model outputs categories like: aggressive, rude, dismissive, gaslighting, etc.
  // These map 1:1 to our heuristic categories
  const toneCategoryMap: Record<string, { category: string; label: string }> = {
    // Negative/Critical
    negative_critical: { category: "negative_critical", label: "Negative/Critical" },

    // Aggression
    aggressive: { category: "aggressive", label: "Aggressive" },
    rude: { category: "rude", label: "Rude" },
    dismissive: { category: "dismissive", label: "Dismissive" },
    passive_aggressive: { category: "passive_aggressive", label: "Passive-Aggressive" },
    blaming: { category: "blaming", label: "Blaming" },
    threatening: { category: "threatening", label: "Threatening" },
    sarcastic: { category: "sarcastic", label: "Sarcastic" },

    // Manipulation tactics
    gaslighting: { category: "gaslighting", label: "Gaslighting" },
    guilt_tripping: { category: "guilt_tripping", label: "Guilt Tripping" },
    stonewalling: { category: "stonewalling", label: "Stonewalling" },
    deflection: { category: "deflection", label: "Deflection" },
    condescending: { category: "condescending", label: "Condescending" },
    backhanded_compliment: { category: "backhanded_compliment", label: "Backhanded Compliment" },
    victim_playing: { category: "victim_playing", label: "Victim Playing" },
    minimizing: { category: "minimizing", label: "Minimizing" },
    love_bombing: { category: "love_bombing", label: "Love Bombing" },
    sealioning: { category: "sealioning", label: "Sealioning" },
    concern_trolling: { category: "concern_trolling", label: "Concern Trolling" },
    negging: { category: "negging", label: "Negging" },
    emotional_blackmail: { category: "emotional_blackmail", label: "Emotional Blackmail" },
    tone_policing: { category: "tone_policing", label: "Tone Policing" },
    projection: { category: "projection", label: "Projection" },
    moving_goalposts: { category: "moving_goalposts", label: "Moving Goalposts" },
    triangulation: { category: "triangulation", label: "Triangulation" },

    // Contextual sarcasm
    mocking_politeness: { category: "mocking_politeness", label: "Mocking Politeness" },
    feigned_ignorance: { category: "feigned_ignorance", label: "Feigned Ignorance" },
    false_alignment: { category: "false_alignment", label: "False Alignment" },
    weaponized_helpfulness: { category: "weaponized_helpfulness", label: "Weaponized Helpfulness" },
    performative_empathy: { category: "performative_empathy", label: "Performative Empathy" },
    condescending_praise: { category: "condescending_praise", label: "Condescending Praise" },
    fake_reasonableness: { category: "fake_reasonableness", label: "Fake Reasonableness" },
    veiled_threat: { category: "veiled_threat", label: "Veiled Threat" },
    dismissive_just: { category: "dismissive_just", label: "Dismissive Minimization" },

    // Typing quirks
    dismissive_abbreviation: { category: "dismissive_abbreviation", label: "Dismissive Abbreviation" },
    uncertain_typing: { category: "uncertain_typing", label: "Uncertain/Hesitant" },
    emphatic_repetition: { category: "emphatic_repetition", label: "Emphatic Repetition" },
    shouting_caps: { category: "shouting_caps", label: "Shouting (All Caps)" },
    excessive_punctuation: { category: "excessive_punctuation", label: "Excessive Punctuation" },
    keyboard_smash: { category: "keyboard_smash", label: "Keyboard Smash" },
    lazy_typing: { category: "lazy_typing", label: "Lazy/Casual Typing" },
    over_apologetic: { category: "over_apologetic", label: "Over-Apologetic" },
    hedging: { category: "hedging", label: "Hedging/Softening" },
    demanding_brevity: { category: "demanding_brevity", label: "Demanding Brevity" },
    performative_thinking: { category: "performative_thinking", label: "Performative Thinking" },

    // Workplace flirtation / inappropriate familiarity
    inappropriate_familiarity: { category: "inappropriate_familiarity", label: "Inappropriate Familiarity" },
    flirtatious_language: { category: "flirtatious_language", label: "Flirtatious Language" },
    praise_stacking: { category: "praise_stacking", label: "Excessive Praise Stacking" },

    // Positive/Constructive
    constructive_critique: { category: "constructive_critique", label: "Constructive Critique" },
    polite: { category: "polite", label: "Polite" },
    collaborative: { category: "collaborative", label: "Collaborative" },
    empathetic: { category: "empathetic", label: "Empathetic" },
    constructive: { category: "constructive", label: "Constructive" },
    validating: { category: "validating", label: "Validating" },

    // Pressure
    urgent: { category: "urgent", label: "Urgent Pressure" },
  };

  for (const tone of toneResults) {
    const mapping = toneCategoryMap[tone.label.toLowerCase()];
    if (mapping && tone.score >= 0.15) {
      categories.push({
        category: mapping.category,
        score: tone.score,
        label: mapping.label,
      });
    }
  }

  // Add sentiment as overall tone indicator (DistilBERT SST-2 labels: NEGATIVE, POSITIVE)
  if (sentiment.label === "NEGATIVE" && sentiment.score > 0.5) {
    categories.push({
      category: "negative_tone",
      score: sentiment.score,
      label: "Negative Tone",
    });
  } else if (sentiment.label === "POSITIVE" && sentiment.score > 0.7) {
    categories.push({
      category: "positive_tone",
      score: sentiment.score,
      label: "Positive Tone",
    });
  }

  // Add sarcasm detection result
  if (sarcasmResult && sarcasmResult.isSarcastic && sarcasmResult.confidence >= 0.5) {
    categories.push({
      category: "sarcastic",
      score: sarcasmResult.confidence,
      label: "Sarcastic/Ironic",
    });
  }

  // Sort by score descending
  return categories.sort((a, b) => b.score - a.score);
}

/**
 * Calculate severity level (1-5) based on categories and sentiment
 * Returns both integer level (for UI) and decimal score (for precise calculation)
 */
function calculateSeverity(
  categories: CategoryScore[],
  sentiment: { label: string; score: number }
): SeverityResult & { severityScore: number } {
  // Base severity from negative sentiment
  let severityScore = 0;

  if (sentiment.label === "NEGATIVE") {
    severityScore = sentiment.score * 0.6;
  }

  // All negative categories that should contribute to severity
  // This includes both heuristic categories AND fine-tuned model categories
  // (they share the same category taxonomy)
  const negativeCategories = [
    // Manipulation tactics
    "gaslighting", "guilt_tripping", "stonewalling", "deflection", "condescending",
    "backhanded_compliment", "victim_playing", "minimizing", "love_bombing",
    "sealioning", "concern_trolling", "negging", "emotional_blackmail",
    "tone_policing", "projection", "moving_goalposts", "triangulation",
    // Contextual sarcasm
    "mocking_politeness", "feigned_ignorance", "false_alignment",
    "weaponized_helpfulness", "performative_empathy", "condescending_praise",
    "fake_reasonableness", "veiled_threat", "dismissive_just",
    // Typing quirks
    "dismissive_abbreviation", "uncertain_typing", "emphatic_repetition",
    "shouting_caps", "excessive_punctuation", "keyboard_smash",
    "lazy_typing", "over_apologetic", "hedging", "demanding_brevity",
    "performative_thinking",
    // Criticism/aggression
    "aggressive", "rude", "dismissive", "passive_aggressive", "blaming",
    "threatening", "sarcastic", "negative_critical",
    // Workplace flirtation / inappropriate familiarity
    "inappropriate_familiarity", "flirtatious_language", "praise_stacking",
    // Constructive critique (can be perceived negatively in some contexts)
    "constructive_critique",
  ];

  // ML-based negative categories (from GoEmotions model)
  // GoEmotions maps to: negative_tone, positive_tone, neutral_tone
  // Use the specific emotion labels for more granular severity
  const mlNegativeToneCategories = ["negative_tone"]; // All negative emotions map here
  const mlPositiveToneCategories = ["positive_tone"];

  for (const cat of categories) {
    if (mlNegativeToneCategories.includes(cat.category)) {
      // Weight by the specific emotion label for more nuanced severity
      const highSeverityEmotions = ["anger", "disgust", "disapproval", "annoyance"];
      const mediumSeverityEmotions = ["grief", "remorse", "sadness", "disappointment"];
      const lowerSeverityEmotions = ["fear", "nervousness", "embarrassment", "confusion"];

      if (highSeverityEmotions.some(e => cat.label.toLowerCase().includes(e))) {
        severityScore += cat.score * 0.5;
      } else if (mediumSeverityEmotions.some(e => cat.label.toLowerCase().includes(e))) {
        severityScore += cat.score * 0.35;
      } else if (lowerSeverityEmotions.some(e => cat.label.toLowerCase().includes(e))) {
        severityScore += cat.score * 0.25;
      } else {
        severityScore += cat.score * 0.3;
      }
    }
    if (mlPositiveToneCategories.includes(cat.category)) {
      // Positive emotions reduce severity
      severityScore -= cat.score * 0.2;
    }
    // Both heuristic and fine-tuned model categories use the same taxonomy
    // so they both contribute to severity with strong weight
    if (negativeCategories.includes(cat.category)) {
      severityScore += cat.score * 0.5; // Strong signal from detected patterns
    }
  }

  // Normalize to 0-1
  severityScore = Math.min(1, severityScore);

  // Map to 1-5 scale (with decimal precision for internal use)
  let level: SeverityResult["level"] = 1;
  if (severityScore >= 0.8) level = 5;
  else if (severityScore >= 0.6) level = 4;
  else if (severityScore >= 0.4) level = 3;
  else if (severityScore >= 0.2) level = 2;

  const labels = {
    1: "Minimal",
    2: "Low",
    3: "Moderate",
    4: "High",
    5: "Severe",
  };

  return { level, label: labels[level], severityScore };
}

/**
 * Determine overall verdict from severity and sentiment
 */
function determineVerdict(
  severityLevel: number,
  sentiment: { label: string; score: number },
  thresholdAdjustment: number = 0
): "OK" | "CAUTION" | "NOT_OK" {
  // Apply threshold adjustment (positive = stricter)
  const adjustedLevel = severityLevel + Math.round(thresholdAdjustment * 4);
  if (adjustedLevel >= 4) return "NOT_OK";
  if (adjustedLevel >= 3) return "CAUTION";
  if (adjustedLevel === 2 && sentiment.label === "NEGATIVE") return "CAUTION";
  return "OK";
}

/**
 * Convert meta-classifier probability to severity level (1-5) using custom thresholds.
 * thresholds[0] = threshold for level 2, thresholds[1] = level 3, etc.
 * Default: [0.15, 0.35, 0.6, 0.8]
 */
function probabilityToSeverityWithThresholds(
  probability: number,
  thresholds: number[] = [0.15, 0.35, 0.6, 0.8]
): { level: 1 | 2 | 3 | 4 | 5; label: string } {
  let level: 1 | 2 | 3 | 4 | 5;

  if (probability >= (thresholds[3] ?? 0.8)) level = 5;
  else if (probability >= (thresholds[2] ?? 0.6)) level = 4;
  else if (probability >= (thresholds[1] ?? 0.35)) level = 3;
  else if (probability >= (thresholds[0] ?? 0.15)) level = 2;
  else level = 1;

  const labels = { 1: "Minimal", 2: "Low", 3: "Moderate", 4: "High", 5: "Severe" };
  return { level, label: labels[level] };
}

/**
 * Calculate overall confidence score
 */
function calculateConfidence(
  sentiment: { label: string; score: number },
  emotions: Array<{ label: string; score: number }>,
  heuristicResult?: { categories: Array<{ category: string; score: number }>; confidence: number },
  toneResults?: Array<{ label: string; score: number }>,
  sarcasmResult?: { isSarcastic: boolean; confidence: number; label: string }
): number {
  // Weighted average of top predictions
  const topEmotionScore = emotions[0]?.score || 0;
  const mlConfidence = (sentiment.score * 0.6 + topEmotionScore * 0.4);

  // Boost confidence if heuristic analysis found specific patterns
  let heuristicBoost = 0;
  if (heuristicResult && heuristicResult.categories.length > 0) {
    const topHeuristicScore = Math.max(...heuristicResult.categories.map(c => c.score));
    heuristicBoost = topHeuristicScore * 0.2;
  }

  // Boost confidence if fine-tuned tone model found specific patterns
  let toneBoost = 0;
  if (toneResults && toneResults.length > 0) {
    const topToneScore = toneResults[0]?.score || 0;
    toneBoost = topToneScore * 0.15; // Fine-tuned model is more precise
  }

  // Boost confidence if sarcasm detection model found sarcasm
  let sarcasmBoost = 0;
  if (sarcasmResult && sarcasmResult.isSarcastic && sarcasmResult.confidence >= 0.5) {
    sarcasmBoost = sarcasmResult.confidence * 0.1; // Sarcasm detection is strong signal
  }

  return Math.min(0.95, mlConfidence + heuristicBoost + toneBoost + sarcasmBoost);
}

/**
 * Generate human-readable feedback and suggestions - DYNAMIC VERSION
 */
function generateFeedback(
  text: string,
  categories: CategoryScore[],
  severity: SeverityResult,
  verdict: "OK" | "CAUTION" | "NOT_OK" | "UNCERTAIN",
  redFlags: string[] = [],
  audienceProfile?: AudienceProfile
): FeedbackResult {
  const topCategory = categories[0];
  const isNegative = verdict !== "OK" && verdict !== "UNCERTAIN";

  // Check for negative heuristic patterns regardless of verdict
  // These are specific linguistic patterns that indicate issues even if ML sentiment is positive
  const heuristicNegativeCats = categories.filter(c => c.score >= 0.15 &&
    ["aggressive", "rude", "dismissive", "passive_aggressive", "blaming",
     "threatening", "sarcastic", "negative_critical",
     "mocking_politeness", "feigned_ignorance", "false_alignment",
     "weaponized_helpfulness", "performative_empathy", "condescending_praise",
     "fake_reasonableness", "veiled_threat", "dismissive_just", "triangulation",
     "gaslighting", "guilt_tripping", "stonewalling", "deflection",
     "condescending", "backhanded_compliment", "victim_playing", "minimizing",
     "love_bombing", "sealioning", "concern_trolling", "negging",
     "emotional_blackmail", "tone_policing", "projection", "moving_goalposts",
     "dismissive_abbreviation", "uncertain_typing", "emphatic_repetition",
     "shouting_caps", "excessive_punctuation", "keyboard_smash",
     "lazy_typing", "over_apologetic", "hedging", "demanding_brevity",
     "performative_thinking",
     "inappropriate_familiarity", "flirtatious_language", "praise_stacking"
    ].includes(c.category));

  const hasHeuristicNegatives = heuristicNegativeCats.length > 0;

  let explanation = "";
  const suggestions: string[] = [];

  // Red flags always indicate serious issues
  if (redFlags.length > 0) {
    explanation = `⚠️ ${redFlags.join("; ")}. This message contains serious safety concerns and should not be sent.`;

    // Specific suggestions based on red flag type
    for (const flag of redFlags) {
      if (flag.includes("Self-harm") || flag.includes("kill yourself") || flag.includes("kys")) {
        suggestions.push("If you or someone you know is struggling, please reach out for help.");
        suggestions.push("Crisis Text Line: Text HOME to 741741 (US/Canada/UK)");
        suggestions.push("988 Suicide & Crisis Lifeline: Call or text 988 (US)");
        suggestions.push("International: https://findahelpline.com/");
      }
      if (flag.includes("Hate speech")) {
        suggestions.push("Hate speech is harmful and unacceptable. Consider how your words impact others.");
      }
      if (flag.includes("threat")) {
        suggestions.push("Threats of violence are never appropriate. Seek help if you're feeling unsafe or angry.");
      }
      if (flag.includes("SSN") || flag.includes("credit card")) {
        suggestions.push("Never share personal identification or financial information in messages.");
      }
    }

    return { explanation, suggestions };
  }

  // Extract context from the message for dynamic feedback
  const context = extractMessageContext(text);

  // If we have heuristic negative patterns, treat as negative for feedback purposes
  // even if overall verdict is OK (ML model might miss sarcasm, passive-aggression, etc.)
  const treatAsNegative = isNegative || hasHeuristicNegatives;

  // Add audience-specific context to explanation
  const audienceContext = audienceProfile
    ? ` (analyzed for: ${audienceProfile.name})`
    : "";

  if (!treatAsNegative) {
    // Check if there are any notable patterns even in "OK" messages
    const notableCategories = categories.filter(c => c.score >= 0.3 &&
      ["positive_tone", "collaborative", "empathetic", "constructive", "validating", "polite"].includes(c.category));

    if (notableCategories.length > 0) {
      const labels = notableCategories.map(c => c.label.toLowerCase()).join(", ");
      explanation = `Your message comes across as ${labels}. No significant tone issues detected.`;
    } else {
      explanation = "Your message comes across as constructive and respectful. No significant tone issues detected.";
    }
    suggestions.push("Great job! Your communication style is clear and considerate.");
  } else {
    // Use dynamic feedback generation
    explanation = generateDynamicExplanation(text, categories, context, severity, verdict) + audienceContext;
    const dynamicSuggestions = generateDynamicSuggestions(text, categories, context, verdict);
    suggestions.push(...dynamicSuggestions);
  }

  // Add audience-specific suggestions
  if (audienceProfile) {
    suggestions.push(...generateAudienceSuggestions(text, categories, audienceProfile));
  }

  // Deduplicate suggestions
  const uniqueSuggestions = [...new Set(suggestions)].slice(0, 5);

  return { explanation, suggestions: uniqueSuggestions };
}

/**
 * Generate audience-specific suggestions based on the target audience's traits
 */
function generateAudienceSuggestions(
  text: string,
  categories: CategoryScore[],
  audience: AudienceProfile
): string[] {
  const suggestions: string[] = [];
  const traits = audience.traits;

  // Formality suggestions
  if (traits.formality === "formal" || traits.formality === "very_formal") {
    if (text.match(/\b(hey|hi|hello|thanks|thx|ok|okay|yeah|yep|nah)\b/i)) {
      suggestions.push(`For ${audience.name}, consider more formal greetings and avoid casual abbreviations.`);
    }
    if (text.match(/\b(gonna|wanna|gotta|kinda|sorta)\b/i)) {
      suggestions.push("Avoid informal contractions like 'gonna', 'wanna' — use 'going to', 'want to' instead.");
    }
  }

  // Directness suggestions
  if (traits.directness === "indirect" || traits.directness === "very_indirect") {
    if (text.match(/\b(you (must|need to|have to|should))\b/i)) {
      suggestions.push(`${audience.name} may prefer softer phrasing: "Could you..." or "Would it be possible to..." instead of "You must..."`);
    }
  } else if (traits.directness === "direct" || traits.directness === "very_direct") {
    if (text.match(/\b(i (think|feel|believe) (maybe|perhaps|possibly))\b/i)) {
      suggestions.push(`${audience.name} appreciates directness — consider stating your point more clearly.`);
    }
  }

  // Humor tolerance
  if (traits.humorTolerance === "none" || traits.humorTolerance === "low") {
    if (text.match(/\b(lol|haha|jk|joking|sarcasm|sarcastic)\b/i) || text.includes("😂") || text.includes("🤣")) {
      suggestions.push(`${audience.name} may not appreciate humor or sarcasm in this context.`);
    }
  }

  // Power dynamic
  if (traits.powerDynamic === "they_senior") {
    if (text.match(/\b(i (disagree|don't agree|think you're wrong))\b/i)) {
      suggestions.push("When disagreeing with a superior, try: 'I see it differently because...' or 'Have you considered...?'");
    }
    if (!text.match(/\b(please|thank you|appreciate|grateful)\b/i)) {
      suggestions.push("Consider adding polite markers like 'please' or 'thank you' when messaging a superior.");
    }
  }

  // Emotional closeness
  if (traits.emotionalCloseness === "stranger" || traits.emotionalCloseness === "acquaintance") {
    if (text.match(/\b(i (love|miss|need) you)\b/i) || text.match(/\b(you're (amazing|perfect|incredible))\b/i)) {
      suggestions.push(`With ${audience.name}, overly intimate language may feel inappropriate.`);
    }
  }

  // Sensitivity-specific suggestions based on detected categories
  const detectedCategories = categories.filter(c => c.score >= 0.15).map(c => c.category);

  if (traits.sensitivity.sarcasm > 0.6 && detectedCategories.some(c => ["sarcastic", "mocking_politeness"].includes(c))) {
    suggestions.push(`${audience.name} is sensitive to sarcasm — consider being more direct.`);
  }

  if (traits.sensitivity.criticism > 0.6 && detectedCategories.includes("negative_critical")) {
    suggestions.push(`${audience.name} may take criticism personally. Frame as suggestions: "What if we tried...?"`);
  }

  if (traits.sensitivity.abbreviations > 0.5 && detectedCategories.includes("dismissive_abbreviation")) {
    suggestions.push(`${audience.name} prefers full words over abbreviations like "k", "idk", "thx".`);
  }

  if (traits.sensitivity.caps > 0.6 && detectedCategories.includes("shouting_caps")) {
    suggestions.push(`ALL CAPS feels aggressive to ${audience.name}. Use italics or "I strongly feel..." for emphasis.`);
  }

  // Workplace flirtation / inappropriate familiarity suggestions
  if (detectedCategories.includes("inappropriate_familiarity")) {
    if (traits.formality === "formal" || traits.formality === "very_formal" || traits.powerDynamic === "they_senior") {
      suggestions.push(`${audience.name} expects professional boundaries — avoid pet names like "honey", "sweetie", "babe".`);
    } else {
      suggestions.push(`Terms of endearment can feel inappropriate with ${audience.name}. Use their name instead.`);
    }
  }

  if (detectedCategories.includes("flirtatious_language")) {
    if (traits.formality === "formal" || traits.formality === "very_formal" || traits.humorTolerance === "none" || traits.humorTolerance === "low") {
      suggestions.push(`${audience.name} may perceive tildes (~), winks, and stacked compliments as unprofessional or flirtatious.`);
    } else {
      suggestions.push(`Playful language like tildes (~) and wink emojis can be misread by ${audience.name}.`);
    }
  }

  if (detectedCategories.includes("praise_stacking")) {
    if (traits.formality === "formal" || traits.formality === "very_formal") {
      suggestions.push(`Multiple excessive compliments can feel insincere or manipulative to ${audience.name}. One specific compliment is better.`);
    } else {
      suggestions.push(`Stacked superlatives ("awesome sweet lovely") can overwhelm ${audience.name}. Be specific: "Great job on X."`);
    }
  }

  return suggestions;
}

/**
 * Analyze conversation context (conversation history + current message)
 * Detects escalation patterns, recurring issues, etc.
 */
async function analyzeContext(
  currentText: string,
  history: string[]
): Promise<AnalysisResult["contextAnalysis"]> {
  // Simple pattern detection for now
  // Could be enhanced with embeddings later

  const recentMessages = history.slice(-5);
  const allText = [...recentMessages, currentText].join(" ");

  // Check for escalation
  const negativeWords = ["angry", "frustrated", "upset", "annoyed", "furious"];
  const negativeCount = negativeWords.filter(w => allText.toLowerCase().includes(w)).length;

  // Check for repetition
  const words = currentText.toLowerCase().split(/\s+/);
  const uniqueWords = new Set(words);
  const repetitionRatio = uniqueWords.size / words.length;

  let flow: NonNullable<AnalysisResult["contextAnalysis"]>["flow"] = "neutral";
  const patterns: string[] = [];
  const recommendations: string[] = [];

  if (negativeCount >= 2) {
    flow = "escalating";
    patterns.push("Increasing negative language detected");
    recommendations.push("Consider pausing the conversation to de-escalate");
  } else if (negativeCount === 1) {
    flow = "negative";
    patterns.push("Negative tone in recent messages");
  }

  if (repetitionRatio < 0.5 && words.length > 10) {
    patterns.push("Repetitive language detected");
    recommendations.push("Try varying your phrasing to communicate more clearly");
  }

  if (flow === "neutral" && patterns.length === 0) {
    flow = "positive";
    patterns.push("Conversation appears constructive");
  }

  return {
    flow,
    patterns,
    recommendations,
    deEscalationDetected: false,
    powerShiftDetected: false,
    topicShifts: [],
  };
}