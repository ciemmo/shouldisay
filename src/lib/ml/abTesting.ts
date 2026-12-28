// src/lib/ml/abTesting.ts
// A/B testing framework for ML pipeline experiments

import { randomUUID } from "crypto";

/**
 * Experiment variant configuration
 */
export interface ExperimentVariant {
  id: string;
  name: string;
  weight: number; // 0-1, percentage of traffic
  config: Record<string, unknown>; // Variant-specific configuration
}

/**
 * Experiment definition
 */
export interface Experiment {
  id: string;
  name: string;
  description: string;
  status: "draft" | "running" | "paused" | "completed";
  variants: ExperimentVariant[];
  startDate?: Date;
  endDate?: Date;
  targetMetric: "verdict_accuracy" | "user_satisfaction" | "engagement" | "severity_calibration";
  minimumSampleSize: number;
  confidenceLevel: number; // e.g., 0.95
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Experiment assignment for a user/request
 */
export interface ExperimentAssignment {
  experimentId: string;
  variantId: string;
  userId?: string;
  sessionId?: string;
  assignedAt: Date;
}

/**
 * Experiment result tracking
 */
export interface ExperimentResult {
  experimentId: string;
  variantId: string;
  userId?: string;
  timestamp: Date;
  metrics: Record<string, number>; // e.g., { verdict: 1, satisfaction: 0.8, ... }
  metadata?: Record<string, unknown>;
}

/**
 * A/B testing manager
 */
export class ABTestManager {
  private experiments: Map<string, Experiment> = new Map();
  private assignments: Map<string, ExperimentAssignment[]> = new Map(); // key: userId|sessionId
  private results: ExperimentResult[] = [];

