// src/app/api/health/route.ts
// Health check endpoint with detailed ML model status

import { NextResponse } from "next/server";
import { getSystemHealth, healthChecker, circuitBreakers } from "@/lib/ml/health";
import { getCacheStats, getModelSizes, getQuantizationInfo, clearCaches } from "@/lib/ml/cache";
import { getPipeline, preloadModels } from "@/lib/ml/models/registry";
import { warmupCrossEncoder } from "@/lib/ml/classifiers/crossEncoder";

export async function GET() {
  try {
    // Run comprehensive health checks
    const systemHealth = await getSystemHealth();
    const cacheStats = getCacheStats();
    const modelSizes = getModelSizes();
    const quantizationInfo = getQuantizationInfo();

    // Overall status
    const status = systemHealth.status;

    return NextResponse.json({
      status,
      timestamp: new Date().toISOString(),
      models: systemHealth.models,
      checks: systemHealth.checks,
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
        percent: Math.round((process.memoryUsage().heapUsed / process.memoryUsage().heapTotal) * 100),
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