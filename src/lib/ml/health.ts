// src/lib/ml/health.ts
// Model health checks, circuit breaker, and request queuing for ML pipeline reliability

import { getPipeline } from "./models/registry";

/**
 * Health status for a single model
 */
export interface ModelHealth {
  name: string;
  status: "healthy" | "degraded" | "unhealthy" | "loading" | "unknown";
  lastCheck: Date;
  loadTime?: number;           // ms to load model
  inferenceTime?: number;      // ms for single inference
  memoryUsage?: number;        // MB
  errorCount: number;
  consecutiveFailures: number;
  lastError?: string;
  uptime: number;              // % of successful checks in last hour
}

/**
 * Overall system health
 */
export interface SystemHealth {
  status: "healthy" | "degraded" | "unhealthy";
  models: ModelHealth[];
  checks: HealthCheckResult[];
  timestamp: Date;
}

/**
 * Individual health check result
 */
export interface HealthCheckResult {
  name: string;
  passed: boolean;
  message: string;
  duration: number;
  timestamp: Date;
}

/**
 * Circuit breaker states
 */
export type CircuitState = "closed" | "open" | "half-open";

/**
 * Circuit breaker configuration
 */
export interface CircuitBreakerConfig {
  failureThreshold: number;      // Failures before opening
  successThreshold: number;      // Successes in half-open before closing
  timeout: number;               // ms before attempting half-open
  monitoringWindow: number;      // ms for failure counting
}

/**
 * Circuit breaker for model failures
 */
export class CircuitBreaker {
  private state: CircuitState = "closed";
  private failures: Array<{ timestamp: number; error: string }> = [];
  private successes = 0;
  private lastStateChange = Date.now();
  private config: CircuitBreakerConfig;

  constructor(config: Partial<CircuitBreakerConfig> = {}) {
    this.config = {
      failureThreshold: config.failureThreshold ?? 5,
      successThreshold: config.successThreshold ?? 3,
      timeout: config.timeout ?? 30000, // 30 seconds
      monitoringWindow: config.monitoringWindow ?? 60000, // 1 minute
    };
  }

  getState(): CircuitState {
    // Check if we should transition from open to half-open
    if (this.state === "open" && Date.now() - this.lastStateChange >= this.config.timeout) {
      this.state = "half-open";
      this.successes = 0;
      this.lastStateChange = Date.now();
    }
    return this.state;
  }

  isAvailable(): boolean {
    return this.getState() !== "open";
  }

  recordSuccess(): void {
    const state = this.getState();
    if (state === "half-open") {
      this.successes++;
      if (this.successes >= this.config.successThreshold) {
        this.state = "closed";
        this.failures = [];
        this.lastStateChange = Date.now();
      }
    } else if (state === "closed") {
      // Clean old failures outside monitoring window
      const cutoff = Date.now() - this.config.monitoringWindow;
      this.failures = this.failures.filter(f => f.timestamp > cutoff);
    }
  }

  recordFailure(error: string): void {
    const state = this.getState();
    this.failures.push({ timestamp: Date.now(), error });

    // Clean old failures
    const cutoff = Date.now() - this.config.monitoringWindow;
    this.failures = this.failures.filter(f => f.timestamp > cutoff);

    if (state === "half-open") {
      // Any failure in half-open goes back to open
      this.state = "open";
      this.lastStateChange = Date.now();
      this.successes = 0;
    } else if (state === "closed" && this.failures.length >= this.config.failureThreshold) {
      this.state = "open";
      this.lastStateChange = Date.now();
    }
  }

  getStats() {
    return {
      state: this.getState(),
      recentFailures: this.failures.length,
      consecutiveSuccesses: this.successes,
      lastStateChange: new Date(this.lastStateChange),
    };
  }

  reset(): void {
    this.state = "closed";
    this.failures = [];
    this.successes = 0;
    this.lastStateChange = Date.now();
  }
}

/**
 * Global circuit breakers per model
 */
/** Global circuit breakers per model - exported for admin access */
export const circuitBreakers = new Map<string, CircuitBreaker>();

export function getCircuitBreaker(modelName: string): CircuitBreaker {
  if (!circuitBreakers.has(modelName)) {
    circuitBreakers.set(modelName, new CircuitBreaker());
  }
  return circuitBreakers.get(modelName)!;
}

/**
 * Request queue for handling high load
 */
interface QueuedRequest<T> {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  timestamp: number;
  priority: number;
}

export class RequestQueue<T> {
  private queue: QueuedRequest<T>[] = [];
  private processing = 0;
  private maxConcurrent: number;
  private maxQueueSize: number;
  private processor: (input: unknown) => Promise<T>;

