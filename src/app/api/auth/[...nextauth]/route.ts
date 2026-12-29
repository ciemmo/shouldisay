// src/app/api/auth/[...nextauth]/route.ts
// NextAuth API route handler with rate limiting

import { handlers } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { rateLimitMiddleware, RATE_LIMITS } from "@/lib/rate-limit";

export const GET = handlers.GET;

export async function POST(request: NextRequest) {
  // Rate limiting: 5 login attempts per 15 minutes per IP
  const rateLimit = await rateLimitMiddleware(request, RATE_LIMITS.LOGIN, "ip");
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": Math.ceil((rateLimit.resetTime - Date.now()) / 1000).toString() },
      }
    );
  }

  return handlers.POST(request);
}
