// scripts/download-models.ts
// Download required ML models to local models/ directory
// Run with: npx tsx scripts/download-models.ts

import { pipeline, env } from "@xenova/transformers";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const modelsPath = path.join(__dirname, "../models/");

// Configure Transformers.js for Node.js
env.allowLocalModels = true;
env.useBrowserCache = false;
env.useFS = true;
env.localModelPath = modelsPath;

interface ModelDownload {
  name: string;
  task: "sentiment-analysis" | "text-classification" | "feature-extraction";
  model: string;
  localPath: string;
  quantized: boolean;
}

const modelsToDownload: ModelDownload[] = [
  {
    name: "sentiment",
    task: "sentiment-analysis",
    model: "Xenova/distilbert-base-uncased-finetuned-sst-2-english",
    localPath: path.join(modelsPath, "distilbert-base-uncased-finetuned-sst-2-english/onnx"),
    quantized: true,
  },
  {
    name: "sarcasm",
    task: "text-classification",
    model: "jkhan447/sarcasm-detection-RoBerta-base",
    localPath: path.join(modelsPath, "sarcasm-detection-roberta-base/onnx"),
    quantized: true,
  },
  {
    name: "embedding",
    task: "feature-extraction",
    model: "Xenova/all-MiniLM-L6-v2",
    localPath: path.join(modelsPath, "all-MiniLM-L6-v2/onnx"),
    quantized: true,
  },
  {
    name: "crossEncoder",
    task: "text-classification",
    model: "Xenova/ms-marco-MiniLM-L-6-v2",
    localPath: path.join(modelsPath, "ms-marco-MiniLM-L-6-v2/onnx"),
    quantized: true,
  },
];

async function downloadModel(model: ModelDownload): Promise<boolean> {
  console.log(`\n[DOWNLOAD] Starting ${model.name} (${model.model})...`);
  console.log(`[DOWNLOAD] Local path: ${model.localPath}`);

  // Create directory if it doesn't exist
  if (!fs.existsSync(model.localPath)) {
    fs.mkdirSync(model.localPath, { recursive: true });
  }

  try {
    // This will download the model to the local path
    const pipe = await pipeline(model.task, model.model, {
      quantized: model.quantized,
      progress_callback: (progress: { status: string; file: string; progress: number }) => {
        if (progress.status === "downloading") {
          process.stdout.write(`\r[DOWNLOAD] ${model.name}: ${progress.file} - ${Math.round(progress.progress * 100)}%`);
        } else if (progress.status === "progress") {
          process.stdout.write(`\r[DOWNLOAD] ${model.name}: ${progress.file} - ${Math.round(progress.progress * 100)}%`);
        }
      },
    });

    console.log(`\n[DOWNLOAD] ${model.name} downloaded successfully!`);

    // Test the model
    const testResult = await pipe("This is a test sentence for sentiment analysis.");
    console.log(`[DOWNLOAD] ${model.name} test inference successful:`, JSON.stringify(testResult).slice(0, 200));

    return true;
  } catch (error) {
    console.error(`\n[DOWNLOAD] ${model.name} FAILED:`, error);
    return false;
  }
}

async function main() {
  console.log("=".repeat(60));
  console.log("ShouldISay ML Model Downloader");
  console.log("=".repeat(60));
  console.log(`Models directory: ${modelsPath}`);

  // Check existing models
  console.log("\n[CHECK] Checking existing models...");
  for (const model of modelsToDownload) {
    const exists = fs.existsSync(model.localPath);
    const files = exists ? fs.readdirSync(model.localPath) : [];
    console.log(`  ${model.name}: ${exists ? `EXISTS (${files.length} files)` : "MISSING"}`);
  }

  // Download missing models
  console.log("\n[DOWNLOAD] Downloading missing models...");
  const results: Record<string, boolean> = {};

  for (const model of modelsToDownload) {
    const exists = fs.existsSync(model.localPath);
    if (exists) {
      console.log(`\n[SKIP] ${model.name} already exists locally`);
      results[model.name] = true;
      continue;
    }

    results[model.name] = await downloadModel(model);
  }

  // Summary
  console.log("\n" + "=".repeat(60));
  console.log("DOWNLOAD SUMMARY");
  console.log("=".repeat(60));

  let allSuccess = true;
  for (const [name, success] of Object.entries(results)) {
    console.log(`  ${name}: ${success ? "✓ SUCCESS" : "✗ FAILED"}`);
    if (!success) allSuccess = false;
  }

  console.log("=".repeat(60));
  console.log(allSuccess ? "All models downloaded successfully!" : "Some models failed. Check errors above.");
  console.log("=".repeat(60));

  process.exit(allSuccess ? 0 : 1);
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});