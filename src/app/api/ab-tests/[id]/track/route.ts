// src/app/api/ab-tests/[id]/track/route.ts
// A/B Testing metric tracking - records conversion metrics for experiment variants
// POST: Track a metric result for the current user's assigned variant

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { createAuditLog, AuditActions } from "@/lib/audit";

const trackSchema = z.object({
  metrics: z.record(z.number()),
  metadata: z.record(z.unknown()).optional(),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    const body = await request.json();
    const validated = trackSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        { error: "Invalid input", details: validated.error.flatten() },
        { status: 400 }
      );
    }

    const experiment = await prisma.experiment.findUnique({
      where: { id },
    });

    if (!experiment) {
      return NextResponse.json({ error: "Experiment not found" }, { status: 404 });
    }

    if (experiment.status !== "running") {
      return NextResponse.json(
        { error: "Experiment is not running" },
        { status: 400 }
      );
    }

    // Find the user's assignment to this experiment
    const assignment = await prisma.experimentAssignment.findFirst({
      where: {
        experimentId: id,
        userId: session.user.id,
      },
    });

    if (!assignment) {
      return NextResponse.json(
        { error: "User not assigned to this experiment" },
        { status: 404 }
      );
    }

    // Record the result
    const result = await prisma.experimentResult.create({
      data: {
        experimentId: id,
        variantId: assignment.variantId,
        userId: session.user.id,
        metrics: validated.data.metrics,
        metadata: (validated.data.metadata || {}) as Prisma.InputJsonValue,
      },
    });

    await createAuditLog({
      userId: session.user.id,
      action: AuditActions.SETTINGS_UPDATED,
      metadata: {
        action: "experiment_result_tracked",
        experimentId: id,
        variantId: assignment.variantId,
        metrics: validated.data.metrics,
      },
    });

    return NextResponse.json({ result }, { status: 201 });
  } catch (error) {
    console.error("Track experiment result error:", error);
    return NextResponse.json(
      { error: "Failed to track experiment result" },
      { status: 500 }
    );
  }
}
