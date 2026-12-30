// src/components/analysis/ExplainabilityPanel.tsx
// Explainability visualization panel - shows feature attributions, counterfactuals, and evidence

"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ChevronDown, ChevronUp, Brain, Zap, Search, ArrowRight, Info, AlertTriangle, CheckCircle, XCircle, MinusCircle, HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ExplainabilityResult {
  topFeatures: Array<{ feature: string; contribution: number; description: string }>;
  counterfactuals: Array<{ change: string; newVerdict: "OK" | "CAUTION" | "NOT_OK" }>;
  categoryEvidence: Record<string, {
    sources: string[];
    scores: number[];
    matchedPatterns?: string[];
  }>;
}

interface ExplainabilityPanelProps {
  explanation: ExplainabilityResult | undefined;
  verdict: "OK" | "CAUTION" | "NOT_OK" | "UNCERTAIN";
  severity: { level: number; label: string };
  confidence: number;
  confidenceInterval?: { lower: number; upper: number };
}

const sourceLabels: Record<string, { label: string; color: string }> = {
  sentiment: { label: "Sentiment", color: "bg-blue-100 text-blue-800" },
  emotion: { label: "Emotion", color: "bg-purple-100 text-purple-800" },
  tone: { label: "Tone Model", color: "bg-green-100 text-green-800" },
  sarcasm: { label: "Sarcasm", color: "bg-orange-100 text-orange-800" },
  crossEncoder: { label: "Cross-Encoder", color: "bg-pink-100 text-pink-800" },
  heuristics: { label: "Heuristics", color: "bg-gray-100 text-gray-800" },
};

const VerdictIcons = {
  OK: CheckCircle,
  CAUTION: AlertTriangle,
  NOT_OK: XCircle,
  UNCERTAIN: MinusCircle,
};

const verdictConfig = {
  OK: { color: "bg-green-100 text-green-800", label: "Appropriate" },
  CAUTION: { color: "bg-yellow-100 text-yellow-800", label: "Review Recommended" },
  NOT_OK: { color: "bg-red-100 text-red-800", label: "Inappropriate" },
  UNCERTAIN: { color: "bg-gray-100 text-gray-800", label: "Uncertain" },
};

const severityColors = {
  1: "bg-green-500",
  2: "bg-yellow-500",
  3: "bg-orange-500",
  4: "bg-red-500",
  5: "bg-red-700",
};

const severityLabels = {
  1: "Minimal",
  2: "Low",
  3: "Moderate",
  4: "High",
  5: "Severe",
};