  constructor(
    processor: (input: unknown) => Promise<T>,
    options: { maxConcurrent?: number; maxQueueSize?: number } = {}
  ) {
    this.processor = processor;
    this.maxConcurrent = options.maxConcurrent ?? 3;
    this.maxQueueSize = options.maxQueueSize ?? 100;
  }

  async enqueue(input: unknown, priority = 0): Promise<T> {
    if (this.queue.length >= this.maxQueueSize) {
      throw new Error("Request queue full - too many pending requests");
    }

    return new Promise((resolve, reject) => {
      this.queue.push({
        resolve,
        reject,
        timestamp: Date.now(),
        priority,
      });
      // Sort by priority (higher first), then by timestamp (older first)
      this.queue.sort((a, b) => b.priority - a.priority || a.timestamp - b.timestamp);
      this.process();
    });
  }

  private async process(): Promise<void> {
    if (this.processing >= this.maxConcurrent || this.queue.length === 0) {
      return;
    }

    this.processing++;
    const request = this.queue.shift()!;

    try {
      const result = await this.processor(request);
      request.resolve(result);
    } catch (error) {
      request.reject(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.processing--;
      this.process();
    }
  }

  getStats() {
    return {
      queueLength: this.queue.length,
      processing: this.processing,
      maxConcurrent: this.maxConcurrent,
    };
  }

  clear(): void {
    for (const request of this.queue) {
      request.reject(new Error("Queue cleared"));
    }
    this.queue = [];
  }
}

/**
 * Global request queue for analysis
 */
let analysisQueue: RequestQueue<unknown> | null = null;

export function getAnalysisQueue(): RequestQueue<unknown> {
  if (!analysisQueue) {
    // Lazy initialization - processor will be set when first used
    analysisQueue = new RequestQueue<unknown>(async (_input) => {
      // This will be replaced by the actual analyzeText function
      throw new Error("Analysis queue not initialized");
    }, { maxConcurrent: 3, maxQueueSize: 50 });
  }
  return analysisQueue;
}

export function initializeAnalysisQueue(processor: (input: unknown) => Promise<unknown>): void {
  analysisQueue = new RequestQueue<unknown>(processor, { maxConcurrent: 3, maxQueueSize: 50 });
}

/**
 * Model health checker
 */
export class ModelHealthChecker {
  private checkInterval: NodeJS.Timeout | null = null;
  private healthHistory: Map<string, ModelHealth[]> = new Map();
  private maxHistorySize = 60; // Keep 1 hour of minute-by-minute checks

  /**
   * Check health of a single model
   */
  async checkModel(modelName: string): Promise<ModelHealth> {
    const startTime = Date.now();
    const breaker = getCircuitBreaker(modelName);

    try {
      // Try to load the model
      const loadStart = Date.now();
      const pipe = await getPipeline(modelName as keyof typeof import("./models/registry").MODEL_CONFIGS);
      const loadTime = Date.now() - loadStart;

      if (!pipe) {
        return this.createHealth(modelName, "unhealthy", Date.now() - startTime, "Model not available");
      }

      // Test inference with a simple input
      const inferenceStart = Date.now();
      await pipe("Health check test sentence.");
      const inferenceTime = Date.now() - inferenceStart;

      breaker.recordSuccess();

      const health: ModelHealth = {
        name: modelName,
        status: inferenceTime > 5000 ? "degraded" : "healthy",
        lastCheck: new Date(),
        loadTime,
        inferenceTime,
        errorCount: 0,
        consecutiveFailures: 0,
        uptime: this.calculateUptime(modelName),
      };

      this.recordHealth(modelName, health);
      return health;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      breaker.recordFailure(errorMessage);

      const health: ModelHealth = {
        name: modelName,
        status: "unhealthy",
        lastCheck: new Date(),
        errorCount: 1,
        consecutiveFailures: breaker.getStats().recentFailures,
        lastError: errorMessage,
        uptime: this.calculateUptime(modelName),
      };

      this.recordHealth(modelName, health);
      return health;
    }
  }

  /**
   * Check all models
   */
  async checkAllModels(): Promise<SystemHealth> {
    const modelNames = [
      "sentiment",
      "emotion",
      "tone",
      "sarcasm",
      "crossEncoder",
      "embedding",
    ] as const;

    const results = await Promise.all(
      modelNames.map(name => this.checkModel(name))
    );

    const unhealthyCount = results.filter(r => r.status === "unhealthy").length;
    const degradedCount = results.filter(r => r.status === "degraded").length;

    let systemStatus: SystemHealth["status"] = "healthy";
    if (unhealthyCount > 0) systemStatus = "unhealthy";
    else if (degradedCount > 0) systemStatus = "degraded";

    return {
      status: systemStatus,
      models: results,
      checks: [],
      timestamp: new Date(),
    };
  }

