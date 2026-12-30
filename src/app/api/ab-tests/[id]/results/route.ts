// src/app/api/ab-tests/[id]/results/route.ts
// A/B Testing experiment results - admin only
// GET: Get experiment results with statistical analysis

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

function isAdmin(email: string | null | undefined): boolean {
  if (!email) return false;
  const adminEmails = process.env.ADMIN_EMAILS?.split(",").map(e => e.trim().toLowerCase()) || [];
  return adminEmails.includes(email.toLowerCase());
}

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
    });

    if (!experiment) {
      return NextResponse.json({ error: "Experiment not found" }, { status: 404 });
    }

    const results = await prisma.experimentResult.findMany({
      where: { experimentId: id },
      orderBy: { timestamp: "desc" },
    });

    const assignments = await prisma.experimentAssignment.findMany({
      where: { experimentId: id },
    });

    // Calculate stats per variant
    const variantStats: Record<string, {
      count: number;
      users: number;
      metrics: Record<string, { mean: number; std: number; min: number; max: number }>;
    }> = {};

    for (const variant of (experiment.variants as unknown as { id: string }[]) || []) {
      const variantResults = results.filter(r => r.variantId === variant.id);
      const variantAssignments = assignments.filter(a => a.variantId === variant.id);
      const uniqueUsers = new Set(variantResults.map(r => r.userId).filter(Boolean));
      const metrics: Record<string, { mean: number; std: number; min: number; max: number }> = {};

      if (variantResults.length > 0) {
        const metricKeys = new Set<string>();
        for (const r of variantResults) {
          for (const k of Object.keys(r.metrics as Record<string, unknown>)) {
            metricKeys.add(k);
          }
        }

        for (const key of metricKeys) {
          const values = variantResults
            .map(r => (r.metrics as Record<string, unknown>)[key])
            .filter((v): v is number => typeof v === "number");
          if (values.length > 0) {
            const mean = values.reduce((a, b) => a + b, 0) / values.length;
            const variance = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
            metrics[key] = {
              mean,
              std: Math.sqrt(variance),
              min: Math.min(...values),
              max: Math.max(...values),
            };
          }
        }
      }

      variantStats[variant.id] = {
        count: variantResults.length,
        users: uniqueUsers.size,
        metrics,
      };
    }

    // Simple significance check (two-sample t-test approximation)
    const significance: Record<string, boolean> = {};
    const variantIds = (experiment.variants as unknown as { id: string }[]).map((v) => v.id);

    if (variantIds.length === 2) {
      const [control, treatment] = variantIds;
      const controlStats = variantStats[control];
      const treatmentStats = variantStats[treatment];

      for (const metric of Object.keys(controlStats.metrics || {})) {
        const cMean = controlStats.metrics[metric].mean;
        const tMean = treatmentStats.metrics[metric].mean;
        const cStd = controlStats.metrics[metric].std;
        const tStd = treatmentStats.metrics[metric].std;
        const cN = controlStats.count;
        const tN = treatmentStats.count;

        if (cN > 10 && tN > 10 && cStd > 0 && tStd > 0) {
          const se = Math.sqrt((cStd * cStd) / cN + (tStd * tStd) / tN);
          const tStat = Math.abs(tMean - cMean) / se;
          significance[metric] = tStat > 2.0;
        }
      }
    }

    // Recommendation
    let recommendation: string | undefined;
    if (experiment.status === "running") {
      const totalResults = results.length;
      if (totalResults >= experiment.minimumSampleSize) {
        const hasSignificant = Object.values(significance).some(Boolean);
        if (hasSignificant) {
          recommendation = "Experiment has reached minimum sample size with statistically significant results. Consider completing the experiment.";
        } else {
          recommendation = "Experiment has reached minimum sample size but no statistically significant results detected. Consider running longer or adjusting variants.";
        }
      } else {
        recommendation = `Experiment needs ${experiment.minimumSampleSize - totalResults} more results to reach minimum sample size.`;
      }
    }

    return NextResponse.json({
      experiment,
      variantStats,
      significance,
      recommendation,
      totalResults: results.length,
      totalAssignments: assignments.length,
    });
  } catch (error) {
    console.error("Get experiment results error:", error);
    return NextResponse.json(
      { error: "Failed to get experiment results" },
      { status: 500 }
    );
  }
}
