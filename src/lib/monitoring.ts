// src/lib/monitoring.ts
// Performance monitoring and custom metrics collection
// Tracks request timing, ML inference timing, and business metrics

import { logger } from "./logger";

// In-memory metrics store (in production, push to Prometheus/Datadog/etc.)
interface MetricPoint {
  name: string;
  value: number;
  timestamp: number;
  labels?: Record<string, string>;
}

const metricsBuffer: MetricPoint[] = [];
const MAX_BUFFER_SIZE = 10000;

interface HistogramBucket {
  le: number;
  count: number;
}

interface Histogram {
  name: string;
  buckets: HistogramBucket[];
  sum: number;
  count: number;
}

const histograms: Map<string, Histogram> = new Map();
const counters: Map<string, number> = new Map();
const gauges: Map<string, number> = new Map();

// Default histogram buckets (milliseconds)
const DEFAULT_BUCKETS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000];

/**
 * Record a counter metric (monotonically increasing).
 */
export function incrementCounter(name: string, value = 1, labels?: Record<string, string>) {
  const key = JSON.stringify({ name, labels });
  counters.set(key, (counters.get(key) || 0) + value);
  addMetric(name, value, { ...labels, type: "counter" });
}

/**
 * Record a gauge metric (current value).
 */
export function setGauge(name: string, value: number, labels?: Record<string, string>) {
  const key = JSON.stringify({ name, labels });
  gauges.set(key, value);
  addMetric(name, value, { ...labels, type: "gauge" });
}

/**
 * Record a histogram observation (timing distribution).
 */
export function observeHistogram(
  name: string,
  value: number,
  labels?: Record<string, string>,
  buckets: number[] = DEFAULT_BUCKETS
) {
  const key = JSON.stringify({ name, labels });
  let hist = histograms.get(key);
  if (!hist) {
    hist = {
      name,
      buckets: buckets.map(le => ({ le, count: 0 })),
      sum: 0,
      count: 0,
    };
    histograms.set(key, hist);
  }
  hist.sum += value;
  hist.count += 1;
  for (const bucket of hist.buckets) {
    if (value <= bucket.le) {
      bucket.count += 1;
    }
  }
  addMetric(name, value, { ...labels, type: "histogram" });
}

/**
 * Time an async operation and record the duration.
 */
export async function timeAsync<T>(
  name: string,
  fn: () => Promise<T>,
  labels?: Record<string, string>
): Promise<T> {
  const start = Date.now();
  try {
    const result = await fn();
    const duration = Date.now() - start;
    observeHistogram(`${name}_duration_ms`, duration, labels);
    incrementCounter(`${name}_calls`, 1, labels);
    incrementCounter(`${name}_success`, 1, labels);
    return result;
  } catch (error) {
    const duration = Date.now() - start;
    observeHistogram(`${name}_duration_ms`, duration, labels);
    incrementCounter(`${name}_calls`, 1, labels);
    incrementCounter(`${name}_errors`, 1, labels);
    throw error;
  }
}

/**
 * Time a sync operation and record the duration.
 */
export function timeSync<T>(
  name: string,
  fn: () => T,
  labels?: Record<string, string>
): T {
  const start = Date.now();
  try {
    const result = fn();
    const duration = Date.now() - start;
    observeHistogram(`${name}_duration_ms`, duration, labels);
    incrementCounter(`${name}_calls`, 1, labels);
    return result;
  } catch (error) {
    const duration = Date.now() - start;
    observeHistogram(`${name}_duration_ms`, duration, labels);
    incrementCounter(`${name}_errors`, 1, labels);
    throw error;
  }
}

function addMetric(name: string, value: number, labels?: Record<string, string>) {
  if (metricsBuffer.length >= MAX_BUFFER_SIZE) {
    metricsBuffer.shift();
  }
  metricsBuffer.push({
    name,
    value,
    timestamp: Date.now(),
    labels,
  });
}

/**
 * Get all current metrics for scraping (Prometheus-compatible format).
 */
export function getMetrics() {
  const counterLines: string[] = [];
  for (const [key, value] of counters) {
    const { name, labels } = JSON.parse(key);
    const labelStr = labels ? `{${Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(",")}}` : "";
    counterLines.push(`${name}${labelStr} ${value}`);
  }

  const gaugeLines: string[] = [];
  for (const [key, value] of gauges) {
    const { name, labels } = JSON.parse(key);
    const labelStr = labels ? `{${Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(",")}}` : "";
    gaugeLines.push(`${name}${labelStr} ${value}`);
  }

  const histogramLines: string[] = [];
  for (const [key, hist] of histograms) {
    const { name, labels } = JSON.parse(key);
    const labelStr = labels ? `{${Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(",")}}` : "";
    for (const bucket of hist.buckets) {
      const bucketLabels = labels ? { ...labels, le: String(bucket.le) } : { le: String(bucket.le) };
      const bucketLabelStr = `{${Object.entries(bucketLabels).map(([k, v]) => `${k}="${v}"`).join(",")}}`;
      histogramLines.push(`${name}_bucket${bucketLabelStr} ${bucket.count}`);
    }
    histogramLines.push(`${name}_sum${labelStr} ${hist.sum}`);
    histogramLines.push(`${name}_count${labelStr} ${hist.count}`);
  }

  return {
    counters: counterLines.join("\n"),
    gauges: gaugeLines.join("\n"),
    histograms: histogramLines.join("\n"),
    recentMetrics: metricsBuffer.slice(-100),
  };
}

/**
 * Log a business event (user action, conversion, etc.)
 */
export function logBusinessEvent(
  event: string,
  context: { userId?: string; [key: string]: unknown }
) {
  const { userId, ...rest } = context;
  logger.info(`Business event: ${event}`, {
    type: "business_event",
    event,
    userId,
    ...rest,
  });
}

/**
 * Business metric names
 */
export const BusinessMetrics = {
  ANALYSIS_COMPLETED: "analysis_completed",
  ANALYSIS_FAILED: "analysis_failed",
  USER_REGISTERED: "user_registered",
  USER_LOGIN: "user_login",
  SUBSCRIPTION_CREATED: "subscription_created",
  SUBSCRIPTION_CANCELED: "subscription_canceled",
  FEEDBACK_SUBMITTED: "feedback_submitted",
  API_KEY_CREATED: "api_key_created",
} as const;
