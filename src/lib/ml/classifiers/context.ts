// src/lib/ml/classifiers/context.ts
// Context analyzer - uses sentence embeddings to analyze conversation flow

import { getPipeline } from "../models/registry";
import type { FeatureExtractionPipeline, Tensor } from "@xenova/transformers";
import { getCircuitBreaker } from "../health";

export interface ContextAnalysisResult {
  flow: "positive" | "neutral" | "negative" | "escalating";
  patterns: string[];
  recommendations: string[];
  metrics: {
    avgSimilarity: number;
    similarityTrend: number[]; // cosine similarity between consecutive messages
    sentimentTrend: number[]; // negative sentiment scores over time
    topicDriftScore: number; // 0-1, higher = more drift
    repetitionScore: number; // 0-1, higher = more repetition
  };
  // Conversation-level insights
  deEscalationDetected: boolean;
  powerShiftDetected: boolean;
  topicShifts: Array<{ from: number; to: number; description: string }>;
}

/**
 * Compute cosine similarity between two vectors
 */
function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Get mean pooled embedding from token embeddings
 * For all-MiniLM-L6-v2, we use mean pooling over the last hidden state
 */
function meanPool(embeddings: Float32Array, attentionMask?: Float32Array): Float32Array {
  const hiddenSize = 384; // all-MiniLM-L6-v2 hidden size
  const seqLen = embeddings.length / hiddenSize;

  const pooled = new Float32Array(hiddenSize);

  if (attentionMask) {
    let validTokens = 0;
    for (let i = 0; i < seqLen; i++) {
      if (attentionMask[i] > 0) {
        for (let j = 0; j < hiddenSize; j++) {
          pooled[j] += embeddings[i * hiddenSize + j];
        }
        validTokens++;
      }
    }
    if (validTokens > 0) {
      for (let j = 0; j < hiddenSize; j++) {
        pooled[j] /= validTokens;
      }
    }
  } else {
    for (let i = 0; i < seqLen; i++) {
      for (let j = 0; j < hiddenSize; j++) {
        pooled[j] += embeddings[i * hiddenSize + j];
      }
    }
    for (let j = 0; j < hiddenSize; j++) {
      pooled[j] /= seqLen;
    }
  }

  return pooled;
}

/**
 * Extract normalized sentence embedding from FeatureExtractionPipeline result
 */
function extractSentenceEmbedding(result: Tensor): Float32Array {
  const data = result.data as Float32Array;
  const dims = result.dims;

  if (dims.length === 2 && dims[0] === 1) {
    return data.slice(0, dims[1]);
  }

  if (dims.length === 3 && dims[0] === 1) {
    const hiddenSize = dims[2];
    const seqLen = dims[1];

    const pooled = new Float32Array(hiddenSize);
    for (let i = 0; i < seqLen; i++) {
      for (let j = 0; j < hiddenSize; j++) {
        pooled[j] += data[i * hiddenSize + j];
      }
    }
    for (let j = 0; j < hiddenSize; j++) {
      pooled[j] /= seqLen;
    }

    let norm = 0;
    for (const v of pooled) norm += v * v;
    norm = Math.sqrt(norm);
    if (norm > 0) {
      for (let j = 0; j < pooled.length; j++) pooled[j] /= norm;
    }

    return pooled;
  }

  return new Float32Array(384);
}

/**
 * Analyze sentiment trend using keyword-based approach
 */
function analyzeSentimentTrend(messages: string[]): number[] {
  const negativeKeywords = [
    "angry", "frustrated", "upset", "annoyed", "furious", "hate", "terrible",
    "awful", "horrible", "worst", "stupid", "idiot", "ridiculous", "pathetic",
    "disappointed", "fed up", "sick of", "done with", "enough", "unacceptable",
    "disrespectful", "rude", "mean", "cruel", "toxic", "abusive"
  ];

  const positiveKeywords = [
    "happy", "great", "wonderful", "excellent", "amazing", "love", "appreciate",
    "thank", "grateful", "pleased", "satisfied", "good", "nice", "kind",
    "helpful", "supportive", "understanding", "patient", "respectful"
  ];

  return messages.map(msg => {
    const lower = msg.toLowerCase();
    let negativeScore = 0;
    let positiveScore = 0;

    for (const word of negativeKeywords) {
      if (lower.includes(word)) negativeScore += 1;
    }
    for (const word of positiveKeywords) {
      if (lower.includes(word)) positiveScore += 1;
    }

    const total = negativeScore + positiveScore;
    if (total === 0) return 0.5;
    return negativeScore / total;
  });
}

/**
 * Detect repetition in messages
 */
