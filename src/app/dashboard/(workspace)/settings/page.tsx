// src/app/(dashboard)/settings/page.tsx
// Settings page - profile, preferences, account

"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useTheme, type Theme } from "@/components/providers/ThemeProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { Separator } from "@/components/ui/Separator";
import { cn } from "@/lib/utils";
import { useSafeTranslations } from "@/lib/useSafeTranslations";
import { User, Lock, Shield, Moon, Sun, Monitor, Save, AlertTriangle, X, Eye, EyeOff, Download } from "lucide-react";
import { ActiveSessions } from "@/components/dashboard/ActiveSessions";
import { AvatarUpload } from "@/components/ui/AvatarUpload";

interface UserPreferences {
  theme: string;
  language: string;
  emailNotifications: boolean;
  analysisDefaults: Record<string, unknown>;
}

interface UserData {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  theme: string;
  language: string;
  emailNotifications: boolean;
  analysisDefaults: Record<string, unknown> | null;
  createdAt: string;
  subscription: {
    status: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  usage: {
    analysesThisMonth: number;
    charsThisMonth: number;
    lastResetDate: string;
  } | null;
}

export default function SettingsPage() {
  const t = useSafeTranslations();
  const { data: session, update } = useSession();
  const { theme, setTheme } = useTheme();
  const [isLoading, setIsLoading] = useState(false);
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Profile state
  const [name, setName] = useState(session?.user?.name ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(session?.user?.image ?? null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Preferences state (from DB)
  const [preferences, setPreferences] = useState<UserPreferences>({
    theme: "system",
    language: "en",
    emailNotifications: true,
    analysisDefaults: {},
  });

  const email = session?.user?.email ?? "";

  useEffect(() => {
    let cancelled = false;
    fetch("/api/user", {
      headers: { "Content-Type": "application/json" },
    })
      .then(async (response) => {
        if (cancelled) return;
        if (response.ok) {
          const data: UserData = await response.json();
          setPreferences({
            theme: data.theme || "system",
            language: data.language || "en",
            emailNotifications: data.emailNotifications ?? true,
            analysisDefaults: data.analysisDefaults || {},
          });
          if (data.theme && data.theme !== theme) {
            setTheme(data.theme as Theme);
          }
        }
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Failed to fetch preferences:", error);
      })
      .finally(() => {
        if (!cancelled) setPrefsLoading(false);
      });
    return () => { cancelled = true; };
  }, [theme, setTheme]);

  const showMessage = (type: "success" | "error", text: string) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  };

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setMessage(null);

    try {
      const response = await fetch("/api/user", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name?.trim() || null, image: avatarUrl }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to update profile");
      }

      await update();
      showMessage("success", "Profile updated successfully");
    } catch (error) {
      showMessage("error", error instanceof Error ? error.message : "Failed to update profile");
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      showMessage("error", "Passwords do not match");
      return;
    }
    if (newPassword.length < 8) {
      showMessage("error", "Password must be at least 8 characters");
      return;
    }

    setIsLoading(true);
    setMessage(null);

    try {
      const response = await fetch("/api/user/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to change password");
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showMessage("success", "Password changed successfully");
    } catch (error) {
      showMessage("error", error instanceof Error ? error.message : "Failed to change password");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSavePreferences = async () => {
    setIsLoading(true);
    setMessage(null);

    try {
      const response = await fetch("/api/user", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          theme: preferences.theme,
          language: preferences.language,
          emailNotifications: preferences.emailNotifications,
          analysisDefaults: preferences.analysisDefaults,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to save preferences");
      }

      // Sync theme to ThemeProvider
      if (preferences.theme !== theme) {
        setTheme(preferences.theme as Theme);
      }

      showMessage("success", "Preferences saved");
    } catch (error) {
      showMessage("error", error instanceof Error ? error.message : "Failed to save preferences");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletePassword) {
      showMessage("error", "Please enter your password to confirm");
      return;
    }

    setIsDeleting(true);
    setMessage(null);

    try {
      const response = await fetch("/api/user/delete", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: deletePassword }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to delete account");
      }

      setShowDeleteModal(false);
      setDeletePassword("");
      showMessage("success", "Account deleted successfully");
      setTimeout(() => window.location.href = "/", 1500);
    } catch (error) {
      showMessage("error", error instanceof Error ? error.message : "Failed to delete account");
    } finally {
      setIsDeleting(false);
    }
  };

  // Delete account state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  // Export data state
  const [showExportModal, setShowExportModal] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const handleExportData = async () => {
    setIsExporting(true);
    setMessage(null);

    try {
      const response = await fetch("/api/user/export", {
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to export data");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = response.headers.get("Content-Disposition")?.match(/filename="(.+)"/)?.[1] || "shouldisay-data-export.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setShowExportModal(false);
      showMessage("success", "Data exported successfully");
    } catch (error) {
      showMessage("error", error instanceof Error ? error.message : "Failed to export data");
    } finally {
      setIsExporting(false);
    }
  };

  const themeOptions = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ] as const;

  return (
    <div id="main-content" className="max-w-3xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold">{t("settings.title")}</h1>
        <p className="text-muted-foreground mt-1">
          {t("settings.subtitle")}
        </p>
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

      {/* Profile Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <User className="h-5 w-5 text-brand" />
            <CardTitle>Profile</CardTitle>
          </div>
          <CardDescription>{t("settings.profileDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-6">
            <AvatarUpload
              currentUrl={avatarUrl}
              onChange={setAvatarUrl}
              isLoading={isLoading}
            />
            <form onSubmit={handleProfileUpdate} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="name">{t("settings.displayName")}</Label>
                <Input
                  id="name"
                  value={name ?? session?.user?.name ?? ""}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your Name"
                  disabled={isLoading}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">{t("settings.email")}</Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  disabled
                  className="bg-muted cursor-not-allowed"
                />
                <p className="text-xs text-muted-foreground">
                  Email cannot be changed. Contact support if needed.
                </p>
              </div>
            </div>
            <Button type="submit" disabled={isLoading} className="gap-2">
              <Save className="h-4 w-4" />
              {isLoading ? t("settings.saving") : t("settings.saveProfile")}
            </Button>
          </form>
          </div>
        </CardContent>
      </Card>

      {/* Security Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Lock className="h-5 w-5 text-brand" />
            <CardTitle>Security</CardTitle>
          </div>
          <CardDescription>{t("settings.securityDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePasswordChange} className="space-y-4">
            <div className="space-y-1.5">
              <div className="relative">
                <Label htmlFor="currentPassword">{t("settings.currentPassword")}</Label>
                <Input
                  id="currentPassword"
                  type={showCurrentPassword ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={isLoading}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary transition-colors"
                  aria-label={showCurrentPassword ? "Hide password" : "Show password"}
                >
                  {showCurrentPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="relative">
                <Label htmlFor="newPassword">{t("settings.newPassword")}</Label>
                <Input
                  id="newPassword"
                  type={showNewPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  minLength={8}
                  disabled={isLoading}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary transition-colors"
                  aria-label={showNewPassword ? "Hide password" : "Show password"}
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="relative">
                <Label htmlFor="confirmPassword">{t("settings.confirmPassword")}</Label>
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={isLoading}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary transition-colors"
                  aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
            <Button type="submit" disabled={isLoading || !currentPassword || !newPassword || !confirmPassword} className="gap-2">
              <Save className="h-4 w-4" />
              {isLoading ? t("settings.changing") : t("settings.changePassword")}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Preferences Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-brand" />
            <CardTitle>Preferences</CardTitle>
          </div>
          <CardDescription>{t("settings.preferencesDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Theme */}
          <div className="space-y-4">
            <Label>{t("settings.appearance")}</Label>
            <div className="grid grid-cols-3 gap-3">
              {themeOptions.map((option) => {
                const Icon = option.icon;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setPreferences(prev => ({ ...prev, theme: option.value }));
                    }}
                    className={cn(
                      "relative p-4 rounded-lg border-2 transition-all flex flex-col items-center gap-2",
                      preferences.theme === option.value
                        ? "border-brand bg-brand-muted"
                        : "border-border hover:border-brand-border hover:bg-accent"
                    )}
                    aria-label={t(`settings.theme${option.value.charAt(0).toUpperCase() + option.value.slice(1)}`)}
                  >
                    <Icon className="h-6 w-6" />
                    <span className="font-medium text-sm">{option.label}</span>
                    {preferences.theme === option.value && (
                      <div className="absolute top-2 right-2 h-5 w-5 bg-brand text-brand-foreground rounded-full flex items-center justify-center">
                        <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <Separator />

          {/* Notifications */}
          <div className="space-y-4">
            <Label>{t("settings.notifications")}</Label>
            <div className="space-y-3">
              <label className="flex items-center justify-between cursor-pointer">
                <div className="space-y-0.5">
                  <span className="font-medium">{t("settings.emailNotifications")}</span>
                  <p className="text-sm text-muted-foreground">
                    {t("settings.emailNotificationsDesc")}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.emailNotifications}
                  onChange={(e) => setPreferences(prev => ({ ...prev, emailNotifications: e.target.checked }))}
                  className="h-4 w-4 rounded border-input accent-brand focus:ring-brand"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <div className="space-y-0.5">
                  <span className="font-medium">{t("settings.autoSave")}</span>
                  <p className="text-sm text-muted-foreground">
                    {t("settings.autoSaveDesc")}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={(preferences.analysisDefaults?.autoSave as boolean) ?? true}
                  onChange={(e) =>
                    setPreferences(prev => ({
                      ...prev,
                      analysisDefaults: { ...prev.analysisDefaults, autoSave: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 rounded border-input accent-brand focus:ring-brand"
                />
              </label>
            </div>
          </div>

          <Button
            onClick={handleSavePreferences}
            disabled={isLoading || prefsLoading}
            className="gap-2"
            variant="outline"
          >
            <Save className="h-4 w-4" />
            {isLoading ? t("settings.saving") : t("settings.savePreferences")}
          </Button>
        </CardContent>
      </Card>

      {/* Active Sessions Section */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Monitor className="h-5 w-5 text-brand" />
            <CardTitle>Active Sessions</CardTitle>
          </div>
          <CardDescription>
            {t("settings.activeSessionsDesc")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActiveSessions />
        </CardContent>
      </Card>

      {/* Account Section */}
      <Card className="border-destructive/50">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-destructive" />
            <CardTitle className="text-destructive">{t("settings.dangerZone")}</CardTitle>
          </div>
          <CardDescription>{t("settings.dangerZoneDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col sm:flex-row gap-4 p-4 border border-destructive/20 rounded-lg">
            <div className="flex-grow">
              <p className="font-medium">{t("settings.deleteAccount")}</p>
              <p className="text-sm text-muted-foreground">
                {t("settings.deleteAccountDesc")}
              </p>
            </div>
            <div className="flex gap-3 justify-end">
              <Button
                variant="outline"
                onClick={() => setShowExportModal(true)}
                disabled={isExporting}
              >
                <Download className="h-4 w-4 mr-2" />
                {t("settings.exportData")}
              </Button>
              <Button variant="destructive" onClick={() => setShowDeleteModal(true)}>
                <AlertTriangle className="h-4 w-4 mr-2" />
                {t("settings.deleteAccountButton")}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Delete Account Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
          <div className="w-full max-w-md bg-card rounded-xl border border-destructive/50 shadow-xl p-6 animate-fade-in-up">
            <div className="flex items-center gap-3 mb-4">
              <div className="h-12 w-12 bg-destructive/10 rounded-full flex items-center justify-center">
                <AlertTriangle className="h-6 w-6 text-destructive" />
              </div>
              <div>
                <h2 className="text-xl font-bold">{t("settings.confirmDeleteModal")}</h2>
                <p className="text-sm text-muted-foreground">{t("settings.confirmDeleteModalDesc")}</p>
              </div>
            </div>

            <div className="space-y-3 text-sm text-muted-foreground mb-6">
              <p>{t("settings.dataWillBeDeleted")}:</p>
              <ul className="list-disc list-inside space-y-1 ml-4">
                <li>{t("settings.accountCredentials")}</li>
                <li>{t("settings.analysisHistory")}</li>
                <li>{t("settings.subscriptionData")}</li>
                <li>{t("settings.customAudiences")}</li>
              </ul>
            </div>

            <form onSubmit={handleDeleteAccount} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="deletePassword">{t("settings.deletePasswordLabel")}</Label>
                <Input
                  id="deletePassword"
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="••••••••"
                  autoFocus
                  disabled={isDeleting}
                />
              </div>
              <div className="flex gap-3 justify-end pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => { setShowDeleteModal(false); setDeletePassword(""); }}
                  disabled={isDeleting}
                >
                  <X className="h-4 w-4 mr-1" />
                  {t("common.cancel")}
                </Button>
                <Button type="submit" variant="destructive" disabled={isDeleting || !deletePassword}>
                  {isDeleting ? t("settings.deleting") : t("settings.deleteAccountPermanently")}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Export Data Confirmation Modal */}
      {showExportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-fade-in">
          <div className="w-full max-w-md bg-card rounded-xl shadow-xl p-6 animate-fade-in-up">
            <div className="flex items-center gap-3 mb-4">
              <div className="h-12 w-12 bg-brand/10 rounded-full flex items-center justify-center">
                <Download className="h-6 w-6 text-brand" />
              </div>
              <div>
                <h2 className="text-xl font-bold">{t("settings.exportDataModal")}</h2>
                <p className="text-sm text-muted-foreground">
                  {t("settings.exportDataModalDesc")}
                </p>
              </div>
            </div>

            <div className="space-y-3 text-sm text-muted-foreground mb-6">
              <p>{t("settings.exportIncludes")}:</p>
              <ul className="list-disc list-inside space-y-1 ml-4">
                <li>{t("settings.accountCredentials")}</li>
                <li>{t("settings.analysisHistory")}</li>
                <li>{t("settings.subscriptionData")}</li>
                <li>{t("settings.preferences")}</li>
                <li>{t("settings.securityEvents")}</li>
              </ul>
            </div>

            <div className="flex gap-3 justify-end pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowExportModal(false)}
                disabled={isExporting}
              >
                <X className="h-4 w-4 mr-1" />
                {t("common.cancel")}
              </Button>
              <Button onClick={handleExportData} disabled={isExporting}>
                {isExporting ? t("settings.exporting") : t("settings.downloadData")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
