// src/app/admin/audit-logs/page.tsx
// Admin audit log viewer - security audit trail

"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { Separator } from "@/components/ui/Separator";
import { Search, Filter, Clock, User, Mail, Shield, Lock, AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const ACTION_LABELS: Record<string, string> = {
  LOGIN: "Login",
  LOGIN_FAILED: "Login Failed",
  LOGOUT: "Logout",
  REGISTER: "Registration",
  PASSWORD_CHANGE: "Password Change",
  PASSWORD_RESET_REQUEST: "Password Reset Request",
  PASSWORD_RESET_COMPLETE: "Password Reset Complete",
  TWO_FA_SETUP_STARTED: "2FA Setup Started",
  TWO_FA_ENABLED: "2FA Enabled",
  TWO_FA_DISABLED: "2FA Disabled",
  TWO_FA_VERIFY_FAILED: "2FA Verify Failed",
  TWO_FA_BACKUP_CODES_REGENERATED: "2FA Backup Codes Regenerated",
  TWO_FA_BACKUP_CODE_USED: "2FA Backup Code Used",
  SESSION_REVOKED: "Session Revoked",
  ALL_SESSIONS_REVOKED: "All Sessions Revoked",
  NEW_DEVICE_LOGIN: "New Device Login",
  DEVICE_TRUSTED: "Device Trusted",
  DEVICE_UNTRUSTED: "Device Untrusted",
  DEVICE_REMOVED: "Device Removed",
  EMAIL_VERIFICATION_SENT: "Email Verification Sent",
  EMAIL_VERIFIED: "Email Verified",
  EMAIL_CHANGED: "Email Changed",
  SETTINGS_UPDATED: "Settings Updated",
  NOTIFICATION_PREFERENCES_CHANGED: "Notification Preferences Changed",
  SUBSCRIPTION_CREATED: "Subscription Created",
  SUBSCRIPTION_UPDATED: "Subscription Updated",
  SUBSCRIPTION_CANCELED: "Subscription Canceled",
  PAYMENT_METHOD_ADDED: "Payment Method Added",
  PAYMENT_FAILED: "Payment Failed",
  API_KEY_CREATED: "API Key Created",
  API_KEY_REVOKED: "API Key Revoked",
  API_KEY_USED: "API Key Used",
  ACCOUNT_LOCKED: "Account Locked",
  ACCOUNT_UNLOCKED: "Account Unlocked",
  SUSPICIOUS_ACTIVITY: "Suspicious Activity",
};

const ACTION_COLORS: Record<string, string> = {
  LOGIN: "bg-green-50 text-green-700 border-green-200",
  LOGIN_FAILED: "bg-red-50 text-red-700 border-red-200",
  LOGOUT: "bg-slate-50 text-slate-700 border-slate-200",
  REGISTER: "bg-blue-50 text-blue-700 border-blue-200",
  PASSWORD_CHANGE: "bg-purple-50 text-purple-700 border-purple-200",
  PASSWORD_RESET_REQUEST: "bg-orange-50 text-orange-700 border-orange-200",
  PASSWORD_RESET_COMPLETE: "bg-orange-50 text-orange-700 border-orange-200",
  TWO_FA_ENABLED: "bg-green-50 text-green-700 border-green-200",
  TWO_FA_DISABLED: "bg-yellow-50 text-yellow-700 border-yellow-200",
  SESSION_REVOKED: "bg-red-50 text-red-700 border-red-200",
  ALL_SESSIONS_REVOKED: "bg-red-50 text-red-700 border-red-200",
  NEW_DEVICE_LOGIN: "bg-yellow-50 text-yellow-700 border-yellow-200",
  DEVICE_TRUSTED: "bg-green-50 text-green-700 border-green-200",
  DEVICE_UNTRUSTED: "bg-yellow-50 text-yellow-700 border-yellow-200",
  EMAIL_VERIFIED: "bg-green-50 text-green-700 border-green-200",
  EMAIL_VERIFICATION_SENT: "bg-blue-50 text-blue-700 border-blue-200",
  ACCOUNT_LOCKED: "bg-red-50 text-red-700 border-red-200",
  SUSPICIOUS_ACTIVITY: "bg-red-50 text-red-700 border-red-200",
};

interface AuditLog {
  id: string;
  userId: string;
  action: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  user: {
    id: string;
    email: string;
    name: string | null;
  } | null;
}

interface AdminAuditLogsPageProps {
  searchParams: { token?: string };
}

export default function AdminAuditLogsPage() {
  const { data: session } = useSession();
  const router = useRouter();

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState({
    userId: "",
    action: "",
    startDate: "",
    endDate: "",
  });
  const [pagination, setPagination] = useState({
    limit: 50,
    offset: 0,
    total: 0,
  });

  const isAdminUser = session?.user?.email
    ? process.env.ADMIN_EMAILS?.split(",").map(e => e.trim().toLowerCase()).includes(session.user.email.toLowerCase())
    : false;

  async function fetchLogs() {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (filters.userId) params.set("userId", filters.userId);
      if (filters.action) params.set("action", filters.action);
      if (filters.startDate) params.set("startDate", filters.startDate);
      if (filters.endDate) params.set("endDate", filters.endDate);
      params.set("limit", String(pagination.limit));
      params.set("offset", String(pagination.offset));

      const response = await fetch(`/api/admin/audit-logs?${params}`, {
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) {
        throw new Error("Failed to fetch audit logs");
      }

      const data = await response.json();
      setLogs(data.logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch audit logs");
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
    const params = new URLSearchParams();
    if (filters.userId) params.set("userId", filters.userId);
    if (filters.action) params.set("action", filters.action);
    if (filters.startDate) params.set("startDate", filters.startDate);
    if (filters.endDate) params.set("endDate", filters.endDate);
    params.set("limit", String(pagination.limit));
    params.set("offset", String(pagination.offset));

    fetch(`/api/admin/audit-logs?${params}`, {
      headers: { "Content-Type": "application/json" },
    })
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          throw new Error("Failed to fetch audit logs");
        }
        const data = await response.json();
        if (!cancelled) setLogs(data.logs || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch audit logs");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [session, isAdminUser, router]);

  const handleFilterChange = (key: string, value: string) => {
    setFilters(prev => ({ ...prev, [key]: value }));
    setPagination(prev => ({ ...prev, offset: 0 }));
  };

  const handlePrevious = () => {
    if (pagination.offset > 0) {
      setPagination(prev => ({ ...prev, offset: Math.max(0, prev.offset - prev.limit) }));
    }
  };

  const handleNext = () => {
    setPagination(prev => ({ ...prev, offset: prev.offset + prev.limit }));
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString();
  };

  const truncateText = (text: string, maxLen: number = 60) => {
    if (text.length <= maxLen) return text;
    return text.substring(0, maxLen) + "...";
  };

  if (!session || !isAdminUser) {
    return null;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Security Audit Log</h1>
          <p className="text-muted-foreground mt-1">
            View and filter security events across all accounts.
          </p>
        </div>
        <Button onClick={() => fetchLogs()}>
          <Clock className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>

      {error && (
        <div
          className="p-4 rounded-md bg-red-50 text-red-700 border border-red-200 flex items-center gap-2"
        >
          <AlertTriangle className="h-5 w-5" />
          {error}
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Filter className="h-5 w-5 text-brand" />
            <CardTitle>Filters</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="filter-user">User Email / ID</Label>
              <Input
                id="filter-user"
                placeholder="Email or user ID"
                value={filters.userId}
                onChange={(e) => handleFilterChange("userId", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="filter-action">Action</Label>
              <Input
                id="filter-action"
                placeholder="e.g. LOGIN, EMAIL_VERIFIED"
                value={filters.action}
                onChange={(e) => handleFilterChange("action", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="filter-start">From Date</Label>
              <Input
                id="filter-start"
                type="date"
                value={filters.startDate}
                onChange={(e) => handleFilterChange("startDate", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="filter-end">To Date</Label>
              <Input
                id="filter-end"
                type="date"
                value={filters.endDate}
                onChange={(e) => handleFilterChange("endDate", e.target.value)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audit Log Table */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-brand" />
            <CardTitle>Audit Events</CardTitle>
          </div>
          <CardDescription>
            {logs.length} events showing (offset: {pagination.offset}, limit: {pagination.limit})
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <p className="text-muted-foreground">Loading audit logs...</p>
            </div>
          ) : logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Search className="h-10 w-10 text-muted-foreground mb-3" />
              <p className="text-muted-foreground">No audit logs found matching your filters.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-border">
                    <th className="pb-3 text-muted-foreground font-medium">Action</th>
                    <th className="pb-3 text-muted-foreground font-medium">User</th>
                    <th className="pb-3 text-muted-foreground font-medium">IP Address</th>
                    <th className="pb-3 text-muted-foreground font-medium">Date</th>
                    <th className="pb-3 text-muted-foreground font-medium">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-b border-border hover:bg-muted/50">
                      <td className="py-3">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border",
                            ACTION_COLORS[log.action] || "bg-slate-50 text-slate-700 border-slate-200"
                          )}
                        >
                          {log.action.includes("FAILED") || log.action.includes("LOCKED") || log.action.includes("SUSPICIOUS") ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : log.action.includes("VERIFIED") ? (
                            <Mail className="h-3 w-3" />
                          ) : log.action.includes("LOGIN") ? (
                            <User className="h-3 w-3" />
                          ) : log.action.includes("SESSION") ? (
                            <Lock className="h-3 w-3" />
                          ) : (
                            <Shield className="h-3 w-3" />
                          )}
                          {ACTION_LABELS[log.action] || log.action}
                        </span>
                      </td>
                      <td className="py-3">
                        <div className="font-medium">{log.user?.email || "Unknown"}</div>
                        {log.user?.name && (
                          <p className="text-xs text-muted-foreground">{log.user.name}</p>
                        )}
                      </td>
                      <td className="py-3 text-muted-foreground">
                        {log.ipAddress || "—"}
                      </td>
                      <td className="py-3 text-muted-foreground">
                        {formatDate(log.createdAt)}
                      </td>
                      <td className="py-3">
                        <div className="text-xs text-muted-foreground truncate max-w-xs">
                          {log.metadata && Object.keys(log.metadata).length > 0
                            ? truncateText(JSON.stringify(log.metadata), 80)
                            : "—"
                          }
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pagination */}
      <div className="flex items-center justify-between">
        <Button
          onClick={handlePrevious}
          disabled={pagination.offset === 0}
          variant="outline"
        >
          <ChevronLeft className="h-4 w-4 mr-2" />
          Previous
        </Button>
        <span className="text-sm text-muted-foreground">
          Showing {pagination.offset + 1}-{Math.min(pagination.offset + logs.length, pagination.offset + pagination.limit)}
        </span>
        <Button
          onClick={handleNext}
          disabled={logs.length < pagination.limit}
          variant="outline"
        >
          Next <ChevronRight className="h-4 w-4 ml-2" />
        </Button>
      </div>
    </div>
  );
}