function calculateRepetitionScore(messages: string[]): number {
  if (messages.length < 2) return 0;

  const allWords = messages.flatMap(m => m.toLowerCase().split(/\s+/).filter(w => w.length > 2));
  const wordCounts = new Map<string, number>();

  for (const word of allWords) {
    wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
  }

  const repeatedWords = Array.from(wordCounts.values()).filter(c => c > 1).length;
  const uniqueWords = wordCounts.size;

  return uniqueWords > 0 ? repeatedWords / uniqueWords : 0;
}

/**
 * Calculate topic drift between first and last messages, plus overall coherence
 */
function calculateTopicDrift(embeddings: Float32Array[]): number {
  if (embeddings.length < 2) return 0;

  const firstLastSim = cosineSimilarity(embeddings[0], embeddings[embeddings.length - 1]);

  let adjSum = 0;
  for (let i = 1; i < embeddings.length; i++) {
    adjSum += cosineSimilarity(embeddings[i - 1], embeddings[i]);
  }
  const avgAdjSim = adjSum / (embeddings.length - 1);

  const drift = 1 - (firstLastSim * 0.5 + avgAdjSim * 0.5);
  return Math.max(0, Math.min(1, drift));
}

/**
 * Detect topic shifts between consecutive messages where similarity drops below threshold
 */
function detectTopicShifts(
  messages: string[],
  embeddings: Float32Array[],
  threshold: number = 0.35
): Array<{ from: number; to: number; description: string }> {
  const shifts: Array<{ from: number; to: number; description: string }> = [];

  for (let i = 1; i < embeddings.length; i++) {
    const sim = cosineSimilarity(embeddings[i - 1], embeddings[i]);
    if (sim < threshold) {
      shifts.push({
        from: i - 1,
        to: i,
        description: `Topic shift between message ${i} and ${i + 1}`,
      });
    }
  }

  return shifts;
}

/**
 * Detect de-escalation (negative sentiment decreasing over recent messages)
 */
function detectDeEscalation(sentimentTrend: number[]): boolean {
  if (sentimentTrend.length < 3) return false;

  const recent = sentimentTrend.slice(-3);
  const decreasing = recent.every((v, i) => i === 0 || v <= recent[i - 1]);
  const stillSomewhatNegative = recent[recent.length - 1] > 0.4;

  return decreasing && stillSomewhatNegative;
}

/**
 * Detect power shift (who's driving the conversation - based on message length and directness)
 */
function detectPowerShift(messages: string[]): boolean {
  if (messages.length < 4) return false;

  // Compare message lengths in first half vs second half
  const mid = Math.floor(messages.length / 2);
  const firstHalf = messages.slice(0, mid);
  const secondHalf = messages.slice(mid);

  const avgFirstLen = firstHalf.reduce((sum, m) => sum + m.length, 0) / firstHalf.length;
  const avgSecondLen = secondHalf.reduce((sum, m) => sum + m.length, 0) / secondHalf.length;

  // Significant change in message length = power shift
  return Math.abs(avgSecondLen - avgFirstLen) / Math.max(avgFirstLen, 1) > 0.5;
}

/**
 * Apply sliding window - keep most recent messages but prioritize relevant ones
 * Returns messages within maxCount, dropping older ones if exceeding limit
 */
function applySlidingWindow(messages: string[], maxCount: number = 10): string[] {
  if (messages.length <= maxCount) return messages;
  return messages.slice(-maxCount);
}

/**
 * Main context analysis function
 */
