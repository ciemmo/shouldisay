"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { Label } from "@/components/ui/Label";
import { Mail, CheckCircle, AlertCircle, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

export function VerifyEmailClient({
  initialToken,
  isLoggedIn,
  userEmail,
}: {
  initialToken: string | undefined;
  isLoggedIn: boolean;
  userEmail?: string;
}) {
  const router = useRouter();
  const [token, setToken] = useState<string | undefined>(initialToken);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const verifyEmail = async (token: string) => {
    setIsVerifying(true);
    setMessage(null);

    try {
      const response = await fetch(`/api/auth/verify-email?token=${token}`, {
        method: "GET",
      });

      if (response.ok) {
        setMessage({ type: "success", text: "Email verified successfully!" });
        // Clear session and redirect to login for fresh JWT with emailVerified=true
        setTimeout(() => {
          router.push("/login?verified=1");
        }, 1500);
      } else {
        const data = await response.json();
        setMessage({ type: "error", text: data.error || "Verification failed" });
      }
    } catch (error) {
      setMessage({ type: "error", text: "Failed to verify email" });
    } finally {
      setIsVerifying(false);
    }
  };

  // Auto-verify if token is provided
  useEffect(() => {
    if (token) {
      const timeoutId = setTimeout(() => verifyEmail(token), 0);
      return () => clearTimeout(timeoutId);
    }
  }, [token]);

  const resendVerification = async () => {
    setIsResending(true);
    setMessage(null);

    const email = userEmail;
    if (!email || !email.includes("@")) {
      setMessage({ type: "error", text: "No email address found on your account. Please contact support." });
      setIsResending(false);
      return;
    }

    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (response.ok) {
        setMessage({ type: "success", text: "Verification email resent. Check your inbox." });
      } else {
        const data = await response.json();
        setMessage({ type: "error", text: data.error || "Failed to resend verification" });
      }
    } catch (error) {
      setMessage({ type: "error", text: "Failed to resend verification email" });
    } finally {
      setIsResending(false);
    }
  };

  const resendVerificationForEmail = async (email: string) => {
    setIsResending(true);
    setMessage(null);

    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      if (response.ok) {
        setMessage({ type: "success", text: "Verification email sent. Check your inbox." });
      } else {
        const data = await response.json();
        setMessage({ type: "error", text: data.error || "Failed to send verification email" });
      }
    } catch (error) {
      setMessage({ type: "error", text: "Failed to send verification email" });
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-background">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            {isVerifying ? (
              <RefreshCw className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : (
              <Mail className="h-5 w-5 text-brand" />
            )}
            <CardTitle>
              {isVerifying ? "Verifying..." : "Verify Your Email"}
            </CardTitle>
          </div>
          <CardDescription>
            {isVerifying
              ? "Please wait while we verify your email address."
              : "Check your inbox for a verification link, or enter the code below."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isVerifying ? (
            <div className="flex flex-col items-center justify-center py-8">
              <p className="text-sm text-muted-foreground mb-4">Verifying your email...</p>
            </div>
          ) : (
            <div className="space-y-6">
              {!isLoggedIn ? (
                <>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="verify-email-input">Email Address</Label>
                      <input
                        id="verify-email-input"
                        type="email"
                        autoComplete="email"
                        required
                        className="w-full px-3 py-2 border border-input rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                        placeholder="you@example.com"
                        disabled={isResending}
                      />
                    </div>
                    <Button
                      onClick={() => {
                        const input = document.getElementById("verify-email-input") as HTMLInputElement | null;
                        const email = input?.value.trim();
                        if (!email || !email.includes("@")) {
                          setMessage({ type: "error", text: "Please enter a valid email address" });
                          return;
                        }
                        void resendVerificationForEmail(email);
                      }}
                      disabled={isResending}
                      variant="outline"
                      className="w-full gap-2"
                    >
                      {isResending ? (
                        <RefreshCw className="h-4 w-4" />
                      ) : (
                        <Mail className="h-4 w-4" />
                      )}
                      {isResending ? "Sending..." : "Send Verification Email"}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground text-center">
                    We&apos;ll send a verification link to your inbox. Check your spam folder if you don&apos;t see it.
                  </p>
                </>
              ) : (
                <>
                  <div className="bg-muted/50 rounded-lg p-4 text-center">
                    <p className="text-sm text-muted-foreground">
                      Verification email sent to <strong>{userEmail}</strong>. Click the link in the email to verify your address.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <Button
                      onClick={resendVerification}
                      disabled={isResending}
                      variant="outline"
                      className="w-full gap-2"
                    >
                      {isResending ? (
                        <RefreshCw className="h-4 w-4" />
                      ) : (
                        <Mail className="h-4 w-4" />
                      )}
                      {isResending ? "Resending..." : "Resend Verification Email"}
                    </Button>
                  </div>

                  <div className="border-t pt-4">
                    <p className="text-xs text-muted-foreground text-center">
                      Didn&apos;t receive the email? Check your spam folder or request a new one.
                    </p>
                  </div>
                </>
              )}
            </div>
          )}
        </CardContent>

        {message && (
          <div
            className={cn(
              "p-4 rounded-md text-sm flex items-center gap-2 mt-4 animate-fade-in",
              message.type === "success"
                ? "bg-green-50 text-green-700 border border-green-200"
                : "bg-red-50 text-red-700 border border-red-200"
            )}
          >
            {message.type === "success" ? (
              <CheckCircle className="h-5 w-5" />
            ) : (
              <AlertCircle className="h-5 w-5" />
            )}
            {message.text}
          </div>
        )}
      </Card>
    </div>
  );
}
