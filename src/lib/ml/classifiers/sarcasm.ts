// src/lib/ml/classifiers/sarcasm.ts
// Sarcasm/irony detection classifier

import { getPipeline } from "../models/registry";
import type { TextClassificationOutput } from "@xenova/transformers";
import { getCircuitBreaker } from "../health";

const MOCK_MODE = process.env.ML_MOCK_MODE === "true";

export interface SarcasmResult {
  isSarcastic: boolean;
  confidence: number;
  label: "SARCASM" | "NOT_SARCASM";
}

/**
 * Run sarcasm detection using dedicated model
 * Returns whether text is sarcastic and confidence score
 */
export async function runSarcasmAnalysis(text: string): Promise<SarcasmResult> {
  const breaker = getCircuitBreaker("sarcasm");

  // Mock mode for testing
  if (MOCK_MODE) {
    const lowerText = text.toLowerCase();
    const sarcasmPatterns = [
      /\b(whatever|oh great|yeah right|sure|nice job|real smooth|good one)\b/,
      /\b(oh wow|amazing|brilliant|genius)\b.*\b(not|never|wrong)\b/,
      /\b(slow clap|eye roll|bless your heart)\b/,
    ];

    const hasActionSarcasm = /\*.*\*/.test(text) && /\b(whatever|great|nice|good)\b/.test(lowerText);
    const isSarcastic = sarcasmPatterns.some(p => p.test(lowerText) || p.test(text)) || hasActionSarcasm;
    return {
      isSarcastic,
      confidence: isSarcastic ? 0.8 : 0.1,
      label: isSarcastic ? "SARCASM" : "NOT_SARCASM"
    };
  }

  try {
    const pipe = await getPipeline("sarcasm");
    if (!pipe) {
      console.warn("[ML] Sarcasm model not available, skipping");
      return { isSarcastic: false, confidence: 0, label: "NOT_SARCASM" };
    }
    const result = await pipe(text) as TextClassificationOutput | TextClassificationOutput[];
    const normalized = normalizeClassificationOutput(result);

    // Find the SARCASM label (model outputs NOT_SARCASM and SARCASM)
    const sarcasmPrediction = normalized.find(p => p.label === "SARCASM");
    const notSarcasmPrediction = normalized.find(p => p.label === "NOT_SARCASM");

    const sarcasmScore = sarcasmPrediction?.score || 0;
    const notSarcasmScore = notSarcasmPrediction?.score || 0;

    const isSarcastic = sarcasmScore > notSarcasmScore;
    const confidence = isSarcastic ? sarcasmScore : notSarcasmScore;
    const label = isSarcastic ? "SARCASM" : "NOT_SARCASM";

    breaker.recordSuccess();
    return { isSarcastic, confidence, label };
  } catch (error) {
    // Model not available - return default
    console.warn("[ML] Sarcasm model not available, skipping:", error);
    breaker.recordFailure(error instanceof Error ? error.message : String(error));
    return { isSarcastic: false, confidence: 0, label: "NOT_SARCASM" };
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