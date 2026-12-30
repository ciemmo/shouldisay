// src/app/api/analytics/route.ts
// GET endpoint for user analytics

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { subMonths, subDays, format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, subYears, isAfter, differenceInDays, startOfDay } from "date-fns";
import { z } from "zod";

export const dynamic = "force-dynamic";

const severitySchema = z.object({ level: z.number() });
const categoriesSchema = z.array(
  z.object({ category: z.string(), label: z.string() })
);

type Period = "7d" | "30d" | "90d" | "1y";

type AnalysisRecord = {
  createdAt: Date;
  severity: { level: number };
  verdict: string;
  categories: { category: string; label: string; score?: number }[];
  metrics?: Record<string, unknown>;
};

// Category type classification for radar chart
const CATEGORY_TYPES: Record<string, "positive" | "negative" | "neutral" | "clarity" | "empathy" | "assertiveness" | "conciseness"> = {
  // Positive/constructive
  constructive: "positive",
  polite: "positive",
  collaborative: "positive",
  empathetic: "positive",
  validating: "positive",
  constructive_critique: "positive",

  // Negative categories
  aggressive: "negative",
  dismissive: "negative",
  sarcastic: "negative",
  manipulative: "negative",
  passive_aggressive: "negative",
  condescending: "negative",
  gaslighting: "negative",
  guilt_tripping: "negative",
  stonewalling: "negative",
  deflection: "negative",
  backhanded_compliment: "negative",
  victim_playing: "negative",
  minimizing: "negative",
  love_bombing: "negative",
  sealioning: "negative",
  concern_trolling: "negative",
  negging: "negative",
  emotional_blackmail: "negative",
  tone_policing: "negative",
  projection: "negative",
  moving_goalposts: "negative",
  triangulation: "negative",

  // Sarcasm types
  mocking_politeness: "negative",
  feigned_ignorance: "negative",
  false_alignment: "negative",
  weaponized_helpfulness: "negative",
  performative_empathy: "negative",
  condescending_praise: "negative",
  fake_reasonableness: "negative",
  veiled_threat: "negative",
  dismissive_just: "negative",

  // Typing quirks
  dismissive_abbreviation: "negative",
  uncertain_typing: "neutral",
  emphatic_repetition: "neutral",
  shouting_caps: "negative",
  excessive_punctuation: "neutral",
  keyboard_smash: "negative",
  lazy_typing: "neutral",
  over_apologetic: "negative",
  hedging: "neutral",
  demanding_brevity: "negative",
  performative_thinking: "neutral",

  // Workplace
  inappropriate_familiarity: "negative",
  flirtatious_language: "negative",
  praise_stacking: "neutral",

  // Pressure
  urgent: "neutral",

  // Clarity indicators
  clarity: "clarity",
  concise: "conciseness",
  direct: "assertiveness",
  rambling: "negative",
  vague: "negative",
};

function getPeriodStart(period: Period, now: Date): Date {
  switch (period) {
    case "7d": return subDays(now, 6);
    case "30d": return subDays(now, 29);
    case "90d": return subDays(now, 89);
    case "1y": return subYears(now, 1);
  }
}

function getPreviousPeriodStart(period: Period, now: Date): { start: Date; end: Date } {
  const currentStart = getPeriodStart(period, now);
  const diffMs = now.getTime() - currentStart.getTime();
  return {
    start: new Date(currentStart.getTime() - diffMs),
    end: new Date(currentStart.getTime() - 1),
  };
}

function filterByPeriod(analyses: AnalysisRecord[], start: Date, end: Date) {
  return analyses.filter(a => isAfter(a.createdAt, start) && a.createdAt <= end);
}

function calculateStats(analyses: AnalysisRecord[]) {
  const total = analyses.length;
  const avgSeverity = total > 0
    ? analyses.reduce((sum, a) => sum + a.severity.level, 0) / total
    : 0;
  const verdictBreakdown: Record<string, number> = {};
  const categoryBreakdown: Record<string, number> = {};
  for (const a of analyses) {
    verdictBreakdown[a.verdict] = (verdictBreakdown[a.verdict] || 0) + 1;
    for (const cat of a.categories) {
      categoryBreakdown[cat.label] = (categoryBreakdown[cat.label] || 0) + 1;
    }
  }
  return { total, avgSeverity, verdictBreakdown, categoryBreakdown };
}

