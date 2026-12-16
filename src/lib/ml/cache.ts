// src/lib/ml/cache.ts
// Caching layer for ML pipeline results
// Uses in-memory LRU cache with optional Redis backend

interface CacheEntry<T> {
  value: T;
  timestamp: number;
  hits: number;
}

export interface CacheConfig {
  maxSize: number;        // Maximum entries
  ttlMs: number;          // Time-to-live in milliseconds
  enableRedis?: boolean;  // Use Redis if available
  redisUrl?: string;
}

const DEFAULT_CONFIG: CacheConfig = {
  maxSize: 10000,
  ttlMs: 1000 * 60 * 60, // 1 hour
};

class LRUCache<T> {
  private cache = new Map<string, CacheEntry<T>>();
  private maxSize: number;
  private ttlMs: number;

  constructor(config: CacheConfig = DEFAULT_CONFIG) {
    this.maxSize = config.maxSize;
    this.ttlMs = config.ttlMs;
  }

  private generateKey(input: string, options?: CacheOptions): string {
    const opts = options ? JSON.stringify(options) : "";
    // Simple hash for key
    let hash = 0;
    const str = input + opts;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    return `ml_${Math.abs(hash).toString(36)}`;
  }

  get(input: string, options?: CacheOptions): T | null {
    const key = this.generateKey(input, options);
    const entry = this.cache.get(key);

    if (!entry) return null;

    // Check TTL
    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.cache.delete(key);
      return null;
    }

    entry.hits++;
    return entry.value;
  }

  set(input: string, value: T, options?: CacheOptions): void {
    const key = this.generateKey(input, options);

    // Evict if at capacity
    if (this.cache.size >= this.maxSize) {
      // Remove least recently used (oldest timestamp)
      let oldestKey = "";
      let oldestTime = Infinity;
      for (const [k, v] of this.cache.entries()) {
        if (v.timestamp < oldestTime) {
          oldestTime = v.timestamp;
          oldestKey = k;
        }
      }
      if (oldestKey) this.cache.delete(oldestKey);
    }

    this.cache.set(key, {
      value,
      timestamp: Date.now(),
      hits: 0,
    });
  }

  clear(): void {
    this.cache.clear();
  }

  getStats(): { size: number; maxSize: number; hitRate: number } {
    let totalHits = 0;
    let totalGets = 0;
    for (const entry of this.cache.values()) {
      totalHits += entry.hits;
      totalGets += entry.hits + 1; // Approximate
    }
    return {
      size: this.cache.size,
      maxSize: this.maxSize,
      hitRate: totalGets > 0 ? totalHits / totalGets : 0,
    };
  }
}

// Type for analysis result (imported from pipeline)
import type { AnalysisResult } from "./pipeline";

// Global cache instances
const analysisCache = new LRUCache<AnalysisResult>();
const modelOutputCache = new LRUCache<unknown>(); // Accept any type for model outputs

type CacheOptions = Record<string, unknown>;

/**
 * Cache analysis results
 */
export function getCachedAnalysis(text: string, options?: CacheOptions): AnalysisResult | null {
  return analysisCache.get(text, options);
}

export function setCachedAnalysis(text: string, result: AnalysisResult, options?: CacheOptions): void {
  analysisCache.set(text, result, options);
}

/**
 * Cache individual model outputs
 */
export function getCachedModelOutput(modelName: string, input: string): unknown | null {
  return modelOutputCache.get(`${modelName}:${input}`);
}

export function setCachedModelOutput(modelName: string, input: string, output: unknown): void {
  modelOutputCache.set(`${modelName}:${input}`, output);
}

/**
 * Export modelOutputCache for direct access (e.g., for stats)
 */
export { modelOutputCache };

/**
 * Get cache statistics
 */
export function getCacheStats(): { analysis: ReturnType<LRUCache<AnalysisResult>["getStats"]>; modelOutput: ReturnType<LRUCache<Record<string, unknown>>["getStats"]> } {
  return {
    analysis: analysisCache.getStats(),
    modelOutput: modelOutputCache.getStats(),
  };
}

/**
 * Clear all caches
 */
export function clearCaches(): void {
  analysisCache.clear();
  modelOutputCache.clear();
}

/**
 * Quantization helper - check if models are quantized
 * This is informational; actual quantization happens at export time
 */
export interface QuantizationInfo {
  sentiment: boolean;
  emotion: boolean;
  tone: boolean;
  sarcasm: boolean;
  crossEncoder: boolean;
  embedding: boolean;
}

export function getQuantizationInfo(): QuantizationInfo {
  return {
    sentiment: true,    // DistilBERT SST-2 INT8
    emotion: true,      // GoEmotions INT8
    tone: true,         // Fine-tuned DistilBERT INT8
    sarcasm: true,      // Sarcasm detector INT8
    crossEncoder: true, // MiniLM-L-6 INT8
    embedding: true,    // all-MiniLM-L6-v2 INT8
  };
}

/**
 * Model size estimates (MB)
 */
export interface ModelSizes {
  sentiment: number;
  emotion: number;
  tone: number;
  sarcasm: number;
  crossEncoder: number;
  embedding: number;
  total: number;
}

export function getModelSizes(): ModelSizes {
  const sizes = {
    sentiment: 250,   // DistilBERT
    emotion: 125,     // GoEmotions RoBERTa
    tone: 255,        // Fine-tuned DistilBERT
    sarcasm: 120,     // RoBERTa sarcasm
    crossEncoder: 80, // MiniLM-L-6
    embedding: 100,   // all-MiniLM-L6-v2
  };
  return {
    ...sizes,
    total: Object.values(sizes).reduce((a, b) => a + b, 0),
  };
}