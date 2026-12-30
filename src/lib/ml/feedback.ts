// src/lib/ml/feedback.ts
// Implicit feedback collection for RLHF-style learning
// Tracks user interactions as training signals

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export type FeedbackType =
  | "EDIT"           // User edited the text after analysis
  | "DISMISS"        // User dismissed a warning/suggestion
  | "COPY_SUGGESTION" // User copied a suggested rephrasing
  | "RE_ANALYZE"     // User re-analyzed after editing
  | "THUMB_UP"       // Explicit positive feedback
  | "THUMB_DOWN"     // Explicit negative feedback
  | "SHARE"          // User shared the analysis
  | "SAVE"           // User saved to history
  | "IGNORE";        // User ignored the analysis (no action)

export interface FeedbackEventInput {
  analysisId: string;
  userId: string;
  type: FeedbackType;
  category?: string;        // Category user disagreed with
  originalText?: string;    // Original text before edit
  editedText?: string;      // Edited text
  suggestionId?: string;    // Which suggestion was copied
  metadata?: Record<string, unknown>;
}

export interface UserPreferenceSignal {
  userId: string;
  // Aggregated preferences from feedback
  prefersDirectness: number;      // -1 to 1 (negative = prefers indirect)
  prefersFormality: number;       // -1 to 1
  prefersBrevity: number;         // -1 to 1
  sensitivityToSarcasm: number;   // 0 to 1
  sensitivityToCriticism: number; // 0 to 1
  // Per-category disagreement rates
  categoryDisagreements: Record<string, { dismissals: number; total: number }>;
  updatedAt: Date;
}

/**
 * Record a feedback event to the database
 */
export async function recordFeedback(input: FeedbackEventInput): Promise<void> {
  try {
    await prisma.feedbackEvent.create({
      data: {
        userId: input.userId,
        analysisId: input.analysisId,
        type: input.type,
        category: input.category,
        originalText: input.originalText,
        editedText: input.editedText,
        suggestionId: input.suggestionId,
        metadata: input.metadata as unknown as Prisma.InputJsonValue,
      },
    });

    console.log(`[Feedback] Recorded ${input.type} for analysis ${input.analysisId}`);
  } catch (error) {
    console.error("[Feedback] Failed to record feedback:", error);
  }
}

/**
 * Get feedback events for a user (for admin dashboard)
 */
export async function getUserFeedbackEvents(userId: string, limit: number = 100): Promise<unknown[]> {
  return prisma.feedbackEvent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      analysis: {
        select: {
          id: true,
          inputText: true,
          verdict: true,
          severity: true,
          categories: true,
          createdAt: true,
        },
      },
    },
  });
}

/**
 * Get aggregate feedback stats for admin dashboard
 */
export async function getFeedbackStats(): Promise<{
  totalEvents: number;
  byType: Record<string, number>;
  byCategory: Record<string, { dismissals: number; total: number }>;
  topDismissedCategories: Array<{ category: string; rate: number; count: number }>;
}> {
  const events = await prisma.feedbackEvent.findMany({
    select: { type: true, category: true, createdAt: true },
  });

  const byType: Record<string, number> = {};
  const byCategory: Record<string, { dismissals: number; total: number }> = {};

  for (const event of events) {
    byType[event.type] = (byType[event.type] || 0) + 1;

    if (event.category) {
      if (!byCategory[event.category]) {
        byCategory[event.category] = { dismissals: 0, total: 0 };
      }
      byCategory[event.category].total++;
      if (event.type === "DISMISS") {
        byCategory[event.category].dismissals++;
      }
    }
  }

  const topDismissedCategories = Object.entries(byCategory)
    .filter(([, stats]) => stats.total > 5)
    .map(([category, stats]) => ({
      category,
      rate: stats.dismissals / stats.total,
      count: stats.dismissals,
    }))
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 10);

  return {
    totalEvents: events.length,
    byType,
    byCategory,
    topDismissedCategories,
  };
}

/**
 * Compute user preference signals from feedback history
 */
