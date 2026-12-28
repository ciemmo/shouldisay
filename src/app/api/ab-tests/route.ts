// src/app/api/ab-tests/route.ts
// A/B Testing experiment management - admin only
// GET: List all experiments
// POST: Create a new experiment

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { createAuditLog, AuditActions } from "@/lib/audit";

function isAdmin(email: string | null | undefined): boolean {
  if (!email) return false;
  const adminEmails = process.env.ADMIN_EMAILS?.split(",").map(e => e.trim().toLowerCase()) || [];
  return adminEmails.includes(email.toLowerCase());
}

// Variant input schema
const experimentVariantInputSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(100),
  weight: z.number().min(0).max(1),
  config: z.record(z.unknown()).default({}),
});

// Experiment input schema
const createExperimentSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().min(1).max(1000),
  variants: z.array(experimentVariantInputSchema).min(2).max(10),
  targetMetric: z.enum(["verdict_accuracy", "user_satisfaction", "engagement", "severity_calibration"]),
  minimumSampleSize: z.number().min(10).max(100000).default(1000),
  confidenceLevel: z.number().min(0.8).max(0.999).default(0.95),
});

export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    if (!session?.user?.email || !isAdmin(session.user.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || undefined;
    const limit = Math.min(parseInt(searchParams.get("limit") || "50"), 100);
    const offset = parseInt(searchParams.get("offset") || "0");

    const experiments = await prisma.experiment.findMany({
      where: status ? { status } : undefined,
      include: {
        _count: {
          select: { assignments: true, results: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    });

    return NextResponse.json({
      experiments,
      limit,
      offset,
    });
  } catch (error) {
    console.error("List experiments error:", error);
    return NextResponse.json(
      { error: "Failed to list experiments" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session?.user?.email || !isAdmin(session.user.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const validated = createExperimentSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: "Invalid input", details: validated.error.flatten() },
        { status: 400 }
      );
    }

    const { name, description, variants, targetMetric, minimumSampleSize, confidenceLevel } = validated.data;

    // Validate variant weights sum to ~1.0
    const totalWeight = variants.reduce((sum, v) => sum + v.weight, 0);
    if (Math.abs(totalWeight - 1.0) > 0.01) {
      return NextResponse.json(
        { error: `Variant weights must sum to 1.0, got ${totalWeight.toFixed(2)}` },
        { status: 400 }
      );
    }

    // Validate unique variant IDs
    const variantIds = variants.map(v => v.id);
    if (new Set(variantIds).size !== variantIds.length) {
      return NextResponse.json(
        { error: "Variant IDs must be unique" },
        { status: 400 }
      );
    }

    const experiment = await prisma.experiment.create({
      data: {
        name,
        description,
        status: "draft",
        variants: (variants.map(v => ({
          id: v.id,
          name: v.name,
          weight: v.weight,
          config: v.config,
        })) as unknown) as Prisma.InputJsonValue,
        targetMetric,
        minimumSampleSize,
        confidenceLevel,
      },
    });

    await createAuditLog({
      userId: session.user.id,
      action: AuditActions.SETTINGS_UPDATED,
      metadata: { action: "experiment_created", experimentId: experiment.id, name },
    });

    return NextResponse.json({ experiment }, { status: 201 });
  } catch (error) {
    console.error("Create experiment error:", error);
    return NextResponse.json(
      { error: "Failed to create experiment" },
      { status: 500 }
    );
  }
}
