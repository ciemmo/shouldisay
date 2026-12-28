// src/app/api/openapi/route.ts
// Serves the OpenAPI 3.0 specification for the ShouldISay API

import { NextResponse } from "next/server";
import { OPENAPI_SPEC } from "@/lib/openapi.spec";

export async function GET() {
  return NextResponse.json(OPENAPI_SPEC);
}