export async function computeUserPreferences(userId: string): Promise<UserPreferenceSignal> {
  // Get recent feedback events for this user
  const events = await prisma.feedbackEvent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      type: true,
      category: true,
      originalText: true,
      editedText: true,
      createdAt: true,
    },
  });

  // Analyze patterns from feedback
  let prefersDirectness = 0;
  let prefersFormality = 0;
  let prefersBrevity = 0;
  let sensitivityToSarcasm = 0;
  let sensitivityToCriticism = 0;
  const categoryDisagreements: Record<string, { dismissals: number; total: number }> = {};

  for (const event of events) {
    if (event.category) {
      if (!categoryDisagreements[event.category]) {
        categoryDisagreements[event.category] = { dismissals: 0, total: 0 };
      }
      categoryDisagreements[event.category].total++;
      if (event.type === "DISMISS") {
        categoryDisagreements[event.category].dismissals++;
      }
    }

    // Infer preferences from EDIT events
    if (event.type === "EDIT" && event.originalText && event.editedText) {
      const orig = event.originalText.toLowerCase();
      const edited = event.editedText.toLowerCase();

      // Check if user made text more direct/less hedging
      const origHedging = (orig.match(/\b(i think|maybe|perhaps|just wondering|not sure)\b/g) || []).length;
      const editedHedging = (edited.match(/\b(i think|maybe|perhaps|just wondering|not sure)\b/g) || []).length;
      if (origHedging > editedHedging) prefersDirectness += 0.1;

      // Check if user made text more formal
      const origInformal = (orig.match(/\b(u|r|ur|y|ya|thx|pls|k)\b/g) || []).length;
      const editedInformal = (edited.match(/\b(u|r|ur|y|ya|thx|pls|k)\b/g) || []).length;
      if (origInformal > editedInformal) prefersFormality += 0.1;

      // Check if user made text more brief
      if (event.editedText.length < event.originalText.length * 0.8) prefersBrevity += 0.1;

      // Check sensitivity to sarcasm/criticism
      if (orig.includes("sarcasm") || orig.includes("irony")) sensitivityToSarcasm += 0.1;
      if (orig.includes("critical") || orig.includes("criticism")) sensitivityToCriticism += 0.1;
    }

    // THUMB_DOWN on positive categories suggests sensitivity
    if (event.type === "THUMB_DOWN" && event.category?.includes("positive")) {
      sensitivityToCriticism += 0.05;
    }
  }

  // Normalize
  prefersDirectness = Math.max(-1, Math.min(1, prefersDirectness));
  prefersFormality = Math.max(-1, Math.min(1, prefersFormality));
  prefersBrevity = Math.max(-1, Math.min(1, prefersBrevity));
  sensitivityToSarcasm = Math.max(0, Math.min(1, sensitivityToSarcasm));
  sensitivityToCriticism = Math.max(0, Math.min(1, sensitivityToCriticism));

  return {
    userId,
    prefersDirectness,
    prefersFormality,
    prefersBrevity,
    sensitivityToSarcasm,
    sensitivityToCriticism,
    categoryDisagreements,
    updatedAt: new Date(),
  };
}

/**
 * Get preference-adjusted audience profile for a user
 * Uses their implicit feedback to customize analysis
 */
export async function getPersonalizedAudienceModifiers(userId: string): Promise<{
  categoryMultipliers: Record<string, number>;
  severityAdjustment: number;
  verdictThresholdAdjustment: number;
}> {
  const prefs = await computeUserPreferences(userId);

  const categoryMultipliers: Record<string, number> = {};

  // Adjust based on user's disagreement patterns
  for (const [category, stats] of Object.entries(prefs.categoryDisagreements)) {
    if (stats.total > 3) {
      const disagreementRate = stats.dismissals / stats.total;
      if (disagreementRate > 0.5) {
        // User frequently dismisses this category - reduce weight
        categoryMultipliers[category] = 0.5;
      } else if (disagreementRate < 0.2) {
        // User rarely dismisses - increase weight
        categoryMultipliers[category] = 1.2;
      }
    }
  }

  // Adjust severity based on preferences
  let severityAdjustment = 0;
  if (prefs.sensitivityToCriticism > 0.6) severityAdjustment += 0.1;
  if (prefs.sensitivityToSarcasm > 0.6) severityAdjustment += 0.1;
  if (prefs.prefersDirectness < -0.5) severityAdjustment -= 0.05; // Indirect users get lower severity

  // Adjust verdict threshold
  let verdictThresholdAdjustment = 0;
  if (prefs.prefersBrevity > 0.5) verdictThresholdAdjustment -= 0.1; // Brief users tolerate more

  return { categoryMultipliers, severityAdjustment, verdictThresholdAdjustment };
}

