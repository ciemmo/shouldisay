// src/app/api/health/live/route.ts
// Liveness probe - returns 200 if the application process is running.
// Used by orchestrators (Kubernetes) to determine if a container should be restarted.
// This check should be fast and never depend on external services.

import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "alive",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
}
