// src/components/analysis/FeedbackButtons.tsx
// Feedback buttons for analysis results (thumbs up/down, dismiss, copy)

"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ThumbsUp, ThumbsDown, Copy, X, Flag, HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface FeedbackButtonsProps {
  analysisId: string;
  verdict: "OK" | "CAUTION" | "NOT_OK" | "UNCERTAIN";
  categories: Array<{ category: string; score: number; label: string }>;
  suggestions: string[];
  onFeedback?: (type: string, metadata?: Record<string, unknown>) => void;
}

export function FeedbackButtons({
  analysisId,
  verdict,
  categories,
  suggestions,
  onFeedback,
}: FeedbackButtonsProps) {
  const [thumbsUp, setThumbsUp] = useState(false);
  const [thumbsDown, setThumbsDown] = useState(false);
  const [dismissedCategories, setDismissedCategories] = useState<Set<string>>(new Set());
  const [copiedSuggestion, setCopiedSuggestion] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const sendFeedback = async (type: string, metadata?: Record<string, unknown>) => {
    if (isSubmitting) return;
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysisId, type, metadata }),
      });

      if (response.ok) {
        onFeedback?.(type, metadata);
      }
    } catch (error) {
      console.error("Failed to send feedback:", error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleThumbUp = () => {
    const newState = !thumbsUp;
    setThumbsUp(newState);
    if (newState) setThumbsDown(false);
    sendFeedback("THUMB_UP", { verdict });
  };

  const handleThumbDown = () => {
    const newState = !thumbsDown;
    setThumbsDown(newState);
    if (newState) setThumbsUp(false);
    sendFeedback("THUMB_DOWN", { verdict });
  };

  const handleDismissCategory = (category: string) => {
    setDismissedCategories(prev => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
    sendFeedback("DISMISS", { dismissedCategory: category });
  };

  const handleCopySuggestion = async (suggestion: string, index: number) => {
    try {
      await navigator.clipboard.writeText(suggestion);
      setCopiedSuggestion(index);
      sendFeedback("COPY_SUGGESTION", { copiedSuggestion: suggestion, suggestionIndex: index });
      setTimeout(() => setCopiedSuggestion(null), 2000);
    } catch (error) {
      console.error("Failed to copy:", error);
    }
  };

  const handleReAnalyze = () => {
    sendFeedback("RE_ANALYZE");
  };

  return (
    <div className="space-y-4">
      {/* Overall Feedback */}
      <div className="flex items-center gap-4 p-4 bg-muted/50 rounded-lg">
        <span className="text-sm font-medium text-muted-foreground">Was this analysis helpful?</span>
        <div className="flex items-center gap-2">
          <Button
            variant={thumbsUp ? "default" : "outline"}
            size="icon"
            onClick={handleThumbUp}
            disabled={isSubmitting}
            aria-label={thumbsUp ? "Remove positive feedback" : "This analysis was helpful"}
            className={cn(
              "transition-all",
              thumbsUp && "bg-green-500 text-white border-green-500"
            )}
          >
            <ThumbsUp className="h-4 w-4" />
          </Button>
          <Button
            variant={thumbsDown ? "destructive" : "outline"}
            size="icon"
            onClick={handleThumbDown}
            disabled={isSubmitting}
            aria-label={thumbsDown ? "Remove negative feedback" : "This analysis was not helpful"}
            className={cn(
              "transition-all",
              thumbsDown && "bg-red-500 text-white border-red-500"
            )}
          >
            <ThumbsDown className="h-4 w-4" />
          </Button>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleReAnalyze}
          disabled={isSubmitting}
          className="ml-auto"
        >
          <RotateCcw className="h-4 w-4 mr-1" />
          Re-analyze
        </Button>
      </div>

      {/* Category Dismissal */}
      {categories.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-muted-foreground">
            Dismiss categories you disagree with:
          </p>
          <div className="flex flex-wrap gap-2">
            {categories.map((cat, idx) => (
              <Button
                key={idx}
                variant={dismissedCategories.has(cat.category) ? "default" : "outline"}
                size="sm"
                onClick={() => handleDismissCategory(cat.category)}
                disabled={isSubmitting}
                className={cn(
                  "transition-all",
                  dismissedCategories.has(cat.category) && "bg-muted text-muted-foreground line-through"
                )}
                aria-label={dismissedCategories.has(cat.category)
                  ? `Undo dismiss ${cat.label}`
                  : `Dismiss ${cat.label}`}
              >
                <X className="h-3 w-3 mr-1" />
                {cat.label}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Suggestion Copy Buttons */}
      {suggestions.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-muted-foreground">
            Copy suggestions to try:
          </p>
          <div className="space-y-2">
            {suggestions.map((suggestion, idx) => (
              <div
                key={idx}
                className="flex items-center gap-2 p-3 bg-muted/50 rounded-lg"
              >
                <span className="flex-1 text-sm text-muted-foreground">
                  {suggestion}
                </span>
                <Button
                  variant={copiedSuggestion === idx ? "default" : "outline"}
                  size="icon"
                  onClick={() => handleCopySuggestion(suggestion, idx)}
                  disabled={isSubmitting || copiedSuggestion === idx}
                  aria-label={copiedSuggestion === idx ? "Copied!" : "Copy suggestion"}
                  className={cn(
                    "transition-all",
                    copiedSuggestion === idx && "bg-green-500 text-white border-green-500"
                  )}
                >
                  {copiedSuggestion === idx ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Flag for Review */}
      <div className="flex items-center gap-2 pt-2 border-t">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => sendFeedback("SHARE", { verdict, flagged: true })}
          disabled={isSubmitting}
        >
          <Flag className="h-4 w-4 mr-1" />
          Flag for Review
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => sendFeedback("SAVE")}
          disabled={isSubmitting}
        >
          <Bookmark className="h-4 w-4 mr-1" />
          Save Analysis
        </Button>
      </div>
    </div>
  );
}

// Need to import Check and Bookmark
import { Check, Bookmark, RotateCcw } from "lucide-react";