// src/components/analysis/ConversationTimeline.tsx
// Conversation timeline component with expandable message previews and context metrics

"use client";

import * as React from "react";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent } from "@/components/ui/Card";
import {
  BarChart2,
  AlertCircle,
  TrendingDown,
  Minus,
  HelpCircle,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  RotateCcw,
  MessageSquare,
  Zap,
  Eye,
  ExternalLink,
} from "lucide-react";

export interface TimelineMessage {
  id: string;
  text: string;
  timestamp: Date | string;
  analysis: {
    verdict: "GOOD" | "OK" | "CAUTION" | "NOT_OK" | "BAD" | "UNCERTAIN";
    confidence: number;
    severity: {
      level: 1 | 2 | 3 | 4 | 5;
      label: string;
    };
    categories: Array<{
      category: string;
      score: number;
      label: string;
    }>;
    feedback: {
      explanation: string;
      suggestions: string[];
      rephrased?: string;
    };
    contextAnalysis?: {
      flow: "positive" | "neutral" | "negative" | "escalating";
      patterns: string[];
      recommendations: string[];
    };
  };
}

interface ConversationTimelineProps {
  messages: string[]; // Conversation history from user input
  currentMessage: string; // The message being analyzed
  currentAnalysis: TimelineMessage["analysis"]; // Analysis result for current message
  contextAnalysis?: {
    flow: "positive" | "neutral" | "negative" | "escalating";
    patterns: string[];
    recommendations: string[];
    metrics?: {
      avgSimilarity: number;
      similarityTrend: number[];
      sentimentTrend: number[];
      topicDriftScore: number;
      repetitionScore: number;
    };
  };
  isPro: boolean;
  className?: string;
  showTimestamp?: boolean;
  maxPreviewLength?: number;
}

interface TimelineItem {
  id: string;
  text: string;
  timestamp: Date;
  isCurrent: boolean;
  analysis?: TimelineMessage["analysis"];
}

const severityBarVariants = cva("h-1.5 rounded-full transition-all duration-300", {
  variants: {
    level: {
      1: "w-[10%] bg-green-500",
      2: "w-[30%] bg-green-400",
      3: "w-[50%] bg-yellow-500",
      4: "w-[70%] bg-orange-500",
      5: "w-[90%] bg-red-500",
    },
  },
  defaultVariants: {
    level: 1,
  },
});

const timelineDotVariants = cva(
  "w-3 h-3 rounded-full border-4 border-background shrink-0 flex-shrink-0",
  {
    variants: {
      verdict: {
        GOOD: "bg-green-500 border-green-500",
        OK: "bg-blue-500 border-blue-500",
        CAUTION: "bg-yellow-500 border-yellow-500",
        NOT_OK: "bg-orange-500 border-orange-500",
        BAD: "bg-red-500 border-red-500",
        UNCERTAIN: "bg-gray-500 border-gray-500",
      },
    },
    defaultVariants: {
      verdict: "OK",
    },
  }
);

