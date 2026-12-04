// src/components/analytics/AnalyticsCharts.tsx
// Chart components for analytics page using Recharts

"use client";

import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  Cell,
  PieChart,
  Pie,
  ComposedChart,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { cn } from "@/lib/utils";

interface WeeklyDataPoint {
  day: string;
  date: string;
  count: number;
}

interface SeverityDataPoint {
  day: string;
  date: string;
  avgSeverity: number;
}

interface CategoryDataPoint {
  category: string;
  count: number;
  percentage: number;
}

interface VerdictDataPoint {
  verdict: string;
  count: number;
  percentage: number;
}

interface MonthlyDataPoint {
  month: string;
  count: number;
  avgSeverity: number;
}

// Color schemes
const VERDICT_COLORS: Record<string, string> = {
  GOOD: "#22c55e",
  OK: "#3b82f6",
  CAUTION: "#f59e0b",
  NOT_OK: "#ef4444",
  BAD: "#dc2626",
  UNCERTAIN: "#6b7280",
};

const SEVERITY_COLORS = ["#22c55e", "#84cc16", "#f59e0b", "#fb923c", "#ef4444"];

const CATEGORY_COLORS = [
  "#3b82f6", "#8b5cf6", "#ec4899", "#f59e0b", "#22c55e",
  "#06b6d4", "#f97316", "#84cc16", "#6366f1", "#d946ef",
];

export function WeeklyAnalysesChart({ data }: { data: WeeklyDataPoint[] }) {
  if (!data?.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 3v18h18" />
            <path d="m19 9-5 5-4-4-3 3" />
          </svg>
          Weekly Analyses
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
              <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <YAxis
                type="category"
                dataKey="day"
                width={60}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12 }}
              />
              <Tooltip
                formatter={(value) => [typeof value === "number" ? value : 0, "analyses"]}
                contentStyle={{
                  backgroundColor: "#fff",
                  border: "1px solid #e5e7eb",
                  borderRadius: "8px",
                  boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
                }}
              />
              <Bar
                dataKey="count"
                radius={[0, 4, 4, 0]}
                maxBarSize={32}
              >
                {data.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={CATEGORY_COLORS[index % CATEGORY_COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-sm text-muted-foreground mt-4 text-center">
          {data.reduce((sum, d) => sum + d.count, 0)} analyses this week
        </p>
      </CardContent>
    </Card>
  );
}

export function SeverityTrendChart({ data }: { data: SeverityDataPoint[] }) {
  if (!data?.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 3v18h18" />
            <path d="m19 9-5 5-4-4-3 3" />
          </svg>
          Daily Avg Severity
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="severityGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis
                dataKey="day"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12 }}
              />
              <YAxis
                domain={[0, 5]}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12 }}
                tickFormatter={(v) => `${v}/5`}
              />
              <Tooltip
                formatter={(value) => [typeof value === "number" ? value.toFixed(1) : "0", "avg severity"]}
                contentStyle={{
                  backgroundColor: "#fff",
                  border: "1px solid #e5e7eb",
                  borderRadius: "8px",
                  boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
                }}
                labelFormatter={(day) => day as string}
              />
              <Area
                type="monotone"
                dataKey="avgSeverity"
                stroke="#f59e0b"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#severityGradient)"
              />
              <Line
                type="monotone"
                dataKey="avgSeverity"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={{ r: 4, strokeWidth: 2, fill: "#fff", stroke: "#f59e0b" }}
                activeDot={{ r: 6, strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <p className="text-sm text-muted-foreground mt-4 text-center">
          Average: {(data.reduce((sum, d) => sum + d.avgSeverity, 0) / data.length).toFixed(1)}/5
        </p>
      </CardContent>
    </Card>
  );
}

