// src/lib/api-key.ts
// API key authentication utilities
// Validates API keys from Authorization: Bearer or X-API-Key headers

import { prisma } from "@/lib/db";
import crypto from "crypto";

export interface ApiKeyAuthResult {
  valid: boolean;
  userId?: string;
  subscriptionStatus?: string;
  keyId?: string;
  keyName?: string;
  scopes?: string[];
  error?: string;
}

/**
 * Hash an API key using SHA-256 for secure storage/comparison
 */
function hashApiKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex");
}

/**
 * Extract the raw API key from request headers.
 * Supports: Authorization: Bearer <key> and X-API-Key: <key>
 */
export function extractApiKey(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }

  const apiKeyHeader = request.headers.get("x-api-key");
  if (apiKeyHeader) {
    return apiKeyHeader.trim();
  }

  return null;
}

/**
 * Validate an API key from the request.
 * Returns { valid, userId, subscriptionStatus, keyId, keyName, scopes } or { valid: false, error }.
 */
export function validateApiKey(request: Request): ApiKeyAuthResult {
  const apiKey = extractApiKey(request);

  if (!apiKey) {
    return { valid: false, error: "No API key provided" };
  }

  // API keys are expected to be in the format: sk_live_<random> or sk_test_<random>
  // We hash the provided key and look it up in the database
  const keyHash = hashApiKey(apiKey);

  // Note: This is synchronous but prisma queries are async.
  // We return a result that the caller must await. Since this function is used
  // in async route handlers, we make it async-compatible by returning a promise-like
  // structure. Actually, let's make this properly async.
  throw new Error("validateApiKey is synchronous placeholder - use validateApiKeyAsync instead");
}

/**
 * Async version of validateApiKey that queries the database.
 */
export async function validateApiKeyAsync(request: Request): Promise<ApiKeyAuthResult> {
  const apiKey = extractApiKey(request);

  if (!apiKey) {
    return { valid: false, error: "No API key provided" };
  }

  const keyHash = hashApiKey(apiKey);

  const apiKeyRecord = await prisma.apiKey.findFirst({
    where: { keyHash },
    include: { user: { include: { subscription: true } } },
  });

  if (!apiKeyRecord) {
    return { valid: false, error: "Invalid API key" };
  }

  if (apiKeyRecord.revokedAt) {
    return { valid: false, error: "API key has been revoked" };
  }

  if (apiKeyRecord.expiresAt && apiKeyRecord.expiresAt < new Date()) {
    return { valid: false, error: "API key has expired" };
  }

  // Update last used timestamp
  await prisma.apiKey.update({
    where: { id: apiKeyRecord.id },
    data: { lastUsedAt: new Date() },
  });

  const subscriptionStatus = apiKeyRecord.user.subscription?.status || "FREE";

  return {
    valid: true,
    userId: apiKeyRecord.userId,
    subscriptionStatus,
    keyId: apiKeyRecord.id,
    keyName: apiKeyRecord.name,
    scopes: apiKeyRecord.scopes,
  };
}

/**
 * Generate a new API key string and its hash.
 * Returns the raw key (to show to user once) and the hash (to store).
 */
export function generateApiKey(name: string): { rawKey: string; keyHash: string; keyPrefix: string } {
  const rawKey = `sk_live_${crypto.randomBytes(32).toString("hex")}`;
  const keyHash = hashApiKey(rawKey);
  const keyPrefix = rawKey.slice(0, 8);
  return { rawKey, keyHash, keyPrefix };
}
