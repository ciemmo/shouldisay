// tests/integration/user.test.ts
// Integration tests for /api/user endpoint

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

import { GET, PATCH } from "@/app/api/user/route";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";

describe("/api/user integration", () => {
  const mockSession = {
    user: {
      id: "test-user-id",
      email: "test@example.com",
      name: "Test User",
    },
  };

  const mockUser = {
    id: "test-user-id",
    name: "Test User",
    email: "test@example.com",
    image: null,
    createdAt: new Date(),
    subscription: {
      status: "FREE",
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    },
    usage: {
      analysesThisMonth: 5,
      charsThisMonth: 1000,
      lastResetDate: new Date(),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(mockSession);
    vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser);
    vi.mocked(prisma.user.update).mockResolvedValue({
      id: "test-user-id",
      name: "Updated Name",
      email: "test@example.com",
      image: null,
    });
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  describe("GET /api/user", () => {
    function createRequest() {
      return new NextRequest("http://localhost:3000/api/user", {
        method: "GET",
      });
    }

    it("returns 401 when not authenticated", async () => {
      vi.mocked(auth).mockResolvedValueOnce(null);

      const request = createRequest();
      const response = await GET(request);
      const data = await response.json();

      expect(response.status).toBe(401);
      expect(data.error).toBe("Unauthorized");
    });

    it("returns 404 when user not found", async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);

      const request = createRequest();
      const response = await GET(request);
      const data = await response.json();

      expect(response.status).toBe(404);
      expect(data.error).toBe("User not found");
    });

    it("returns user profile with subscription and usage", async () => {
      const request = createRequest();
      const response = await GET(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toEqual({
        id: "test-user-id",
        name: "Test User",
        email: "test@example.com",
        image: null,
        createdAt: mockUser.createdAt.toISOString(),
        subscription: {
          status: "FREE",
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
        },
        usage: {
          analysesThisMonth: 5,
          charsThisMonth: 1000,
          lastResetDate: mockUser.usage.lastResetDate.toISOString(),
        },
      });
    });

    it("calls prisma with correct select fields", async () => {
      const request = createRequest();
      await GET(request);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: "test-user-id" },
        select: expect.objectContaining({
          id: true,
          name: true,
          email: true,
          image: true,
          createdAt: true,
          subscription: expect.objectContaining({
            select: expect.objectContaining({
              status: true,
              currentPeriodEnd: true,
              cancelAtPeriodEnd: true,
            }),
          }),
          usage: expect.objectContaining({
            select: expect.objectContaining({
              analysesThisMonth: true,
              charsThisMonth: true,
              lastResetDate: true,
            }),
          }),
        }),
      });
    });
  });

  describe("PATCH /api/user", () => {
    function createRequest(body: Record<string, unknown>) {
      return new NextRequest("http://localhost:3000/api/user", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    }

    it("returns 401 when not authenticated", async () => {
      vi.mocked(auth).mockResolvedValueOnce(null);

      const request = createRequest({ name: "New Name" });
      const response = await PATCH(request);
      const data = await response.json();

      expect(response.status).toBe(401);
      expect(data.error).toBe("Unauthorized");
    });

    it("returns 400 for invalid name (too long)", async () => {
      const request = createRequest({ name: "a".repeat(101) });
      const response = await PATCH(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe("Invalid input");
    });

    it("returns 400 for invalid name (not a string)", async () => {
      const request = createRequest({ name: 123 });
      const response = await PATCH(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe("Invalid input");
    });

    it("accepts null name", async () => {
      const request = createRequest({ name: null });
      const response = await PATCH(request);

      expect(response.status).toBe(200);
    });

    it("accepts valid name", async () => {
      const request = createRequest({ name: "New Name" });
      const response = await PATCH(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.name).toBe("Updated Name");
    });

    it("updates user in database", async () => {
      const request = createRequest({ name: "Updated Name" });
      await PATCH(request);

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: "test-user-id" },
        data: { name: "Updated Name" },
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
          theme: true,
          language: true,
          emailNotifications: true,
          analysisDefaults: true,
        },
      });
    });

    it("returns 500 when database update fails", async () => {
      vi.mocked(prisma.user.update).mockRejectedValueOnce(new Error("DB error"));

      const request = createRequest({ name: "New Name" });
      const response = await PATCH(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe("Failed to update profile");
    });
  });
});