export function ConversationTimeline({
  messages,
  currentMessage,
  currentAnalysis,
  contextAnalysis,
  isPro = false,
  className,
  showTimestamp = true,
  maxPreviewLength = 120,
}: ConversationTimelineProps) {
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [showMetrics, setShowMetrics] = React.useState(false);

  // Build full message list: history + current message
  const allMessages = React.useMemo((): TimelineItem[] => {
    const now = new Date().getTime();
    const historyMessages: TimelineItem[] = messages.map((text, idx) => ({
      id: `history-${idx}`,
      text,
      timestamp: new Date(now - (messages.length - idx) * 60000), // Approximate timestamps
      isCurrent: false,
    }));

    const currentMsg: TimelineItem = {
      id: "current",
      text: currentMessage,
      timestamp: new Date(),
      isCurrent: true,
      analysis: currentAnalysis,
    };

    return [...historyMessages, currentMsg];
  }, [messages, currentMessage, currentAnalysis]);

  // Only render for Pro users - Free tier users don't get conversation context analysis
  if (!isPro) {
    return null;
  }

  const formatTimestamp = (timestamp: Date | string) => {
    const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const getVerdictLabel = (verdict: TimelineMessage["analysis"]["verdict"]) => {
    const labels: Record<TimelineMessage["analysis"]["verdict"], string> = {
      GOOD: "Good",
      OK: "Appropriate",
      CAUTION: "Review Recommended",
      NOT_OK: "Likely Problematic",
      BAD: "Definitely Problematic",
      UNCERTAIN: "Uncertain",
    };
    return labels[verdict];
  };

  const getSeverityLabel = (level: number) => {
    const labels: Record<number, string> = {
      1: "Minimal",
      2: "Low",
      3: "Moderate",
      4: "High",
      5: "Severe",
    };
    return labels[level] || "Unknown";
  };

  const getFlowIcon = (flow: string) => {
    switch (flow) {
      case "positive": return <TrendingUp className="h-4 w-4 text-green-500" />;
      case "negative": return <TrendingDown className="h-4 w-4 text-orange-500" />;
      case "escalating": return <AlertCircle className="h-4 w-4 text-red-500" />;
      default: return <Minus className="h-4 w-4 text-gray-500" />;
    }
  };

  const getFlowLabel = (flow: string) => {
    const labels: Record<string, string> = {
      positive: "Positive",
      neutral: "Neutral",
      negative: "Negative",
      escalating: "Escalating",
    };
    return labels[flow] || "Unknown";
  };

  const truncateText = (text: string, maxLength: number) => {
    if (text.length <= maxLength) return text;
    return text.slice(0, maxLength).trim() + "...";
  };

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  if (allMessages.length === 0) {
    return (
      <div className={cn("text-center py-12 text-muted-foreground", className)}>
        <p className="text-sm">No messages in this conversation</p>
      </div>
    );
  }

  // Context metrics from analysis
  const metrics = contextAnalysis?.metrics;

  return (
    <div className={cn("space-y-6", className)}>
      {/* Context Metrics Overview */}
      {metrics && (
        <Card className="border-border/50 bg-muted/30">
          <CardContent className="pt-4">
            <div className="flex items-center justify-between mb-4">
              <h4 className="font-semibold flex items-center gap-2">
                <BarChart2 className="h-4 w-4" />
                Conversation Metrics
              </h4>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowMetrics(!showMetrics)}
                className="gap-1"
              >
                {showMetrics ? <Eye className="h-3 w-3" /> : <ExternalLink className="h-3 w-3" />}
                {showMetrics ? "Hide" : "Show"} Details
              </Button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <MetricCard
                label="Coherence"
                value={`${Math.round((metrics.avgSimilarity || 0) * 100)}%`}
                icon={<MessageSquare className="h-4 w-4" />}
                trend={metrics.avgSimilarity && metrics.avgSimilarity > 0.5 ? "up" : "down"}
                description="Semantic similarity between messages"
              />
              <MetricCard
                label="Sentiment"
                value={metrics.sentimentTrend && metrics.sentimentTrend.length > 0
                  ? `${Math.round((1 - metrics.sentimentTrend[metrics.sentimentTrend.length - 1]) * 100)}% positive`
                  : "—"}
                icon={<TrendingUp className="h-4 w-4" />}
                trend={metrics.sentimentTrend && metrics.sentimentTrend.length > 1
                  ? metrics.sentimentTrend[metrics.sentimentTrend.length - 1] < metrics.sentimentTrend[metrics.sentimentTrend.length - 2]
                    ? "up"
                    : "down"
                  : "neutral"}
                description="Current message sentiment"
              />
              <MetricCard
                label="Topic Drift"
                value={`${Math.round((metrics.topicDriftScore || 0) * 100)}%`}
                icon={<RotateCcw className="h-4 w-4" />}
                trend={metrics.topicDriftScore && metrics.topicDriftScore < 0.3 ? "up" : "down"}
                description="How much topic has shifted"
              />
              <MetricCard
                label="Repetition"
                value={`${Math.round((metrics.repetitionScore || 0) * 100)}%`}
                icon={<Zap className="h-4 w-4" />}
                trend={metrics.repetitionScore && metrics.repetitionScore < 0.2 ? "up" : "down"}
                description="Repeated words/phrases"
              />
              <MetricCard
                label="Flow"
                value={getFlowLabel(contextAnalysis?.flow || "neutral")}
                icon={getFlowIcon(contextAnalysis?.flow || "neutral")}
                trend={contextAnalysis?.flow === "positive" ? "up" : contextAnalysis?.flow === "escalating" ? "down" : "neutral"}
                description="Conversation direction"
              />
            </div>

            {showMetrics && (
              <div className="mt-6 space-y-4">
                {/* Similarity Trend Chart */}
                {metrics.similarityTrend && metrics.similarityTrend.length > 0 && (
                  <div>
                    <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                      <TrendingUp className="h-3 w-3" />
                      Similarity Trend
                    </h5>
                    <div className="flex items-end gap-1 h-24">
                      {metrics.similarityTrend.map((sim, i) => (
                        <div
                          key={i}
                          className="flex-1 bg-primary/20 rounded-t transition-all duration-300 hover:bg-primary/40"
                          style={{
                            height: `${Math.max(4, sim * 100)}%`,
                            minHeight: "4px",
                          }}
                          title={`Message ${i + 1}: ${Math.round(sim * 100)}%`}
                        />
                      ))}
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground mt-1">
                      <span>Start</span>
                      <span>End</span>
                    </div>
                  </div>
                )}

                {/* Sentiment Trend Chart */}
                {metrics.sentimentTrend && metrics.sentimentTrend.length > 0 && (
                  <div>
                    <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                      <ArrowUpRight className="h-3 w-3" />
                      Sentiment Trend (Negative → Positive)
                    </h5>
                    <div className="flex items-end gap-1 h-24">
                      {metrics.sentimentTrend.map((sent, i) => {
                        // Convert negative sentiment (0-1) to positive (1-0) for display
                        const positive = 1 - sent;
                        const color = positive > 0.6 ? "bg-green-400" : positive > 0.4 ? "bg-yellow-400" : "bg-red-400";
                        return (
                          <div
                            key={i}
                            className={`flex-1 ${color} rounded-t transition-all duration-300`}
                            style={{
                              height: `${Math.max(4, positive * 100)}%`,
                              minHeight: "4px",
                            }}
                            title={`Message ${i + 1}: ${Math.round(positive * 100)}% positive`}
                          />
                        );
                      })}
                    </div>
                    <div className="flex justify-between text-xs text-muted-foreground mt-1">
                      <span>Negative</span>
                      <span>Positive</span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Flow Badge */}
      {contextAnalysis && (
        <div className="flex items-center gap-2">
          {getFlowIcon(contextAnalysis.flow)}
          <Badge
            variant={
              contextAnalysis.flow === "positive"
                ? "success"
                : contextAnalysis.flow === "negative" || contextAnalysis.flow === "escalating"
                ? "destructive"
                : "secondary"
            }
            className="text-sm capitalize gap-1"
          >
            <span>Flow: {getFlowLabel(contextAnalysis.flow)}</span>
          </Badge>
          {contextAnalysis.patterns.length > 0 && (
            <Badge variant="outline" className="text-xs gap-1">
              <HelpCircle className="h-3 w-3" />
              {contextAnalysis.patterns.length} pattern{contextAnalysis.patterns.length > 1 ? "s" : ""} detected
            </Badge>
          )}
        </div>
      )}

      {/* Timeline */}
      <div className="space-y-6">
        {allMessages.map((message, index) => {
          const isLast = index === allMessages.length - 1;
          const isCurrentMsg = message.isCurrent;
          const isExpanded = expandedId === message.id;

          // Type narrowing: current message has analysis, history messages don't
          const currentAnalysis = isCurrentMsg && message.analysis ? message.analysis : null;
          const verdict = currentAnalysis?.verdict || "OK";
          const severityLevel = currentAnalysis?.severity.level || 1;

          return (
            <div key={message.id} className="relative">
              {/* Timeline line */}
              <div
                className="absolute left-3 top-0 bottom-0 w-0.5 bg-border"
                style={{ bottom: isLast ? 0 : "-1.5rem" }}
              />

              <div className="relative flex gap-4">
                {/* Timeline dot */}
                <div className="flex flex-col items-center">
                  <div
                    className={cn(
                      timelineDotVariants({ verdict }),
                      "relative z-10",
                      isCurrentMsg && "ring-4 ring-primary/30",
                      isCurrentMsg && "scale-125"
                    )}
                    role="img"
                    aria-label={`Message verdict: ${getVerdictLabel(verdict)}${isCurrentMsg ? " (current)" : ""}`}
                  />
                  {isCurrentMsg && (
                    <Badge variant="secondary" className="mt-1 text-xs px-2 py-0.5">
                      Current
                    </Badge>
                  )}
                </div>

                {/* Message content */}
                <div className="flex-1 min-w-0">
                  {/* Header with timestamp and verdict badge */}
                  <div className="flex items-start justify-between gap-4 mb-2">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      {showTimestamp && (
                        <span className="text-xs text-muted-foreground whitespace-nowrap shrink-0">
                          {formatTimestamp(message.timestamp)}
                        </span>
                      )}
                      {isCurrentMsg && (
                        <Badge
                          variant={
                            verdict === "GOOD" || verdict === "OK"
                              ? "success"
                              : verdict === "CAUTION"
                              ? "warning"
                              : verdict === "UNCERTAIN"
                              ? "secondary"
                              : "destructive"
                          }
                          className="gap-1"
                        >
                          <BarChart2 className="h-3 w-3" />
                          {getVerdictLabel(verdict)}
                        </Badge>
                      )}
                    </div>
                    <button
                      onClick={() => toggleExpand(message.id)}
                      className="flex items-center justify-center w-8 h-8 rounded-lg hover:bg-accent transition-colors text-muted-foreground hover:text-foreground shrink-0"
                      aria-label={isExpanded ? "Collapse message" : "Expand message"}
                      aria-expanded={isExpanded}
                    >
                      <svg
                        className={cn(
                          "w-4 h-4 transition-transform duration-200",
                          isExpanded && "rotate-180"
                        )}
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                  </div>

                  {/* Message preview */}
                  <div className="mb-3">
                    <p className={cn(
                      "text-sm line-clamp-2",
                      isCurrentMsg ? "text-foreground font-medium" : "text-muted-foreground"
                    )}>
                      {truncateText(message.text, maxPreviewLength)}
                    </p>
                  </div>

                  {/* Current message: Severity bar */}
                  {isCurrentMsg && currentAnalysis && (
                    <div className="mb-3">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-muted-foreground">Severity</span>
                        <span className="font-medium text-foreground">
                          {getSeverityLabel(severityLevel)} ({severityLevel}/5)
                        </span>
                      </div>
                      <div className="w-full bg-secondary rounded-full overflow-hidden">
                        <div className={severityBarVariants({ level: severityLevel })} />
                      </div>
                    </div>
                  )}

                  {/* Categories preview for current message */}
                  {isCurrentMsg && currentAnalysis && currentAnalysis.categories.length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {currentAnalysis.categories.slice(0, 4).map((cat) => (
                        <Badge
                          key={cat.category}
                          variant="outline"
                          className="text-xs gap-1 h-5 px-2"
                        >
                          {cat.label}
                          <span className="text-muted-foreground">{(cat.score * 100).toFixed(0)}%</span>
                        </Badge>
                      ))}
                      {currentAnalysis.categories.length > 4 && (
                        <Badge variant="outline" className="text-xs h-5 px-2 text-muted-foreground">
                          +{currentAnalysis.categories.length - 4} more
                        </Badge>
                      )}
                    </div>
                  )}

                  {/* Expanded content */}
                  {isExpanded && (
                    <Card className="mt-4 border-border/50">
                      <CardContent className="pt-4">
                        <div className="space-y-4">
                          {/* Full message text */}
                          <div>
                            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                              Full Message
                            </h4>
                            <p className="text-sm text-foreground whitespace-pre-wrap bg-muted/50 p-3 rounded-lg">
                              {message.text}
                            </p>
                          </div>

                          {/* Current message detailed analysis */}
                          {isCurrentMsg && currentAnalysis && (
                            <>
                              {/* Confidence & Severity */}
                              <div className="grid gap-4 sm:grid-cols-2">
                                {/* Confidence */}
                                <div>
                                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                                    Confidence
                                  </h4>
                                  <div className="flex items-center gap-2">
                                    <div className="flex-1 bg-secondary rounded-full h-2 overflow-hidden">
                                      <div
                                        className="bg-primary h-full rounded-full transition-all duration-300"
                                        style={{ width: `${Math.round(currentAnalysis.confidence * 100)}%` }}
                                      />
                                    </div>
                                    <span className="text-sm font-mono text-foreground">
                                      {Math.round(currentAnalysis.confidence * 100)}%
                                    </span>
                                  </div>
                                </div>

                                {/* Severity detail */}
                                <div>
                                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                                    Severity Level
                                  </h4>
                                  <div className="flex items-center gap-2">
                                    <div className="flex-1 bg-secondary rounded-full h-2 overflow-hidden">
                                      <div className={severityBarVariants({ level: severityLevel })} />
                                    </div>
                                    <Badge variant="outline" className="text-xs">
                                      {getSeverityLabel(severityLevel)}
                                    </Badge>
                                  </div>
                                </div>
                              </div>

                              {/* All categories */}
                              {currentAnalysis.categories.length > 0 && (
                                <div>
                                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                                    Detected Categories
                                  </h4>
                                  <div className="flex flex-wrap gap-2">
                                    {currentAnalysis.categories.map((cat) => (
                                      <Badge
                                        key={cat.category}
                                        variant="outline"
                                        className="text-xs gap-1.5 h-5 px-2.5"
                                      >
                                        {cat.label}
                                        <span className="text-muted-foreground font-mono">
                                          {(cat.score * 100).toFixed(0)}%
                                        </span>
                                      </Badge>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Feedback */}
                              <div>
                                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                                  Analysis
                                </h4>
                                <p className="text-sm text-foreground mb-3">{currentAnalysis.feedback.explanation}</p>

                                {currentAnalysis.feedback.suggestions.length > 0 && (
                                  <div>
                                    <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                                      Suggestions
                                    </h5>
                                    <ul className="space-y-1.5">
                                      {currentAnalysis.feedback.suggestions.map((suggestion, i) => (
                                        <li key={i} className="text-sm text-foreground flex items-start gap-2">
                                          <span className="text-muted-foreground shrink-0 mt-0.5">•</span>
                                          <span>{suggestion}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}

                                {currentAnalysis.feedback.rephrased && (
                                  <div className="mt-3 p-3 bg-green-50 dark:bg-green-900/20 rounded-lg border border-green-200 dark:border-green-800">
                                    <h5 className="text-xs font-semibold text-green-800 dark:text-green-200 uppercase tracking-wider mb-1">
                                      Suggested Rephrase
                                    </h5>
                                    <p className="text-sm text-green-700 dark:text-green-300 italic">
                                      &ldquo;{currentAnalysis.feedback.rephrased}&rdquo;
                                    </p>
                                  </div>
                                )}
                              </div>
                            </>
                          )}

                          {/* Context analysis for current message */}
                          {isCurrentMsg && contextAnalysis && (
                            <div className="border-t pt-4">
                              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                                <BarChart2 className="h-3 w-3" />
                                Conversation Context
                              </h4>
                              <div className="space-y-3">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-medium text-muted-foreground">Flow:</span>
                                  <Badge
                                    variant={
                                      contextAnalysis.flow === "positive"
                                        ? "success"
                                        : contextAnalysis.flow === "negative" || contextAnalysis.flow === "escalating"
                                        ? "destructive"
                                        : "secondary"
                                    }
                                    className="text-xs capitalize"
                                  >
                                    {getFlowIcon(contextAnalysis.flow)}
                                    {getFlowLabel(contextAnalysis.flow)}
                                  </Badge>
                                </div>

                                {contextAnalysis.patterns.length > 0 && (
                                  <div>
                                    <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                                      Patterns Detected
                                    </h5>
                                    <div className="flex flex-wrap gap-1.5">
                                      {contextAnalysis.patterns.map((pattern, i) => (
                                        <Badge key={i} variant="outline" className="text-xs h-5 px-2">
                                          {pattern}
                                        </Badge>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {contextAnalysis.recommendations.length > 0 && (
                                  <div>
                                    <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                                      Recommendations
                                    </h5>
                                    <ul className="space-y-1">
                                      {contextAnalysis.recommendations.map((rec, i) => (
                                        <li key={i} className="text-sm text-foreground flex items-start gap-2">
                                          <span className="text-primary shrink-0 mt-0.5">→</span>
                                          <span>{rec}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}

                                {/* Metrics if available */}
                                {metrics && (
                                  <div className="grid gap-2 sm:grid-cols-2 text-xs">
                                    <div className="p-2 bg-muted/50 rounded">
                                      <span className="text-muted-foreground">Coherence:</span>
                                      <span className="font-mono ml-2">{Math.round((metrics.avgSimilarity || 0) * 100)}%</span>
                                    </div>
                                    <div className="p-2 bg-muted/50 rounded">
                                      <span className="text-muted-foreground">Topic Drift:</span>
                                      <span className="font-mono ml-2">{Math.round((metrics.topicDriftScore || 0) * 100)}%</span>
                                    </div>
                                    <div className="p-2 bg-muted/50 rounded">
                                      <span className="text-muted-foreground">Repetition:</span>
                                      <span className="font-mono ml-2">{Math.round((metrics.repetitionScore || 0) * 100)}%</span>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Helper component for metric cards
function MetricCard({
  label,
  value,
  icon,
  trend,
  description,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  trend: "up" | "down" | "neutral";
  description: string;
}) {
  const trendIcons = {
    up: <ArrowUpRight className="h-3 w-3 text-green-500" />,
    down: <ArrowDownRight className="h-3 w-3 text-red-500" />,
    neutral: <Minus className="h-3 w-3 text-gray-500" />,
  };

  return (
    <div className="p-3 bg-background rounded-lg border border-border/50">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">{icon}</span>
          <div>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-lg font-bold text-foreground">{value}</p>
          </div>
        </div>
        <div className="flex items-center">
          {trendIcons[trend]}
        </div>
      </div>
      <p className="text-xs text-muted-foreground mt-2">{description}</p>
    </div>
  );
}