// Calculate communication profile radar data
function calculateRadarData(analyses: AnalysisRecord[]) {
  const dimensionScores = {
    positivity: 0,      // positive categories / total
    clarity: 0,         // clarity/conciseness categories
    empathy: 0,         // empathetic/validating categories
    assertiveness: 0,   // direct/assertive without aggressive
    conciseness: 0,     // concise vs rambling
    emotionalControl: 0, // low negative/manipulation
  };

  let totalCats = 0;
  const dimensionCounts = { positivity: 0, clarity: 0, empathy: 0, assertiveness: 0, conciseness: 0, emotionalControl: 0 };

  for (const a of analyses) {
    for (const cat of a.categories) {
      const type = CATEGORY_TYPES[cat.category] || "neutral";
      totalCats++;

      switch (type) {
        case "positive":
          dimensionScores.positivity += cat.score || 1;
          dimensionCounts.positivity++;
          dimensionScores.emotionalControl += cat.score || 1;
          dimensionCounts.emotionalControl++;
          break;
        case "clarity":
          dimensionScores.clarity += cat.score || 1;
          dimensionCounts.clarity++;
          break;
        case "empathy":
          dimensionScores.empathy += cat.score || 1;
          dimensionCounts.empathy++;
          break;
        case "assertiveness":
          dimensionScores.assertiveness += cat.score || 1;
          dimensionCounts.assertiveness++;
          break;
        case "conciseness":
          dimensionScores.conciseness += cat.score || 1;
          dimensionCounts.conciseness++;
          break;
        case "negative":
          // Negative categories reduce emotional control
          dimensionScores.emotionalControl -= (cat.score || 1) * 0.5;
          dimensionCounts.emotionalControl++;
          break;
      }
    }
  }

  // Normalize to 0-100 scale
  const normalize = (score: number, count: number) => {
    if (count === 0) return 50; // neutral default
    const avg = score / count;
    // Map to 0-100, with 50 as neutral
    return Math.max(0, Math.min(100, 50 + (avg - 1) * 25));
  };

  return {
    positivity: Math.round(normalize(dimensionScores.positivity, dimensionCounts.positivity)),
    clarity: Math.round(normalize(dimensionScores.clarity, dimensionCounts.clarity)),
    empathy: Math.round(normalize(dimensionScores.empathy, dimensionCounts.empathy)),
    assertiveness: Math.round(normalize(dimensionScores.assertiveness, dimensionCounts.assertiveness)),
    conciseness: Math.round(normalize(dimensionScores.conciseness, dimensionCounts.conciseness)),
    emotionalControl: Math.round(normalize(dimensionScores.emotionalControl, dimensionCounts.emotionalControl)),
  };
}

// Find top improvement area (most frequent negative category)
function getTopImprovementArea(categoryBreakdown: Record<string, number>) {
  const negativeCategories = Object.entries(categoryBreakdown)
    .filter(([cat]) => CATEGORY_TYPES[cat] === "negative")
    .sort((a, b) => b[1] - a[1]);

  if (negativeCategories.length === 0) return null;

  const [category, count] = negativeCategories[0];
  const totalNegative = negativeCategories.reduce((sum, [, c]) => sum + c, 0);

  return {
    category,
    count,
    percentage: totalNegative > 0 ? Math.round((count / totalNegative) * 100) : 0,
    label: category.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase()),
  };
}

// Calculate streak (consecutive days with at least one analysis)
function calculateStreak(analyses: AnalysisRecord[], now: Date) {
  if (analyses.length === 0) return { current: 0, longest: 0 };

  // Get unique dates with analyses
  const analysisDates = new Set(
    analyses.map(a => startOfDay(a.createdAt).getTime())
  );

  // Current streak - count back from today
  let currentStreak = 0;
  const today = startOfDay(now).getTime();
  let checkDate = today;

  // If today has analysis, start from today; otherwise start from yesterday
  if (!analysisDates.has(today)) {
    checkDate = today - 24 * 60 * 60 * 1000; // yesterday
  }

  while (analysisDates.has(checkDate)) {
    currentStreak++;
    checkDate -= 24 * 60 * 60 * 1000;
  }

  // Longest streak - scan all dates
  const sortedDates = Array.from(analysisDates).sort((a, b) => a - b);
  let longestStreak = 0;
  let currentRun = 0;
  let prevDate = 0;

  for (const date of sortedDates) {
    if (prevDate === 0 || date - prevDate === 24 * 60 * 60 * 1000) {
      currentRun++;
    } else {
      currentRun = 1;
    }
    longestStreak = Math.max(longestStreak, currentRun);
    prevDate = date;
  }

  return { current: currentStreak, longest: longestStreak };
}

