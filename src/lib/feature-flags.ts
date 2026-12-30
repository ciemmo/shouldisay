// src/lib/feature-flags.ts
// Feature flag system for gradual rollout and safe deployments.
// Supports: default flags, environment variable overrides, percentage-based rollout.

export type FeatureFlagName =
  | "ml-cross-encoder"
  | "ml-sarcasm-detection"
  | "ml-meta-classifier"
  | "ab-testing"
  | "batch-analysis"
  | "public-api"
  | "two-factor-auth"
  | "email-verification"
  | "audit-logging"
  | "device-trust"
  | "rate-limiting"
  | "analytics-dashboard";

export interface FeatureFlagConfig {
  /** Default state when no override is present */
  defaultEnabled: boolean;
  /** Description of what the flag controls */
  description: string;
  /** Percentage of users for gradual rollout (0-100). Only applies when defaultEnabled is true. */
  rolloutPercentage?: number;
  /** Whether this flag is safe to enable in production */
  productionSafe: boolean;
}

/**
 * Registry of all feature flags with their configurations.
 * Add new flags here when introducing new functionality that needs gating.
 */
export const FEATURE_FLAGS: Record<FeatureFlagName, FeatureFlagConfig> = {
  "ml-cross-encoder": {
    defaultEnabled: false,
    description: "Cross-encoder model for category scoring (performance intensive)",
    rolloutPercentage: 0,
    productionSafe: false,
  },
  "ml-sarcasm-detection": {
    defaultEnabled: true,
    description: "Dedicated sarcasm/irony detection model",
    rolloutPercentage: 100,
    productionSafe: true,
  },
  "ml-meta-classifier": {
    defaultEnabled: true,
    description: "Learned meta-classifier ensemble for severity scoring",
    rolloutPercentage: 100,
    productionSafe: true,
  },
  "ab-testing": {
    defaultEnabled: false,
    description: "A/B testing framework for analysis pipeline variants",
    rolloutPercentage: 0,
    productionSafe: false,
  },
  "batch-analysis": {
    defaultEnabled: false,
    description: "Batch analysis API endpoint for multiple texts",
    rolloutPercentage: 0,
    productionSafe: false,
  },
  "public-api": {
    defaultEnabled: false,
    description: "Public API with API key authentication",
    rolloutPercentage: 0,
    productionSafe: false,
  },
  "two-factor-auth": {
    defaultEnabled: true,
    description: "Two-factor authentication (TOTP) for accounts",
    rolloutPercentage: 100,
    productionSafe: true,
  },
  "email-verification": {
    defaultEnabled: true,
    description: "Email verification flow on registration",
    rolloutPercentage: 100,
    productionSafe: true,
  },
  "audit-logging": {
    defaultEnabled: true,
    description: "Security audit logging for admin and user actions",
    rolloutPercentage: 100,
    productionSafe: true,
  },
  "device-trust": {
    defaultEnabled: true,
    description: "Device fingerprinting and trust management",
    rolloutPercentage: 100,
    productionSafe: true,
  },
  "rate-limiting": {
    defaultEnabled: true,
    description: "Rate limiting on auth and API endpoints",
    rolloutPercentage: 100,
    productionSafe: true,
  },
  "analytics-dashboard": {
    defaultEnabled: true,
    description: "Analytics dashboard with usage stats and insights",
    rolloutPercentage: 100,
    productionSafe: true,
  },
};

/**
 * Check if a feature flag is enabled.
 * Resolution order:
 *   1. Environment variable override: FF_<FLAG_NAME>="true"/"false"
 *   2. Percentage-based rollout (if defaultEnabled and rolloutPercentage < 100)
 *   3. Default enabled state
 *
 * For percentage rollout, we hash a stable identifier (userId or sessionId)
 * to deterministically assign users to the rollout group.
 */
export function isFeatureEnabled(
  flagName: FeatureFlagName,
  options: { userId?: string; sessionId?: string } = {}
): boolean {
  const config = FEATURE_FLAGS[flagName];
  if (!config) return false;

  // 1. Environment variable override (highest priority)
  const envVar = `FF_${flagName.replace(/-/g, "_").toUpperCase()}`;
  const envValue = process.env[envVar];
  if (envValue !== undefined) {
    return envValue === "true" || envValue === "1";
  }

  // 2. If not enabled by default, it's off (unless env override)
  if (!config.defaultEnabled) return false;

  // 3. Percentage-based rollout
  if (config.rolloutPercentage && config.rolloutPercentage < 100) {
    const identifier = options.userId ?? options.sessionId ?? "anonymous";
    const hash = stableHash(identifier);
    const bucket = hash % 100;
    return bucket < config.rolloutPercentage;
  }

  // 4. Fully rolled out
  return true;
}

/**
 * Check if a feature flag is enabled for the current request context.
 * Reads userId/sessionId from headers if available (server-side).
 */
export function isFeatureEnabledForRequest(
  flagName: FeatureFlagName,
  headers: { get: (name: string) => string | null }
): boolean {
  const userId = headers.get("x-user-id") ?? undefined;
  const sessionId = headers.get("x-session-id") ?? undefined;
  return isFeatureEnabled(flagName, { userId, sessionId });
}

/**
 * Get all feature flag states for debugging/admin UI.
 */
export function getAllFeatureFlags(options: { userId?: string; sessionId?: string } = {}): Record<
  FeatureFlagName,
  { enabled: boolean; config: FeatureFlagConfig }
> {
  const result: Record<string, { enabled: boolean; config: FeatureFlagConfig }> = {};
  for (const [name, config] of Object.entries(FEATURE_FLAGS)) {
    result[name] = {
      enabled: isFeatureEnabled(name as FeatureFlagName, options),
      config,
    };
  }
  return result as Record<FeatureFlagName, { enabled: boolean; config: FeatureFlagConfig }>;
}

/**
 * Get environment variable overrides currently in effect.
 */
export function getEnvOverrides(): Record<string, string> {
  const overrides: Record<string, string> = {};
  for (const flagName of Object.keys(FEATURE_FLAGS)) {
    const envVar = `FF_${flagName.replace(/-/g, "_").toUpperCase()}`;
    const value = process.env[envVar];
    if (value !== undefined) {
      overrides[envVar] = value;
    }
  }
  return overrides;
}

/**
 * Stable hash function for deterministic bucket assignment.
 * Same input always produces same output.
 */
function stableHash(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    const char = input.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32-bit integer
  }
  return Math.abs(hash);
}
