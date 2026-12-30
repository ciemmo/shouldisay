// src/app/api/health/route.ts
// Comprehensive health check endpoint with detailed ML model status,
// dependency checks (DB, Redis, Stripe), and graceful degradation info.

import { NextResponse } from "next/server";
import { getSystemHealth, healthChecker, circuitBreakers } from "@/lib/ml/health";
import { getCacheStats, getModelSizes, getQuantizationInfo, clearCaches } from "@/lib/ml/cache";
import { getPipeline, preloadModels } from "@/lib/ml/models/registry";
import { warmupCrossEncoder } from "@/lib/ml/classifiers/crossEncoder";
import { prisma } from "@/lib/db";
import { getRedis, isRedisAvailable } from "@/lib/redis";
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

export async function GET() {
  const start = Date.now();

  try {
    // ML model health (comprehensive existing check)
    const systemHealth = await getSystemHealth();

    // Dependency checks
    const [database, redis, stripe] = await Promise.all([
      checkDatabase(),
      checkRedis(),
      checkStripe(),
    ]);

    const cacheStats = getCacheStats();
    const modelSizes = getModelSizes();
    const quantizationInfo = getQuantizationInfo();

    const dependencies = [database, redis, stripe];
    const requiredFailed = dependencies.filter((d) => d.required && !d.healthy);
    const degradedCount = dependencies.filter((d) => d.degraded).length;
    const mlDegraded = systemHealth.models.some((m) => m.status === "degraded" || m.status === "unhealthy");

    const mlDegradedCount = systemHealth.models.filter(
      (m) => m.status === "degraded" || m.status === "unhealthy"
    ).length;

    // Determine overall status
    // Database is required - if it fails, system is unhealthy
    let overallStatus: "healthy" | "degraded" | "unhealthy" = systemHealth.status;
    if (!database.healthy) overallStatus = "unhealthy";
    else if (overallStatus === "healthy" && (degradedCount > 0 || mlDegraded)) overallStatus = "degraded";

    const status = overallStatus;

    return NextResponse.json({
      status,
      timestamp: new Date().toISOString(),
      totalLatencyMs: Date.now() - start,
      // ML models
      models: systemHealth.models,
      checks: systemHealth.checks,
      // Dependencies
      dependencies,
      // Graceful degradation info
      degradation: {
        database: database.degraded || !database.healthy
          ? "Read/write operations will fail - system unavailable"
          : "None",
        redis: redis.degraded
          ? "Falling back to in-memory rate limiting and caching (single-instance only)"
          : "None",
        stripe: stripe.degraded
          ? "Checkout, portal, and webhooks unavailable - billing features degraded"
          : "None",
        mlModels: mlDegraded
          ? `${mlDegradedCount} model(s) unhealthy or degraded - rule-based heuristic analysis active (reduced accuracy)`
          : "None",
      },
      // Cache info
      cache: {
        analysis: cacheStats.analysis,
        modelOutput: cacheStats.modelOutput,
      },
      modelSizes,
      quantization: quantizationInfo,
      uptime: process.uptime(),
      memory: {
        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        percent: Math.round(
          (process.memoryUsage().heapUsed / process.memoryUsage().heapTotal) * 100
        ),
      },
    }, {
      status: status === "healthy" ? 200 : status === "degraded" ? 200 : 503
    });
  } catch (error) {
    console.error("[HEALTH] Health check failed:", error);
    return NextResponse.json({
      status: "unhealthy",
      timestamp: new Date().toISOString(),
      error: error instanceof Error ? error.message : "Unknown error",
    }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { action } = body;

    switch (action) {
      case "preload": {
        console.log("[HEALTH] Manual model preload requested");
        await preloadModels();
        return NextResponse.json({ success: true, message: "Models preloaded" });
      }
      case "clear_cache": {
        clearCaches();
        return NextResponse.json({ success: true, message: "Caches cleared" });
      }
      case "reset_circuits": {
        // Reset all circuit breakers
        for (const [_, breaker] of circuitBreakers) {
          breaker.reset();
        }
        return NextResponse.json({ success: true, message: "Circuit breakers reset" });
      }
      case "warmup": {
        await warmupCrossEncoder();
        return NextResponse.json({ success: true, message: "Cross-encoder warmed up" });
      }
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    console.error("[HEALTH] Admin action failed:", error);
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Unknown error",
    }, { status: 500 });
  }
}
