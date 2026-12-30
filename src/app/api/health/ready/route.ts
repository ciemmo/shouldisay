// src/app/api/health/ready/route.ts
// Readiness probe - checks all critical dependencies to determine if the
// application is ready to serve traffic. Used by orchestrators for traffic routing.
// Returns 200 if all required dependencies are healthy, 503 otherwise.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getRedis, isRedisAvailable } from "@/lib/redis";
import { getSystemHealth } from "@/lib/ml/health";
import { getStripe } from "@/lib/stripe";

interface DependencyStatus {
  name: string;
  required: boolean;
  healthy: boolean;
  degraded: boolean;
  message: string;
  latencyMs?: number;
}

async function checkDatabase(): Promise<DependencyStatus> {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      name: "database",
      required: true,
      healthy: true,
      degraded: false,
      message: "Connected",
      latencyMs: Date.now() - start,
    };
  } catch (error) {
    return {
      name: "database",
      required: true,
      healthy: false,
      degraded: false,
      message: error instanceof Error ? error.message : "Unknown database error",
      latencyMs: Date.now() - start,
    };
  }
}

async function checkRedis(): Promise<DependencyStatus> {
  const start = Date.now();
  try {
    const redis = getRedis();
    if (!redis || !isRedisAvailable()) {
      return {
        name: "redis",
        required: false,
        healthy: true,
        degraded: true,
        message: "Not configured - using in-memory fallback",
        latencyMs: Date.now() - start,
      };
    }
    const pong = await redis.ping();
    if (pong === "PONG") {
      return {
        name: "redis",
        required: false,
        healthy: true,
        degraded: false,
        message: "Connected",
        latencyMs: Date.now() - start,
      };
    }
    return {
      name: "redis",
      required: false,
      healthy: false,
      degraded: true,
      message: "Unexpected ping response - using in-memory fallback",
      latencyMs: Date.now() - start,
    };
  } catch (error) {
    return {
      name: "redis",
      required: false,
      healthy: false,
      degraded: true,
      message: `Unavailable - using in-memory fallback (${error instanceof Error ? error.message : "unknown error"})`,
      latencyMs: Date.now() - start,
    };
  }
}

async function checkStripe(): Promise<DependencyStatus> {
  const start = Date.now();
  try {
    const stripe = getStripe();
    // Lightweight check: verify the client is initialized and API key is configured
    // We don't make a live API call to avoid rate limits and latency in readiness checks
    if (!process.env.STRIPE_SECRET_KEY) {
      return {
        name: "stripe",
        required: false,
        healthy: false,
        degraded: true,
        message: "STRIPE_SECRET_KEY not configured - billing features unavailable",
        latencyMs: Date.now() - start,
      };
    }
    // Verify the client can be constructed (already done by getStripe)
    return {
      name: "stripe",
      required: false,
      healthy: true,
      degraded: false,
      message: "Configured",
      latencyMs: Date.now() - start,
    };
  } catch (error) {
    return {
      name: "stripe",
      required: false,
      healthy: false,
      degraded: true,
      message: `Unavailable - billing features degraded (${error instanceof Error ? error.message : "unknown error"})`,
      latencyMs: Date.now() - start,
    };
  }
}

async function checkMLModels(): Promise<DependencyStatus> {
  const start = Date.now();
  try {
    const health = await getSystemHealth();
    const modelCount = health.models.length;
    const healthyCount = health.models.filter((m) => m.status === "healthy").length;
    const degradedCount = health.models.filter((m) => m.status === "degraded").length;
    const unhealthyCount = health.models.filter((m) => m.status === "unhealthy").length;

    if (unhealthyCount > 0) {
      return {
        name: "ml_models",
        required: false,
        healthy: false,
        degraded: true,
        message: `${unhealthyCount} model(s) unhealthy, ${degradedCount} degraded, ${healthyCount}/${modelCount} healthy - rule-based fallback active`,
        latencyMs: Date.now() - start,
      };
    }
    if (degradedCount > 0) {
      return {
        name: "ml_models",
        required: false,
        healthy: true,
        degraded: true,
        message: `${degradedCount} model(s) degraded, ${healthyCount}/${modelCount} healthy`,
        latencyMs: Date.now() - start,
      };
    }
    return {
      name: "ml_models",
      required: false,
      healthy: true,
      degraded: false,
      message: `${healthyCount}/${modelCount} models healthy`,
      latencyMs: Date.now() - start,
    };
  } catch (error) {
    return {
      name: "ml_models",
      required: false,
      healthy: false,
      degraded: true,
      message: `Health check failed - rule-based fallback active (${error instanceof Error ? error.message : "unknown error"})`,
      latencyMs: Date.now() - start,
    };
  }
}

export async function GET() {
  const start = Date.now();

  // Run all dependency checks in parallel
  const [database, redis, stripe, mlModels] = await Promise.all([
    checkDatabase(),
    checkRedis(),
    checkStripe(),
    checkMLModels(),
  ]);

  const dependencies = [database, redis, stripe, mlModels];

  // Required dependencies must all be healthy
  const requiredFailed = dependencies.filter((d) => d.required && !d.healthy);
  // Degraded: optional dependencies that are down, or required deps in degraded state
  const degradedCount = dependencies.filter((d) => d.degraded).length;

  const ready = requiredFailed.length === 0;
  const status = ready ? (degradedCount > 0 ? "degraded" : "healthy") : "unhealthy";

  const response = {
    status,
    ready,
    timestamp: new Date().toISOString(),
    totalLatencyMs: Date.now() - start,
    dependencies,
    degradation: {
      database: database.degraded || !database.healthy
        ? "Read/write operations will fail"
        : "None",
      redis: redis.degraded
        ? "Falling back to in-memory rate limiting and caching (single-instance only)"
        : "None",
      stripe: stripe.degraded
        ? "Checkout, portal, and webhooks unavailable"
        : "None",
      mlModels: mlModels.degraded || !mlModels.healthy
        ? "Rule-based heuristic analysis active (reduced accuracy)"
        : "None",
    },
  };

  return NextResponse.json(response, {
    status: ready ? 200 : 503,
  });
}
