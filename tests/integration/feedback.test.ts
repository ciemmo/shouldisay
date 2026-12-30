// tests/integration/feedback.test.ts
// Integration tests for /api/feedback endpoint

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// Mock recordFeedback before importing the route
vi.mock("@/lib/ml/feedback", () => ({
  recordFeedback: vi.fn().mockResolvedValue(undefined),
  FEEDBACK_TYPES: {
    EDIT: "EDIT",
    DISMISS: "DISMISS",
    COPY_SUGGESTION: "COPY_SUGGESTION",
    RE_ANALYZE: "RE_ANALYZE",
    THUMB_UP: "THUMB_UP",
    THUMB_DOWN: "THUMB_DOWN",
    SHARE: "SHARE",
    SAVE: "SAVE",
    IGNORE: "IGNORE",
  },
}));

import { POST } from "@/app/api/feedback/route";
import { recordFeedback, FEEDBACK_TYPES } from "@/lib/ml/feedback";
import { auth } from "@/lib/auth";

describe("/api/feedback integration", () => {
  const mockSession = {
    user: {
      id: "test-user-id",
      email: "test@example.com",
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(mockSession);
    vi.mocked(recordFeedback).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  function createRequest(body: Record<string, unknown>) {
    return new NextRequest("http://localhost:3000/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  describe("Authentication", () => {
    it("returns 401 when not authenticated", async () => {
      vi.mocked(auth).mockResolvedValueOnce(null);

      const request = createRequest({ analysisId: "123", type: "EDIT" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(401);
      expect(data.error).toBe("Unauthorized");
    });

    it("returns 401 when user has no ID", async () => {
      vi.mocked(auth).mockResolvedValueOnce({ user: { email: "test@test.com" } });

      const request = createRequest({ analysisId: "123", type: "EDIT" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(401);
      expect(data.error).toBe("Unauthorized");
    });
  });

  describe("Input validation", () => {
    it("returns 400 when analysisId is missing", async () => {
      const request = createRequest({ type: "EDIT" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe("Missing required fields: analysisId, type");
    });

    it("returns 400 when type is missing", async () => {
      const request = createRequest({ analysisId: "123" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe("Missing required fields: analysisId, type");
    });

    it("returns 400 for invalid feedback type", async () => {
      const request = createRequest({ analysisId: "123", type: "INVALID_TYPE" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toContain("Invalid feedback type");
    });

    it("accepts all valid feedback types", async () => {
      const validTypes = Object.values(FEEDBACK_TYPES);

      for (const type of validTypes) {
        const request = createRequest({ analysisId: "123", type });
        const response = await POST(request);

        expect(response.status).toBe(200);
      }
    });
  });

  describe("Successful feedback recording", () => {
    it("calls recordFeedback with correct parameters", async () => {
      const request = createRequest({
        analysisId: "analysis-123",
        type: "EDIT",
        metadata: { originalText: "old", editedText: "new" },
      });
      await POST(request);

      expect(recordFeedback).toHaveBeenCalledWith(
        expect.objectContaining({
          analysisId: "analysis-123",
          userId: "test-user-id",
          type: "EDIT",
          metadata: { originalText: "old", editedText: "new" },
        })
      );
    });

    it("returns success response", async () => {
      const request = createRequest({ analysisId: "123", type: "THUMB_UP" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toEqual({ success: true });
    });

    it("handles optional metadata", async () => {
      const request = createRequest({ analysisId: "123", type: "THUMB_DOWN" });
      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(recordFeedback).toHaveBeenCalledWith(
        expect.objectContaining({ metadata: undefined })
      );
    });
  });

  describe("Error handling", () => {
    it("returns 500 when recordFeedback throws", async () => {
      vi.mocked(recordFeedback).mockRejectedValueOnce(new Error("DB error"));

      const request = createRequest({ analysisId: "123", type: "EDIT" });
      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe("Failed to record feedback");
    });
  });
});