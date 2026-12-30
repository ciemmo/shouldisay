// src/components/ui/PasswordStrengthMeter.tsx
// Password strength meter using zxcvbn

"use client";

import { useState, useRef, useEffect } from "react";
import zxcvbn from "zxcvbn";

interface PasswordStrengthMeterProps {
  value: string;
}

interface StrengthResult {
  score: number; // 0-4
  feedback: {
    warning: string | null;
    suggestions: string[];
  };
}

const STRENGTH_LABELS: Record<string, string> = {
  0: "Too weak",
  1: "Weak",
  2: "Fair",
  3: "Good",
  4: "Strong",
};

const STRENGTH_COLORS: Record<string, string> = {
  0: "bg-red-500",
  1: "bg-orange-500",
  2: "bg-yellow-500",
  3: "bg-blue-500",
  4: "bg-green-500",
};

export function PasswordStrengthMeter({ value }: PasswordStrengthMeterProps) {
  const [strength, setStrength] = useState<StrengthResult | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const calculateStrength = (password: string) => {
    if (!password || password.length === 0) {
      setStrength(null);
      return;
    }
    const result = zxcvbn(password);
    setStrength({
      score: result.score,
      feedback: result.feedback,
    });
  };

  // Debounced strength calculation.
  // setState calls are inside the setTimeout callback, not synchronously in the effect body.
  useEffect(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (value && value.length > 0) {
        calculateStrength(value);
      } else {
        setStrength(null);
      }
    }, 150);
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, [value]);

  if (!strength) return null;

  const label = STRENGTH_LABELS[strength.score];
  const color = STRENGTH_COLORS[strength.score];
  const widthPercent = `${(strength.score / 4) * 100}%`;

  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">Password Strength</span>
        <span className={`text-xs font-semibold ${color}`}>{label}</span>
      </div>
      <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full ${color} transition-all duration-300`}
          style={{ width: widthPercent }}
        />
      </div>
      {strength.feedback.warning && (
        <p className="text-xs text-destructive">{strength.feedback.warning}</p>
      )}
      {strength.feedback.suggestions.length > 0 && (
        <ul className="text-xs text-muted-foreground list-disc list-inside space-y-1">
          {strength.feedback.suggestions.slice(0, 3).map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
