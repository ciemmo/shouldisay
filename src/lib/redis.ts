// src/lib/redis.ts
// Redis client singleton with graceful in-memory fallback
// Used for: session store, rate limiting, analysis cache, cross-encoder cache
// Set REDIS_URL in .env to enable Redis; otherwise falls back to in-memory.

import Redis from "ioredis";

let redis: Redis | null = null;
let redisAvailable = false;
let redisConnecting = false;

export function getRedis(): Redis | null {
  if (!redis && !redisConnecting && process.env.REDIS_URL) {
    redisConnecting = true;
    try {
      redis = new Redis(process.env.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 2000,
        retryStrategy: () => null, // Don't auto-retry; fall back to in-memory
      });

      redis.on("connect", () => {
        redisAvailable = true;
        console.log("[Redis] Connected");
      });

      redis.on("error", (err) => {
        console.warn("[Redis] Error (falling back to in-memory):", err.message);
        redisAvailable = false;
      });

      redis.connect().catch(() => {
        redisAvailable = false;
      });
    } catch (err) {
      console.warn("[Redis] Failed to initialize (falling back to in-memory):", err);
      redis = null;
      redisAvailable = false;
    } finally {
      redisConnecting = false;
    }
  }
  return redis;
}

export function isRedisAvailable(): boolean {
  return redisAvailable;
}

export async function redisGet(key: string): Promise<string | null> {
  const client = getRedis();
  if (!client) return null;
  try {
    return await client.get(key);
  } catch (err) {
    redisAvailable = false;
    return null;
  }
}

export async function redisSet(
  key: string,
  value: string,
  options?: { ttlSeconds?: number }
): Promise<void> {
  const client = getRedis();
  if (!client) return;
  try {
    if (options?.ttlSeconds) {
      await client.set(key, value, "EX", options.ttlSeconds);
    } else {
      await client.set(key, value);
    }
  } catch (err) {
    redisAvailable = false;
  }
}

export async function redisDel(key: string): Promise<void> {
  const client = getRedis();
  if (!client) return;
  try {
    await client.del(key);
  } catch (err) {
    redisAvailable = false;
  }
}

export async function redisIncr(key: string, ttlSeconds: number): Promise<number> {
  const client = getRedis();
  if (!client) return -1; // Signals fallback to in-memory
  try {
    const count = await client.incr(key);
    if (count === 1) {
      await client.expire(key, ttlSeconds);
    }
    return count;
  } catch (err) {
    redisAvailable = false;
    return -1;
  }
}

export async function redisFlush(): Promise<void> {
  const client = getRedis();
  if (!client) return;
  try {
    await client.flushall();
  } catch (err) {
    redisAvailable = false;
  }
}

export { Redis };
