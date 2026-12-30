// src/app/admin/ab-tests/[id]/page.tsx
// Admin A/B testing experiment results detail page

"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter, usePathname } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Separator } from "@/components/ui/Separator";
import {
  BarChart3,
  Play,
  Pause,
  Trash2,
  ChevronLeft,
  Clock,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  Activity,
  Users,
  Target,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700 border-slate-200",
  running: "bg-green-100 text-green-700 border-green-200",
  paused: "bg-yellow-100 text-yellow-700 border-yellow-200",
  completed: "bg-blue-100 text-blue-700 border-blue-200",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  running: "Running",
  paused: "Paused",
  completed: "Completed",
};

interface ExperimentVariant {
  id: string;
  name: string;
  weight: number;
  config: Record<string, unknown>;
}

interface Experiment {
  id: string;
  name: string;
  description: string;
  status: string;
  variants: ExperimentVariant[];
  targetMetric: string;
  minimumSampleSize: number;
  confidenceLevel: number;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: {
    assignments: number;
    results: number;
  };
}

interface VariantMetric {
  mean: number;
  std: number;
  min: number;
  max: number;
}

interface VariantStats {
  count: number;
  users: number;
  metrics: Record<string, VariantMetric>;
}

interface ExperimentResults {
  experiment: Experiment;
  variantStats: Record<string, VariantStats>;
  significance: Record<string, boolean>;
  recommendation: string | null;
  totalResults: number;
  totalAssignments: number;
}

