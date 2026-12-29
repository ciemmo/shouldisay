// src/app/api/metrics/route.ts
// System metrics endpoint - Prometheus-compatible format
// Admin-only: exposes counters, gauges, histograms, and recent metric points

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getMetrics } from "@/lib/monitoring";

export const dynamic = "force-dynamic";

function isAdmin(email: string | null | undefined): boolean {
  const adminEmails = process.env.ADMIN_EMAILS?.split(",").map(e => e.trim().toLowerCase()) || [];
  return !!email && adminEmails.includes(email.toLowerCase());
}

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.email || !isAdmin(session.user.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const format = searchParams.get("format"); // "prometheus" or "json"

    const metrics = getMetrics();

    if (format === "json") {
      return NextResponse.json({
        counters: metrics.counters,
        gauges: metrics.gauges,
        histograms: metrics.histograms,
        recentMetrics: metrics.recentMetrics,
        timestamp: new Date().toISOString(),
      });
    }

    // Default: Prometheus text format
    const prometheusText = [
      "# HELP http_requests_total Total HTTP requests",
      "# TYPE http_requests_total counter",
      metrics.counters,
      "",
      "# HELP http_request_duration_ms HTTP request duration in milliseconds",
      "# TYPE http_request_duration_ms histogram",
      metrics.histograms,
      "",
      "# HELP system_gauge System gauge metrics",
      "# TYPE system_gauge gauge",
      metrics.gauges,
      "",
    ].join("\n");

    return new NextResponse(prometheusText, {
      headers: {
        "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
      },
    });
  } catch (error) {
    console.error("[METRICS] Error:", error);
    return NextResponse.json({ error: "Failed to fetch metrics" }, { status: 500 });
  }
}
