// src/app/api/analyze/batch/route.ts
// Batch analysis endpoint - analyze multiple texts in a single request
// Supports session auth and API key auth. Enforces tier-based quotas.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { z } from "zod";
import { analyzeText } from "@/lib/ml/pipeline";
import { getAllPresetAudiences } from "@/lib/ml/audience";
import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { rateLimitMiddleware, RATE_LIMITS } from "@/lib/rate-limit";
import { validateApiKeyAsync } from "@/lib/api-key";

// Batch input validation
const batchItemSchema = z.object({
  text: z.string().min(1).max(10000),
  conversationHistory: z.array(z.string()).max(10).optional(),
  audience: z.union([
    z.string(),
    z.object({
      id: z.string().optional(),
      name: z.string().min(1).max(100).optional(),
      type: z.literal("custom").optional(),
      description: z.string().max(500).optional(),
    }).optional(),
  ]).optional(),
  options: z.object({
    detailLevel: z.enum(["basic", "detailed"]).default("basic").optional(),
    includeSuggestions: z.boolean().default(true).optional(),
  }).optional(),
});

const batchSchema = z.object({
  items: z.array(batchItemSchema).min(1).max(20),
  audience: z.union([
    z.string(),
    z.object({
      id: z.string().optional(),
      name: z.string().min(1).max(100).optional(),
      type: z.literal("custom").optional(),
      description: z.string().max(500).optional(),
    }).optional(),
  ]).optional(),
  options: z.object({
    detailLevel: z.enum(["basic", "detailed"]).default("basic").optional(),
    includeSuggestions: z.boolean().default(true).optional(),
  }).optional(),
});

// Tier limits for batch (per-item and total)
const BATCH_TIER_LIMITS = {
  FREE: { maxItems: 5, maxTotalChars: 2500, detailLevel: "basic" as const, contextAnalysis: false },
  PRO: { maxItems: 20, maxTotalChars: 20000, detailLevel: "detailed" as const, contextAnalysis: true },
  ACTIVE: { maxItems: 20, maxTotalChars: 20000, detailLevel: "detailed" as const, contextAnalysis: true },
  PREMIUM: { maxItems: 50, maxTotalChars: 50000, detailLevel: "detailed" as const, contextAnalysis: true },
} as const;

const PRESET_AUDIENCE_IDS = getAllPresetAudiences().map(a => a.id);

