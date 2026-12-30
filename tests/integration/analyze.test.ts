// tests/integration/analyze.test.ts
// Integration tests for /api/analyze endpoint

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// Mock getAllPresetAudiences before importing route
vi.mock("@/lib/ml/audience", () => ({
  getAllPresetAudiences: vi.fn().mockReturnValue([
    { id: "friend", name: "Friend", type: "preset", description: "", traits: {} },
    { id: "coworker", name: "Coworker", type: "preset", description: "", traits: {} },
    { id: "boss", name: "Boss", type: "preset", description: "", traits: {} },
  ]),
  getPresetAudience: vi.fn(),
  PRESET_AUDIENCES: [],
  DEFAULT_AUDIENCE: { id: "friend", name: "Friend", type: "preset", description: "", traits: {} },
  calculateAudienceModifiers: vi.fn(),
}));

// Mock dependencies
vi.mock("@/lib/ml/pipeline");

import { POST } from "@/app/api/analyze/route";
import { prisma } from "@/lib/db";
import { analyzeText } from "@/lib/ml/pipeline";
import { auth } from "@/lib/auth";
import { getAllPresetAudiences } from "@/lib/ml/audience";

describe("/api/analyze integration", () => {
  const mockSession = {
    user: {
      id: "test-user-id",
      email: "test@example.com",
      name: "Test User",
      subscriptionStatus: "FREE",
    },
  };

  const mockUser = {
    id: "test-user-id",
    email: "test@example.com",
    subscription: {
      status: "FREE",
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    },
  };

  const mockAnalysisResult = {
    id: "analysis-123",
    verdict: "CAUTION" as const,
    confidence: 0.85,
    severity: { level: 3, label: "Moderate" },
    categories: [
      { category: "rude", score: 0.7, label: "Rude" },
      { category: "dismissive", score: 0.5, label: "Dismissive" },
    ],
    feedback: {
      explanation: "This message may come across as rude.",
      suggestions: ["Try rephrasing to be more polite"],
    },
    contextAnalysis: undefined,
    metadata: {
      modelVersion: "1.0.0",
      processingTime: 150,
      charCount: 100,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(mockSession);
    vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser);
    vi.mocked(analyzeText).mockResolvedValue(mockAnalysisResult);
    vi.mocked(prisma.analysis.create).mockResolvedValue({ id: "analysis-123", ...mockAnalysisResult });
    vi.mocked(prisma.usageStats.upsert).mockResolvedValue({});
    vi.mocked(getAllPresetAudiences).mockReturnValue([
      { id: "friend", name: "Friend", type: "preset", description: "", traits: {} },
      { id: "coworker", name: "Coworker", type: "preset", description: "", traits: {} },
      { id: "boss", name: "Boss", type: "preset", description: "", traits: {} },
    ]);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  function createRequest(body: Record<string, unknown>) {
    return new NextRequest("http://localhost:3000/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  describe("Authentication", () => {
    it("returns 401 when not authenticated", async () => {
      vi.mocked(auth).mockResolvedValueOnce(null);

      const request = createRequest({ text: "Hello world" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(401);
      expect(data.error).toBe("Unauthorized");
    });

    it("returns 404 when user not found", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);

      const request = createRequest({ text: "Hello world" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(404);
      expect(data.error).toBe("User not found");
    });
  });

  describe("Input validation", () => {
    it("returns 400 for empty text", async () => {
      const request = createRequest({ text: "" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe("Invalid input");
    });

    it("returns 400 for text exceeding Free tier limit", async () => {
      const longText = "a".repeat(501);
      const request = createRequest({ text: longText });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toContain("Character limit exceeded");
      expect(data.limit).toBe(500);
      expect(data.current).toBe(501);
    });

    it("allows up to 500 chars for Free tier", async () => {
      const text = "a".repeat(500);
      const request = createRequest({ text });
      const response = await POST(request);

      expect(response.status).toBe(200);
    });

    it("returns 400 for invalid audience preset", async () => {
      const request = createRequest({ text: "Hello", audience: "invalid_preset" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toContain("Invalid audience preset");
    });

    it("accepts valid audience preset", async () => {
      const request = createRequest({ text: "Hello", audience: "friend" });
      const response = await POST(request);

      expect(response.status).toBe(200);
    });
  });

  describe("Tier limits", () => {
    it("enforces Free tier limits (500 chars, no context analysis)", async () => {
      const request = createRequest({
        text: "Hello world",
        conversationHistory: ["Previous message"],
      });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      // contextAnalysis should be undefined for Free tier
      expect(data.contextAnalysis).toBeUndefined();
    });

    it("allows Pro tier 10000 chars", async () => {
      // Mock session with Pro subscriptionStatus
      vi.mocked(auth).mockResolvedValueOnce({
        ...mockSession,
        user: { ...mockSession.user, subscriptionStatus: "ACTIVE" },
      });
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
        ...mockUser,
        subscription: { status: "ACTIVE", currentPeriodEnd: new Date().toISOString(), cancelAtPeriodEnd: false },
      });

      const longText = "a".repeat(5000);
      const request = createRequest({ text: longText });
      const response = await POST(request);

      expect(response.status).toBe(200);
    });

    it("rejects custom audience for Free tier", async () => {
      const customAudience = {
        name: "Custom",
        type: "custom" as const,
        description: "Test",
        traits: {
          formality: "neutral" as const,
          directness: "balanced" as const,
          humorTolerance: "moderate" as const,
          vulnerabilityTolerance: "moderate" as const,
          sensitivity: {},
          appreciationFor: {},
          powerDynamic: "equal" as const,
          emotionalCloseness: "acquaintance" as const,
        },
      };

      const request = createRequest({ text: "Hello", audience: customAudience });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(403);
      expect(data.error).toContain("Custom audiences are a Pro feature");
    });

    it("allows custom audience for Pro tier", async () => {
      // Mock session with Pro subscriptionStatus
      vi.mocked(auth).mockResolvedValueOnce({
        ...mockSession,
        user: { ...mockSession.user, subscriptionStatus: "ACTIVE" },
      });
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
        ...mockUser,
        subscription: { status: "ACTIVE", currentPeriodEnd: new Date().toISOString(), cancelAtPeriodEnd: false },
      });

      const customAudience = {
        name: "Custom",
        type: "custom" as const,
        description: "Test",
        traits: {
          formality: "neutral" as const,
          directness: "balanced" as const,
          humorTolerance: "moderate" as const,
          vulnerabilityTolerance: "moderate" as const,
          sensitivity: {},
          appreciationFor: {},
          powerDynamic: "equal" as const,
          emotionalCloseness: "acquaintance" as const,
        },
      };

      const request = createRequest({ text: "Hello", audience: customAudience });
      const response = await POST(request);

      expect(response.status).toBe(200);
    });
  });

  describe("Successful analysis", () => {
    it("returns analysis result with all fields", async () => {
      const request = createRequest({ text: "Hello world" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toHaveProperty("id");
      expect(data).toHaveProperty("verdict", "CAUTION");
      expect(data).toHaveProperty("confidence", 0.85);
      expect(data).toHaveProperty("severity");
      expect(data.severity).toEqual({ level: 3, label: "Moderate" });
      expect(data).toHaveProperty("categories");
      expect(data.categories).toHaveLength(2);
      expect(data).toHaveProperty("feedback");
      expect(data.feedback).toHaveProperty("explanation");
      expect(data.feedback).toHaveProperty("suggestions");
      expect(data).toHaveProperty("metadata");
    });

    it("saves analysis to database", async () => {
      const request = createRequest({ text: "Hello world" });
      await POST(request);

      expect(prisma.analysis.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "test-user-id",
            inputText: "Hello world",
            verdict: "CAUTION",
          }),
        })
      );
    });

    it("updates usage stats", async () => {
      const request = createRequest({ text: "Hello world" });
      await POST(request);

      expect(prisma.usageStats.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: "test-user-id" },
          update: expect.objectContaining({
            analysesThisMonth: { increment: 1 },
            charsThisMonth: { increment: 11 },
          }),
        })
      );
    });

    it("includes conversation history in analysis when Pro tier", async () => {
      // Mock session with Pro subscriptionStatus
      vi.mocked(auth).mockResolvedValueOnce({
        ...mockSession,
        user: { ...mockSession.user, subscriptionStatus: "ACTIVE" },
      });
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
        ...mockUser,
        subscription: { status: "ACTIVE", currentPeriodEnd: new Date().toISOString(), cancelAtPeriodEnd: false },
      });

      const request = createRequest({
        text: "Hello world",
        conversationHistory: ["Previous message 1", "Previous message 2"],
      });
      await POST(request);

      expect(analyzeText).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationHistory: ["Previous message 1", "Previous message 2"],
        })
      );
    });

    it("excludes conversation history for Free tier", async () => {
      const request = createRequest({
        text: "Hello world",
        conversationHistory: ["Previous message 1"],
      });
      await POST(request);

      expect(analyzeText).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationHistory: undefined,
        })
      );
    });
  });

  describe("Option handling", () => {
    it("excludes suggestions when includeSuggestions is false", async () => {
      const request = createRequest({
        text: "Hello world",
        options: { includeSuggestions: false },
      });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.feedback.suggestions).toEqual([]);
    });

    it("includes suggestions by default", async () => {
      const request = createRequest({ text: "Hello world" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.feedback.suggestions).toHaveLength(1);
    });
  });

  describe("Error handling", () => {
    it("returns 500 when analyzeText throws", async () => {
      vi.mocked(analyzeText).mockRejectedValueOnce(new Error("Model error"));

      const request = createRequest({ text: "Hello world" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe("Analysis failed. Please try again.");
    });

    it("returns 500 when database save fails", async () => {
      vi.mocked(prisma.analysis.create).mockRejectedValueOnce(new Error("DB error"));

      const request = createRequest({ text: "Hello world" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe("Analysis failed. Please try again.");
    });
  });
});