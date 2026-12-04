// src/app/api/analytics/route.ts
// GET endpoint for user analytics

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { subMonths, subDays, format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, subYears, isAfter } from "date-fns";
import { z } from "zod";

export const dynamic = "force-dynamic";

const severitySchema = z.object({ level: z.number() });
const categoriesSchema = z.array(
  z.object({ category: z.string(), label: z.string() })
);

type Period = "7d" | "30d" | "90d" | "1y";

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

function filterByPeriod(analyses: any[], start: Date, end: Date) {
  return analyses.filter(a => isAfter(a.createdAt, start) && a.createdAt <= end);
}

function calculateStats(analyses: any[]) {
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
          a.categories.map((c: any) => c.label).join("; "),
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
    });
  } catch (error) {
    console.error("Analytics error:", error);
    return NextResponse.json({ error: "Failed to fetch analytics" }, { status: 500 });
  }
}
