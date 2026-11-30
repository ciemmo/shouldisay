// src/lib/ml/feedback.ts
// Implicit feedback collection for RLHF-style learning
// Tracks user interactions as training signals

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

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

export interface FeedbackEvent {
  analysisId: string;
  userId: string;
  type: FeedbackType;
  metadata?: {
    originalText?: string;
    editedText?: string;
    dismissedCategory?: string;
    copiedSuggestion?: string;
    verdictBefore?: string;
    verdictAfter?: string;
  };
  timestamp: Date;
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
 * Record a feedback event
 */
export async function recordFeedback(event: FeedbackEvent): Promise<void> {
  try {
    // Store in database (could use a separate Feedback table)
    // For now, we'll store in Analysis metadata or a JSON field
    await prisma.analysis.update({
      where: { id: event.analysisId },
      data: {
        // Append to feedback array in metadata
        // This requires a JSON field or separate table
      },
    });

    // Also update user preference signals
    await updateUserPreferences(event);

    console.log(`[Feedback] Recorded ${event.type} for analysis ${event.analysisId}`);
  } catch (error) {
    console.error("[Feedback] Failed to record feedback:", error);
  }
}

/**
 * Update user preference signals based on feedback
 */
async function updateUserPreferences(event: FeedbackEvent): Promise<void> {
  if (!event.metadata) return;

  const { userId } = event;

  // Get or create user preference signals
  // (In production, this would be a separate table)
  // For now, we'll compute on-the-fly from recent feedback
}

/**
 * Compute user preference signals from feedback history
 */
export async function computeUserPreferences(userId: string): Promise<UserPreferenceSignal> {
  // Get recent feedback events for this user
  const analyses = await prisma.analysis.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      verdict: true,
      categories: true,
      feedback: true,
      createdAt: true,
    },
  });

  // Analyze patterns
  const prefersDirectness = 0;
  const prefersFormality = 0;
  const prefersBrevity = 0;
  const sensitivityToSarcasm = 0;
  const sensitivityToCriticism = 0;
  const categoryDisagreements: Record<string, { dismissals: number; total: number }> = {};

  // This is a simplified version - in production you'd have explicit feedback events
  // For now, infer from analysis patterns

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
  // Get analyses with user feedback signals
  // In production, you'd join with explicit feedback events
  const analyses = await prisma.analysis.findMany({
    where: {
      // Only analyses where user took some action
      // For now, use all analyses as pseudo-labeled data
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      verdict: true,
      severity: true,
      categories: true,
      inputText: true,
      userId: true,
    },
  });

  // Convert to training format
  // Severity from verdict: OK=1-2, CAUTION=3, NOT_OK=4-5
  const trainingData = analyses.map(analysis => {
    const verdictSeverity =
      analysis.verdict === "OK" ? 2 :
      analysis.verdict === "CAUTION" ? 3 : 5;

    return {
      // Features would be extracted from the analysis
      features: {
        sentimentScore: 0,
        emotionScores: {},
        toneCategories: {},
        heuristicCategories: {},
        redFlags: 0,
        textLength: analysis.inputText?.length || 0,
        wordCount: analysis.inputText?.split(/\s+/).length || 0,
        capsRatio: 0,
        punctuationRatio: 0,
      },
      severity: verdictSeverity,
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
  metadata?: FeedbackEvent["metadata"]
): Promise<{ success: boolean }> {
  await recordFeedback({
    analysisId,
    userId,
    type,
    metadata,
    timestamp: new Date(),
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