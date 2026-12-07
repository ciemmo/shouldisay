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
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import {
  Target,
  TrendingUp,
  Flame,
  Award,
  AlertTriangle,
  CheckCircle,
} from "lucide-react";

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

// Radar Chart for Communication Profile
interface RadarData {
  positivity: number;
  clarity: number;
  empathy: number;
  assertiveness: number;
  conciseness: number;
  emotionalControl: number;
}

interface RadarDataPoint {
  dimension: string;
  score: number;
  fullMark: number;
}

const RADAR_DIMENSIONS = [
  { key: "positivity", label: "Positivity" },
  { key: "clarity", label: "Clarity" },
  { key: "empathy", label: "Empathy" },
  { key: "assertiveness", label: "Assertiveness" },
  { key: "conciseness", label: "Conciseness" },
  { key: "emotionalControl", label: "Emotional Control" },
];

export function CommunicationRadarChart({ data }: { data: RadarData }) {
  if (!data) return null;

  const radarData: RadarDataPoint[] = RADAR_DIMENSIONS.map(d => {
    const key = d.key as keyof RadarData;
    return {
      dimension: d.label,
      score: data[key] ?? 50,
      fullMark: 100,
    };
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Target className="h-5 w-5" />
          Communication Profile
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart
              data={radarData}
              cx="50%"
              cy="50%"
              innerRadius={40}
              outerRadius={110}
            >
              <PolarGrid gridType="polygon" stroke="#e5e7eb" />
              <PolarAngleAxis
                dataKey="dimension"
                tick={{ fontSize: 11 }}
                tickLine={false}
              />
              <PolarRadiusAxis
                angle={90}
                domain={[0, 100]}
                tickCount={5}
                tick={{ fontSize: 10 }}
                tickFormatter={v => `${v}`}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#fff",
                  border: "1px solid #e5e7eb",
                  borderRadius: "8px",
                  boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
                }}
                formatter={(value) => [value, "score"]}
              />
              <Legend layout="horizontal" align="center" verticalAlign="bottom" />
              <Radar
                name="Your Profile"
                dataKey="score"
                stroke="#3b82f6"
                fill="#3b82f6"
                fillOpacity={0.15}
                strokeWidth={2}
                dot={false}
              />
              <Radar
                name="Average"
                dataKey="fullMark"
                stroke="#e5e7eb"
                strokeWidth={1}
                strokeDasharray="5 5"
                dot={false}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-sm text-muted-foreground mt-4 text-center">
          Your communication style across 6 dimensions. 50 = neutral, higher = stronger.
        </p>
      </CardContent>
    </Card>
  );
}

// Top Improvement Area
interface TopImprovementData {
  category: string;
  count: number;
  percentage: number;
  label: string;
}

