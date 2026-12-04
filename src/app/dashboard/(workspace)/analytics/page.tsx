// src/app/(dashboard)/analytics/page.tsx
// Analytics page - usage stats and insights with charts

"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import {
  BarChart2,
  TrendingUp,
  MessageSquare,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Calendar,
  Clock,
  Download,
  ExternalLink,
  ChevronRight,
} from "lucide-react";
import {
  WeeklyAnalysesChart,
  SeverityTrendChart,
  VerdictDistributionChart,
  TopCategoriesChart,
  MonthlyTrendChart,
  StatCard,
} from "@/components/analytics/AnalyticsCharts";
import { cn } from "@/lib/utils";

type Period = "7d" | "30d" | "90d" | "1y";

interface ComparisonData {
  totalAnalysesChange: number;
  avgSeverityChange: number;
  analysesThisWeekChange: number;
  analysesThisMonthChange: number;
}

interface AnalyticsData {
  period: Period;
  totalAnalyses: number;
  analysesThisMonth: number;
  analysesThisWeek: number;
  avgSeverity: number;
  verdictBreakdown: Record<string, number>;
  categoryBreakdown: Record<string, number>;
  monthlyTrend: Array<{ month: string; count: number }>;
  monthlyCombined: Array<{ month: string; count: number; avgSeverity: number }>;
  severityTrend: Array<{ month: string; avgSeverity: number }>;
  weeklyTrend: Array<{ day: string; date: string; count: number; avgSeverity: number }>;
  dailySeverityTrend: Array<{ day: string; date: string; count: number; avgSeverity: number }>;
  comparison: ComparisonData;
}

const verdictConfig = {
  GOOD: { color: "bg-green-100 text-green-800", icon: CheckCircle, label: "Good" },
  OK: { color: "bg-blue-100 text-blue-800", icon: CheckCircle, label: "OK" },
  CAUTION: { color: "bg-yellow-100 text-yellow-800", icon: AlertTriangle, label: "Caution" },
  NOT_OK: { color: "bg-red-100 text-red-800", icon: XCircle, label: "Not OK" },
  BAD: { color: "bg-red-200 text-red-900", icon: XCircle, label: "Bad" },
  UNCERTAIN: { color: "bg-gray-100 text-gray-800", icon: AlertTriangle, label: "Uncertain" },
};

const periodOptions: { value: Period; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "1y", label: "Last year" },
];

function formatChange(change: number): { text: string; color: string } {
  if (change > 0) return { text: `+${change.toFixed(1)}%`, color: "text-green-600" };
  if (change < 0) return { text: `${change.toFixed(1)}%`, color: "text-red-600" };
  return { text: "—", color: "text-muted-foreground" };
}