export function ExplainabilityPanel({ explanation, verdict, severity, confidence, confidenceInterval }: ExplainabilityPanelProps) {
  const [showFeatures, setShowFeatures] = useState(true);
  const [showCounterfactuals, setShowCounterfactuals] = useState(true);
  const [showEvidence, setShowEvidence] = useState(false);
  const [showConfidence, setShowConfidence] = useState(false);

  if (!explanation) {
    return (
      <Card className="border-muted/50">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-muted-foreground" />
            <CardTitle className="text-base font-medium">Explainability</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="text-center py-4">
          <Brain className="h-12 w-12 text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-muted-foreground text-sm">
            Detailed explanation available for &quot;Detailed&quot; analysis mode.
            <br />
            <span className="text-xs">Upgrade to Pro for explainability insights.</span>
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-muted/50">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-brand" />
            <CardTitle className="text-base font-medium">Why This Score?</CardTitle>
          </div>
          <Badge variant="outline" className={cn("text-xs", verdictConfig[verdict].color)}>
            {(() => { const Icon = VerdictIcons[verdict]; return <Icon className="h-3 w-3 mr-1" />; })()}
            {verdictConfig[verdict].label}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Summary Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
          <div className="p-3 bg-muted/50 rounded-lg">
            <div className="text-2xl font-bold text-foreground">{severity.level}</div>
            <div className="text-xs text-muted-foreground">Severity</div>
            <div className="mt-1 h-1.5 bg-muted rounded-full overflow-hidden mx-auto max-w-[60px]">
              <div className={cn("h-full transition-all", severityColors[severity.level as keyof typeof severityColors])}
                style={{ width: `${(severity.level / 5) * 100}%` }} />
            </div>
          </div>
          <div className="p-3 bg-muted/50 rounded-lg">
            <div className="text-2xl font-bold text-brand">{Math.round(confidence * 100)}%</div>
            <div className="text-xs text-muted-foreground">Confidence</div>
            <div className="mt-1 h-1.5 bg-muted rounded-full overflow-hidden mx-auto max-w-[60px]">
              <div className="h-full bg-brand transition-all" style={{ width: `${confidence * 100}%` }} />
            </div>
          </div>
          {confidenceInterval && (
            <div className="p-3 bg-muted/50 rounded-lg">
              <div className="text-xl font-bold text-foreground">{Math.round(confidenceInterval.lower * 100)}%–{Math.round(confidenceInterval.upper * 100)}%</div>
              <div className="text-xs text-muted-foreground">95% CI</div>
            </div>
          )}
          <div className="p-3 bg-muted/50 rounded-lg">
            <div className="text-xl font-bold text-foreground">{explanation.topFeatures.length}</div>
            <div className="text-xs text-muted-foreground">Key Factors</div>
          </div>
        </div>

        {/* Top Contributing Features */}
        <div className="space-y-3">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-left p-2"
            onClick={() => setShowFeatures(!showFeatures)}
            aria-expanded={showFeatures}
          >
            <div className="flex items-center gap-2">
              <Zap className={cn("h-4 w-4", showFeatures ? "text-brand" : "text-muted-foreground")} />
              <span className="font-medium">Top Contributing Factors</span>
              <span className="text-xs text-muted-foreground">({explanation.topFeatures.length})</span>
              {showFeatures ? <ChevronUp className="h-4 w-4 ml-auto" /> : <ChevronDown className="h-4 w-4 ml-auto text-muted-foreground" />}
            </div>
          </Button>

          {showFeatures && (
            <div className="space-y-2 pl-4 border-l-2 border-muted/50 animate-slide-down">
              {explanation.topFeatures.map((feature, idx) => {
                const isPositive = feature.contribution < 0; // Negative contribution = reduces severity
                const absContribution = Math.abs(feature.contribution);
                return (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className={cn(
                        "text-xs font-mono px-2 py-0.5 rounded",
                        isPositive ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
                      )}>
                        {isPositive ? "−" : "+"}{Math.round(absContribution * 100)}%
                      </span>
                      <span className="text-sm font-medium">{feature.description}</span>
                    </div>
                    <div className="ml-6 h-1.5 bg-muted rounded-full overflow-hidden">
                      <div
                        className={cn("h-full transition-all", isPositive ? "bg-green-500" : "bg-red-500")}
                        style={{ width: `${Math.min(100, absContribution * 200)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Counterfactuals - What would change the verdict */}
        {explanation.counterfactuals.length > 0 && (
          <div className="space-y-3">
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-left p-2"
              onClick={() => setShowCounterfactuals(!showCounterfactuals)}
              aria-expanded={showCounterfactuals}
            >
              <div className="flex items-center gap-2">
                <ArrowRight className={cn("h-4 w-4", showCounterfactuals ? "text-brand" : "text-muted-foreground")} />
                <span className="font-medium">What Would Change the Result?</span>
                <span className="text-xs text-muted-foreground">({explanation.counterfactuals.length})</span>
                {showCounterfactuals ? <ChevronUp className="h-4 w-4 ml-auto" /> : <ChevronDown className="h-4 w-4 ml-auto text-muted-foreground" />}
              </div>
            </Button>

            {showCounterfactuals && (
              <div className="space-y-2 pl-4 border-l-2 border-muted/50 animate-slide-down">
                {explanation.counterfactuals.map((cf, idx) => {
                  const vConfig = verdictConfig[cf.newVerdict];
                  const VIcon = VerdictIcons[cf.newVerdict];
                  return (
                    <div key={idx} className="flex items-center gap-3 p-3 bg-muted/30 rounded-lg">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium">{cf.change}</p>
                      </div>
                      <Badge variant="outline" className={cn("text-xs shrink-0", vConfig.color)}>
                        <VIcon className="h-2.5 w-2.5 mr-1" />
                        {vConfig.label}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Per-Category Evidence */}
        <div className="space-y-3">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-left p-2"
            onClick={() => setShowEvidence(!showEvidence)}
            aria-expanded={showEvidence}
          >
            <div className="flex items-center gap-2">
              <Search className={cn("h-4 w-4", showEvidence ? "text-brand" : "text-muted-foreground")} />
              <span className="font-medium">Evidence by Category</span>
              <span className="text-xs text-muted-foreground">({Object.keys(explanation.categoryEvidence).length})</span>
              {showEvidence ? <ChevronUp className="h-4 w-4 ml-auto" /> : <ChevronDown className="h-4 w-4 ml-auto text-muted-foreground" />}
            </div>
          </Button>

          {showEvidence && (
            <div className="space-y-3 pl-4 border-l-2 border-muted/50 animate-slide-down">
              {Object.entries(explanation.categoryEvidence).map(([category, evidence], idx) => {
                const avgScore = evidence.scores.length > 0
                  ? evidence.scores.reduce((a, b) => a + b, 0) / evidence.scores.length
                  : 0;
                const uniqueSources = [...new Set(evidence.sources)];
                return (
                  <div key={idx} className="space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium capitalize">{category.replace(/_/g, " ")}</span>
                      <span className="text-xs font-mono text-muted-foreground">{Math.round(avgScore * 100)}%</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 ml-2">
                      {uniqueSources.map((source, sIdx) => {
                        const sConfig = sourceLabels[source] || { label: source, color: "bg-gray-100 text-gray-800" };
                        return (
                          <Badge key={sIdx} variant="secondary" className={cn("text-xs gap-1", sConfig.color)}>
                            {sConfig.label}
                          </Badge>
                        );
                      })}
                    </div>
                    {evidence.matchedPatterns && evidence.matchedPatterns.length > 0 && (
                      <div className="ml-2 text-xs text-muted-foreground">
                        Matched: {evidence.matchedPatterns.slice(0, 3).join(", ")}
                        {evidence.matchedPatterns.length > 3 && ` +${evidence.matchedPatterns.length - 3} more`}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Confidence Interval Details */}
        {confidenceInterval && (
          <div className="space-y-3">
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-left p-2"
              onClick={() => setShowConfidence(!showConfidence)}
              aria-expanded={showConfidence}
            >
              <div className="flex items-center gap-2">
                <HelpCircle className={cn("h-4 w-4", showConfidence ? "text-brand" : "text-muted-foreground")} />
                <span className="font-medium">Confidence Interval Details</span>
                {showConfidence ? <ChevronUp className="h-4 w-4 ml-auto" /> : <ChevronDown className="h-4 w-4 ml-auto text-muted-foreground" />}
              </div>
            </Button>

            {showConfidence && (
              <div className="space-y-3 pl-4 border-l-2 border-muted/50 animate-slide-down bg-muted/30 rounded-r-lg p-4">
                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Lower Bound</p>
                    <p className="text-2xl font-bold text-foreground">{Math.round(confidenceInterval.lower * 100)}%</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Point Estimate</p>
                    <p className="text-2xl font-bold text-brand">{Math.round(confidence * 100)}%</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Upper Bound</p>
                    <p className="text-2xl font-bold text-foreground">{Math.round(confidenceInterval.upper * 100)}%</p>
                  </div>
                </div>
                <div className="h-3 bg-muted rounded-full overflow-hidden">
                  <div className="h-full bg-brand relative" style={{
                    left: `${confidenceInterval.lower * 100}%`,
                    width: `${(confidenceInterval.upper - confidenceInterval.lower) * 100}%`
                  }}>
                    <div className="absolute top-0 bottom-0 w-px bg-white/50" style={{ left: `${(confidence - confidenceInterval.lower) / (confidenceInterval.upper - confidenceInterval.lower) * 100}%` }} />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground text-center">
                  95% confidence interval. Narrower intervals indicate more reliable predictions.
                  {confidenceInterval.upper - confidenceInterval.lower > 0.3 && " ⚠️ Wide interval — prediction is uncertain."}
                </p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}