// Progress tracking: severity trend and verdict improvement over time
function calculateProgress(parsedAnalyses: AnalysisRecord[], periodStart: Date, now: Date) {
  // Split period into 4 equal chunks for progress comparison
  const totalMs = now.getTime() - periodStart.getTime();
  const chunkMs = totalMs / 4;

  const chunks = [];
  for (let i = 0; i < 4; i++) {
    const chunkStart = new Date(periodStart.getTime() + i * chunkMs);
    const chunkEnd = new Date(periodStart.getTime() + (i + 1) * chunkMs);
    const chunkData = parsedAnalyses.filter(a => a.createdAt >= chunkStart && a.createdAt < chunkEnd);

    if (chunkData.length > 0) {
      const avgSeverity = chunkData.reduce((s, a) => s + a.severity.level, 0) / chunkData.length;
      const okCount = chunkData.filter(a => a.verdict === "OK" || a.verdict === "GOOD").length;
      const verdictRate = (okCount / chunkData.length) * 100;
      chunks.push({
        period: `${i + 1}`,
        avgSeverity: Math.round(avgSeverity * 10) / 10,
        verdictRate: Math.round(verdictRate),
        count: chunkData.length,
      });
    } else {
      chunks.push({
        period: `${i + 1}`,
        avgSeverity: 0,
        verdictRate: 0,
        count: 0,
      });
    }
  }

  // Calculate improvement: compare first vs last chunk with data
  const firstWithData = chunks.find(c => c.count > 0);
  const lastWithData = chunks.filter(c => c.count > 0).pop();

  let severityImprovement = 0;
  let verdictImprovement = 0;

  if (firstWithData && lastWithData && firstWithData !== lastWithData) {
    severityImprovement = Math.round(((firstWithData.avgSeverity - lastWithData.avgSeverity) / firstWithData.avgSeverity) * 100);
    verdictImprovement = lastWithData.verdictRate - firstWithData.verdictRate;
  }

  return {
    chunks,
    severityImprovement,
    verdictImprovement,
  };
}

