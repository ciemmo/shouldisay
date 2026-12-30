// src/components/dashboard/ActiveSessions.tsx
// Active Sessions component - lists user's active sessions with device info and revocation

"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Separator } from "@/components/ui/Separator";
import {
  Monitor,
  Trash2,
  ShieldCheck,
  ShieldOff,
  Clock,
  Globe,
  RefreshCw,
  AlertCircle,
  LogOut,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface SessionItem {
  id: string;
  deviceId: string | null;
  deviceName: string | null;
  deviceType: string | null;
  browser: string | null;
  os: string | null;
  ipAddress: string | null;
  country: string | null;
  trusted: boolean | null;
  lastActiveAt: string | null;
  createdAt: string | null;
  expiresAt: string | null;
  isCurrent: boolean;
}

interface DeviceInfo {
  deviceId: string | null;
  deviceName: string | null;
  deviceType: string | null;
  browser: string | null;
  os: string | null;
  ipAddress: string | null;
  country: string | null;
  trusted: boolean | null;
  lastActiveAt: string | null;
}

export function ActiveSessions() {
  const { data: session } = useSession();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revokeLoading, setRevokeLoading] = useState<string | null>(null);
  const [trustLoading, setTrustLoading] = useState<string | null>(null);
  const [revokeAllLoading, setRevokeAllLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fetchSessions = () => {
    const controller = new AbortController();
    fetch("/api/sessions", {
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Failed to fetch sessions");
        }
        const data = await response.json();
        setSessions(data.sessions || []);
      })
      .catch((err) => {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          setError(err instanceof Error ? err.message : "Failed to fetch sessions");
          console.error("Error fetching sessions:", err);
        }
      })
      .finally(() => {
        setLoading(false);
      });
    return controller;
  };

  useEffect(() => {
    const controller = fetchSessions();
    return () => controller.abort();
  }, []);

  const showMessage = (type: "success" | "error", text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  };

  const handleRevokeSession = async (sessionId: string) => {
    setRevokeLoading(sessionId);
    try {
      const response = await fetch("/api/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to revoke session");
      }

      showMessage("success", "Session revoked");
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      showMessage("error", err instanceof Error ? err.message : "Failed to revoke session");
      console.error("Error revoking session:", err);
    } finally {
      setRevokeLoading(null);
    }
  };

  const handleRevokeAllOthers = async () => {
    setRevokeAllLoading(true);
    try {
      const response = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to revoke sessions");
      }

      const data = await response.json();
      showMessage("success", data.message || "Other sessions revoked");
      setSessions((prev) => prev.filter((s) => s.isCurrent));
    } catch (err) {
      showMessage("error", err instanceof Error ? err.message : "Failed to revoke sessions");
      console.error("Error revoking sessions:", err);
    } finally {
      setRevokeAllLoading(false);
    }
  };

  const handleTrustDevice = async (sessionId: string, currentTrusted: boolean) => {
    setTrustLoading(sessionId);
    try {
      const response = await fetch("/api/sessions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          trusted: !currentTrusted,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to update device trust");
      }

      showMessage(
        "success",
        `Device ${!currentTrusted ? "trusted" : "untrusted"} successfully`
      );
      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId ? { ...s, trusted: !currentTrusted } : s
        )
      );
    } catch (err) {
      showMessage("error", err instanceof Error ? err.message : "Failed to update trust");
      console.error("Error updating device trust:", err);
    } finally {
      setTrustLoading(null);
    }
  };

  const formatDate = (dateString: string | null): string => {
    if (!dateString) return "Unknown";
    return new Date(dateString).toLocaleString();
  };

  const deviceTypeIcon = (type: string | null) => {
    switch (type) {
      case "mobile":
        return "📱";
      case "tablet":
        return "📲";
      case "desktop":
        return "🖥️";
      default:
        return "💻";
    }
  };

  const currentSession = sessions.find((s) => s.isCurrent);
  const otherSessions = sessions.filter((s) => !s.isCurrent);

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Active Sessions</CardTitle>
          <CardDescription>Manage your logged-in devices and active sessions.</CardDescription>
        </CardHeader>
        <CardContent className="h-48 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3 animate-pulse">
            <RefreshCw className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Loading sessions...</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Active Sessions</CardTitle>
        </CardHeader>
        <CardContent className="p-6">
          <div className="flex flex-col items-center justify-center text-center py-8">
            <AlertCircle className="h-10 w-10 text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button
              onClick={fetchSessions}
              variant="outline"
              size="sm"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              Retry
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Monitor className="h-5 w-5 text-brand" />
                <CardTitle>Active Sessions</CardTitle>
              </div>
              <CardDescription>
                View and manage your active sessions across all devices.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>

        {otherSessions.length > 0 && (
          <Button
            onClick={handleRevokeAllOthers}
            disabled={revokeAllLoading}
            variant="outline"
            size="sm"
            className="gap-2"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {revokeAllLoading ? "Revoking..." : "Revoke All Others"}
          </Button>
        )}
      </div>

      {message && (
        <div
          className={cn(
            "p-4 rounded-md text-sm flex items-center gap-2 animate-fade-in",
            message.type === "success"
              ? "bg-green-50 text-green-700 border border-green-200"
              : "bg-red-50 text-red-700 border border-red-200"
          )}
        >
          {message.type === "success" ? (
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          ) : (
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="15" y1="9" x2="9" y2="15" />
              <line x1="9" y1="9" x2="15" y2="15" />
            </svg>
          )}
          {message.text}
        </div>
      )}

      {/* Current Session Card */}
      {currentSession && (
        <Card className="border-brand/50 bg-brand/5">
          <CardHeader className="flex flex-row items-center justify-between py-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-brand flex items-center justify-center">
                <Monitor className="h-5 w-5 text-brand-foreground" />
              </div>
              <div>
                <div className="font-semibold">Current Session</div>
                <div className="text-sm text-muted-foreground">
                  {deviceTypeIcon(currentSession.deviceType)} {currentSession.deviceName || "Unknown Device"}
                </div>
              </div>
            </div>
            <Badge variant="outline" className="bg-brand text-brand-foreground border-brand">
              Active
            </Badge>
          </CardHeader>
          <CardContent className="py-4">
            <div className="grid gap-3 md:grid-cols-4 text-sm">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-muted-foreground" />
                <span className="text-muted-foreground">IP:</span>
                <span>{currentSession.ipAddress || "Unknown"}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Browser:</span>
                <span>{currentSession.browser || "Unknown"}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">OS:</span>
                <span>{currentSession.os || "Unknown"}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-muted-foreground" />
                <span className="text-muted-foreground">Last active:</span>
                <span>{formatDate(currentSession.lastActiveAt)}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Other Sessions List */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-brand" />
            <CardTitle>Other Active Sessions</CardTitle>
          </div>
          <CardDescription>
            {otherSessions.length === 0
              ? "No other active sessions."
              : `Manage ${otherSessions.length} other active session(s).`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {otherSessions.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <ShieldOff className="h-8 w-8 mx-auto mb-3 opacity-50" />
              <p>No other sessions are currently active.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {otherSessions.map((s) => (
                <div
                  key={s.id}
                  className={cn(
                    "p-4 rounded-lg border transition-all",
                    s.trusted ? "bg-muted/50 border-border" : "bg-card border-border"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="h-10 w-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                        {deviceTypeIcon(s.deviceType)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm truncate">
                          {s.deviceName || "Unknown Device"}
                        </div>
                        <div className="text-xs text-muted-foreground truncate">
                          {s.browser || "Unknown Browser"} • {s.os || "Unknown OS"} • {s.deviceType || "unknown"}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Badge
                        variant={s.trusted ? "secondary" : "outline"}
                        className={cn(
                          "text-xs px-2 py-1.5",
                          s.trusted ? "bg-muted text-muted-foreground border-muted" : ""
                        )}
                      >
                        {s.trusted ? "Trusted" : "Untrusted"}
                      </Badge>
                      <Button
                        onClick={() => handleTrustDevice(s.id, !!s.trusted)}
                        disabled={trustLoading === s.id}
                        variant="ghost"
                        size="sm"
                        className="h-8 p-1.5 gap-0"
                        aria-label={s.trusted ? "Untrust device" : "Trust device"}
                      >
                        {s.trusted ? (
                          <ShieldOff className="h-4 w-4" />
                        ) : (
                          <ShieldCheck className="h-4 w-4" />
                        )}
                      </Button>
                      <Button
                        onClick={() => handleRevokeSession(s.id)}
                        disabled={revokeLoading === s.id}
                        variant="destructive"
                        size="sm"
                        className="h-8 p-1.5 gap-0"
                        aria-label="Revoke session"
                      >
                        {revokeLoading === s.id ? (
                          <RefreshCw className="h-3 w-3" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="my-3">
                    <Separator />
                  </div>

                  <div className="grid gap-2 md:grid-cols-4 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1">
                      <Globe className="h-3 w-3" />
                      <span>{s.ipAddress || "Unknown"}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span>{s.country || "—"}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      <span>{formatDate(s.lastActiveAt)}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span>{formatDate(s.createdAt || s.expiresAt || "")}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default ActiveSessions;