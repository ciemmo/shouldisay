// src/app/(auth)/reset-password/ResetPasswordForm.tsx
// Reset password form - client component that uses useSearchParams

"use client";

import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { AlertCircle, CheckCircle, Loader2, Lock } from "lucide-react";
import { cn } from "@/lib/utils";

export function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error" | "loading"; text: string } | null>(null);
  const [tokenValid, setTokenValid] = useState<boolean | null>(null);

  // Validate token on mount
  useEffect(() => {
    if (!token) {
      setMessage({ type: "error", text: "Invalid reset link. Please request a new one." });
      setTokenValid(false);
      return;
    }
    // Token format validation (64 char hex)
    if (!/^[a-f0-9]{64}$/.test(token)) {
      setMessage({ type: "error", text: "Invalid reset link format. Please request a new one." });
      setTokenValid(false);
      return;
    }
    setTokenValid(true);
  }, [token]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!token) return;

    if (password !== confirmPassword) {
      setMessage({ type: "error", text: "Passwords do not match" });
      return;
    }
    if (password.length < 8) {
      setMessage({ type: "error", text: "Password must be at least 8 characters" });
      return;
    }

    setIsLoading(true);
    setMessage({ type: "loading", text: "Resetting password..." });

    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to reset password");
      }

      setMessage({ type: "success", text: "Password reset successfully! Redirecting to login..." });
      setTimeout(() => router.push("/login"), 2000);
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Failed to reset password" });
    } finally {
      setIsLoading(false);
    }
  }

  if (tokenValid === false) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6">
            <div className="text-center">
              <div className="mx-auto h-12 w-12 bg-red-100 rounded-full flex items-center justify-center mb-4">
                <AlertCircle className="h-6 w-6 text-red-600" />
              </div>
              <h1 className="text-2xl font-bold mb-2">Invalid Reset Link</h1>
              <p className="text-muted-foreground mb-6">
                {message?.text || "This password reset link is invalid or has expired."}
              </p>
              <Button variant="outline" onClick={() => router.push("/login")}>
                Back to Login
              </Button>
              <Button onClick={() => router.push("/login?forgot=true")} className="ml-2">
                Request New Link
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto h-12 w-12 bg-brand/10 rounded-full flex items-center justify-center mb-4">
            <Lock className="h-6 w-6 text-brand" />
          </div>
          <CardTitle>Reset Password</CardTitle>
          <CardDescription>Enter your new password below</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {message && (
              <div
                className={cn(
                  "p-3 text-sm rounded-md flex items-center gap-2",
                  message.type === "success" && "bg-green-50 text-green-700 border border-green-200",
                  message.type === "error" && "bg-red-50 text-red-700 border border-red-200",
                  message.type === "loading" && "bg-blue-50 text-blue-700 border border-blue-200"
                )}
              >
                {message.type === "success" && <CheckCircle className="h-4 w-4" />}
                {message.type === "error" && <AlertCircle className="h-4 w-4" />}
                {message.type === "loading" && <Loader2 className="h-4 w-4 animate-spin" />}
                {message.text}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="password">New Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                minLength={8}
                required
                disabled={isLoading || !tokenValid}
                autoComplete="new-password"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirmPassword">Confirm New Password</Label>
              <Input
                id="confirmPassword"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                required
                disabled={isLoading || !tokenValid}
                autoComplete="new-password"
              />
            </div>

            <Button type="submit" className="w-full" disabled={isLoading || !tokenValid}>
              {isLoading ? "Resetting..." : "Reset Password"}
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-muted-foreground">
            <Link href="/login" className="text-primary hover:underline">
              Back to Sign In
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}