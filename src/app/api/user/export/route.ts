// src/app/api/user/export/route.ts
// GDPR data export endpoint
// Exports all personal data associated with the authenticated user as a JSON file.
//
// Right of access / data portability (GDPR Article 15 & 20):
// Users can request a copy of all personal data we hold about them.
//
// Response: application/json downloadable file containing all user data categories.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;

    // Fetch all user data in parallel
    const [
      user,
      analyses,
      subscription,
      usage,
      accounts,
      sessions,
      devices,
      auditLogs,
      feedbackEvents,
      apiKeys,
    ] = await Promise.all([
      // Core user profile
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
          emailVerified: true,
          theme: true,
          language: true,
          emailNotifications: true,
          analysisDefaults: true,
          avatarUrl: true,
          lastLoginAt: true,
          lastLoginIp: true,
          failedLoginAttempts: true,
          lockedUntil: true,
          createdAt: true,
          updatedAt: true,
        },
      }),

      // All analyses (input text, verdicts, categories, feedback, explanations)
      prisma.analysis.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          inputText: true,
          inputHash: true,
          verdict: true,
          confidence: true,
          severity: true,
          categories: true,
          feedback: true,
          explanation: true,
          contextAnalysis: true,
          modelVersion: true,
          processingTime: true,
          charCount: true,
          isConversation: true,
          createdAt: true,
          updatedAt: true,
        },
      }),

      // Subscription
      prisma.subscription.findUnique({
        where: { userId },
        select: {
          id: true,
          stripeCustomerId: true,
          stripeSubscriptionId: true,
          stripePriceId: true,
          status: true,
          currentPeriodEnd: true,
          cancelAtPeriodEnd: true,
          createdAt: true,
          updatedAt: true,
        },
      }),

      // Usage stats
      prisma.usageStats.findUnique({
        where: { userId },
        select: {
          id: true,
          analysesThisMonth: true,
          charsThisMonth: true,
          lastResetDate: true,
          createdAt: true,
          updatedAt: true,
        },
      }),

      // OAuth / external accounts
      prisma.account.findMany({
        where: { userId },
        select: {
          id: true,
          type: true,
          provider: true,
          providerAccountId: true,
          token_type: true,
          scope: true,
        },
      }),

      // Sessions (device info, IP, last active)
      prisma.session.findMany({
        where: { userId },
        select: {
          id: true,
          deviceId: true,
          deviceName: true,
          deviceType: true,
          browser: true,
          os: true,
          ipAddress: true,
          country: true,
          lastActiveAt: true,
          expires: true,
          revokedAt: true,
        },
      }),

      // Trusted devices
      prisma.device.findMany({
        where: { userId },
        select: {
          id: true,
          deviceId: true,
          name: true,
          type: true,
          browser: true,
          os: true,
          ipAddress: true,
          country: true,
          trusted: true,
          lastSeenAt: true,
          createdAt: true,
        },
      }),

      // Audit logs (security-relevant actions)
      prisma.auditLog.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          action: true,
          ipAddress: true,
          userAgent: true,
          metadata: true,
          createdAt: true,
        },
      }),

      // Feedback events (user feedback on analyses)
      prisma.feedbackEvent.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          analysisId: true,
          type: true,
          category: true,
          originalText: true,
          editedText: true,
          suggestionId: true,
          metadata: true,
          createdAt: true,
        },
      }),

      // API keys (prefix only - never expose full keys)
      prisma.apiKey.findMany({
        where: { userId },
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          scopes: true,
          lastUsedAt: true,
          expiresAt: true,
          revokedAt: true,
          createdAt: true,
        },
      }),
    ]);

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const exportData = {
      exportedAt: new Date().toISOString(),
      user: user,
      analyses: analyses,
      subscription: subscription,
      usage: usage,
      accounts: accounts,
      sessions: sessions,
      devices: devices,
      auditLogs: auditLogs,
      feedbackEvents: feedbackEvents,
      apiKeys: apiKeys,
    };

    const json = JSON.stringify(exportData, null, 2);
    const filename = `shouldisay-data-export-${userId}-${new Date().toISOString().slice(0, 10)}.json`;

    return new NextResponse(json, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Data export error:", error);
    return NextResponse.json({ error: "Failed to export data" }, { status: 500 });
  }
}
