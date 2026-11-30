// src/lib/ml/calibration.ts
// Temperature scaling calibration for model confidence scores
// Ensures that when model outputs 80% confidence, it's actually correct ~80% of the time

export interface CalibrationParams {
  temperature: number;
  // Per-model calibration parameters
  models: {
    sentiment: number;
    emotion: number;
    tone: number;
    sarcasm: number;
    crossEncoder: number;
  };
}

// Default calibration parameters (will be learned from validation data)
// Temperature > 1 softens predictions, < 1 sharpens them
export const DEFAULT_CALIBRATION: CalibrationParams = {
  temperature: 1.0,
  models: {
    sentiment: 1.2,      // DistilBERT SST-2 tends to be overconfident
    emotion: 1.5,        // GoEmotions RoBERTa often overconfident
    tone: 1.3,           // Fine-tuned DistilBERT
    sarcasm: 1.1,        // Sarcasm detector
    crossEncoder: 1.0,   // Cross-encoder (usually well-calibrated)
  },
};

/**
 * Apply temperature scaling to logits/probabilities
 *
 * For multi-label (sigmoid): p_calibrated = sigmoid(logit / T)
 * For single-label (softmax): p_calibrated = softmax(logits / T)
 *
 * Since we only have probabilities (not raw logits), we approximate:
 * logit = log(p / (1-p)) for sigmoid
 * Then: p_calibrated = sigmoid(logit / T)
 */
export function applyTemperatureScaling(
  probability: number,
  temperature: number
): number {
  if (probability <= 0) return 0;
  if (probability >= 1) return 1;
  if (temperature === 1) return probability;

  // Convert probability to logit (inverse sigmoid)
  const logit = Math.log(probability / (1 - probability));

  // Apply temperature scaling
  const scaledLogit = logit / temperature;

  // Convert back to probability
  return 1 / (1 + Math.exp(-scaledLogit));
}

/**
 * Calibrate a single model's output scores
 */
export function calibrateScores<T extends { score: number }>(
  results: T[],
  modelKey: keyof CalibrationParams["models"],
  calibration: CalibrationParams = DEFAULT_CALIBRATION
): T[] {
  const temperature = calibration.models[modelKey] || calibration.temperature;

  return results.map(result => ({
    ...result,
    score: applyTemperatureScaling(result.score, temperature),
  }));
}

/**
 * Calibrate all model outputs in the pipeline
 */
export function calibrateAllModelOutputs(
  sentiment: { label: string; score: number },
  emotions: Array<{ label: string; score: number }>,
  toneResults: Array<{ label: string; score: number }>,
  sarcasmResult: { isSarcastic: boolean; confidence: number; label: string },
  crossEncoderResults: Array<{ category: string; label: string; score: number }>,
  calibration: CalibrationParams = DEFAULT_CALIBRATION
): {
  sentiment: { label: string; score: number };
  emotions: Array<{ label: string; score: number }>;
  toneResults: Array<{ label: string; score: number }>;
  sarcasmResult: { isSarcastic: boolean; confidence: number; label: string };
  crossEncoderResults: Array<{ category: string; label: string; score: number }>;
} {
  return {
    sentiment: {
      ...sentiment,
      score: applyTemperatureScaling(sentiment.score, calibration.models.sentiment),
    },
    emotions: calibrateScores(emotions, "emotion", calibration),
    toneResults: calibrateScores(toneResults, "tone", calibration),
    sarcasmResult: {
      ...sarcasmResult,
      confidence: applyTemperatureScaling(sarcasmResult.confidence, calibration.models.sarcasm),
    },
    crossEncoderResults: calibrateScores(crossEncoderResults, "crossEncoder", calibration),
  };
}

/**
 * Temperature scaling with Platt scaling (for binary classification)
 * Platt scaling: p_calibrated = 1 / (1 + exp(A * logit + B))
 * Where A = 1/T, B = 0 (if only temperature)
 */