export default function AnalyticsPage() {
  const { data: session } = useSession();
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>("30d");

  const fetchAnalytics = async (p: Period) => {
    setIsLoading(true);
    setError(null);
    try {
      const controller = new AbortController();
      const response = await fetch(`/api/analytics?period=${p}`, { signal: controller.signal });
      if (!response.ok) throw new Error("Failed to fetch analytics");
      const data = await response.json();
      setAnalytics(data);
    } catch (error: unknown) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        console.error("Analytics error:", error);
        setError("Failed to load analytics");
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!session?.user) return;
    fetchAnalytics(period);
  }, [session?.user, period]);

  const handleExport = async () => {
    if (!analytics) return;
    try {
      const response = await fetch(`/api/analytics?period=${period}&format=csv`);
      if (!response.ok) throw new Error("Export failed");
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `analytics-${period}-${new Date().toISOString().split("T")[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error) {
      console.error("Export error:", error);
      alert("Failed to export CSV");
    }
  };

  if (!session?.user) {
    return (
      <div className="max-w-3xl mx-auto text-center py-12">
        <h1 className="text-3xl font-bold mb-4">Sign in to View Analytics</h1>
        <p className="text-muted-foreground mb-6">
          Create an account or sign in to see your communication insights.
        </p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="animate-pulse space-y-6">
          <div className="h-8 bg-muted rounded w-1/4" />
          <div className="grid md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 bg-muted rounded" />
            ))}
          </div>
          <div className="h-64 bg-muted rounded" />
          <div className="h-64 bg-muted rounded" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-3xl mx-auto text-center py-12">
        <AlertTriangle className="h-12 w-12 mx-auto text-yellow-500 mb-4" />
        <h1 className="text-2xl font-bold mb-2">Unable to Load Analytics</h1>
        <p className="text-muted-foreground mb-6">{error}</p>
        <button
          onClick={() => fetchAnalytics(period)}
          className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:opacity-90"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!analytics || analytics.totalAnalyses === 0) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Analytics</h1>
            <p className="text-muted-foreground mt-1">
              Your communication insights will appear here after you run some analyses.
            </p>
          </div>
        </div>
        <div className="grid md:grid-cols-2 gap-4">
          <StatCard title="Total Analyses" value={0} icon={MessageSquare} color="brand" />
          <StatCard title="This Week" value={0} icon={Calendar} color="blue" />
          <StatCard title="This Month" value={0} icon={TrendingUp} color="green" />
          <StatCard title="Avg Severity" value="—" icon={AlertTriangle} color="yellow" />
        </div>
        <div className="text-center py-12">
          <BarChart2 className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
          <h3 className="text-lg font-medium mb-2">No data yet</h3>
          <p className="text-muted-foreground mb-6">
            Start analyzing messages to see your communication patterns and trends.
          </p>
          <a href="/dashboard/analyze" className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md hover:opacity-90">
            Run First Analysis
          </a>
        </div>
      </div>
    );
  }

  const totalAnalyses = analytics.totalAnalyses;
  const analysesThisWeek = analytics.analysesThisWeek;
  const analysesThisMonth = analytics.analysesThisMonth;
  const avgSeverity = analytics.avgSeverity;
  const comparison = analytics.comparison;

  const verdictEntries = Object.entries(analytics.verdictBreakdown).map(([verdict, count]) => ({
    verdict,
    count,
    percentage: totalAnalyses > 0 ? count / totalAnalyses : 0,
  }));

  const categoryEntries = Object.entries(analytics.categoryBreakdown)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([category, count]) => ({
      category,
      count,
      percentage: totalAnalyses > 0 ? count / totalAnalyses : 0,
    }));

  const totalChange = formatChange(comparison.totalAnalysesChange);
  const severityChange = formatChange(comparison.avgSeverityChange);
  const weekChange = formatChange(comparison.analysesThisWeekChange);
  const monthChange = formatChange(comparison.analysesThisMonthChange);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header with Period Selector & Export */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Analytics</h1>
          <p className="text-muted-foreground mt-1">
            Track your communication patterns and improvement over time.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value as Period);
              fetchAnalytics(e.target.value as Period);
            }}
            className="px-3 py-2 border rounded-md bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {periodOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-3 py-2 border rounded-md hover:bg-accent transition-colors text-sm"
            title="Export CSV"
          >
            <Download className="h-4 w-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Key Metrics with WoW/MoM comparison */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Analyses"
          value={totalAnalyses}
          icon={MessageSquare}
          color="brand"
          change={totalChange.text}
          changeColor={totalChange.color}
        />
        <StatCard
          title="This Week"
          value={analysesThisWeek}
          icon={Calendar}
          color="blue"
          change={weekChange.text}
          changeColor={weekChange.color}
        />
        <StatCard
          title="This Month"
          value={analysesThisMonth}
          icon={TrendingUp}
          color="green"
          change={monthChange.text}
          changeColor={monthChange.color}
        />
        <StatCard
          title="Avg Severity"
          value={`${avgSeverity.toFixed(1)}/5`}
          icon={AlertTriangle}
          color={avgSeverity >= 3.5 ? "red" : avgSeverity >= 2.5 ? "yellow" : "green"}
          change={severityChange.text}
          changeColor={severityChange.color}
        />
      </div>

      {/* Weekly Charts Row */}
      <div className="grid gap-6 lg:grid-cols-2">
        <WeeklyAnalysesChart data={analytics.weeklyTrend} />
        <SeverityTrendChart data={analytics.dailySeverityTrend} />
      </div>

      {/* Verdict Distribution & Top Categories */}
      <div className="grid gap-6 lg:grid-cols-2">
        <VerdictDistributionChart data={verdictEntries} />
        <TopCategoriesChart data={categoryEntries} />
      </div>

      {/* Monthly Trend (Dual Axis) */}
      <MonthlyTrendChart data={analytics.monthlyCombined} />

      {/* Detailed Verdict Breakdown with click-through */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="lg:col-span-2">
          <div className="bg-card border rounded-lg p-6">
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <CheckCircle className="h-5 w-5" />
              Detailed Verdict Breakdown
            </h3>
            <div className="space-y-3">
              {verdictEntries.map(({ verdict, count, percentage }) => {
                const config = verdictConfig[verdict as keyof typeof verdictConfig];
                const Icon = config?.icon || CheckCircle;
                return (
                  <a
                    key={verdict}
                    href={`/dashboard/history?verdict=${verdict}`}
                    className="flex items-center gap-4 hover:bg-accent/50 rounded-lg p-2 transition-colors group"
                  >
                    <div className={cn("h-10 w-10 rounded-lg flex items-center justify-center", config?.color)}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex-1">
                      <div className="flex justify-between text-sm">
                        <span className="font-medium">{config?.label || verdict}</span>
                        <span className="text-muted-foreground">{count} ({(percentage * 100).toFixed(1)}%)</span>
                      </div>
                      <div className="mt-1 h-3 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-brand transition-all duration-500 group-hover:opacity-80"
                          style={{ width: `${(percentage * 100).toFixed(1)}%` }}
                        />
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}