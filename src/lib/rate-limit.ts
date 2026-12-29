// src/lib/rate-limit.ts
// Rate limiting utilities for auth endpoints and brute force protection
// Primary: Redis distributed store (shared across instances)
// Fallback: in-memory Map (single-instance dev)
// Set REDIS_URL in .env to enable Redis; otherwise falls back to in-memory.

import { redisIncr, isRedisAvailable } from "@/lib/redis";

interface RateLimitEntry {
  count: number;
  resetTime: number; // Timestamp when the window resets
}

interface RateLimitOptions {
  windowMs: number; // Time window in milliseconds
  maxRequests: number; // Max requests allowed in the window
  keyGenerator?: (identifier: string) => string; // Custom key generator
}

// In-memory store for rate limit counters
// In production, this is replaced by Redis via checkRateLimit.
const rateLimitStore = new Map<string, RateLimitEntry>();

// Cleanup interval: remove expired entries every 5 minutes
let cleanupInterval: NodeJS.Timeout | null = null;

function ensureCleanup() {
  if (cleanupInterval) return;
  cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of rateLimitStore.entries()) {
      if (now > entry.resetTime) {
        rateLimitStore.delete(key);
      }
    }
  }, 5 * 60 * 1000);
  if (cleanupInterval.unref) cleanupInterval.unref();
}

/**
 * Check if a request is allowed based on rate limits.
 * Returns { allowed, remaining, resetTime }.
 * Uses Redis when available, otherwise in-memory.
 */
export async function checkRateLimit(
  identifier: string,
  options: RateLimitOptions
): Promise<{ allowed: boolean; remaining: number; resetTime: number }> {
  const { windowMs, maxRequests, keyGenerator } = options;
  const key = keyGenerator ? keyGenerator(identifier) : identifier;
  const now = Date.now();

  // Redis path: distributed counter using INCR + EXPIRE
  if (isRedisAvailable()) {
    try {
      const ttlSeconds = Math.ceil(windowMs / 1000);
      const count = await redisIncr(key, ttlSeconds);
      if (count === -1) {
        // Redis failed mid-operation; fall through to in-memory
      } else {
        const resetTime = now + windowMs;
        const remaining = Math.max(0, maxRequests - count);
        return {
          allowed: count <= maxRequests,
          remaining,
          resetTime,
        };
      }
    } catch {
      // Fall through to in-memory
    }
  }

  ensureCleanup();

  let entry = rateLimitStore.get(key);

  // If no entry or window has expired, create a new one
  if (!entry || now > entry.resetTime) {
    entry = {
      count: 1,
      resetTime: now + windowMs,
    };
    rateLimitStore.set(key, entry);
    return {
      allowed: true,
      remaining: maxRequests - 1,
      resetTime: entry.resetTime,
    };
  }

  // Increment counter
  entry.count++;

  if (entry.count > maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetTime: entry.resetTime,
    };
  }

  return {
    allowed: true,
    remaining: maxRequests - entry.count,
    resetTime: entry.resetTime,
  };
}

/**
 * Reset rate limit for an identifier (e.g., after successful login).
 */
export function resetRateLimit(identifier: string, keyGenerator?: (id: string) => string): void {
  const key = keyGenerator ? keyGenerator(identifier) : identifier;
  rateLimitStore.delete(key);
}

/**
 * Get current rate limit status without incrementing.
 */
export function getRateLimitStatus(
  identifier: string,
  options: RateLimitOptions
): { remaining: number; resetTime: number } {
  const { windowMs, maxRequests, keyGenerator } = options;
  const key = keyGenerator ? keyGenerator(identifier) : identifier;
  const now = Date.now();

  const entry = rateLimitStore.get(key);

  if (!entry || now > entry.resetTime) {
    return { remaining: maxRequests, resetTime: now + windowMs };
  }

  return {
    remaining: Math.max(0, maxRequests - entry.count),
    resetTime: entry.resetTime,
  };
}

/**
 * Standard rate limit configurations for different endpoints.
 */
export const RATE_LIMITS = {
  // Login: 5 attempts per 15 minutes per IP
  LOGIN: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 5,
  },
  // Register: 3 attempts per 15 minutes per IP
  REGISTER: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 3,
  },
  // Password reset: 3 attempts per 15 minutes per email
  PASSWORD_RESET: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 3,
  },
  // Forgot password: 3 attempts per 15 minutes per email
  FORGOT_PASSWORD: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 3,
  },
  // 2FA verification: 10 attempts per 15 minutes
  TWO_FA_VERIFY: {
    windowMs: 15 * 60 * 1000, // 15 minutes
    maxRequests: 10,
  },
  // General API: 100 requests per minute per IP
  GENERAL_API: {
    windowMs: 60 * 1000, // 1 minute
    maxRequests: 100,
  },
} as const;

/**
 * Extract client IP from request headers.
 */
export function getClientIP(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp;
  return "unknown";
}

/**
 * Middleware wrapper for rate limiting API routes.
 * Usage:
 *   export async function POST(request: NextRequest) {
 *     const rateLimit = rateLimitMiddleware(request, RATE_LIMITS.LOGIN, "ip");
 *     if (!rateLimit.allowed) {
 *       return NextResponse.json({ error: "Too many requests" }, { status: 429 });
 *     }
 *     // ... handle request
 *   }
 */
export async function rateLimitMiddleware(
  request: Request,
  config: RateLimitOptions,
  identifierType: "ip" | "email" | "custom" = "ip",
  customIdentifier?: string
): Promise<{ allowed: boolean; remaining: number; resetTime: number; identifier: string }> {
  let identifier: string;

  if (identifierType === "custom" && customIdentifier) {
    identifier = customIdentifier;
  } else if (identifierType === "ip") {
    identifier = `ip:${getClientIP(request)}`;
  } else {
    identifier = `ip:${getClientIP(request)}`;
  }

  const result = await checkRateLimit(identifier, config);
  return { ...result, identifier };
}

export { rateLimitStore };
