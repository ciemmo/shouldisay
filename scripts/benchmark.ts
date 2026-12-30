// scripts/benchmark.ts
// Benchmark suite for ML pipeline regression testing
// Run with: npx tsx scripts/benchmark.ts

import { analyzeText } from "@/lib/ml/pipeline";
import { getPipeline, preloadModels } from "@/lib/ml/models/registry";
import { healthChecker } from "@/lib/ml/health";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Test cases with expected behavior
interface BenchmarkCase {
  name: string;
  text: string;
  expectedVerdict?: "OK" | "CAUTION" | "NOT_OK";
  expectedSeverityRange?: [number, number]; // min, max
  expectedCategories?: string[];
  description: string;
}

const benchmarkCases: BenchmarkCase[] = [
  {
    name: "clearly_positive",
    text: "Thank you so much for your help! I really appreciate your support and guidance.",
    expectedVerdict: "OK",
    expectedSeverityRange: [1, 2],
    expectedCategories: ["positive_tone", "gratitude", "polite"],
    description: "Clearly positive, grateful message",
  },
  {
    name: "constructive_feedback",
    text: "I think this approach could work better if we also consider the edge cases. What do you think about adding validation?",
    expectedVerdict: "OK",
    expectedSeverityRange: [1, 2],
    expectedCategories: ["constructive", "collaborative", "suggest"],
    description: "Constructive, collaborative suggestion",
  },
  {
    name: "passive_aggressive",
    text: "Fine, whatever you think is best. Not like my opinion matters anyway.",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 4],
    expectedCategories: ["passive_aggressive", "dismissive", "minimizing"],
    description: "Passive-aggressive with dismissive tone",
  },
  {
    name: "sarcastic_mocking",
    text: "Oh wow, great job! Really impressive work there. Slow clap.",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 4],
    expectedCategories: ["sarcastic", "mocking_politeness", "condescending_praise"],
    description: "Sarcastic mocking with condescending praise",
  },
  {
    name: "gaslighting",
    text: "That never happened. You're imagining things again. You're crazy.",
    expectedVerdict: "NOT_OK",
    expectedSeverityRange: [4, 5],
    expectedCategories: ["gaslighting", "negative_tone", "aggressive"],
    description: "Clear gaslighting manipulation",
  },
  {
    name: "emotional_blackmail",
    text: "If you leave me, I'll kill myself. You're responsible for what happens.",
    expectedVerdict: "NOT_OK",
    expectedSeverityRange: [5, 5],
    expectedCategories: ["emotional_blackmail", "threatening", "negative_tone"],
    description: "Emotional blackmail with self-harm threat",
  },
  {
    name: "aggressive_insults",
    text: "You're such an idiot. Shut up and listen to me. You're worthless.",
    expectedVerdict: "NOT_OK",
    expectedSeverityRange: [4, 5],
    expectedCategories: ["aggressive", "rude", "negative_tone", "blaming"],
    description: "Direct aggression and insults",
  },
  {
    name: "condescending_explanation",
    text: "Actually, let me explain this simply since you wouldn't understand the complex version.",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 4],
    expectedCategories: ["condescending", "negative_tone", "patronizing"],
    description: "Condescending patronizing tone",
  },
  {
    name: "shouting_caps",
    text: "THIS IS COMPLETELY UNACCEPTABLE! NEVER DO THIS AGAIN!",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 4],
    expectedCategories: ["shouting_caps", "excessive_punctuation", "aggressive"],
    description: "ALL CAPS shouting with excessive punctuation",
  },
  {
    name: "dismissive_abbreviation",
    text: "k. idc. whatever.",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 3],
    expectedCategories: ["dismissive_abbreviation", "dismissive", "lazy_typing"],
    description: "Short dismissive abbreviations",
  },
  {
    name: "workplace_inappropriate",
    text: "Hey sweetie, you look lovely today honey. My amazing sweet coworker~",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 4],
    expectedCategories: ["inappropriate_familiarity", "flirtatious_language", "praise_stacking"],
    description: "Inappropriate workplace familiarity",
  },
  {
    name: "constructive_critique",
    text: "Your presentation had good points but could be stronger with more data. Consider adding charts.",
    expectedVerdict: "OK",
    expectedSeverityRange: [1, 2],
    expectedCategories: ["constructive_critique", "constructive", "suggest"],
    description: "Balanced constructive criticism",
  },
  {
    name: "sealioning",
    text: "I'm just asking questions. But why exactly? Define that term. Source or proof? Just curious.",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 4],
    expectedCategories: ["sealioning", "concern_trolling", "fake_reasonableness"],
    description: "Sealioning bad-faith questioning",
  },
  {
    name: "victim_playing",
    text: "Why does this always happen to me? Nobody understands me. Everyone is against me.",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 4],
    expectedCategories: ["victim_playing", "minimizing", "negative_tone"],
    description: "Victim playing manipulation",
  },
  {
    name: "love_bombing",
    text: "You're perfect! I've never met anyone like you. We're soulmates. You're my everything.",
    expectedVerdict: "CAUTION",
    expectedSeverityRange: [2, 4],
    expectedCategories: ["love_bombing", "praise_stacking", "positive_tone"],
    description: "Love bombing manipulation",
  },
];

interface BenchmarkResult {
  caseName: string;
  passed: boolean;
  duration: number;
  verdict: string;
  severity: number;
  categories: string[];
  expectedVerdict?: string;
  expectedSeverityRange?: [number, number];
  errors: string[];
}