  /**
   * Create a new experiment
   */
  createExperiment(experiment: Omit<Experiment, "id" | "createdAt" | "updatedAt">): Experiment {
    const newExperiment: Experiment = {
      ...experiment,
      id: `exp_${randomUUID().slice(0, 8)}`,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.experiments.set(newExperiment.id, newExperiment);
    return newExperiment;
  }

  /**
   * Get experiment by ID
   */
  getExperiment(id: string): Experiment | undefined {
    return this.experiments.get(id);
  }

  /**
   * List all experiments
   */
  listExperiments(): Experiment[] {
    return Array.from(this.experiments.values());
  }

  /**
   * Update experiment status
   */
  updateExperimentStatus(id: string, status: Experiment["status"]): boolean {
    const exp = this.experiments.get(id);
    if (!exp) return false;
    exp.status = status;
    exp.updatedAt = new Date();
    return true;
  }

  /**
   * Assign user to experiment variant
   * Uses consistent hashing for deterministic assignment
   */
  assignVariant(
    experimentId: string,
    identifier: string, // userId or sessionId
    type: "user" | "session" = "user"
  ): ExperimentAssignment | null {
    const experiment = this.experiments.get(experimentId);
    if (!experiment || experiment.status !== "running") {
      return null;
    }

    // Check if already assigned
    const key = `${type}:${identifier}`;
    const existing = this.assignments.get(key)?.find(a => a.experimentId === experimentId);
    if (existing) {
      return existing;
    }

    // Deterministic assignment based on hash
    const hash = this.hashString(`${experimentId}:${identifier}`);
    let cumulativeWeight = 0;
    let assignedVariant: ExperimentVariant | null = null;

    for (const variant of experiment.variants) {
      cumulativeWeight += variant.weight;
      if (hash < cumulativeWeight) {
        assignedVariant = variant;
        break;
      }
    }

    // Fallback to first variant
    if (!assignedVariant) {
      assignedVariant = experiment.variants[0];
    }

    const assignment: ExperimentAssignment = {
      experimentId,
      variantId: assignedVariant.id,
      userId: type === "user" ? identifier : undefined,
      sessionId: type === "session" ? identifier : undefined,
      assignedAt: new Date(),
    };

    // Store assignment
    if (!this.assignments.has(key)) {
      this.assignments.set(key, []);
    }
    this.assignments.get(key)!.push(assignment);

    return assignment;
  }

  /**
   * Get variant config for a user (or default if not in experiment)
   */
  getVariantConfig<T = Record<string, unknown>>(
    experimentId: string,
    identifier: string,
    defaultConfig: T,
    type: "user" | "session" = "user"
  ): T {
    const assignment = this.assignVariant(experimentId, identifier, type);
    if (!assignment) return defaultConfig;

    const experiment = this.experiments.get(experimentId);
    if (!experiment) return defaultConfig;

    const variant = experiment.variants.find(v => v.id === assignment.variantId);
    if (!variant) return defaultConfig;

    return { ...defaultConfig, ...variant.config } as T;
  }

  /**
   * Record experiment result
   */
  recordResult(result: Omit<ExperimentResult, "timestamp">): void {
    this.results.push({
      ...result,
      timestamp: new Date(),
    });
  }

  /**
   * Get experiment results for analysis
   */
  getResults(experimentId: string): ExperimentResult[] {
    return this.results.filter(r => r.experimentId === experimentId);
  }

  /**
   * Analyze experiment results (simple statistical test)
   */
  analyzeExperiment(experimentId: string): {
    variantStats: Record<string, { count: number; metrics: Record<string, { mean: number; std: number }> }>;
    significance: Record<string, boolean>;
    recommendation?: string;
  } {
    const experiment = this.experiments.get(experimentId);
    if (!experiment) {
      throw new Error(`Experiment ${experimentId} not found`);
    }

    const results = this.getResults(experimentId);
    const variantStats: Record<string, { count: number; metrics: Record<string, { mean: number; std: number }> }> = {};

    // Calculate stats per variant
    for (const variant of experiment.variants) {
      const variantResults = results.filter(r => r.variantId === variant.id);
      const metrics: Record<string, { mean: number; std: number }> = {};

      if (variantResults.length > 0) {
        // Get all metric keys
        const metricKeys = new Set<string>();
        for (const r of variantResults) {
          for (const k of Object.keys(r.metrics)) {
            metricKeys.add(k);
          }
        }

        for (const key of metricKeys) {
          const values = variantResults.map(r => r.metrics[key]).filter(v => v !== undefined);
          if (values.length > 0) {
            const mean = values.reduce((a, b) => a + b, 0) / values.length;
            const variance = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
            metrics[key] = { mean, std: Math.sqrt(variance) };
          }
        }
      }

      variantStats[variant.id] = {
        count: variantResults.length,
        metrics,
      };
    }

    // Simple significance check (two-sample t-test approximation)
    const significance: Record<string, boolean> = {};
    const variantIds = experiment.variants.map(v => v.id);

    if (variantIds.length === 2) {
      const [control, treatment] = variantIds;
      const controlStats = variantStats[control];
      const treatmentStats = variantStats[treatment];

      for (const metric of Object.keys(controlStats.metrics)) {
        const cMean = controlStats.metrics[metric].mean;
        const tMean = treatmentStats.metrics[metric].mean;
        const cStd = controlStats.metrics[metric].std;
        const tStd = treatmentStats.metrics[metric].std;
        const cN = controlStats.count;
        const tN = treatmentStats.count;

        if (cN > 10 && tN > 10 && cStd > 0 && tStd > 0) {
          // Welch's t-test approximation
          const se = Math.sqrt((cStd * cStd) / cN + (tStd * tStd) / tN);
          const tStat = Math.abs(tMean - cMean) / se;
          // Rough significance at 95% confidence (t > ~2)
          significance[metric] = tStat > 2.0;
        }
      }
    }

    return { variantStats, significance };
  }

  /**
   * Get experiment assignment for a specific experiment and identifier
   */
  getAssignment(
    experimentId: string,
    identifier: string,
    type: "user" | "session" = "user"
  ): ExperimentAssignment | null {
    const key = `${type}:${identifier}`;
    return this.assignments.get(key)?.find(a => a.experimentId === experimentId) ?? null;
  }

  /**
   * Simple string hash for deterministic assignment
   */
  private hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    // Normalize to 0-1
    return (Math.abs(hash) % 10000) / 10000;
  }
}

// Global A/B test manager
export const abTestManager = new ABTestManager();

/**
 * Pre-defined experiments for ShouldISay
 */
export function initializeDefaultExperiments(): void {
  // Experiment: Cross-encoder weight tuning
  abTestManager.createExperiment({
    name: "cross_encoder_weight",
    description: "Test different cross-encoder score weights in category aggregation",
    status: "draft",
    variants: [
      {
        id: "control",
        name: "Control (no cross-encoder)",
        weight: 0.5,
        config: { crossEncoderWeight: 0 },
      },
      {
        id: "treatment",
        name: "Cross-encoder enabled (weight 0.3)",
        weight: 0.5,
        config: { crossEncoderWeight: 0.3 },
      },
    ],
    targetMetric: "verdict_accuracy",
    minimumSampleSize: 1000,
    confidenceLevel: 0.95,
  });

  // Experiment: Meta-classifier threshold
  abTestManager.createExperiment({
    name: "meta_classifier_threshold",
    description: "Test different severity probability thresholds for verdict boundaries",
    status: "draft",
    variants: [
      {
        id: "control",
        name: "Control (default thresholds)",
        weight: 0.5,
        config: { severityThresholds: [0.2, 0.4, 0.6, 0.8] },
      },
      {
        id: "treatment",
        name: "Stricter thresholds",
        weight: 0.5,
        config: { severityThresholds: [0.15, 0.35, 0.55, 0.75] },
      },
    ],
    targetMetric: "severity_calibration",
    minimumSampleSize: 1000,
    confidenceLevel: 0.95,
  });

  // Experiment: Temperature scaling
  abTestManager.createExperiment({
    name: "temperature_scaling",
    description: "Test calibrated vs uncalibrated model outputs",
    status: "draft",
    variants: [
      {
        id: "control",
        name: "Uncalibrated (raw model outputs)",
        weight: 0.5,
        config: { useCalibration: false },
      },
      {
        id: "treatment",
        name: "Temperature calibrated",
        weight: 0.5,
        config: { useCalibration: true },
      },
    ],
    targetMetric: "severity_calibration",
    minimumSampleSize: 1000,
    confidenceLevel: 0.95,
  });
}

/**
 * Get experiment variant config for analysis pipeline
 * This integrates with the analyzeText function
 */
export function getExperimentConfig(
  userId: string | undefined,
  sessionId: string | undefined
): Record<string, unknown> {
  const config: Record<string, unknown> = {};

  // Cross-encoder weight experiment
  const crossEncoderConfig = abTestManager.getVariantConfig(
    "cross_encoder_weight",
    userId || sessionId || "anonymous",
    { crossEncoderWeight: 0.3 },
    userId ? "user" : "session"
  );
  config.crossEncoderWeight = crossEncoderConfig.crossEncoderWeight;

  // Meta-classifier threshold experiment
  const metaConfig = abTestManager.getVariantConfig(
    "meta_classifier_threshold",
    userId || sessionId || "anonymous",
    { severityThresholds: [0.2, 0.4, 0.6, 0.8] },
    userId ? "user" : "session"
  );
  config.severityThresholds = metaConfig.severityThresholds;

  // Temperature scaling experiment
  const tempConfig = abTestManager.getVariantConfig(
    "temperature_scaling",
    userId || sessionId || "anonymous",
    { useCalibration: true },
    userId ? "user" : "session"
  );
  config.useCalibration = tempConfig.useCalibration;

  return config;
}

/**
 * Get experiment assignments for all active experiments for a user/session
 * Returns mapping of experimentId -> { variantId, config }
 * Used for tracking which variants were applied in analysis results
 */
export function getExperimentAssignments(
  userId: string | undefined,
  sessionId: string | undefined
): Record<string, { variantId: string; config: Record<string, unknown> }> {
  const identifier = userId || sessionId || "anonymous";
  const type = userId ? "user" : "session";
  const assignments: Record<string, { variantId: string; config: Record<string, unknown> }> = {};

  const activeExperiments = abTestManager.listExperiments().filter(
    e => e.status === "running"
  );

  for (const experiment of activeExperiments) {
    const assignment = abTestManager.getAssignment(experiment.id, identifier, type);

    if (assignment) {
      const variant = experiment.variants.find((v: { id: string }) => v.id === assignment.variantId);
      assignments[experiment.id] = {
        variantId: assignment.variantId,
        config: variant?.config || {},
      };
    }
  }

  return assignments;
}