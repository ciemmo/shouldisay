// src/app/api/analytics/route.ts
// GET endpoint for user analytics

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { subMonths, subDays, format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval } from "date-fns";
import { z } from "zod";

export const dynamic = "force-dynamic";

const severitySchema = z.object({ level: z.number() });
const categoriesSchema = z.array(
  z.object({ category: z.string(), label: z.string() })
);

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;
    const now = new Date();
    const sixMonthsAgo = subMonths(now, 5);
    const weekAgo = subDays(now, 6);
    const weekStart = startOfWeek(now, { weekStartsOn: 1 }); // Monday
    const weekEnd = endOfWeek(now, { weekStartsOn: 1 });

    // Fetch all analyses for the user (6 months for trends)
    const analyses = await prisma.analysis.findMany({
      where: {
        userId,
        createdAt: { gte: sixMonthsAgo },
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
    const totalAnalyses = parsedAnalyses.length;

    // This month
    const thisMonthStart = startOfMonth(now);
    const analysesThisMonth = parsedAnalyses.filter(
      (a) => a.createdAt >= thisMonthStart
    ).length;

    // This week
    const analysesThisWeek = parsedAnalyses.filter(
      (a) => a.createdAt >= weekStart && a.createdAt <= weekEnd
    ).length;

    // Average severity
    const avgSeverity =
      parsedAnalyses.length > 0
        ? parsedAnalyses.reduce((sum, a) => sum + a.severity.level, 0) / parsedAnalyses.length
        : 0;

    // Verdict breakdown
    const verdictBreakdown: Record<string, number> = {};
    for (const a of parsedAnalyses) {
      verdictBreakdown[a.verdict] = (verdictBreakdown[a.verdict] || 0) + 1;
    }

    // Category breakdown
    const categoryBreakdown: Record<string, number> = {};
    for (const a of parsedAnalyses) {
      for (const cat of a.categories) {
        categoryBreakdown[cat.label] = (categoryBreakdown[cat.label] || 0) + 1;
      }
    }

    // Weekly trend (last 7 days)
    const daysOfWeek = eachDayOfInterval({ start: weekStart, end: weekEnd });
    const weeklyTrend = daysOfWeek.map((day) => {
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day);
      dayEnd.setHours(23, 59, 59, 999);
      const count = analyses.filter(
        (a) => a.createdAt >= dayStart && a.createdAt <= dayEnd
      ).length;
      return {
        day: format(day, "EEE"),
        date: format(day, "MMM d"),
        count,
      };
    });

    // Daily severity trend (last 7 days)
    const dailySeverityTrend = daysOfWeek.map((day) => {
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day);
      dayEnd.setHours(23, 59, 59, 999);
      const dayAnalyses = parsedAnalyses.filter(
        (a) => a.createdAt >= dayStart && a.createdAt <= dayEnd
      );
      const avg =
        dayAnalyses.length > 0
          ? dayAnalyses.reduce((sum, a) => sum + a.severity.level, 0) / dayAnalyses.length
          : 0;
      return {
        day: format(day, "EEE"),
        date: format(day, "MMM d"),
        avgSeverity: avg,
      };
    });

    // Monthly trend (last 6 months)
    const monthlyTrend: Array<{ month: string; count: number }> = [];
    const monthlySeverityTrend: Array<{ month: string; avgSeverity: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const monthStart = startOfMonth(subMonths(now, i));
      const monthEnd = endOfMonth(monthStart);
      const count = analyses.filter(
        (a) => a.createdAt >= monthStart && a.createdAt <= monthEnd
      ).length;
      monthlyTrend.push({
        month: format(monthStart, "MMM yyyy"),
        count,
      });

      const monthAnalyses = parsedAnalyses.filter(
        (a) => a.createdAt >= monthStart && a.createdAt <= monthEnd
      );
      const avg =
        monthAnalyses.length > 0
          ? monthAnalyses.reduce((sum, a) => sum + a.severity.level, 0) /
            monthAnalyses.length
          : 0;
      monthlySeverityTrend.push({
        month: format(monthStart, "MMM yyyy"),
        avgSeverity: avg,
      });
    }

    // Combined monthly data for dual-axis chart
    const monthlyCombined = monthlyTrend.map((m, i) => ({
      month: m.month,
      count: m.count,
      avgSeverity: monthlySeverityTrend[i].avgSeverity,
    }));

    return NextResponse.json({
      totalAnalyses,
      analysesThisMonth,
      analysesThisWeek,
      avgSeverity,
      verdictBreakdown,
      categoryBreakdown,
      monthlyTrend,
      monthlyCombined,
      severityTrend: monthlySeverityTrend,
      weeklyTrend,
      dailySeverityTrend,
    });
  } catch (error) {
    console.error("Analytics error:", error);
    return NextResponse.json({ error: "Failed to fetch analytics" }, { status: 500 });
  }
}