export default function AdminABTestResultsPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const experimentId = pathname.split("/").pop() || "";

  const [data, setData] = useState<ExperimentResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isAdminUser = session?.user?.email
    ? process.env.ADMIN_EMAILS?.split(",").map(e => e.trim().toLowerCase()).includes(session.user.email.toLowerCase())
    : false;

  async function fetchResults() {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/ab-tests/${experimentId}/results`, {
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) {
        if (response.status === 404) {
          setError("Experiment not found");
          return;
        }
        throw new Error("Failed to fetch experiment results");
      }

      const result = await response.json();
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch experiment results");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!session?.user?.email || !isAdminUser) {
      router.push("/dashboard/analyze");
      return;
    }
    let cancelled = false;
    fetch(`/api/ab-tests/${experimentId}/results`, {
      headers: { "Content-Type": "application/json" },
    })
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          if (response.status === 404) {
            setError("Experiment not found");
            return;
          }
          throw new Error("Failed to fetch experiment results");
        }
        const result = await response.json();
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch experiment results");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [session, isAdminUser, router, experimentId]);

  const formatDate = (dateString: string | null) => {
    if (!dateString) return "—";
    return new Date(dateString).toLocaleString();
  };

  const formatNumber = (value: number | undefined) => {
    if (value === undefined) return "—";
    return value.toFixed(3);
  };

  const formatPercent = (value: number | undefined) => {
    if (value === undefined) return "—";
    return (value * 100).toFixed(1) + "%";
  };

  const getVariantColor = (index: number) => {
    const colors = ["text-brand", "text-green-600", "text-blue-600", "text-purple-600", "text-orange-600"];
    return colors[index % colors.length];
  };

  if (!session || !isAdminUser) {
    return null;
  }

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto py-12 flex items-center justify-center">
        <div className="text-center">
          <Activity className="h-8 w-8 animate-spin mx-auto mb-2 text-muted-foreground" />
          <p className="text-muted-foreground">Loading experiment results...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-7xl mx-auto py-12">
        <div className="flex items-center justify-center">
          <Card>
            <CardContent className="p-8 text-center">
              <AlertCircle className="h-8 w-8 mx-auto mb-3 text-destructive" />
              <CardTitle>Error</CardTitle>
              <p className="text-muted-foreground">{error}</p>
              <CardFooter className="flex justify-center pt-6">
                <Button variant="outline" onClick={() => fetchResults()}>
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Retry
                </Button>
              </CardFooter>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const { experiment, variantStats, significance, recommendation, totalResults, totalAssignments } = data;
  const variantIds = Object.keys(variantStats);
  const isTwoVariant = variantIds.length === 2;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => router.back()}>
              <ChevronLeft className="h-4 w-4 mr-2" />
              Back to experiments
            </Button>
          </div>
          <h1 className="text-3xl font-bold mt-2">{experiment.name}</h1>
          <p className="text-muted-foreground mt-1">{experiment.description}</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            variant={experiment.status === "running" ? "default" : "secondary"}
            className={cn(
              "px-3 py-1.5 text-xs font-medium border",
              STATUS_COLORS[experiment.status] || "border-slate-200"
            )}
          >
            {STATUS_LABELS[experiment.status] || experiment.status}
          </Badge>
          <Button onClick={() => fetchResults()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-md bg-red-50 text-red-700 border border-red-200 flex items-center gap-2">
          <AlertTriangle className="h-5 w-5" />
          {error}
        </div>
      )}

      {/* Overview Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Target Metric</p>
                <p className="font-semibold">{experiment.targetMetric.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase())}</p>
              </div>
              <Target className="h-5 w-5 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Total Results</p>
                <p className="font-semibold">{totalResults}</p>
              </div>
              <Activity className="h-5 w-5 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Total Assignments</p>
                <p className="font-semibold">{totalAssignments}</p>
              </div>
              <Users className="h-5 w-5 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Progress</p>
                <p className="font-semibold">
                  {totalResults}/{experiment.minimumSampleSize}
                </p>
              </div>
              <Clock className="h-5 w-5 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
      </div>

      <Separator />

      {/* Variant Statistics */}
      <Card>
        <CardHeader>
          <CardTitle>Variant Results</CardTitle>
          <CardDescription>Per-variant performance metrics and statistical comparison.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="pb-3 font-medium">Variant</th>
                  <th className="pb-3 font-medium text-right">Results</th>
                  <th className="pb-3 font-medium text-right">Users</th>
                  {variantIds.map(vid => {
                    const stats = variantStats[vid];
                    const metricKeys = Object.keys(stats.metrics);
                    return metricKeys.map(mk => (
                      <th key={`${vid}-${mk}`} className="pb-3 font-medium text-right">
                        {mk.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase())} (mean)
                      </th>
                    ));
                  }).flat()}
                  {isTwoVariant ? <th className="pb-3 font-medium text-right">Significant</th> : null}
                </tr>
              </thead>
              <tbody>
                {variantIds.map((vid, idx) => {
                  const stats = variantStats[vid];
                  const metricKeys = Object.keys(stats.metrics);
                  const variant = experiment.variants.find(v => v.id === vid);
                  const colorClass = getVariantColor(idx);
                  return (
                    <tr key={vid} className="border-b border-border hover:bg-muted/50">
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: idx === 0 ? "hsl(var(--brand))" : idx === 1 ? "hsl(var(--secondary))" : "hsl(var(--muted-foreground))/20" }} />
                          <div>
                            <p className="font-medium {colorClass}">{variant?.name || vid}</p>
                            <p className="text-xs text-muted-foreground">{vid}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-right font-medium">{stats.count}</td>
                      <td className="py-3 text-right font-medium">{stats.users}</td>
                      {metricKeys.map(mk => (
                        <td key={mk} className="py-3 text-right">
                          {formatNumber(stats.metrics[mk]?.mean)}
                        </td>
                      ))}
                      {isTwoVariant && (
                        <td className="py-3 text-right">
                          <Badge
                            variant={significance[metricKeys[0]] ? "default" : "secondary"}
                            className="text-xs"
                          >
                            {significance[metricKeys[0]] ? "Yes" : "No"}
                          </Badge>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Detailed metrics per variant */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {variantIds.map((vid, idx) => {
              const stats = variantStats[vid];
              const variant = experiment.variants.find(v => v.id === vid);
              const metricKeys = Object.keys(stats.metrics);
              const colorClass = getVariantColor(idx);
              return (
                <Card key={vid} className="p-4">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-medium {colorClass} flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: idx === 0 ? "hsl(var(--brand))" : idx === 1 ? "hsl(var(--secondary))" : "hsl(var(--muted-foreground))/20" }} />
                      {variant?.name || vid}
                    </CardTitle>
                    <CardDescription className="text-xs text-muted-foreground">{vid}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Results</span>
                      <span className="font-medium">{stats.count}</span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Unique Users</span>
                      <span className="font-medium">{stats.users}</span>
                    </div>
                    <Separator />
                    {metricKeys.map(mk => (
                      <div key={mk} className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">{mk.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase())}</span>
                        <span className="font-medium">{formatNumber(stats.metrics[mk]?.mean)}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Significance & Recommendation */}
      {isTwoVariant && (
        <Card>
          <CardHeader>
            <CardTitle>Statistical Significance</CardTitle>
            <CardDescription>Welch&apos;s t-test approximation comparing variants.</CardDescription>
          </CardHeader>
          <CardContent>
            {Object.keys(significance).map(metric => (
              <div key={metric} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                <span className="text-sm text-muted-foreground">{metric.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase())}</span>
                <Badge
                  variant={significance[metric] ? "default" : "secondary"}
                  className="text-xs"
                >
                  {significance[metric] ? "Significant (p < 0.05)" : "Not significant"}
                </Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {recommendation && (
        <Card>
          <CardHeader className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-amber-500" />
            <CardTitle>Recommendation</CardTitle>
          </CardHeader>
          <CardContent className="p-4">
            <p className="text-sm">{recommendation}</p>
          </CardContent>
        </Card>
      )}

      {/* Action Buttons */}
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const newStatus = experiment.status === "draft" ? "running" : experiment.status === "running" ? "paused" : "draft";
            fetch(`/api/ab-tests/${experiment.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: newStatus }),
            }).then(() => router.refresh());
          }}
          disabled={experiment.status === "completed"}
        >
          {experiment.status === "draft" ? (
            <>
              <Play className="h-3 w-3 mr-1" /> Start
            </>
          ) : experiment.status === "running" ? (
            <>
              <Pause className="h-3 w-3 mr-1" /> Pause
            </>
          ) : (
            <>
              <Play className="h-3 w-3 mr-1" /> Resume
            </>
          )}
        </Button>
        {experiment.status !== "running" && (
          <Button variant="outline" size="sm" onClick={() => router.back()}>
            <Trash2 className="h-3 w-3" />
            Delete
          </Button>
        )}
      </div>
    </div>
  );
}
