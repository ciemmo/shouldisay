// src/app/admin/ab-tests/page.tsx
// Admin A/B testing experiment management page

"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import {
  Plus,
  Play,
  Pause,
  Trash2,
  BarChart3,
  Layout,
  AlertTriangle,
  ChevronRight,
  Clock,
} from "lucide-react";
import { cn } from "@/lib/utils";

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700 border-slate-200",
  running: "bg-green-100 text-green-700 border-green-200",
  paused: "bg-yellow-100 text-yellow-700 border-yellow-200",
  completed: "bg-blue-100 text-blue-700 border-blue-200",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  running: "Running",
  paused: "Paused",
  completed: "Completed",
};

interface ExperimentVariant {
  id: string;
  name: string;
  weight: number;
  config: Record<string, unknown>;
}

interface Experiment {
  id: string;
  name: string;
  description: string;
  status: string;
  variants: ExperimentVariant[];
  targetMetric: string;
  minimumSampleSize: number;
  confidenceLevel: number;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: {
    assignments: number;
    results: number;
  };
}

interface AdminABTestsPageProps {
  searchParams: { token?: string };
}

export default function AdminABTestsPage() {
  const { data: session } = useSession();
  const router = useRouter();

  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newExperiment, setNewExperiment] = useState<{
    name: string;
    description: string;
    variants: Array<{ id: string; name: string; weight: number; config: Record<string, unknown> }>;
    targetMetric: string;
    minimumSampleSize: number;
    confidenceLevel: number;
  }>({
    name: "",
    description: "",
    variants: [
      { id: "control", name: "Control", weight: 0.5, config: {} },
      { id: "treatment", name: "Treatment", weight: 0.5, config: {} },
    ],
    targetMetric: "verdict_accuracy",
    minimumSampleSize: 1000,
    confidenceLevel: 0.95,
  });

  const isAdminUser = session?.user?.email
    ? process.env.ADMIN_EMAILS?.split(",").map(e => e.trim().toLowerCase()).includes(session.user.email.toLowerCase())
    : false;

  async function fetchExperiments() {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/ab-tests", {
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) {
        throw new Error("Failed to fetch experiments");
      }

      const data = await response.json();
      setExperiments(data.experiments || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch experiments");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!session?.user?.email || !isAdminUser) {
      router.push("/dashboard/analyze");
      return;
    }
    let cancelled = false;
    fetch("/api/ab-tests", {
      headers: { "Content-Type": "application/json" },
    })
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) throw new Error("Failed to fetch experiments");
        const data = await response.json();
        if (!cancelled) setExperiments(data.experiments || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to fetch experiments");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [session, isAdminUser, router]);

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewExperiment(prev => ({ ...prev, name: e.target.value }));
  };

  const handleDescriptionChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewExperiment(prev => ({ ...prev, description: e.target.value }));
  };

  const handleTargetMetricChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setNewExperiment(prev => ({ ...prev, targetMetric: e.target.value }));
  };

  const handleMinSampleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewExperiment(prev => ({ ...prev, minimumSampleSize: parseInt(e.target.value) || 1000 }));
  };

  const handleConfidenceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNewExperiment(prev => ({ ...prev, confidenceLevel: parseFloat(e.target.value) || 0.95 }));
  };

  const handleVariantIdChange = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    setNewExperiment(prev => ({
      ...prev,
      variants: prev.variants.map((v, i) => i === index ? { ...v, id: e.target.value } : v),
    }));
  };

  const handleVariantNameChange = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    setNewExperiment(prev => ({
      ...prev,
      variants: prev.variants.map((v, i) => i === index ? { ...v, name: e.target.value } : v),
    }));
  };

  const handleVariantWeightChange = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    setNewExperiment(prev => ({
      ...prev,
      variants: prev.variants.map((v, i) => i === index ? { ...v, weight: parseFloat(e.target.value) || 0 } : v),
    }));
  };

  const addVariant = () => {
    setNewExperiment(prev => ({
      ...prev,
      variants: [
        ...prev.variants,
        { id: `variant_${Date.now()}`, name: `Variant ${prev.variants.length + 1}`, weight: 0, config: {} },
      ],
    }));
  };

  const removeVariant = (index: number) => {
    setNewExperiment(prev => ({
      ...prev,
      variants: prev.variants.filter((_, i) => i !== index),
    }));
  };

  const validateNewExperiment = () => {
    const totalWeight = newExperiment.variants.reduce((sum, v) => sum + v.weight, 0);
    if (Math.abs(totalWeight - 1.0) > 0.01) {
      return `Variant weights must sum to 1.0 (current: ${totalWeight.toFixed(2)})`;
    }
    if (newExperiment.variants.length < 2) {
      return "At least 2 variants required";
    }
    const ids = newExperiment.variants.map(v => v.id);
    if (new Set(ids).size !== ids.length) {
      return "Variant IDs must be unique";
    }
    if (!newExperiment.name.trim()) {
      return "Experiment name is required";
    }
    return null;
  };

  const handleCreateExperiment = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateNewExperiment();
    if (validationError) {
      setError(validationError);
      return;
    }

    setCreating(true);
    setError(null);

    try {
      const response = await fetch("/api/ab-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newExperiment.name,
          description: newExperiment.description,
          variants: newExperiment.variants,
          targetMetric: newExperiment.targetMetric,
          minimumSampleSize: newExperiment.minimumSampleSize,
          confidenceLevel: newExperiment.confidenceLevel,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to create experiment");
      }

      setCreating(false);
      setNewExperiment({
        name: "",
        description: "",
        variants: [
          { id: "control", name: "Control", weight: 0.5, config: {} },
          { id: "treatment", name: "Treatment", weight: 0.5, config: {} },
        ],
        targetMetric: "verdict_accuracy",
        minimumSampleSize: 1000,
        confidenceLevel: 0.95,
      });
      fetchExperiments();
    } catch (err) {
      setCreating(false);
      setError(err instanceof Error ? err.message : "Failed to create experiment");
    }
  };

  const handleUpdateStatus = async (experimentId: string, newStatus: string) => {
    try {
      const response = await fetch(`/api/ab-tests/${experimentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      if (!response.ok) {
        throw new Error("Failed to update experiment status");
      }

      fetchExperiments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update experiment status");
    }
  };

  const handleDeleteExperiment = async (experimentId: string) => {
    if (!window.confirm("Are you sure you want to delete this experiment?")) return;

    try {
      const response = await fetch(`/api/ab-tests/${experimentId}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        throw new Error("Failed to delete experiment");
      }

      fetchExperiments();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete experiment");
    }
  };

  const formatDate = (dateString: string | null) => {
    if (!dateString) return "—";
    return new Date(dateString).toLocaleString();
  };

  const totalWeight = newExperiment.variants.reduce((sum, v) => sum + v.weight, 0);
  const weightValid = Math.abs(totalWeight - 1.0) <= 0.01;

  if (!session || !isAdminUser) {
    return null;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">A/B Testing</h1>
          <p className="text-muted-foreground mt-1">
            Manage experiments for ML pipeline optimization.
          </p>
        </div>
        <Button onClick={() => fetchExperiments()}>
          <Clock className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>

      {error && (
        <div
          className="p-4 rounded-md bg-red-50 text-red-700 border border-red-200 flex items-center gap-2"
        >
          <AlertTriangle className="h-5 w-5" />
          {error}
        </div>
      )}

      {/* Create Experiment Form */}
      <Card>
        <CardHeader className="flex items-center gap-2">
          <Plus className="h-5 w-5 text-brand" />
          <CardTitle>Create New Experiment</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleCreateExperiment} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="exp-name">Experiment Name</Label>
                <Input
                  id="exp-name"
                  value={newExperiment.name}
                  onChange={handleNameChange}
                  placeholder="e.g. Cross-encoder weight tuning"
                  disabled={creating}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="exp-metric">Target Metric</Label>
                <select
                  id="exp-metric"
                  value={newExperiment.targetMetric}
                  onChange={handleTargetMetricChange}
                  disabled={creating}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:py-0 file:transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <option value="verdict_accuracy">Verdict Accuracy</option>
                  <option value="user_satisfaction">User Satisfaction</option>
                  <option value="engagement">Engagement</option>
                  <option value="severity_calibration">Severity Calibration</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="exp-description">Description</Label>
              <Input
                id="exp-description"
                value={newExperiment.description}
                onChange={handleDescriptionChange}
                placeholder="Describe what this experiment tests"
                disabled={creating}
              />
            </div>

            <div className="space-y-2">
              <Label>Variants</Label>
              <div className="space-y-2">
                {newExperiment.variants.map((variant, index) => (
                  <div key={variant.id} className="flex flex-col sm:flex-row gap-2 items-end sm:items-start p-3 border rounded-lg bg-muted/50">
                    <div className="flex-1 min-w-0">
                      <Label htmlFor={`variant-id-${index}`} className="text-xs">Variant ID</Label>
                      <Input
                        id={`variant-id-${index}`}
                        value={variant.id}
                        onChange={e => handleVariantIdChange(index, e)}
                        disabled={creating}
                        className="text-sm"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <Label htmlFor={`variant-name-${index}`} className="text-xs">Name</Label>
                      <Input
                        id={`variant-name-${index}`}
                        value={variant.name}
                        onChange={e => handleVariantNameChange(index, e)}
                        disabled={creating}
                        className="text-sm"
                      />
                    </div>
                    <div className="w-24">
                      <Label htmlFor={`variant-weight-${index}`} className="text-xs">Weight</Label>
                      <Input
                        id={`variant-weight-${index}`}
                        type="number"
                        step="0.1"
                        min="0"
                        max="1"
                        value={variant.weight}
                        onChange={e => handleVariantWeightChange(index, e)}
                        disabled={creating}
                        className="text-sm"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => removeVariant(index)}
                      disabled={creating || newExperiment.variants.length <= 2}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addVariant}
                  disabled={creating}
                >
                  <Plus className="h-3 w-3 mr-1" />
                  Add Variant
                </Button>
              </div>
              {!weightValid && newExperiment.variants.length > 0 && (
                <p className="text-xs text-red-600">
                  Variant weights must sum to 1.0 (current: {totalWeight.toFixed(2)})
                </p>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="exp-min-sample">Minimum Sample Size</Label>
                <Input
                  id="exp-min-sample"
                  type="number"
                  value={newExperiment.minimumSampleSize}
                  onChange={handleMinSampleChange}
                  disabled={creating}
                  className="text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="exp-confidence">Confidence Level</Label>
                <Input
                  id="exp-confidence"
                  type="number"
                  step="0.01"
                  min="0.8"
                  max="0.999"
                  value={newExperiment.confidenceLevel}
                  onChange={handleConfidenceChange}
                  disabled={creating}
                  className="text-sm"
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={creating || !weightValid || newExperiment.variants.length < 2 || !newExperiment.name.trim()}
            >
              {creating ? "Creating..." : "Create Experiment"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Experiments List */}
      <Card>
        <CardHeader className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-brand" />
          <CardTitle>Experiments</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <p className="text-muted-foreground">Loading experiments...</p>
            </div>
          ) : experiments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Layout className="h-10 w-10 text-muted-foreground mb-3" />
              <p className="text-muted-foreground">No experiments found. Create your first experiment above.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-border">
                    <th className="pb-3 text-muted-foreground font-medium">Name</th>
                    <th className="pb-3 text-muted-foreground font-medium">Status</th>
                    <th className="pb-3 text-muted-foreground font-medium">Target Metric</th>
                    <th className="pb-3 text-muted-foreground font-medium text-right">Variants</th>
                    <th className="pb-3 text-muted-foreground font-medium text-right">Assignments</th>
                    <th className="pb-3 text-muted-foreground font-medium text-right">Results</th>
                    <th className="pb-3 text-muted-foreground font-medium text-right">Created</th>
                    <th className="pb-3 text-muted-foreground font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {experiments.map((exp) => (
                    <tr key={exp.id} className="border-b border-border hover:bg-muted/50">
                      <td className="py-3">
                        <div className="font-medium">{exp.name}</div>
                        <p className="text-xs text-muted-foreground truncate max-w-xs">{exp.description}</p>
                      </td>
                      <td className="py-3">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border",
                            STATUS_COLORS[exp.status] || "bg-slate-100 text-slate-700 border-slate-200"
                          )}
                        >
                          {STATUS_LABELS[exp.status] || exp.status}
                        </span>
                      </td>
                      <td className="py-3 text-muted-foreground">
                        {exp.targetMetric.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase())}
                      </td>
                      <td className="py-3 text-right">
                        <span className="font-medium">{exp.variants.length}</span>
                      </td>
                      <td className="py-3 text-right">
                        <span className="font-medium">{exp._count?.assignments || 0}</span>
                      </td>
                      <td className="py-3 text-right">
                        <span className="font-medium">{exp._count?.results || 0}</span>
                      </td>
                      <td className="py-3 text-muted-foreground">
                        {formatDate(exp.createdAt)}
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleUpdateStatus(exp.id, exp.status === "draft" ? "running" : exp.status === "running" ? "paused" : "draft")}
                            disabled={exp.status === "completed"}
                          >
                            {exp.status === "draft" ? (
                              <>
                                <Play className="h-3 w-3 mr-1" /> Start
                              </>
                            ) : exp.status === "running" ? (
                              <>
                                <Pause className="h-3 w-3 mr-1" /> Pause
                              </>
                            ) : (
                              <>
                                <Play className="h-3 w-3 mr-1" /> Resume
                              </>
                            )}
                          </Button>
                          {exp.status !== "running" && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleDeleteExperiment(exp.id)}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            asChild
                          >
                            <ChevronRight className="h-3 w-3" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
