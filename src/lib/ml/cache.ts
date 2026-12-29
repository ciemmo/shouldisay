// src/lib/ml/cache.ts
// Caching layer for ML pipeline results
// L1: in-memory LRU cache (fast, local)
// L2: Redis distributed cache (shared across instances, optional)
// Set REDIS_URL in .env to enable Redis; otherwise falls back to in-memory only.

import { redisGet, redisSet, redisDel, isRedisAvailable } from "@/lib/redis";
import type { AnalysisResult } from "./pipeline";

interface CacheEntry<T> {
  value: T;
  timestamp: number;
  hits: number;
}

const DEFAULT_CONFIG = {
  maxSize: 10000,
  ttlMs: 1000 * 60 * 60, // 1 hour
  ttlSeconds: 60 * 60, // 1 hour for Redis
} as const;

class LRUCache<T> {
  private cache = new Map<string, CacheEntry<T>>();
  private maxSize: number;
  private ttlMs: number;

  constructor(maxSize: number = DEFAULT_CONFIG.maxSize, ttlMs: number = DEFAULT_CONFIG.ttlMs) {
    this.maxSize = maxSize;
    this.ttlMs = ttlMs;
  }

  private generateKey(input: string, options?: CacheOptions): string {
    const opts = options ? JSON.stringify(options) : "";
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
      totalGets += entry.hits + 1;
    }
    return {
      size: this.cache.size,
      maxSize: this.maxSize,
      hitRate: totalGets > 0 ? totalHits / totalGets : 0,
    };
  }
}

type CacheOptions = Record<string, unknown>;

// Global cache instances (L1 in-memory)
const analysisCache = new LRUCache<AnalysisResult>();
const modelOutputCache = new LRUCache<unknown>();

// Redis key prefixes
const REDIS_PREFIX = "shouldisay:cache";
const ANALYSIS_PREFIX = `${REDIS_PREFIX}:analysis`;
const MODEL_PREFIX = `${REDIS_PREFIX}:model`;

function redisAnalysisKey(text: string, options?: CacheOptions): string {
  const opts = options ? JSON.stringify(options) : "";
  let hash = 0;
  const str = text + opts;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return `${ANALYSIS_PREFIX}:${Math.abs(hash).toString(36)}`;
}

function redisModelKey(modelName: string, input: string): string {
  let hash = 0;
  const str = `${modelName}:${input}`;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return `${MODEL_PREFIX}:${Math.abs(hash).toString(36)}`;
}

/**
 * Cache analysis results
 * Reads from L1 (in-memory) first, then L2 (Redis), falls back to null.
 */
export function getCachedAnalysis(text: string, options?: CacheOptions): AnalysisResult | null {
  // L1: in-memory
  const l1 = analysisCache.get(text, options);
  if (l1) return l1;

  // L2: Redis (best-effort, synchronous interface returns null if unavailable)
  if (isRedisAvailable()) {
    try {
      // redisGet is async; we can't await here without making this async.
      // Callers that need Redis should use getCachedAnalysisAsync.
      // For now, return null from Redis path in sync context; async variant below.
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Async variant that checks Redis L2 cache when L1 misses.
 */
export async function getCachedAnalysisAsync(
  text: string,
  options?: CacheOptions
): Promise<AnalysisResult | null> {
  // L1: in-memory
  const l1 = analysisCache.get(text, options);
  if (l1) return l1;

  // L2: Redis
  if (isRedisAvailable()) {
    try {
      const raw = await redisGet(redisAnalysisKey(text, options));
      if (raw) {
        const parsed = JSON.parse(raw) as AnalysisResult;
        // Populate L1 for next time
        analysisCache.set(text, parsed, options);
        return parsed;
      }
    } catch {
      // ignore parse errors, fall through
    }
  }

  return null;
}

export function setCachedAnalysis(text: string, result: AnalysisResult, options?: CacheOptions): void {
  // L1: in-memory
  analysisCache.set(text, result, options);

  // L2: Redis (fire-and-forget, best-effort)
  if (isRedisAvailable()) {
    try {
      void redisSet(redisAnalysisKey(text, options), JSON.stringify(result), {
        ttlSeconds: DEFAULT_CONFIG.ttlSeconds,
      });
    } catch {
      // ignore
    }
  }
}

/**
 * Cache individual model outputs
 */
export function getCachedModelOutput(modelName: string, input: string): unknown | null {
  const l1 = modelOutputCache.get(`${modelName}:${input}`);
  if (l1) return l1;
  return null;
}

export async function getCachedModelOutputAsync(
  modelName: string,
  input: string
): Promise<unknown | null> {
  const l1 = modelOutputCache.get(`${modelName}:${input}`);
  if (l1) return l1;

  if (isRedisAvailable()) {
    try {
      const raw = await redisGet(redisModelKey(modelName, input));
      if (raw) {
        const parsed = JSON.parse(raw);
        modelOutputCache.set(`${modelName}:${input}`, parsed);
        return parsed;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export function setCachedModelOutput(modelName: string, input: string, output: unknown): void {
  // L1: in-memory
  modelOutputCache.set(`${modelName}:${input}`, output);

  // L2: Redis (fire-and-forget)
  if (isRedisAvailable()) {
    try {
      void redisSet(redisModelKey(modelName, input), JSON.stringify(output), {
        ttlSeconds: DEFAULT_CONFIG.ttlSeconds,
      });
    } catch {
      // ignore
    }
  }
}

/**
 * Export modelOutputCache for direct access (e.g., for stats)
 */
export { modelOutputCache };

/**
 * Get cache statistics
 */
export function getCacheStats(): {
  analysis: ReturnType<LRUCache<AnalysisResult>["getStats"]>;
  modelOutput: ReturnType<LRUCache<Record<string, unknown>>["getStats"]>;
  redis: { available: boolean };
} {
  return {
    analysis: analysisCache.getStats(),
    modelOutput: modelOutputCache.getStats(),
    redis: { available: isRedisAvailable() },
  };
}

/**
 * Clear all caches
 */
export function clearCaches(): void {
  analysisCache.clear();
  modelOutputCache.clear();
}

export async function clearCachesAsync(): Promise<void> {
  analysisCache.clear();
  modelOutputCache.clear();
  if (isRedisAvailable()) {
    try {
      await redisDel(`${ANALYSIS_PREFIX}:*`);
      await redisDel(`${MODEL_PREFIX}:*`);
    } catch {
      // ignore
    }
  }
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
    sentiment: true,
    emotion: true,
    tone: true,
    sarcasm: true,
    crossEncoder: true,
    embedding: true,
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
    sentiment: 250,
    emotion: 125,
    tone: 255,
    sarcasm: 120,
    crossEncoder: 80,
    embedding: 100,
  };
  return {
    ...sizes,
    total: Object.values(sizes).reduce((a, b) => a + b, 0),
  };
}
