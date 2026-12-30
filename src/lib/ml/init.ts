// src/lib/ml/init.ts
// Initialize A/B testing experiments on app startup
// Seeds default experiments if none exist in the database

import { abTestManager, Experiment, ExperimentVariant, initializeDefaultExperiments } from "./abTesting";
import { prisma } from "@/lib/db";

let initialized = false;

export async function initializeExperiments(): Promise<void> {
  if (initialized) return;

  try {
    // Check if any experiments already exist in the database
    const existing = await prisma.experiment.findFirst();
    if (existing) {
      // Experiments already seeded - load them into memory manager
      const experiments = await prisma.experiment.findMany({
        include: {
          assignments: true,
        },
      });

      for (const exp of experiments) {
        abTestManager.createExperiment({
          name: exp.name,
          description: exp.description,
          status: exp.status as Experiment["status"],
          variants: exp.variants as unknown as ExperimentVariant[],
          targetMetric: exp.targetMetric as Experiment["targetMetric"],
          minimumSampleSize: exp.minimumSampleSize,
          confidenceLevel: exp.confidenceLevel,
        });
      }

      console.log(`[AB Test] Loaded ${experiments.length} experiments from database`);
    } else {
      // No experiments yet - seed defaults
      initializeDefaultExperiments();
      console.log("[AB Test] Seeded default experiments");
    }

    initialized = true;
  } catch (error) {
    console.error("[AB Test] Failed to initialize experiments:", error);
    // Fall back to in-memory defaults
    initializeDefaultExperiments();
    initialized = true;
  }
}
