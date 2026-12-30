// src/components/ui/CookieConsentBanner.tsx
// Cookie consent banner for GDPR / ePrivacy compliance
//
// Stores consent in localStorage and a first-party cookie.
// Categories:
//   - necessary (always on, cannot be declined)
//   - analytics (optional - usage analytics)
//   - marketing (optional - promotional communications)

"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import {
  Shield,
  BarChart3,
  Send,
  X,
  CheckCircle2,
  Info,
} from "lucide-react";

const CONSENT_KEY = "shouldisay_cookie_consent";
const CONSENT_COOKIE = "shouldisay_consent";

interface CookieConsent {
  necessary: boolean;
  analytics: boolean;
  marketing: boolean;
  timestamp: number;
}

const DEFAULT_CONSENT: CookieConsent = {
  necessary: true,
  analytics: false,
  marketing: false,
  timestamp: 0,
};

function getStoredConsent(): CookieConsent | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CookieConsent;
    return parsed;
  } catch {
    return null;
  }
}

function setStoredConsent(consent: CookieConsent) {
  if (typeof window === "undefined") return;
  localStorage.setItem(CONSENT_KEY, JSON.stringify(consent));
  // Also set a first-party cookie for server-side detection
  document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(consent))}; path=/; max-age=${365 * 24 * 60 * 60}; SameSite=Lax`;
}

export function CookieConsentBanner() {
  const [consent, setConsent] = useState<CookieConsent | null>(null);
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    const stored = getStoredConsent();
    setConsent(stored);
    // Show banner only if no consent has been recorded
    setShowBanner(!stored);
  }, []);

  const hasConsented = !!consent;

  const handleAcceptAll = () => {
    const next: CookieConsent = {
      necessary: true,
      analytics: true,
      marketing: true,
      timestamp: Date.now(),
    };
    setStoredConsent(next);
    setConsent(next);
    setShowBanner(false);
  };

  const handleAcceptNecessary = () => {
    const next: CookieConsent = {
      necessary: true,
      analytics: false,
      marketing: false,
      timestamp: Date.now(),
    };
    setStoredConsent(next);
    setConsent(next);
    setShowBanner(false);
  };

  const handleCustom = (category: "analytics" | "marketing", enabled: boolean) => {
    if (!consent) return;
    const next: CookieConsent = {
      ...consent,
      [category]: enabled,
      timestamp: Date.now(),
    };
    setStoredConsent(next);
    setConsent(next);
  };

  if (!showBanner) return null;

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-50 bg-card border-t border-border p-4 md:p-6 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-label="Cookie consent"
    >
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="flex items-start gap-3">
          <Shield className="h-6 w-6 text-brand flex-shrink-0 mt-0.5" />
          <div>
            <h3 className="font-semibold">Cookies and similar technologies</h3>
            <p className="text-sm text-muted-foreground">
              We use cookies to ensure the site works properly (necessary), and with your consent, to
              analyze usage (analytics) and inform you about updates (marketing). You can customize your
              preferences below. For details, see our{" "}
              <a href="/privacy" className="text-brand underline underline-offset-4 hover:text-brand/80">
                Privacy Policy
              </a>
              .
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {/* Necessary (always on, read-only) */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50 border border-border/50">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked
                  disabled
                  readOnly
                  className="h-4 w-4 rounded border-brand accent-brand focus:ring-brand"
                  aria-label="Necessary cookies (always enabled)"
                />
                <span className="text-sm font-medium">Necessary</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Required for site functionality (security, session, preferences). Cannot be disabled.
              </p>
            </div>
            <span className="text-xs font-medium text-brand">Always on</span>
          </div>

          {/* Analytics */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50 border border-border/50">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={consent?.analytics ?? false}
                  onChange={(e) => handleCustom("analytics", e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-brand focus:ring-brand"
                />
                <span className="text-sm font-medium">Analytics</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Helps us understand how the site is used so we can improve it.
              </p>
            </div>
            <BarChart3 className="h-4 w-4 text-muted-foreground" />
          </div>

          {/* Marketing */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50 border border-border/50">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={consent?.marketing ?? false}
                  onChange={(e) => handleCustom("marketing", e.target.checked)}
                  className="h-4 w-4 rounded border-input accent-brand focus:ring-brand"
                />
                <span className="text-sm font-medium">Marketing</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Inform you about new features, updates, and promotions.
              </p>
            </div>
            <Send className="h-4 w-4 text-muted-foreground" />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:justify-end gap-3 pt-2">
          <Button
            variant="outline"
            onClick={handleAcceptNecessary}
            className="w-full sm:w-auto text-sm"
          >
            Accept necessary only
          </Button>
          <Button onClick={handleAcceptAll} className="w-full sm:w-auto text-sm">
            Accept all
          </Button>
        </div>
      </div>
    </div>
  );
}

export function useCookieConsent() {
  return getStoredConsent();
}

export function hasCookieConsent(category: "analytics" | "marketing"): boolean {
  if (typeof window === "undefined") return false;
  const stored = getStoredConsent();
  return stored?.[category] ?? false;
}
