"use client";

// src/components/billing/AdminTierSwitcher.tsx
// Admin-only component to switch subscription tiers for testing

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Loader2, Shield, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

type SubscriptionTier = "FREE" | "ACTIVE" | "PREMIUM";

const TIER_LABELS: Record<SubscriptionTier, string> = {
  FREE: "Free",
  ACTIVE: "Pro (Active)",
  PREMIUM: "Premium",
};

const TIER_DESCRIPTIONS: Record<SubscriptionTier, string> = {
  FREE: "Free tier - 500 chars, basic analysis",
  ACTIVE: "Pro tier - 5,000 chars, conversation context, analytics",
  PREMIUM: "Premium tier - 20,000 chars, API access, 1-year history",
};

const TIER_COLORS: Record<SubscriptionTier, string> = {
  FREE: "bg-gray-100 text-gray-800",
  ACTIVE: "bg-green-100 text-green-800",
  PREMIUM: "bg-purple-100 text-purple-800",
};

export function AdminTierSwitcher({ currentTier }: { currentTier: SubscriptionTier }) {
  const [isAdmin, setIsAdmin] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSwitching, setIsSwitching] = useState<SubscriptionTier | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/subscription")
      .then(async (response) => {
        if (cancelled) return;
        if (response.ok) {
          const data = await response.json();
          if (!cancelled) setIsAdmin(data.isAdmin === true);
        }
      })
      .catch(() => {
        // Not admin or error
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  const switchTier = async (tier: SubscriptionTier) => {
    if (tier === currentTier) return;

    setIsSwitching(tier);
    setError(null);

    try {
      const response = await fetch("/api/admin/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tier }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to switch tier");
      }

      // Reload page to reflect new tier
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to switch tier");
      setIsSwitching(null);
    }
  };

  if (isLoading || !isAdmin) {
    return null;
  }

  return (
    <Card className="border-amber-200 bg-amber-50 dark:bg-amber-900/20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-amber-800 dark:text-amber-200">
          <Shield className="h-5 w-5" />
          Admin: Tier Switcher (Testing Only)
        </CardTitle>
        <CardDescription className="text-amber-700 dark:text-amber-300">
          This panel is only visible to admin accounts. Changes take effect immediately and persist in the database.
          <br />
          <span className="font-medium">Current tier: <Badge variant="outline" className={cn(TIER_COLORS[currentTier])}>{TIER_LABELS[currentTier]}</Badge></span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-red-700 text-sm flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            {error}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {(["FREE", "ACTIVE", "PREMIUM"] as SubscriptionTier[]).map((tier) => (
            <Button
              key={tier}
              variant={tier === currentTier ? "default" : "outline"}
              onClick={() => switchTier(tier)}
              disabled={isSwitching !== null}
              className={cn(
                "gap-2",
                tier === currentTier && TIER_COLORS[tier].replace("bg-", "bg-").replace("text-", "text-")
              )}
            >
              {isSwitching === tier ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Switching...
                </>
              ) : (
                <>
                  <Badge variant="outline" className={cn("text-xs", TIER_COLORS[tier])}>
                    {TIER_LABELS[tier]}
                  </Badge>
                  {tier !== currentTier && " Switch"}
                </>
              )}
            </Button>
          ))}
        </div>
        <p className="text-xs text-amber-700 dark:text-amber-300 mt-3">
          Note: This bypasses Stripe. For production testing, use Stripe test mode checkout instead.
        </p>
      </CardContent>
    </Card>
  );
}