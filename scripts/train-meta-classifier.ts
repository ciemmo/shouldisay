// scripts/train-meta-classifier.ts
// Training script for meta-classifier using labeled dataset
// Run with: npx tsx scripts/train-meta-classifier.ts

import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Import ML pipeline functions
import { extractMetaFeatures } from "../src/lib/ml/metaClassifier";
import { runSentimentAnalysis, runEmotionAnalysis, runToneAnalysis } from "../src/lib/ml/pipeline";
import { runSarcasmAnalysis } from "../src/lib/ml/classifiers/sarcasm";
import { runCrossEncoderScoring } from "../src/lib/ml/classifiers/crossEncoder";
import { analyzeWithHeuristics, checkRedFlags } from "../src/lib/ml/rules/heuristics";

interface LabeledExample {
  text: string;
  severity: number;
  notes: string;
}

async function loadDataset(): Promise<LabeledExample[]> {
  const filePath = join(__dirname, "..", "data", "meta-classifier", "labeled-dataset.jsonl");
  const content = readFileSync(filePath, "utf-8");
  return content.trim().split("\n").map(line => JSON.parse(line));
}

async function extractFeaturesForText(text: string) {
  // Run all classifiers in parallel (similar to pipeline.ts)
  const redFlags = checkRedFlags(text);
  const [
    sentimentResult,
    emotionResults,
    toneResults,
    sarcasmResult,
    crossEncoderResults,
    heuristicResults,
  ] = await Promise.all([
    runSentimentAnalysis(text),
    runEmotionAnalysis(text),
    runToneAnalysis(text),
    runSarcasmAnalysis(text),
    runCrossEncoderScoring(text, { threshold: 0.1, topK: 20 }),
    Promise.resolve(analyzeWithHeuristics(text, redFlags)),
  ]);

  return extractMetaFeatures(
    sentimentResult,
    emotionResults,
    toneResults,
    sarcasmResult,
    crossEncoderResults,
    heuristicResults.categories,
    redFlags.length,
    text
  );
}

async function main() {
  console.log("[Training] Loading dataset...");
  const dataset = await loadDataset();
  console.log(`[Training] Loaded ${dataset.length} labeled examples`);

  console.log("[Training] Extracting features for all examples...");
  const trainingData = [];

  for (let i = 0; i < dataset.length; i++) {
    const example = dataset[i];
    try {
      const features = await extractFeaturesForText(example.text);
      trainingData.push({ features, severity: example.severity });

      if ((i + 1) % 20 === 0) {
        console.log(`[Training] Processed ${i + 1}/${dataset.length} examples`);
      }
    } catch (error) {
      console.error(`[Training] Error processing example ${i}:`, error);
    }
  }

  console.log(`[Training] Successfully extracted features for ${trainingData.length} examples`);

  // Split into train/val/test (70/15/15)
  const shuffled = [...trainingData].sort(() => Math.random() - 0.5);
  const trainSize = Math.floor(shuffled.length * 0.7);
  const valSize = Math.floor(shuffled.length * 0.15);

  const trainData = shuffled.slice(0, trainSize);
  const valData = shuffled.slice(trainSize, trainSize + valSize);
  const testData = shuffled.slice(trainSize + valSize);

  console.log(`[Training] Train: ${trainData.length}, Val: ${valData.length}, Test: ${testData.length}`);

  // Import training function
  const { trainMetaClassifier, applyMetaClassifier, probabilityToSeverity, DEFAULT_META_WEIGHTS } =
    await import("../src/lib/ml/metaClassifier");

  console.log("[Training] Training meta-classifier on training set...");
  const trainedWeights = trainMetaClassifier(trainData);

  // Evaluate on validation set
  console.log("[Training] Evaluating on validation set...");
  let valCorrect = 0;
  let valTotal = 0;
  const valErrors: Array<{ text: string; true: number; pred: number; prob: number }> = [];

  for (const item of valData) {
    const prob = applyMetaClassifier(item.features, trainedWeights);
    const { level: pred } = probabilityToSeverity(prob);
    const trueLevel = item.severity;

    // Consider correct if within 1 level
    if (Math.abs(pred - trueLevel) <= 1) valCorrect++;
    valTotal++;

    if (Math.abs(pred - trueLevel) > 1) {
      valErrors.push({ text: "N/A", true: trueLevel, pred, prob });
    }
  }

  console.log(`[Training] Validation accuracy (within 1 level): ${valCorrect}/${valTotal} = ${(valCorrect/valTotal*100).toFixed(1)}%`);

  // Evaluate on test set
  console.log("[Training] Evaluating on test set...");
  let testCorrect = 0;
  let testTotal = 0;

  for (const item of testData) {
    const prob = applyMetaClassifier(item.features, trainedWeights);
    const { level: pred } = probabilityToSeverity(prob);
    if (Math.abs(pred - item.severity) <= 1) testCorrect++;
    testTotal++;
  }

  console.log(`[Training] Test accuracy (within 1 level): ${testCorrect}/${testTotal} = ${(testCorrect/testTotal*100).toFixed(1)}%`);

  // Compare with default weights
  console.log("[Training] Comparing with default (heuristic) weights...");
  let defaultCorrect = 0;
  for (const item of testData) {
    const prob = applyMetaClassifier(item.features, DEFAULT_META_WEIGHTS);
    const { level: pred } = probabilityToSeverity(prob);
    if (Math.abs(pred - item.severity) <= 1) defaultCorrect++;
  }
  console.log(`[Training] Default weights test accuracy: ${defaultCorrect}/${testTotal} = ${(defaultCorrect/testTotal*100).toFixed(1)}%`);

  // Save trained weights
  const outputPath = join(__dirname, "..", "src", "lib", "ml", "metaClassifierWeights.json");
  const fs = await import("fs");
  fs.writeFileSync(outputPath, JSON.stringify(trainedWeights, null, 2));
  console.log(`[Training] Saved trained weights to ${outputPath}`);

  // Print top feature weights
  console.log("\n[Training] Top 10 feature weights (by absolute value):");
  const weightPairs = trainedWeights.weights.map((w, i) => ({
    name: trainedWeights.featureNames[i],
    weight: w,
  })).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));

  for (let i = 0; i < Math.min(10, weightPairs.length); i++) {
    console.log(`  ${weightPairs[i].name}: ${weightPairs[i].weight.toFixed(4)}`);
  }

  console.log("\n[Training] Complete!");
}

main().catch(console.error);