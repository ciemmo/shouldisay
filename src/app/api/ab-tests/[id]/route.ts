// src/app/api/ab-tests/[id]/route.ts
// A/B Testing experiment detail - admin only
// GET: Get experiment by ID with assignments and results count
// PATCH: Update experiment (status, config)
// DELETE: Delete experiment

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

const updateExperimentSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().min(1).max(1000).optional(),
  status: z.enum(["draft", "running", "paused", "completed"]).optional(),
  variants: z
    .array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1).max(100),
        weight: z.number().min(0).max(1),
        config: z.record(z.unknown()).default({}),
      })
    )
    .min(2)
    .max(10)
    .optional(),
  targetMetric: z.enum(["verdict_accuracy", "user_satisfaction", "engagement", "severity_calibration"]).optional(),
  minimumSampleSize: z.number().min(10).max(100000).optional(),
  confidenceLevel: z.number().min(0.8).max(0.999).optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session?.user?.email || !isAdmin(session.user.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const experiment = await prisma.experiment.findUnique({
      where: { id },
      include: {
        assignments: {
          include: {
            user: { select: { id: true, email: true, name: true } },
          },
          orderBy: { assignedAt: "desc" },
          take: 50,
        },
        _count: {
          select: { assignments: true, results: true },
        },
      },
    });

    if (!experiment) {
      return NextResponse.json({ error: "Experiment not found" }, { status: 404 });
    }

    return NextResponse.json({ experiment });
  } catch (error) {
    console.error("Get experiment error:", error);
    return NextResponse.json(
      { error: "Failed to get experiment" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session?.user?.email || !isAdmin(session.user.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const existing = await prisma.experiment.findUnique({
      where: { id },
    });

    if (!existing) {
      return NextResponse.json({ error: "Experiment not found" }, { status: 404 });
    }

    const body = await request.json();
    const validated = updateExperimentSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: "Invalid input", details: validated.error.flatten() },
        { status: 400 }
      );
    }

    const { name, description, status, variants, targetMetric, minimumSampleSize, confidenceLevel } = validated.data;

    // If variants are being updated, validate weights
    let variantsToSave = variants;
    if (variants) {
      const totalWeight = variants.reduce((sum, v) => sum + v.weight, 0);
      if (Math.abs(totalWeight - 1.0) > 0.01) {
        return NextResponse.json(
          { error: `Variant weights must sum to 1.0, got ${totalWeight.toFixed(2)}` },
          { status: 400 }
        );
      }
      const variantIds = variants.map(v => v.id);
      if (new Set(variantIds).size !== variantIds.length) {
        return NextResponse.json(
          { error: "Variant IDs must be unique" },
          { status: 400 }
        );
      }
      variantsToSave = variants.map(v => ({
        id: v.id,
        name: v.name,
        weight: v.weight,
        config: v.config,
      }));
    }

    // If starting an experiment, set startDate
    const dataToUpdate: Record<string, unknown> = {};
    if (name !== undefined) dataToUpdate.name = name;
    if (description !== undefined) dataToUpdate.description = description;
    if (status !== undefined) dataToUpdate.status = status;
    if (variantsToSave !== undefined) dataToUpdate.variants = (variantsToSave as unknown) as Prisma.InputJsonValue;
    if (targetMetric !== undefined) dataToUpdate.targetMetric = targetMetric;
    if (minimumSampleSize !== undefined) dataToUpdate.minimumSampleSize = minimumSampleSize;
    if (confidenceLevel !== undefined) dataToUpdate.confidenceLevel = confidenceLevel;

    if (status === "running" && existing.status !== "running") {
      dataToUpdate.startDate = new Date();
    }
    if (status === "completed" && existing.status !== "completed") {
      dataToUpdate.endDate = new Date();
    }

    const experiment = await prisma.experiment.update({
      where: { id },
      data: dataToUpdate,
    });

    await createAuditLog({
      userId: session.user.id,
      action: AuditActions.SETTINGS_UPDATED,
      metadata: { action: "experiment_updated", experimentId: experiment.id, changes: Object.keys(dataToUpdate) },
    });

    return NextResponse.json({ experiment });
  } catch (error) {
    console.error("Update experiment error:", error);
    return NextResponse.json(
      { error: "Failed to update experiment" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session?.user?.email || !isAdmin(session.user.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const existing = await prisma.experiment.findUnique({
      where: { id },
      include: {
        _count: { select: { assignments: true, results: true } },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Experiment not found" }, { status: 404 });
    }

    // Don't allow deleting running experiments
    if (existing.status === "running") {
      return NextResponse.json(
        { error: "Cannot delete a running experiment. Pause or complete it first." },
        { status: 400 }
      );
    }

    await prisma.experiment.delete({
      where: { id },
    });

    await createAuditLog({
      userId: session.user.id,
      action: AuditActions.SETTINGS_UPDATED,
      metadata: { action: "experiment_deleted", experimentId: id, name: existing.name },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete experiment error:", error);
    return NextResponse.json(
      { error: "Failed to delete experiment" },
      { status: 500 }
    );
  }
}