export function VerdictDistributionChart({ data }: { data: VerdictDataPoint[] }) {
  if (!data?.length) return null;

  const total = data.reduce((sum, d) => sum + d.count, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 6v6l4 2" />
          </svg>
          Verdict Distribution
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  cx="50%"
                  cy="50%"
                  innerRadius={60}
                  outerRadius={80}
                  paddingAngle={2}
                  dataKey="count"
                  nameKey="verdict"
                  label={({ name, percent }) => `${name} ${((percent ?? 0) * 100).toFixed(1)}%`}
                  labelLine={false}
                >
                  {data.map((entry, index) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={VERDICT_COLORS[entry.verdict] || CATEGORY_COLORS[index % CATEGORY_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => {
                    const pct = total > 0 && typeof value === "number" ? ((value / total) * 100).toFixed(1) : "0";
                    return [typeof value === "number" ? value : 0, `${name as string} (${pct}%)`];
                  }}
                  contentStyle={{
                    backgroundColor: "#fff",
                    border: "1px solid #e5e7eb",
                    borderRadius: "8px",
                    boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
                  }}
                />
                <Legend
                  layout="vertical"
                  align="right"
                  verticalAlign="middle"
                  iconType="circle"
                  iconSize={10}
                  formatter={(verdict) => (
                    <span className="capitalize">{verdict.replace(/_/g, " ")}</span>
                  )}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap justify-center gap-4 text-sm">
            {data.map((entry) => (
              <div
                key={entry.verdict}
                className="flex items-center gap-2"
                style={{ color: VERDICT_COLORS[entry.verdict] || "#6b7280" }}
              >
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: VERDICT_COLORS[entry.verdict] || "#6b7280" }} />
                <span>{entry.verdict}: {entry.count} ({(entry.count / total * 100).toFixed(1)}%)</span>
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function TopCategoriesChart({ data }: { data: CategoryDataPoint[] }) {
  if (!data?.length) return null;

  const topData = data.slice(0, 8);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 3v18h18" />
            <path d="m19 9-5 5-4-4-3 3" />
          </svg>
          Top Categories
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={topData} layout="vertical" margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
              <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
              <YAxis
                type="category"
                dataKey="category"
                width={140}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11 }}
              />
              <Tooltip
                formatter={(value) => [typeof value === "number" ? value : 0, "detections"]}
                contentStyle={{
                  backgroundColor: "#fff",
                  border: "1px solid #e5e7eb",
                  borderRadius: "8px",
                  boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
                }}
              />
              <Bar dataKey="count" radius={[0, 4, 4, 0]} maxBarSize={24}>
                {topData.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={CATEGORY_COLORS[index % CATEGORY_COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

export function MonthlyTrendChart({ data }: { data: MonthlyDataPoint[] }) {
  if (!data?.length) return null;

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 3v18h18" />
            <path d="m19 9-5 5-4-4-3 3" />
          </svg>
          Monthly Trends
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis
                dataKey="month"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12 }}
              />
              <YAxis
                yAxisId="left"
                domain={[0, "dataMax + 2"]}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12 }}
                orientation="left"
              />
              <YAxis
                yAxisId="right"
                domain={[0, 5]}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12 }}
                orientation="right"
                tickFormatter={(v) => `${v}/5`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#fff",
                  border: "1px solid #e5e7eb",
                  borderRadius: "8px",
                  boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
                }}
                labelFormatter={(month) => month as string}
                formatter={(value, name) => {
                  if (name === "count") return [typeof value === "number" ? value : 0, "analyses"];
                  return [typeof value === "number" ? value.toFixed(1) : "0", "avg severity"];
                }}
              />
              <Legend
                layout="horizontal"
                align="center"
                verticalAlign="top"
                iconType="circle"
                iconSize={10}
              />
              <Bar
                yAxisId="left"
                dataKey="count"
                name="Analyses"
                fill="#3b82f6"
                radius={[4, 4, 0, 0]}
                maxBarSize={40}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="avgSeverity"
                name="Avg Severity"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={{ r: 4, strokeWidth: 2, fill: "#fff", stroke: "#f59e0b" }}
                activeDot={{ r: 6, strokeWidth: 2 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

// Summary stat cards
export function StatCard({
  title,
  value,
  change,
  changeColor,
  icon: Icon,
  color = "brand",
}: {
  title: string;
  value: string | number;
  change?: string;
  changeColor?: string;
  icon: React.ComponentType<{ className?: string }>;
  color?: "brand" | "green" | "red" | "yellow" | "blue";
}) {
  const colorClasses = {
    brand: "bg-brand/10 text-brand",
    green: "bg-green-100 text-green-600",
    red: "bg-red-100 text-red-600",
    yellow: "bg-yellow-100 text-yellow-600",
    blue: "bg-blue-100 text-blue-600",
  };

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-muted-foreground">{title}</p>
            <p className="text-3xl font-bold mt-1">{value}</p>
            {change && (
              <p className={cn("text-sm mt-1", changeColor)}>{change}</p>
            )}
          </div>
          <div className={cn("h-12 w-12 rounded-lg flex items-center justify-center", colorClasses[color])}>
            <Icon className="h-6 w-6" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}