export async function POST(request: NextRequest) {
  let sessionUserId: string | null = null;
  let subscriptionStatus: string = "FREE";

  try {
    // Attempt API key authentication first
    const apiKey = await validateApiKeyAsync(request);
    if (apiKey.valid) {
      sessionUserId = apiKey.userId!;
      subscriptionStatus = apiKey.subscriptionStatus || "FREE";
    } else {
      // Fall back to session auth
      const session = await auth();
      if (session?.user?.id) {
        sessionUserId = session.user.id;
        const sessionSubscriptionStatus = (session.user as unknown as { subscriptionStatus?: string }).subscriptionStatus;
        subscriptionStatus = sessionSubscriptionStatus || "FREE";
      } else {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    // Rate limit per user (API key or session user)
    const identifier = `batch:user:${sessionUserId}`;
    const rateLimit = await rateLimitMiddleware(request, RATE_LIMITS.GENERAL_API, "custom", identifier);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many requests", retryAfter: Math.ceil((rateLimit.resetTime - Date.now()) / 1000) },
        { status: 429, headers: { "Retry-After": Math.ceil((rateLimit.resetTime - Date.now()) / 1000).toString() } }
      );
    }

    // Parse and validate request
    const body = await request.json();
    const validated = batchSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: "Invalid input", details: validated.error.flatten() },
        { status: 400 }
      );
    }

    const { items, audience: globalAudience, options: globalOptions } = validated.data;

    // Get user from database
    const user = await prisma.user.findUnique({
      where: { id: sessionUserId! },
      include: { subscription: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Determine tier limits
    const limits = BATCH_TIER_LIMITS[subscriptionStatus as keyof typeof BATCH_TIER_LIMITS] || BATCH_TIER_LIMITS.FREE;

    // Enforce item count limit
    if (items.length > limits.maxItems) {
      return NextResponse.json(
        {
          error: `Batch limit exceeded. Your plan allows ${limits.maxItems} items per batch.`,
          limit: limits.maxItems,
          current: items.length,
        },
        { status: 400 }
      );
    }

    // Enforce total character limit
    const totalChars = items.reduce((sum, item) => sum + item.text.length, 0);
    if (totalChars > limits.maxTotalChars) {
      return NextResponse.json(
        {
          error: `Total character limit exceeded. Your plan allows ${limits.maxTotalChars} characters per batch.`,
          limit: limits.maxTotalChars,
          current: totalChars,
        },
        { status: 400 }
      );
    }

    // Validate global audience if provided
    if (globalAudience && typeof globalAudience === "string") {
      if (!PRESET_AUDIENCE_IDS.includes(globalAudience)) {
        return NextResponse.json(
          { error: `Invalid audience preset. Available: ${PRESET_AUDIENCE_IDS.join(", ")}` },
          { status: 400 }
        );
      }
    }

    // Process each item
    const results = [];
    const errors = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const audience = item.audience || globalAudience;
      const options = { ...globalOptions, ...item.options };

      try {
        // Resolve audience for analyzeText
        let resolvedAudience: string | undefined;
        if (audience) {
          if (typeof audience === "string") {
            resolvedAudience = audience;
          }
          // Custom audience objects are passed through; analyzeText's resolveAudience handles DEFAULT_AUDIENCE fallback
        }

        const result = await analyzeText({
          text: item.text,
          conversationHistory: limits.contextAnalysis ? item.conversationHistory : undefined,
          audience: resolvedAudience,
          userId: user.id,
        });

        // Save analysis to database
        const analysis = await prisma.analysis.create({
          data: {
            userId: user.id,
            inputText: item.text,
            inputHash: hashText(item.text),
            verdict: result.verdict,
            confidence: result.confidence,
            severity: { ...result.severity },
            categories: result.categories.map((category) => ({ ...category })),
            feedback: { ...result.feedback },
            explanation: result.explanation ? { ...result.explanation } : Prisma.DbNull,
            contextAnalysis: limits.contextAnalysis && result.contextAnalysis
              ? { ...result.contextAnalysis }
              : Prisma.DbNull,
            modelVersion: result.metadata.modelVersion,
            processingTime: result.metadata.processingTime,
            charCount: result.metadata.charCount,
            isConversation: !!item.conversationHistory?.length,
          },
        });

        results.push({
          index: i,
          id: analysis.id,
          verdict: result.verdict,
          confidence: result.confidence,
          severity: result.severity,
          categories: result.categories,
          feedback: options?.includeSuggestions !== false ? result.feedback : {
            explanation: result.feedback.explanation,
            suggestions: [],
          },
          contextAnalysis: limits.contextAnalysis ? result.contextAnalysis : undefined,
          metadata: {
            modelVersion: result.metadata.modelVersion,
            processingTime: result.metadata.processingTime,
            charCount: result.metadata.charCount,
          },
        });

        // Update usage stats
        await prisma.usageStats.upsert({
          where: { userId: user.id },
          create: {
            userId: user.id,
            analysesThisMonth: 1,
            charsThisMonth: item.text.length,
            lastResetDate: new Date(),
          },
          update: {
            analysesThisMonth: { increment: 1 },
            charsThisMonth: { increment: item.text.length },
          },
        });
      } catch (itemError) {
        errors.push({
          index: i,
          error: itemError instanceof Error ? itemError.message : "Analysis failed",
        });
      }
    }

    return NextResponse.json({
      total: items.length,
      successful: results.length,
      failed: errors.length,
      results,
      errors,
    });

  } catch (error) {
    console.error("Batch analysis error:", error);
    return NextResponse.json(
      { error: "Batch analysis failed. Please try again." },
      { status: 500 }
    );
  }
}

// Simple hash for deduplication
function hashText(text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}
