// src/app/admin/metrics/page.tsx
// Admin system metrics dashboard - observability overview

"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Cpu,
  HardDrive,
  RefreshCw,
  Server,
  Users,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Separator } from "@/components/ui/Separator";

const ADMIN_EMAILS = process.env.ADMIN_EMAILS || "";

function isAdminUser(email: string | null | undefined): boolean {
  const adminEmails = ADMIN_EMAILS.split(",").map(e => e.trim().toLowerCase());
  return !!email && adminEmails.includes(email.toLowerCase());
}

interface MetricSnapshot {
  counters: string;
  gauges: string;
  histograms: string;
  recentMetrics: Array<{
    name: string;
    value: number;
    timestamp: number;
    labels?: Record<string, string>;
  }>;
  timestamp: string;
}

interface StatCardProps {
  title: string;
  value: string | number;
  icon: React.ElementType;
  color?: string;
}

interface TabProps {
  active: boolean;
  onClick: () => void;
  label: string;
}

const Tab: React.FC<TabProps> = ({ active, onClick, label }) => (
  <button
    onClick={onClick}
    className={`px-4 py-2 text-sm font-medium transition-colors border-b-2 ${
      active
        ? "border-brand text-brand"
        : "border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50"
    }`}
  >
    {label}
  </button>
);

