// src/app/(auth)/login/page.tsx
// Login page with NextAuth credentials provider

"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { useSafeTranslations } from "@/lib/useSafeTranslations";

export default function LoginPage() {
  const t = useSafeTranslations();
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/dashboard/analyze";
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsLoading(true);

    const formData = new FormData(event.currentTarget);
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;

    const result = await signIn("credentials", {
      email,
      password,
      rememberMe: rememberMe ? "true" : "false",
      redirect: false,
    });

    setIsLoading(false);

    if (result?.error) {
      setError("Invalid email or password");
    } else {
      router.push(callbackUrl);
      router.refresh();
    }
  }

  return (
    <div id="main-content" className="bg-card border rounded-lg p-6 w-full max-w-md mx-auto">
      <h1 className="text-2xl font-bold mb-6 text-center">{t("auth.signIn")}</h1>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-md">
            {error}
          </div>
        )}
        <div>
          <label htmlFor="email" className="block text-sm font-medium mb-1">
            {t("auth.emailLabel")}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            className="w-full p-2 border border-input bg-background rounded-md text-sm"
            placeholder="you@example.com"
            disabled={isLoading}
          />
        </div>
        <div>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              className="w-full p-2 border border-input bg-background rounded-md text-sm pr-10"
              placeholder="••••••••"
              disabled={isLoading}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary transition-colors"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="password" className="block text-sm font-medium">
              {t("auth.passwordLabel")}
            </label>
            <Link
              href="/login/forgot-password"
              className="text-sm text-primary hover:underline"
            >
              Forgot password?
            </Link>
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            id="rememberMe"
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            className="h-4 w-4 rounded border-input accent-brand focus:ring-brand"
          />
          <span className="text-sm">{t("auth.rememberMe")}</span>
        </label>
        <button
          type="submit"
          disabled={isLoading}
          className="w-full py-2 bg-primary text-primary-foreground rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isLoading ? t("auth.signingIn") : t("auth.signIn")}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-muted-foreground">
        {t("auth.dontHaveAccount")}{" "}
        <Link href="/register" className="text-primary hover:underline">
          {t("auth.signUp")}
        </Link>
      </p>
      <div className="mt-4">
        <button
          onClick={() => signIn("github", { callbackUrl })}
          className="w-full py-2 border border-input rounded-md text-sm hover:bg-accent"
        >
          {t("auth.signInWith", { provider: "GitHub" })}
        </button>
        <button
          onClick={() => signIn("google", { callbackUrl })}
          className="w-full py-2 border border-input rounded-md text-sm mt-2 hover:bg-accent"
        >
          {t("auth.signInWith", { provider: "Google" })}
        </button>
      </div>
    </div>
  );
}