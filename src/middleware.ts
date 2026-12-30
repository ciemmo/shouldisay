// src/middleware.ts
// Security headers middleware for ShouldISay
// Applies security headers to all responses including API routes
//
// Required environment variables:
//   NEXT_PUBLIC_APP_URL - Public URL of the app (for CSP connect-src)

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || "http://localhost:3000";

// Build Content Security Policy header
function buildCSP(isProduction: boolean): string {
  const directives: string[] = [
    "default-src 'self'",
    // Allow inline styles/scripts for Next.js dev and Tailwind v4
    isProduction
      ? "script-src 'self'"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    isProduction
      ? "style-src 'self'"
      : "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: https:",
    "connect-src 'self' " + APP_URL + " https://api.stripe.com https://api.resend.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Upgrade insecure requests in production
    isProduction ? "upgrade-insecure-requests" : "",
  ].filter(Boolean);

  return directives.join("; ");
}

export function middleware(request: NextRequest) {
  const response = NextResponse.next();
  const headers = new Headers(response.headers);
  const isProduction = process.env.NODE_ENV === "production";

  // Content Security Policy
  headers.set("Content-Security-Policy", buildCSP(isProduction));

  // Strict-Transport-Security (HSTS) — only in production over HTTPS
  if (isProduction) {
    headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload"
    );
  }

  // X-Frame-Options — prevent clickjacking
  headers.set("X-Frame-Options", "DENY");

  // X-Content-Type-Options — prevent MIME sniffing
  headers.set("X-Content-Type-Options", "nosniff");

  // Referrer-Policy — limit referrer information
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");

  // Permissions-Policy — disable sensitive browser features
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()"
  );

  // X-XSS-Protection — legacy XSS filter (defense in depth)
  headers.set("X-XSS-Protection", "1; mode=block");

  // Remove X-Powered-By header to avoid technology fingerprinting
  headers.delete("X-Powered-By");

  return new NextResponse(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)"],
};