export async function analyzeContext(messages: string[]): Promise<ContextAnalysisResult> {
  const breaker = getCircuitBreaker("embedding");

  // Apply sliding window for long conversations
  const windowedMessages = applySlidingWindow(messages, 10);

  if (windowedMessages.length < 2) {
    return {
      flow: "neutral",
      patterns: ["Insufficient messages for context analysis"],
      recommendations: ["Need at least 2 messages to analyze conversation flow"],
      metrics: {
        avgSimilarity: 0,
        similarityTrend: [],
        sentimentTrend: [],
        topicDriftScore: 0,
        repetitionScore: 0,
      },
      deEscalationDetected: false,
      powerShiftDetected: false,
      topicShifts: [],
    };
  }

  const embeddingPipe = await getPipeline("embedding") as FeatureExtractionPipeline;
  if (!embeddingPipe) {
    breaker.recordFailure("Embedding model not available");
    throw new Error("Embedding model not available");
  }

  const embeddings: Float32Array[] = [];

  for (const message of windowedMessages) {
    const result = await embeddingPipe(message, { pooling: "mean", normalize: true });
    const embedding = extractSentenceEmbedding(result);
    embeddings.push(embedding);
  }

  breaker.recordSuccess();

  const similarityTrend: number[] = [];
  for (let i = 1; i < embeddings.length; i++) {
    const sim = cosineSimilarity(embeddings[i - 1], embeddings[i]);
    similarityTrend.push(sim);
  }

  const avgSimilarity = similarityTrend.length > 0
    ? similarityTrend.reduce((a, b) => a + b, 0) / similarityTrend.length
    : 0;

  const sentimentTrend = analyzeSentimentTrend(windowedMessages);
  const topicDriftScore = calculateTopicDrift(embeddings);
  const repetitionScore = calculateRepetitionScore(windowedMessages);

  // Detect de-escalation
  const deEscalationDetected = detectDeEscalation(sentimentTrend);

  // Detect power shift
  const powerShiftDetected = detectPowerShift(windowedMessages);

  // Detect topic shifts
  const topicShifts = detectTopicShifts(windowedMessages, embeddings);

  const patterns: string[] = [];
  const recommendations: string[] = [];

  // Check for escalation (increasing negative sentiment)
  let isEscalating = false;
  if (sentimentTrend.length >= 3) {
    const recent = sentimentTrend.slice(-3);
    const increasing = recent.every((v, i) => i === 0 || v >= recent[i - 1]);
    const highNegative = recent.some(v => v > 0.6);

    if (increasing && highNegative) {
      isEscalating = true;
      patterns.push("Escalating negative sentiment detected");
      recommendations.push("Consider pausing the conversation to de-escalate");
      recommendations.push("Try acknowledging the other person's feelings before responding");
    }
  }

  // Check for de-escalation
  if (deEscalationDetected) {
    patterns.push("De-escalation detected - tension is decreasing");
    recommendations.push("Good progress - maintain the constructive tone to keep de-escalating");
  }

  // Check for power shift
  if (powerShiftDetected) {
    patterns.push("Power dynamic shift detected in conversation");
    recommendations.push("Be aware of changing dynamics - adjust your tone accordingly");
  }

  // Check for topic shifts
  if (topicShifts.length > 0) {
    patterns.push(`${topicShifts.length} topic shift(s) detected`);
    recommendations.push("Consider acknowledging topic changes explicitly to avoid confusion");
  }

  // Check for consistently negative sentiment
  const avgNegativeSentiment = sentimentTrend.reduce((a, b) => a + b, 0) / sentimentTrend.length;
  const isNegative = avgNegativeSentiment > 0.55;

  // Check for topic drift
  if (topicDriftScore > 0.4) {
    patterns.push("Topic drift detected - conversation has shifted significantly");
    recommendations.push("Consider summarizing key points to realign the conversation");
  }

  // Check for repetition
  if (repetitionScore > 0.3) {
    patterns.push("Repetitive language patterns detected");
    recommendations.push("Try varying your phrasing to communicate more clearly");
  }

  // Check for low similarity (disconnected messages)
  if (avgSimilarity < 0.3 && windowedMessages.length > 2) {
    patterns.push("Low semantic coherence between messages");
    recommendations.push("Messages appear disconnected - consider clarifying the topic");
  }

  // Check for high similarity but negative (circular argument)
  if (avgSimilarity > 0.7 && isNegative) {
    patterns.push("Circular negative exchange detected");
    recommendations.push("Conversation may be stuck in a loop - consider a break or mediator");
  }

  // Determine flow type
  let flow: ContextAnalysisResult["flow"] = "neutral";

  if (isEscalating) {
    flow = "escalating";
  } else if (deEscalationDetected) {
    flow = "positive"; // De-escalation is a positive sign
  } else if (isNegative) {
    flow = "negative";
  } else if (avgSimilarity > 0.5 && avgNegativeSentiment < 0.4) {
    flow = "positive";
  }

  if (patterns.length === 0) {
    patterns.push("Conversation appears constructive and on-topic");
  }

  if (flow === "positive") {
    recommendations.push("Conversation is flowing well - maintain this tone");
  } else if (flow === "neutral" && recommendations.length === 0) {
    recommendations.push("Consider adding more warmth or clarity to your messages");
  }

  return {
    flow,
    patterns,
    recommendations,
    metrics: {
      avgSimilarity: Math.round(avgSimilarity * 100) / 100,
      similarityTrend: similarityTrend.map(s => Math.round(s * 100) / 100),
      sentimentTrend: sentimentTrend.map(s => Math.round(s * 100) / 100),
      topicDriftScore: Math.round(topicDriftScore * 100) / 100,
      repetitionScore: Math.round(repetitionScore * 100) / 100,
    },
    deEscalationDetected,
    powerShiftDetected,
    topicShifts,
  };
}
