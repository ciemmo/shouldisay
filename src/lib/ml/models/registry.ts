// Model registry - handles loading and caching of Transformers.js models
// Runs server-side in Next.js API routes

import {
  pipeline,
  TextClassificationPipeline,
  FeatureExtractionPipeline,
  env,
} from "@xenova/transformers";

// Configure Transformers.js for Node.js environment
env.allowLocalModels = true;
env.useBrowserCache = false; // Disable browser cache (we're in Node)
env.useFS = true; // Enable FileSystem API

// Set local model path to our project's models directory (Node.js only)
// Use dynamic require to avoid Edge Runtime issues with ES modules
const isNode = typeof process === "object" && typeof process.versions === "object" && "node" in process.versions;
if (isNode) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require("path");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { fileURLToPath } = require("url");
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const modelsPath = path.join(__dirname, "../../../../models/");
    env.localModelPath = modelsPath;
    console.log(`[ML] Local model path set to: ${modelsPath}`);
  } catch {
    // Ignore if require not available (Edge Runtime)
  }
}

// Model configurations
export interface ModelConfig {
  task: "sentiment-analysis" | "text-classification" | "feature-extraction";
  model: string;
  quantized: boolean;
  // Optional: custom label mapping for fine-tuned models
  id2label?: Record<string, string>;
}

export const MODEL_CONFIGS = {
  sentiment: {
    task: "sentiment-analysis",
    // Use local model if available, otherwise fallback to HF Hub
    model: "distilbert-base-uncased-finetuned-sst-2-english/onnx",
    quantized: true,
  },
  // GoEmotions: 28 fine-grained emotions (multi-label classification)
  // Replaces Twitter RoBERTa 3-class sentiment proxy
  // Model: SamLowe/roberta-base-go_emotions-onnx (INT8 quantized, 125 MB, MIT license)
  // ONNX model in onnx/ subdirectory
  // Local copy at models/roberta-go-emotions/
  emotion: {
    task: "text-classification",
    model: "roberta-go-emotions/onnx",
    quantized: true,
  },
  // Fine-tuned DistilBERT for tone category detection (multi-label)
  // Trained on custom dataset with 40+ tone categories including:
  // manipulation tactics, sarcasm types, typing quirks, workplace patterns
  // Uses LoRA fine-tuning, exported to ONNX for Transformers.js
  // Local model path: loaded from env.localModelPath + "fine-tuned-distilbert-tone/onnx"
  tone: {
    task: "text-classification",
    model: "fine-tuned-distilbert-tone/onnx", // Relative to env.localModelPath
    quantized: true,
  },
  // Dedicated sarcasm/irony detection model
  // Use local model if available, otherwise fallback to HF Hub
  sarcasm: {
    task: "text-classification",
    model: "sarcasm-detection-roberta-base/onnx",
    quantized: true,
  },
  embedding: {
    task: "feature-extraction",
    // Use local model if available, otherwise fallback to HF Hub
    model: "all-MiniLM-L6-v2/onnx",
    quantized: true,
  },
  // Cross-encoder for category scoring
  // Cross-encoders attend to both text and category definition simultaneously
  // providing more accurate semantic similarity than bi-encoder + cosine
  // Model: Xenova/ms-marco-MiniLM-L-6-v2 (cross-encoder for semantic similarity)
  // Task: text-classification with pair inputs [text, category_definition]
  crossEncoder: {
    task: "text-classification",
    model: "ms-marco-MiniLM-L-6-v2/onnx",
    quantized: true,
  },
} satisfies Record<string, ModelConfig>;

// In-memory cache for loaded pipelines (null = failed to load)
const pipelineCache = new Map<keyof typeof MODEL_CONFIGS, TextClassificationPipeline | FeatureExtractionPipeline | null>();

/**
 * Get or create a pipeline for the given model config
 * Models are cached in memory after first load
 * Returns null if model fails to load (graceful fallback)
 */
export async function getPipeline(
  key: keyof typeof MODEL_CONFIGS
): Promise<TextClassificationPipeline | FeatureExtractionPipeline | null> {
  if (pipelineCache.has(key)) {
    const cached = pipelineCache.get(key);
    if (cached === null) {
      throw new Error(`Model ${key} previously failed to load`);
    }
    return cached!;
  }

  // Check mock mode FIRST - skip all model loading if enabled
  const isMockMode = typeof process !== "undefined" && process.env?.ML_MOCK_MODE === "true";
  if (isMockMode) {
    console.log(`[ML] Mock mode enabled, skipping ${key} model load`);
    pipelineCache.set(key, null);
    return null;
  }

  const config = MODEL_CONFIGS[key];

  // Timeout for model loading (30 seconds for emotion model, 15 seconds for others)
  const timeoutMs = key === "emotion" ? 30000 : 15000;

  try {
    // Create pipeline with progress callback for large model downloads
    // Wrap in Promise.race with timeout to prevent hanging on large models
    const pipe = await Promise.race([
      pipeline(config.task, config.model, {
        quantized: config.quantized,
        progress_callback: (progress: { status: string; file: string; progress: number }) => {
          if (progress.status === "downloading") {
            console.log(`[ML] Downloading ${key}: ${progress.file} - ${Math.round(progress.progress * 100)}%`);
          }
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Model ${key} load timeout after ${timeoutMs}ms`)), timeoutMs)
      ),
    ]);

    pipelineCache.set(key, pipe);
    console.log(`[ML] Model ${key} loaded and cached`);
    return pipe;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    // Check if it's a network/download error
    const isNetworkError =
      errorMessage.includes("NetworkError") ||
      errorMessage.includes("fetch") ||
      errorMessage.includes("Failed to fetch") ||
      errorMessage.includes("ECONNREFUSED") ||
      errorMessage.includes("ENOTFOUND") ||
      errorMessage.includes("timeout") ||
      errorMessage.includes("download");

    if (isNetworkError) {
      console.warn(`[ML] Model ${key} failed to load due to network error. Local model may be missing.`);
      console.warn(`[ML] Expected local path: ${config.model}`);
      console.warn(`[ML] Using fallback (mock/heuristics) for ${key}`);
    } else {
      console.warn(`[ML] Model ${key} failed to load: ${errorMessage}`);
    }

    pipelineCache.set(key, null);
    return null;
  }
}

/**
 * Preload models at startup (optional - call during app initialization)
 * Loads models sequentially with individual error handling so one failure doesn't stop others
 */
export async function preloadModels(): Promise<void> {
  console.log("[ML] Preloading models...");
  const modelKeys = Object.keys(MODEL_CONFIGS) as Array<keyof typeof MODEL_CONFIGS>;

  for (const key of modelKeys) {
    try {
      await getPipeline(key);
      console.log(`[ML] Preloaded: ${key}`);
    } catch (error) {
      console.warn(`[ML] Preload failed for ${key} (will load on-demand):`, error);
    }
  }
  console.log("[ML] Model preload complete");
}

/**
 * Clear cache (useful for testing or memory management)
 */
export function clearPipelineCache(): void {
  pipelineCache.clear();
}