  /**
   * Run comprehensive health checks
   */
  async runHealthChecks(): Promise<HealthCheckResult[]> {
    const checks: HealthCheckResult[] = [];

    // Check 1: Model availability
    const modelCheck = await this.checkModelAvailability();
    checks.push(modelCheck);

    // Check 2: Circuit breaker states
    const circuitCheck = this.checkCircuitBreakers();
    checks.push(circuitCheck);

    // Check 3: Memory usage
    const memoryCheck = this.checkMemory();
    checks.push(memoryCheck);

    // Check 4: Queue status
    const queueCheck = this.checkQueue();
    checks.push(queueCheck);

    return checks;
  }

  private async checkModelAvailability(): Promise<HealthCheckResult> {
    const start = Date.now();
    const modelNames = [
      "sentiment",
      "emotion",
      "tone",
      "sarcasm",
      "crossEncoder",
      "embedding",
    ] as const;

    let available = 0;
    for (const name of modelNames) {
      try {
        const pipe = await getPipeline(name);
        if (pipe) available++;
      } catch {
        // Model not available
      }
    }

    const passed = available >= 3; // At least half the models available
    return {
      name: "model_availability",
      passed,
      message: `${available}/${modelNames.length} models available`,
      duration: Date.now() - start,
      timestamp: new Date(),
    };
  }

  private checkCircuitBreakers(): HealthCheckResult {
    const start = Date.now();
    const breakers = Array.from(circuitBreakers.entries());
    const openCount = breakers.filter(([_, b]) => b.getState() === "open").length;
    const halfOpenCount = breakers.filter(([_, b]) => b.getState() === "half-open").length;

    const passed = openCount === 0;
    return {
      name: "circuit_breakers",
      passed,
      message: `${openCount} open, ${halfOpenCount} half-open, ${breakers.length - openCount - halfOpenCount} closed`,
      duration: Date.now() - start,
      timestamp: new Date(),
    };
  }

  private checkMemory(): HealthCheckResult {
    const start = Date.now();
    const used = process.memoryUsage();
    const heapUsedMB = Math.round(used.heapUsed / 1024 / 1024);
    const heapTotalMB = Math.round(used.heapTotal / 1024 / 1024);
    const usagePercent = Math.round((used.heapUsed / used.heapTotal) * 100);

    // Warn if > 80% heap usage
    const passed = usagePercent < 80;
    return {
      name: "memory_usage",
      passed,
      message: `Heap: ${heapUsedMB}MB / ${heapTotalMB}MB (${usagePercent}%)`,
      duration: Date.now() - start,
      timestamp: new Date(),
    };
  }

  private checkQueue(): HealthCheckResult {
    const start = Date.now();
    const queue = getAnalysisQueue();
    const stats = queue.getStats();

    // Warn if queue is > 80% full
    const queueUsage = (stats.queueLength / 50) * 100;
    const passed = queueUsage < 80;
    return {
      name: "request_queue",
      passed,
      message: `Queue: ${stats.queueLength}/50 (${Math.round(queueUsage)}%), Processing: ${stats.processing}`,
      duration: Date.now() - start,
      timestamp: new Date(),
    };
  }

  private calculateUptime(modelName: string): number {
    const history = this.healthHistory.get(modelName) || [];
    if (history.length === 0) return 100;
    const healthy = history.filter(h => h.status === "healthy" || h.status === "degraded").length;
    return Math.round((healthy / history.length) * 100);
  }

  private recordHealth(modelName: string, health: ModelHealth): void {
    const history = this.healthHistory.get(modelName) || [];
    history.push(health);
    if (history.length > this.maxHistorySize) {
      history.shift();
    }
    this.healthHistory.set(modelName, history);
  }

  private createHealth(
    name: string,
    status: ModelHealth["status"],
    loadTime: number,
    error: string
  ): ModelHealth {
    return {
      name,
      status,
      lastCheck: new Date(),
      loadTime,
      errorCount: 1,
      consecutiveFailures: getCircuitBreaker(name).getStats().recentFailures,
      lastError: error,
      uptime: this.calculateUptime(name),
    };
  }

  /**
   * Get health history for a model
   */
  getHealthHistory(modelName: string): ModelHealth[] {
    return this.healthHistory.get(modelName) || [];
  }

  /**
   * Start periodic health checks
   */
  startPeriodicChecks(intervalMs = 60000): void {
    if (this.checkInterval) return;

    this.checkInterval = setInterval(async () => {
      await this.checkAllModels();
    }, intervalMs);
  }

  /**
   * Stop periodic health checks
   */
  stopPeriodicChecks(): void {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
  }
}

// Global health checker instance
export const healthChecker = new ModelHealthChecker();

/**
 * Get system health summary (for /api/health endpoint)
 */
export async function getSystemHealth(): Promise<SystemHealth> {
  const checks = await healthChecker.runHealthChecks();
  const models = await healthChecker.checkAllModels();

  return {
    ...models,
    checks,
  };
}