const StatCard: React.FC<StatCardProps> = ({ title, value, icon: Icon, color = "blue" }) => {
  const colorMap: Record<string, string> = {
    blue: "bg-blue-50 text-blue-700 border-blue-200",
    green: "bg-green-50 text-green-700 border-green-200",
    red: "bg-red-50 text-red-700 border-red-200",
    purple: "bg-purple-50 text-purple-700 border-purple-200",
    brand: "bg-brand-muted text-brand border-brand-border",
  };

  return (
    <Card className="border">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${colorMap[color]}`}>
          <Icon className="h-5 w-5" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
      </CardContent>
    </Card>
  );
};

export default function AdminMetricsPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const [metrics, setMetrics] = useState<MetricSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");

  const isAdminUserCheck = session?.user?.email && isAdminUser(session.user.email);

  useEffect(() => {
    if (!isAdminUserCheck) {
      router.push("/dashboard");
      return;
    }
  }, [isAdminUserCheck, router]);

  const fetchMetrics = useCallback(async () => {
    try {
      const response = await fetch("/api/metrics?format=json");
      if (!response.ok) throw new Error("Failed to fetch metrics");
      const data = await response.json();
      setMetrics(data);
    } catch (error) {
      console.error("[Admin Metrics] Fetch error:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Fetch metrics on mount and on admin status change
  useEffect(() => {
    if (!isAdminUserCheck) return;
    let cancelled = false;
    fetch("/api/metrics?format=json")
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) throw new Error("Failed to fetch metrics");
        const data = await response.json();
        if (!cancelled) setMetrics(data);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("[Admin Metrics] Fetch error:", error);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => { cancelled = true; };
  }, [isAdminUserCheck]);

  // Auto-refresh interval
  useEffect(() => {
    if (!isAdminUserCheck) return;
    const interval = setInterval(fetchMetrics, 30000);
    return () => clearInterval(interval);
  }, [isAdminUserCheck, fetchMetrics]);

  const handleRefresh = () => {
    setIsLoading(true);
    fetchMetrics().finally(() => setIsLoading(false));
  };

  if (!isAdminUserCheck) {
    return null;
  }

  if (!metrics) {
    return (
      <div className="min-h-screen flex flex-col bg-background">
        <header className="border-b">
          <div className="container mx-auto px-4 py-4">
            <h1 className="text-2xl font-bold">System Metrics</h1>
          </div>
        </header>
        <div className="flex-1 container mx-auto px-4 py-8">
          <div className="text-center py-12">Loading metrics...</div>
        </div>
      </div>
    );
  }

  // Parse metrics
  const counterEntries = metrics.counters
    .split("\n")
    .filter(line => line.trim() && !line.startsWith("#"))
    .map(line => {
      const [metric, value] = line.split(" ");
      return { name: metric, value: parseFloat(value) || 0 };
    });

  const gaugeEntries = metrics.gauges
    .split("\n")
    .filter(line => line.trim() && !line.startsWith("#"))
    .map(line => {
      const [metric, value] = line.split(" ");
      return { name: metric, value: parseFloat(value) || 0 };
    });

  const recentMetrics = metrics.recentMetrics || [];

  // Calculate summary stats
  const totalRequests = counterEntries.find(c => c.name === "http_requests_total")?.value || 0;
  const errorRequests = counterEntries.find(c => c.name.includes("_errors"))?.value || 0;
  const errorRate = totalRequests > 0 ? ((errorRequests / totalRequests) * 100).toFixed(1) : "0";
  const analysisCalls = counterEntries.find(c => c.name === "analysis_calls")?.value || 0;
  const analysisErrors = counterEntries.find(c => c.name === "analysis_errors")?.value || 0;

  const memoryGauge = gaugeEntries.find(g => g.name.includes("memory"))?.value || 0;

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="border-b">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">System Metrics</h1>
            <p className="text-sm text-muted-foreground">Observability dashboard for system health</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold bg-muted text-muted-foreground">
              Admin
            </span>
            <Button onClick={handleRefresh} size="sm" disabled={isLoading}>
              {isLoading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>
      </header>

      <div className="flex-1 container mx-auto px-4 py-8 space-y-8">
        {/* Access denied (shouldn't reach here due to redirect, but safety) */}
        {!isAdminUserCheck && (
          <div className="text-center py-20">
            <AlertTriangle className="h-12 w-12 mx-auto text-yellow-500 mb-4" />
            <h2 className="text-xl font-semibold mb-2">Access Denied</h2>
            <p className="text-muted-foreground">Admin access required to view system metrics.</p>
          </div>
        )}

        {/* Summary Stat Cards */}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-6">
          <StatCard title="Total Requests" value={Math.floor(totalRequests)} icon={Activity} color="blue" />
          <StatCard
            title="Error Rate"
            value={`${errorRate}%`}
            icon={AlertTriangle}
            color={parseFloat(errorRate) > 5 ? "red" : "green"}
          />
          <StatCard title="Analysis Calls" value={Math.floor(analysisCalls)} icon={Server} color="green" />
          <StatCard
            title="Analysis Errors"
            value={Math.floor(analysisErrors)}
            icon={AlertTriangle}
            color={analysisErrors > 0 ? "red" : "green"}
          />
          <StatCard title="Memory (MB)" value={Math.floor(memoryGauge)} icon={HardDrive} color="purple" />
          <StatCard title="Uptime" value={`${process.uptime().toFixed(0)}s`} icon={Cpu} color="brand" />
        </div>

        <Separator />

        {/* Simple tab navigation */}
        <div className="flex gap-4 border-b border-border mb-6">
          <Tab active={activeTab === "overview"} onClick={() => setActiveTab("overview")} label="Overview" />
          <Tab active={activeTab === "counters"} onClick={() => setActiveTab("counters")} label="Counters" />
          <Tab active={activeTab === "gauges"} onClick={() => setActiveTab("gauges")} label="Gauges" />
        </div>

        {activeTab === "overview" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="col-span-1 lg:col-span-2">
              <CardHeader>
                <CardTitle>Recent Metrics</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="pb-3">Time</th>
                        <th className="pb-3">Metric</th>
                        <th className="pb-3">Value</th>
                        <th className="pb-3">Type</th>
                        <th className="pb-3">Labels</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentMetrics.slice().reverse().map((m, i) => (
                        <tr key={i} className="border-b hover:bg-muted/50">
                          <td className="py-3 font-mono text-xs">{new Date(m.timestamp).toLocaleTimeString()}</td>
                          <td className="py-3 font-mono text-xs">{m.name}</td>
                          <td className="py-3 font-mono text-xs">{m.value.toFixed(2)}</td>
                          <td className="py-3 font-mono text-xs">{m.labels?.type || "—"}</td>
                          <td className="py-3 font-mono text-xs">
                            {m.labels ? JSON.stringify(m.labels).slice(0, 50) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === "counters" && (
          <Card>
            <CardHeader>
              <CardTitle>Counter Metrics</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {counterEntries.map((c, i) => (
                  <div key={i} className="flex items-center justify-between p-3 border rounded-lg bg-muted/50">
                    <span className="font-mono text-sm">{c.name}</span>
                    <span className="font-mono text-lg font-semibold">{c.value.toLocaleString()}</span>
                  </div>
                ))}
                {counterEntries.length === 0 && <p className="text-muted-foreground">No counter metrics recorded yet.</p>}
              </div>
            </CardContent>
          </Card>
        )}

        {activeTab === "gauges" && (
          <Card>
            <CardHeader>
              <CardTitle>Gauge Metrics</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {gaugeEntries.map((g, i) => (
                  <div key={i} className="flex items-center justify-between p-3 border rounded-lg bg-muted/50">
                    <span className="font-mono text-sm">{g.name}</span>
                    <span className="font-mono text-lg font-semibold">{g.value.toFixed(2)}</span>
                  </div>
                ))}
                {gaugeEntries.length === 0 && <p className="text-muted-foreground">No gauge metrics recorded yet.</p>}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
