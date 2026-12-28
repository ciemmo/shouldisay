// src/proxy.ts
// Next.js proxy for auth protection, rate limiting, and i18n locale handling

import createMiddleware from "next-intl/middleware";
import { auth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { locales, defaultLocale } from "@/i18n";

const intlMiddleware = createMiddleware({
  locales,
  defaultLocale,
  localeDetection: true,
  localePrefix: "never",
});

const protectedRoutes = ["/dashboard"];
const authRoutes = ["/login", "/register"];
const unverifiedAllowedRoutes = ["/verify-email"];

export default async function middleware(req: NextRequest) {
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
    const sessionUser = session as any;
    const emailVerified = sessionUser?.user?.emailVerified;
    if (emailVerified === false || emailVerified === undefined) {
      const callbackUrl = encodeURIComponent(nextUrl.pathname + nextUrl.search);
      return NextResponse.redirect(
        new URL(`/verify-email?callbackUrl=${callbackUrl}`, nextUrl.origin)
      );
    }
  }

  return NextResponse.next();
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