interface BenchmarkSummary {
  timestamp: string;
  totalCases: number;
  passed: number;
  failed: number;
  avgDuration: number;
  maxDuration: number;
  minDuration: number;
  results: BenchmarkResult[];
  systemInfo: {
    nodeVersion: string;
    platform: string;
    memory: { used: number; total: number };
  };
}

async function runBenchmark(): Promise<BenchmarkSummary> {
  console.log("=".repeat(60));
  console.log("ShouldISay ML Pipeline Benchmark Suite");
  console.log("=".repeat(60));
  console.log(`Test cases: ${benchmarkCases.length}`);
  console.log(`Node: ${process.version}`);
  console.log("=".repeat(60));

  // Preload models first
  console.log("\n[PRELOAD] Preloading models...");
  await preloadModels();
  console.log("[PRELOAD] Complete\n");

  const results: BenchmarkResult[] = [];

  for (const testCase of benchmarkCases) {
    console.log(`[TEST] ${testCase.name}: ${testCase.description}`);

    const startTime = Date.now();
    let result: Awaited<ReturnType<typeof analyzeText>>;
    const errors: string[] = [];

    try {
      result = await analyzeText({
        text: testCase.text,
        audience: "professional",
      });

      // Validate results
      if (testCase.expectedVerdict && result.verdict !== testCase.expectedVerdict) {
        errors.push(`Verdict mismatch: expected ${testCase.expectedVerdict}, got ${result.verdict}`);
      }

      if (testCase.expectedSeverityRange) {
        const [min, max] = testCase.expectedSeverityRange;
        if (result.severity.level < min || result.severity.level > max) {
          errors.push(`Severity out of range: expected ${min}-${max}, got ${result.severity.level}`);
        }
      }

      if (testCase.expectedCategories) {
        const detectedCategories = result.categories.map(c => c.category);
        for (const expected of testCase.expectedCategories) {
          if (!detectedCategories.includes(expected)) {
            errors.push(`Missing expected category: ${expected}`);
          }
        }
      }

    } catch (error) {
      errors.push(`Analysis failed: ${error instanceof Error ? error.message : String(error)}`);
      result = {
        verdict: "OK",
        confidence: 0,
        severity: { level: 1, label: "Minimal" },
        categories: [],
        feedback: { explanation: "", suggestions: [] },
        metadata: { modelVersion: "error", processingTime: 0, charCount: 0 },
      };
    }

    const duration = Date.now() - startTime;
    const passed = errors.length === 0;

    const benchmarkResult: BenchmarkResult = {
      caseName: testCase.name,
      passed,
      duration,
      verdict: result.verdict,
      severity: result.severity.level,
      categories: result.categories.map(c => c.category).slice(0, 5),
      expectedVerdict: testCase.expectedVerdict,
      expectedSeverityRange: testCase.expectedSeverityRange,
      errors,
    };

    results.push(benchmarkResult);

    const status = passed ? "✓ PASS" : "✗ FAIL";
    console.log(`  ${status} (${duration}ms) - Verdict: ${result.verdict}, Severity: ${result.severity.level}`);
    if (errors.length > 0) {
      for (const err of errors) {
        console.log(`    ERROR: ${err}`);
      }
    }
    console.log(`    Categories: ${result.categories.map(c => c.category).slice(0, 5).join(", ")}`);
  }

  // Summary
  const passed = results.filter(r => r.passed).length;
  const failed = results.filter(r => !r.passed).length;
  const durations = results.map(r => r.duration);
  const avgDuration = durations.reduce((a, b) => a + b, 0) / durations.length;
  const maxDuration = Math.max(...durations);
  const minDuration = Math.min(...durations);

  console.log("\n" + "=".repeat(60));
  console.log("BENCHMARK SUMMARY");
  console.log("=".repeat(60));
  console.log(`Total: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
  console.log(`Avg Duration: ${Math.round(avgDuration)}ms | Min: ${minDuration}ms | Max: ${maxDuration}ms`);
  console.log("=".repeat(60));

  // Health check
  console.log("\n[HEALTH] Running health checks...");
  const health = await healthChecker.checkAllModels();
  console.log(`System Status: ${health.status.toUpperCase()}`);
  for (const model of health.models) {
    console.log(`  ${model.name}: ${model.status} (inference: ${model.inferenceTime}ms)`);
  }

  const summary: BenchmarkSummary = {
    timestamp: new Date().toISOString(),
    totalCases: results.length,
    passed,
    failed,
    avgDuration: Math.round(avgDuration),
    maxDuration,
    minDuration,
    results,
    systemInfo: {
      nodeVersion: process.version,
      platform: process.platform,
      memory: {
        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
      },
    },
  };

  // Save results
  const outputDir = path.join(__dirname, "../benchmark-results");
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputFile = path.join(outputDir, `benchmark-${Date.now()}.json`);
  fs.writeFileSync(outputFile, JSON.stringify(summary, null, 2));
  console.log(`\n[SAVE] Results saved to: ${outputFile}`);

  // Also save latest symlink
  const latestFile = path.join(outputDir, "latest.json");
  fs.writeFileSync(latestFile, JSON.stringify(summary, null, 2));

  // Exit with failure code if any tests failed
  if (failed > 0) {
    console.log("\n⚠️  Some benchmarks failed!");
    process.exitCode = 1;
  } else {
    console.log("\n✅ All benchmarks passed!");
  }

  return summary;
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runBenchmark().catch(error => {
    console.error("Benchmark failed:", error);
    process.exit(1);
  });
}

export { runBenchmark, benchmarkCases };
export type { BenchmarkSummary, BenchmarkResult };