export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const period = (searchParams.get("period") as Period) || "30d";
    const exportFormat = searchParams.get("format"); // "csv" for export

    const userId = session.user.id;
    const now = new Date();
    const periodStart = getPeriodStart(period, now);

    // Fetch analyses for the period + previous period for comparison
    const maxLookback = period === "1y" ? subYears(now, 2) : subMonths(now, period === "90d" ? 6 : 3);
    const analyses = await prisma.analysis.findMany({
      where: {
        userId,
        createdAt: { gte: maxLookback },
      },
      select: {
        verdict: true,
        severity: true,
        categories: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    });

    const parsedAnalyses = analyses.map((analysis) => ({
      ...analysis,
      severity: severitySchema.parse(analysis.severity),
      categories: categoriesSchema.parse(analysis.categories),
    }));

    // Current period
    const currentAnalyses = filterByPeriod(parsedAnalyses, periodStart, now);
    const current = calculateStats(currentAnalyses);

    // Previous period (for WoW/MoM comparison)
    const prevPeriod = getPreviousPeriodStart(period, now);
    const prevAnalyses = filterByPeriod(parsedAnalyses, prevPeriod.start, prevPeriod.end);
    const previous = calculateStats(prevAnalyses);

    // CSV export
    if (exportFormat === "csv") {
      const headers = ["Date", "Verdict", "Severity", "Categories"];
      const rows = currentAnalyses
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(a => [
          a.createdAt.toISOString().split("T")[0],
          a.verdict,
          a.severity.level,
          a.categories.map((c) => c.label).join("; "),
        ]);
      const csv = [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
      return new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="analytics-${period}-${now.toISOString().split("T")[0]}.csv"`,
        },
      });
    }

    // Weekly/daily trends for current period
    const daysInPeriod = eachDayOfInterval({ start: periodStart, end: now });
    const weeklyTrend = daysInPeriod.map((day) => {
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day);
      dayEnd.setHours(23, 59, 59, 999);
      const dayData = currentAnalyses.filter(a => a.createdAt >= dayStart && a.createdAt <= dayEnd);
      return {
        day: format(day, "EEE"),
        date: format(day, "MMM d"),
        count: dayData.length,
        avgSeverity: dayData.length > 0 ? dayData.reduce((s, a) => s + a.severity.level, 0) / dayData.length : 0,
      };
    });

    // Monthly trend (up to 12 months)
    const monthsToShow = period === "1y" ? 12 : period === "90d" ? 6 : 3;
    const monthlyTrend: Array<{ month: string; count: number }> = [];
    const monthlySeverityTrend: Array<{ month: string; avgSeverity: number }> = [];
    for (let i = monthsToShow - 1; i >= 0; i--) {
      const monthStart = startOfMonth(subMonths(now, i));
      const monthEnd = endOfMonth(monthStart);
      const monthData = parsedAnalyses.filter(a => a.createdAt >= monthStart && a.createdAt <= monthEnd);
      monthlyTrend.push({
        month: format(monthStart, "MMM yyyy"),
        count: monthData.length,
      });
      monthlySeverityTrend.push({
        month: format(monthStart, "MMM yyyy"),
        avgSeverity: monthData.length > 0 ? monthData.reduce((s, a) => s + a.severity.level, 0) / monthData.length : 0,
      });
    }

    const monthlyCombined = monthlyTrend.map((m, i) => ({
      month: m.month,
      count: m.count,
      avgSeverity: monthlySeverityTrend[i].avgSeverity,
    }));

    // Insight Layer calculations
    const radarData = calculateRadarData(currentAnalyses);
    const topImprovementArea = getTopImprovementArea(current.categoryBreakdown);
    const streak = calculateStreak(parsedAnalyses, now);
    const progress = calculateProgress(parsedAnalyses, periodStart, now);

    // Calculate changes
    const calculateChange = (current: number, previous: number) => {
      if (previous === 0) return current > 0 ? 100 : 0;
      return ((current - previous) / previous) * 100;
    };

    return NextResponse.json({
      period,
      totalAnalyses: current.total,
      analysesThisMonth: currentAnalyses.filter(a => a.createdAt >= startOfMonth(now)).length,
      analysesThisWeek: currentAnalyses.filter(a => a.createdAt >= startOfWeek(now, { weekStartsOn: 1 })).length,
      avgSeverity: current.avgSeverity,
      verdictBreakdown: current.verdictBreakdown,
      categoryBreakdown: current.categoryBreakdown,
      monthlyTrend,
      monthlyCombined,
      severityTrend: monthlySeverityTrend,
      weeklyTrend,
      dailySeverityTrend: weeklyTrend, // same data, different key for charts
      // Comparison data
      comparison: {
        totalAnalysesChange: calculateChange(current.total, previous.total),
        avgSeverityChange: calculateChange(current.avgSeverity, previous.avgSeverity),
        analysesThisWeekChange: calculateChange(
          currentAnalyses.filter(a => a.createdAt >= startOfWeek(now, { weekStartsOn: 1 })).length,
          prevAnalyses.filter(a => a.createdAt >= startOfWeek(prevPeriod.end, { weekStartsOn: 1 })).length
        ),
        analysesThisMonthChange: calculateChange(
          currentAnalyses.filter(a => a.createdAt >= startOfMonth(now)).length,
          prevAnalyses.filter(a => a.createdAt >= startOfMonth(prevPeriod.end)).length
        ),
      },
      // Insight Layer
      radarData,
      topImprovementArea,
      streak,
      progress,
    });
  } catch (error) {
    console.error("Analytics error:", error);
    return NextResponse.json({ error: "Failed to fetch analytics" }, { status: 500 });
  }
}