/**
 * Generate training data from feedback for meta-classifier retraining
 * Returns labeled examples: { features, severity }
 */
export interface TrainingFeatures {
  sentimentScore: number;
  emotionScores: Record<string, number>;
  toneCategories: Record<string, number>;
  heuristicCategories: Record<string, number>;
  redFlags: number;
  textLength: number;
  wordCount: number;
  capsRatio: number;
  punctuationRatio: number;
}

export async function generateTrainingDataFromFeedback(
  limit: number = 1000
): Promise<Array<{ features: TrainingFeatures; severity: number }>> {
  // Get analyses with feedback events
  const events = await prisma.feedbackEvent.findMany({
    where: {
      analysisId: { not: null },
      type: { in: ["EDIT", "THUMB_UP", "THUMB_DOWN", "DISMISS"] },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      analysis: {
        select: {
          id: true,
          verdict: true,
          severity: true,
          categories: true,
          inputText: true,
        },
      },
    },
  });

  // Convert to training format
  // Severity from verdict + feedback: EDIT=truth, THUMB_DOWN on NOT_OK=should be higher, etc.
  const trainingData = events
    .filter(e => e.analysis)
    .map(event => {
      const analysis = event.analysis!;
      const verdictSeverity =
        analysis.verdict === "OK" ? 2 :
        analysis.verdict === "CAUTION" ? 3 : 5;

      // Adjust based on feedback
      let adjustedSeverity = verdictSeverity;
      if (event.type === "EDIT" && event.originalText && event.editedText) {
        // User edited - the edited version is likely "more correct"
        // Use a higher severity if original was NOT_OK and they edited to fix
        adjustedSeverity = Math.min(5, verdictSeverity + 1);
      } else if (event.type === "THUMB_DOWN" && verdictSeverity >= 3) {
        adjustedSeverity = Math.min(5, verdictSeverity + 1);
      } else if (event.type === "THUMB_UP" && verdictSeverity <= 3) {
        adjustedSeverity = Math.max(1, verdictSeverity - 1);
      }

      return {
        features: {
          sentimentScore: 0, // Would extract from analysis
          emotionScores: {},
          toneCategories: {},
          heuristicCategories: {},
          redFlags: 0,
          textLength: analysis.inputText?.length || 0,
          wordCount: analysis.inputText?.split(/\s+/).length || 0,
          capsRatio: 0,
          punctuationRatio: 0,
        },
        severity: adjustedSeverity,
      };
    });

  return trainingData;
}

/**
 * API endpoint helper for recording feedback from client
 */
export async function handleFeedbackRequest(
  userId: string,
  analysisId: string,
  type: FeedbackType,
  metadata?: FeedbackEventInput["metadata"],
  category?: string,
  originalText?: string,
  editedText?: string,
  suggestionId?: string
): Promise<{ success: boolean }> {
  await recordFeedback({
    analysisId,
    userId,
    type,
    category,
    originalText,
    editedText,
    suggestionId,
    metadata,
  });

  return { success: true };
}

/**
 * Feedback types for client-side tracking
 */
export const FEEDBACK_TYPES = {
  EDIT: "EDIT" as FeedbackType,
  DISMISS: "DISMISS" as FeedbackType,
  COPY_SUGGESTION: "COPY_SUGGESTION" as FeedbackType,
  RE_ANALYZE: "RE_ANALYZE" as FeedbackType,
  THUMB_UP: "THUMB_UP" as FeedbackType,
  THUMB_DOWN: "THUMB_DOWN" as FeedbackType,
  SHARE: "SHARE" as FeedbackType,
  SAVE: "SAVE" as FeedbackType,
  IGNORE: "IGNORE" as FeedbackType,
} as const;