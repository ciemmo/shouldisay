// src/proxy.ts
// Next.js proxy for auth protection, rate limiting, i18n locale handling,
// distributed tracing, and request logging

import createMiddleware from "next-intl/middleware";
import { auth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { locales, defaultLocale } from "@/i18n";
import { logger, logRequest } from "@/lib/logger";
import { incrementCounter, observeHistogram } from "@/lib/monitoring";

const intlMiddleware = createMiddleware({
  locales,
  defaultLocale,
  localeDetection: true,
  localePrefix: "never",
});

const protectedRoutes = ["/dashboard"];
const authRoutes = ["/login", "/register"];
const unverifiedAllowedRoutes = ["/verify-email"];

// Paths to skip detailed logging for
const SKIP_LOG_PATHS = ["/api/health", "/api/analytics", "/_next/static", "/favicon.ico"];

export default async function middleware(req: NextRequest) {
  const startTime = Date.now();

  // Generate trace ID for distributed tracing
  const traceId = req.headers.get("x-trace-id") || crypto.randomUUID();
  const { pathname } = req.nextUrl;

  // Create child logger with request context
  const requestLogger = logger.child({
    requestId: traceId,
    path: pathname,
    method: req.method,
  });

  // Attach trace ID to request headers for downstream services
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-trace-id", traceId);

  const shouldSkip = SKIP_LOG_PATHS.some(p => pathname.startsWith(p));

  if (!shouldSkip) {
    requestLogger.debug("Request started", {
      type: "request_start",
      userAgent: req.headers.get("user-agent"),
      ip: req.headers.get("x-forwarded-for") || "unknown",
    });
  }

  // Run next-intl middleware first for locale handling
  const intlResponse = intlMiddleware(req);
  if (intlResponse.status !== 200) {
    return intlResponse;
  }

  const session = await auth();
  const { nextUrl } = req;
  const isLoggedIn = !!session;
  const isProtected = protectedRoutes.some(
    (route) =>
      nextUrl.pathname === route || nextUrl.pathname.startsWith(`${route}/`)
  );
  const isAuthRoute = authRoutes.some((route) =>
    nextUrl.pathname.startsWith(route)
  );
  const isUnverifiedAllowed = unverifiedAllowedRoutes.some(
    (route) =>
      nextUrl.pathname === route || nextUrl.pathname.startsWith(`${route}/`)
  );

  // Redirect unauthenticated users from protected routes to login
  if (isProtected && !isLoggedIn) {
    const callbackUrl = encodeURIComponent(nextUrl.pathname + nextUrl.search);
    return NextResponse.redirect(
      new URL(`/login?callbackUrl=${callbackUrl}`, nextUrl.origin)
    );
  }

  // Redirect authenticated users away from auth pages
  if (isAuthRoute && isLoggedIn) {
    const callbackUrl = nextUrl.searchParams.get("callbackUrl") || "/dashboard/analyze";
    return NextResponse.redirect(new URL(callbackUrl, nextUrl.origin));
  }

  // Redirect unverified users from protected routes to verify-email
  if (isProtected && isLoggedIn && !isUnverifiedAllowed) {
    const sessionUser = session as unknown as { user?: { emailVerified?: boolean | null | undefined } };
    const emailVerified = sessionUser?.user?.emailVerified;
    if (emailVerified === false || emailVerified === undefined) {
      const callbackUrl = encodeURIComponent(nextUrl.pathname + nextUrl.search);
      return NextResponse.redirect(
        new URL(`/verify-email?callbackUrl=${callbackUrl}`, nextUrl.origin)
      );
    }
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  // Attach trace ID to response headers
  response.headers.set("x-trace-id", traceId);
  response.headers.set("access-control-expose-headers", "x-trace-id");

  // Log request completion
  const duration = Date.now() - startTime;
  const statusCode = response.status;

  if (!shouldSkip) {
    logRequest(req.method, pathname, statusCode, duration, {
      requestId: traceId,
      type: "http_request_complete",
    });

    // Record metrics
    incrementCounter("http_requests_total", 1, {
      method: req.method,
      path: pathname,
      status: String(statusCode),
    });
    observeHistogram("http_request_duration_ms", duration, {
      method: req.method,
      path: pathname,
    });
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public files
     */
    "/((?!api|_next/static|_next/image|favicon.ico|.*\.png$).*)",
  ],
};
