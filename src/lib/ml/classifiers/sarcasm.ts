// src/lib/ml/classifiers/sarcasm.ts
// Sarcasm/irony detection classifier

import { getPipeline } from "../models/registry";
import type { TextClassificationOutput } from "@xenova/transformers";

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

    return { isSarcastic, confidence, label };
  } catch (error) {
    // Model not available - return default
    console.warn("[ML] Sarcasm model not available, skipping:", error);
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