export function TopImprovementArea({ data }: { data: TopImprovementData | null }) {
  if (!data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle className="h-5 w-5 text-green-500" />
            Top Improvement Area
          </CardTitle>
        </CardHeader>
        <CardContent className="text-center py-8">
          <div className="h-16 w-16 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
            <CheckCircle className="h-8 w-8 text-green-500" />
          </div>
          <p className="text-lg font-medium text-green-600">Great job!</p>
          <p className="text-sm text-muted-foreground mt-1">
            No significant negative patterns detected in this period.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-yellow-500" />
          Top Improvement Area
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-center">
          <div className="h-16 w-16 rounded-full bg-yellow-100 flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="h-8 w-8 text-yellow-500" />
          </div>
          <p className="text-xl font-bold text-foreground">{data.label}</p>
          <p className="text-sm text-muted-foreground mt-1">
            Detected {data.count} times (${data.percentage}% of negative patterns)
          </p>
          <div className="mt-4 p-3 bg-yellow-50 rounded-lg text-left">
            <p className="text-sm font-medium text-yellow-800">What this means:</p>
            <p className="text-sm text-yellow-700 mt-1">
              {getImprovementAdvice(data.category)}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function getImprovementAdvice(category: string): string {
  const advice: Record<string, string> = {
    aggressive: "Try using softer language and framing requests as questions rather than demands.",
    dismissive: "Acknowledge others' points before sharing your own. Use phrases like 'I understand...' or 'That's a fair point...'",
    sarcastic: "Sarcasm often doesn't translate well in text. Be more direct and literal in your communication.",
    manipulative: "Focus on direct, honest communication. Avoid guilt-tripping or emotional pressure tactics.",
    passive_aggressive: "Address issues directly instead of hinting. Use 'I' statements to express feelings.",
    condescending: "Avoid explaining things others likely know. Ask if they need clarification instead.",
    gaslighting: "Validate others' experiences even when you disagree. Don't deny their reality.",
    guilt_tripping: "Make requests without implying obligation. Accept 'no' gracefully.",
    stonewalling: "If you need a break, communicate that clearly rather than going silent.",
    deflection: "Address the actual topic raised. Take responsibility for your part.",
    backhanded_compliment: "Give genuine compliments without qualifiers or comparisons.",
    victim_playing: "Own your role in situations. Focus on solutions rather than blame.",
    minimizing: "Validate the importance of others' concerns before offering perspective.",
    love_bombing: "Build relationships gradually. Match the other person's pace and investment.",
    sealioning: "Engage in good faith. If you disagree, state your position directly.",
    concern_trolling: "If you genuinely care, offer support without undermining.",
    negging: "Build others up rather than tearing down. Genuine encouragement works better.",
    emotional_blackmail: "Express needs directly without threats or ultimatums.",
    tone_policing: "Focus on content, not delivery. Address the substance of what's said.",
    projection: "Own your own feelings and motivations. Don't assume others share them.",
    moving_goalposts: "Define success criteria upfront. Acknowledge progress made.",
    triangulation: "Address conflicts directly with the person involved.",
    mocking_politeness: "Be genuinely polite. Sarcasm disguised as courtesy erodes trust.",
    feigned_ignorance: "If you don't understand, ask directly. Don't pretend confusion.",
    false_alignment: "It's okay to disagree. False agreement creates confusion.",
    weaponized_helpfulness: "Offer help without strings attached or implied incompetence.",
    performative_empathy: "Show genuine interest. Ask follow-up questions instead of generic responses.",
    condescending_praise: "Praise specifically and sincerely. Avoid 'for someone like you' framing.",
    fake_reasonableness: "State your actual position. False compromise frustrates everyone.",
    veiled_threat: "Communicate consequences clearly and professionally if needed.",
    dismissive_just: "Avoid minimizing words like 'just', 'only', 'simply'. They undermine others.",
    uncertain_typing: "Take a moment to clarify your thoughts before sending.",
    emphatic_repetition: "Say it once, clearly. Repetition can feel aggressive.",
    shouting_caps: "Use sentence case. ALL CAPS reads as shouting.",
    excessive_punctuation: "One punctuation mark is enough. Multiple can feel intense.",
    keyboard_smash: "Take a breath before responding when frustrated.",
    lazy_typing: "Take time to write clearly. Abbreviations can seem dismissive.",
    over_apologetic: "Apologize once, sincerely. Over-apologizing shifts burden to others.",
    hedging: "Be direct. Qualifiers like 'maybe', 'sort of', 'kind of' weaken your message.",
    demanding_brevity: "Respect others' communication style. Not everything needs to be brief.",
    performative_thinking: "Share actual thoughts, not performative processing.",
    inappropriate_familiarity: "Match professional boundaries. Adjust formality to context.",
    flirtatious_language: "Keep workplace communication professional and task-focused.",
    praise_stacking: "One specific compliment is more impactful than many generic ones.",
    urgent: "Reserve urgency markers for truly time-sensitive matters.",
    rambling: "Structure messages with a clear point. Use bullet points for complex topics.",
    vague: "Be specific. Replace 'things', 'stuff', 'it' with concrete nouns.",
  };
  return advice[category] || "Focus on being more direct, kind, and clear in your communication.";
}

// Streak Counter
interface StreakData {
  current: number;
  longest: number;
}

export function StreakCounter({ data }: { data: StreakData }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Flame className="h-5 w-5 text-orange-500" />
          Analysis Streak
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-4 text-center">
          <div className="p-4 bg-orange-50 rounded-lg">
            <p className="text-4xl font-bold text-orange-600">{data.current}</p>
            <p className="text-sm text-muted-foreground">Current Streak</p>
            <p className="text-xs text-orange-600 mt-1">days in a row</p>
          </div>
          <div className="p-4 bg-amber-50 rounded-lg">
            <p className="text-4xl font-bold text-amber-600">{data.longest}</p>
            <p className="text-sm text-muted-foreground">Longest Streak</p>
            <p className="text-xs text-amber-600 mt-1">all time</p>
          </div>
        </div>
        {data.current > 0 && (
          <div className="mt-4 p-3 bg-green-50 rounded-lg">
            <p className="text-sm text-green-800">
              <strong>Keep it up!</strong> Consistency builds better communication habits.
            </p>
          </div>
        )}
        {data.current === 0 && data.longest > 0 && (
          <div className="mt-4 p-3 bg-blue-50 rounded-lg">
            <p className="text-sm text-blue-800">
              Your longest streak was {data.longest} days. Ready to start a new one?
            </p>
          </div>
        )}
        {data.current === 0 && data.longest === 0 && (
          <div className="mt-4 p-3 bg-gray-50 rounded-lg">
            <p className="text-sm text-muted-foreground">
              Run your first analysis to start building a streak!
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// Progress Tracking
interface ProgressData {
  chunks: Array<{
    period: string;
    avgSeverity: number;
    verdictRate: number;
    count: number;
  }>;
  severityImprovement: number;
  verdictImprovement: number;
}

export function ProgressTracking({ data }: { data: ProgressData }) {
  if (!data?.chunks?.length) return null;

  const hasData = data.chunks.some(c => c.count > 0);
  if (!hasData) return null;

  const severityColor = data.severityImprovement > 0 ? "text-green-600" :
                        data.severityImprovement < 0 ? "text-red-600" : "text-muted-foreground";
  const verdictColor = data.verdictImprovement > 0 ? "text-green-600" :
                       data.verdictImprovement < 0 ? "text-red-600" : "text-muted-foreground";

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TrendingUp className="h-5 w-5" />
          Progress Tracking
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid gap-6 md:grid-cols-3">
          {/* Severity Trend */}
          <div className="md:col-span-2">
            <h4 className="text-sm font-medium mb-3">Severity Trend (Lower is Better)</h4>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={data.chunks.filter(c => c.count > 0)}
                  margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="progressSeverityGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                  <XAxis
                    dataKey="period"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 12 }}
                    name="Period"
                  />
                  <YAxis
                    domain={[0, 5]}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 12 }}
                    tickFormatter={v => `${v}/5`}
                    orientation="left"
                    width={50}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#fff",
                      border: "1px solid #e5e7eb",
                      borderRadius: "8px",
                      boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
                    }}
                    formatter={(value) => [typeof value === "number" ? value.toFixed(1) : "0", "avg severity"]}
                    labelFormatter={(period) => `Period ${period}`}
                  />
                  <Area
                    type="monotone"
                    dataKey="avgSeverity"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#progressSeverityGradient)"
                  />
                  <Line
                    type="monotone"
                    dataKey="avgSeverity"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={{ r: 5, strokeWidth: 2, fill: "#fff", stroke: "#f59e0b" }}
                    activeDot={{ r: 7, strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Summary Stats */}
          <div className="space-y-4">
            <div className="p-4 bg-green-50 rounded-lg">
              <p className="text-sm text-muted-foreground">Severity Improvement</p>
              <p className={cn("text-3xl font-bold", severityColor)}>
                {data.severityImprovement >= 0 ? "+" : ""}{data.severityImprovement}%
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {data.severityImprovement > 0 ? "Getting better" : data.severityImprovement < 0 ? "Needs attention" : "Stable"}
              </p>
            </div>
            <div className="p-4 bg-blue-50 rounded-lg">
              <p className="text-sm text-muted-foreground">OK/Good Verdict Rate</p>
              <p className={cn("text-3xl font-bold", verdictColor)}>
                {data.verdictImprovement >= 0 ? "+" : ""}{data.verdictImprovement}%
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {data.verdictImprovement > 0 ? "More positive outcomes" : data.verdictImprovement < 0 ? "Declining" : "Stable"}
              </p>
            </div>
            <div className="p-4 bg-purple-50 rounded-lg">
              <p className="text-sm text-muted-foreground">Total Analyses</p>
              <p className="text-3xl font-bold text-purple-600">
                {data.chunks.reduce((sum, c) => sum + c.count, 0)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Across {data.chunks.filter(c => c.count > 0).length} periods
              </p>
            </div>
          </div>
        </div>

        {/* Verdict Rate Trend (mini) */}
        <div className="mt-6">
          <h4 className="text-sm font-medium mb-3">OK/Good Verdict Rate (Higher is Better)</h4>
          <div className="h-32">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data.chunks.filter(c => c.count > 0)}
                margin={{ top: 10, right: 30, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="progressVerdictGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                <XAxis
                  dataKey="period"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12 }}
                />
                <YAxis
                  domain={[0, 100]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12 }}
                  tickFormatter={v => `${v}%`}
                  orientation="left"
                  width={50}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#fff",
                    border: "1px solid #e5e7eb",
                    borderRadius: "8px",
                    boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1)",
                  }}
                  formatter={(value) => [typeof value === "number" ? value : 0, "% OK/Good"]}
                />
                <Area
                  type="monotone"
                  dataKey="verdictRate"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#progressVerdictGradient)"
                />
                <Line
                  type="monotone"
                  dataKey="verdictRate"
                  stroke="#3b82f6"
                  strokeWidth={2}
                  dot={{ r: 5, strokeWidth: 2, fill: "#fff", stroke: "#3b82f6" }}
                  activeDot={{ r: 7, strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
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