export function applyPlattScaling(
  probability: number,
  A: number,
  B: number = 0
): number {
  if (probability <= 0) return 0;
  if (probability >= 1) return 1;

  const logit = Math.log(probability / (1 - probability));
  const scaledLogit = A * logit + B;
  return 1 / (1 + Math.exp(-scaledLogit));
}

/**
 * Learn temperature from validation data
 * Uses gradient descent to minimize negative log-likelihood
 *
 * @param predictions - Array of {probability: number, isCorrect: boolean}
 * @returns Optimal temperature
 */
export function learnTemperature(
  predictions: Array<{ probability: number; isCorrect: boolean }>
): number {
  let temperature = 1.0;
  const learningRate = 0.01;
  const maxIterations = 1000;
  const tolerance = 1e-6;

  for (let iter = 0; iter < maxIterations; iter++) {
    let gradient = 0;
    let nll = 0;

    for (const { probability, isCorrect } of predictions) {
      const pCalibrated = applyTemperatureScaling(probability, temperature);

      // Negative log-likelihood
      const eps = 1e-15;
      const p = Math.max(eps, Math.min(1 - eps, pCalibrated));
      nll += isCorrect ? -Math.log(p) : -Math.log(1 - p);

      // Gradient of NLL w.r.t temperature
      // d/dT NLL = (p_cal - y) * logit / T^2
      const logit = Math.log(probability / (1 - probability));
      const pCal = pCalibrated;
      gradient += (pCal - (isCorrect ? 1 : 0)) * logit / (temperature * temperature);
    }

    const newTemperature = temperature - learningRate * gradient;

    if (Math.abs(newTemperature - temperature) < tolerance) {
      temperature = newTemperature;
      break;
    }

    temperature = Math.max(0.1, newTemperature); // Prevent negative/zero temperature
  }

  return temperature;
}

/**
 * Evaluate calibration quality using Expected Calibration Error (ECE)
 *
 * @param predictions - Array of {probability: number, isCorrect: boolean}
 * @param numBins - Number of bins for ECE calculation (default: 10)
 * @returns ECE score (lower is better, 0 = perfectly calibrated)
 */
export function computeECE(
  predictions: Array<{ probability: number; isCorrect: boolean }>,
  numBins: number = 10
): number {
  const bins: Array<{ count: number; correct: number; confSum: number }> =
    Array.from({ length: numBins }, () => ({ count: 0, correct: 0, confSum: 0 }));

  for (const { probability, isCorrect } of predictions) {
    const binIndex = Math.min(numBins - 1, Math.floor(probability * numBins));
    bins[binIndex].count++;
    bins[binIndex].correct += isCorrect ? 1 : 0;
    bins[binIndex].confSum += probability;
  }

  let ece = 0;
  const total = predictions.length;

  for (const bin of bins) {
    if (bin.count > 0) {
      const accuracy = bin.correct / bin.count;
      const confidence = bin.confSum / bin.count;
      ece += (bin.count / total) * Math.abs(accuracy - confidence);
    }
  }

  return ece;
}

/**
 * Reliability diagram data for visualization
 */
export function getReliabilityData(
  predictions: Array<{ probability: number; isCorrect: boolean }>,
  numBins: number = 10
): Array<{ bin: number; accuracy: number; confidence: number; count: number }> {
  const bins: Array<{ count: number; correct: number; confSum: number }> =
    Array.from({ length: numBins }, () => ({ count: 0, correct: 0, confSum: 0 }));

  for (const { probability, isCorrect } of predictions) {
    const binIndex = Math.min(numBins - 1, Math.floor(probability * numBins));
    bins[binIndex].count++;
    bins[binIndex].correct += isCorrect ? 1 : 0;
    bins[binIndex].confSum += probability;
  }

  return bins.map((bin, i) => ({
    bin: i,
    accuracy: bin.count > 0 ? bin.correct / bin.count : 0,
    confidence: bin.count > 0 ? bin.confSum / bin.count : (i + 0.5) / numBins,
    count: bin.count,
  }));
}