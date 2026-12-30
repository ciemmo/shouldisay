// src/app/(auth)/login/forgot-password/ForgotPasswordForm.tsx
// Forgot password form - client component

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import Link from "next/link";
import { Mail, Loader2, CheckCircle, AlertCircle, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

export function ForgotPasswordForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error" | "loading"; text: string } | null>(null);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!email.includes("@")) {
      setMessage({ type: "error", text: "Please enter a valid email address" });
      return;
    }

    setIsLoading(true);
    setMessage({ type: "loading", text: "Sending reset link..." });

    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to send reset link");
      }

      setMessage({ type: "success", text: "If an account exists, a reset link has been sent." });
      setSubmitted(true);
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Failed to send reset link" });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto h-12 w-12 bg-brand/10 rounded-full flex items-center justify-center mb-4">
            <Mail className="h-6 w-6 text-brand" />
          </div>
          <CardTitle>Forgot Password</CardTitle>
          <CardDescription>
            {submitted
              ? "Check your email for the reset link (valid for 1 hour)"
              : "Enter your email and we'll send you a link to reset your password"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!submitted ? (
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
                <Label htmlFor="email">Email Address</Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  disabled={isLoading}
                  autoComplete="email"
                  autoFocus
                />
              </div>

              <Button type="submit" className="w-full" disabled={isLoading}>
                {isLoading ? "Sending..." : "Send Reset Link"}
              </Button>
            </form>
          ) : (
            <div className="space-y-4 text-center">
              <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
                <CheckCircle className="h-8 w-8 text-green-600 mx-auto mb-2" />
                <p className="text-green-700">
                  If an account exists for <strong>{email}</strong>, you&apos;ll receive a
                  password reset link shortly.
                </p>
                <p className="text-sm text-green-600 mt-1">
                  The link expires in 1 hour. Check your spam folder if you don&apos;t see it.
                </p>
              </div>
              <Button variant="outline" onClick={() => router.push("/login")} className="w-full">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Sign In
              </Button>
            </div>
          )}

          <p className="mt-4 text-center text-sm text-muted-foreground">
            <Link href="/login" className="text-primary hover:underline">
              <ArrowLeft className="h-4 w-4 inline mr-1" />
              Back to Sign In
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}