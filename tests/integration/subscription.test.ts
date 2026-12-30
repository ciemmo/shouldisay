// tests/integration/subscription.test.ts
// Integration tests for subscription API routes

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

import { POST as checkoutPOST } from "@/app/api/subscription/checkout/route";
import { POST as portalPOST } from "@/app/api/subscription/portal/route";
import { POST as webhookPOST } from "@/app/api/subscription/webhook/route";
import { getStripe, createCheckoutSession, createBillingPortalSession, getPriceId } from "@/lib/stripe";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { headers } from "next/headers";

describe("/api/subscription/checkout integration", () => {
  const mockSession = {
    user: {
      id: "test-user-id",
      email: "test@example.com",
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(mockSession);
    vi.mocked(getStripe).mockReturnValue({
      checkout: {
        sessions: {
          create: vi.fn().mockResolvedValue({ id: "cs_test", url: "https://checkout.stripe.com/test" }),
        },
      },
      customers: {
        search: vi.fn().mockResolvedValue({ data: [] }),
        create: vi.fn().mockResolvedValue({ id: "cus_test" }),
      },
    });
    vi.mocked(createCheckoutSession).mockResolvedValue({ sessionId: "cs_test", url: "https://checkout.stripe.com/test" });
    vi.mocked(getPriceId).mockReturnValue("price_test_123");
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  function createRequest(body: Record<string, unknown>) {
    return new NextRequest("http://localhost:3000/api/subscription/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  describe("Authentication", () => {
    it("returns 401 when not authenticated", async () => {
      vi.mocked(auth).mockResolvedValueOnce(null);

      const request = createRequest({ plan: "PRO", interval: "monthly" });
      const response = await checkoutPOST(request);
      const data = await response.json();

      expect(response.status).toBe(401);
      expect(data.error).toBe("Unauthorized");
    });
  });

  describe("Input validation", () => {
    it("returns 400 for missing plan", async () => {
      const request = createRequest({ interval: "monthly" });
      const response = await checkoutPOST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe("Invalid plan or interval");
    });

    it("returns 400 for invalid plan", async () => {
      const request = createRequest({ plan: "INVALID", interval: "monthly" });
      const response = await checkoutPOST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe("Invalid plan or interval");
    });

    it("returns 400 for invalid interval", async () => {
      const request = createRequest({ plan: "PRO", interval: "weekly" });
      const response = await checkoutPOST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toBe("Invalid plan or interval");
    });

    it("accepts valid PRO monthly", async () => {
      const request = createRequest({ plan: "PRO", interval: "monthly" });
      const response = await checkoutPOST(request);

      expect(response.status).toBe(200);
    });

    it("accepts valid PRO annual", async () => {
      const request = createRequest({ plan: "PRO", interval: "annual" });
      const response = await checkoutPOST(request);

      expect(response.status).toBe(200);
    });

    it("accepts valid PREMIUM monthly", async () => {
      const request = createRequest({ plan: "PREMIUM", interval: "monthly" });
      const response = await checkoutPOST(request);

      expect(response.status).toBe(200);
    });

    it("accepts valid PREMIUM annual", async () => {
      const request = createRequest({ plan: "PREMIUM", interval: "annual" });
      const response = await checkoutPOST(request);

      expect(response.status).toBe(200);
    });
  });

  describe("Price configuration", () => {
    it("returns 500 when price not configured", async () => {
      vi.mocked(getPriceId).mockReturnValueOnce(null);

      const request = createRequest({ plan: "PRO", interval: "monthly" });
      const response = await checkoutPOST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe("Price not configured");
    });
  });

  describe("Successful checkout", () => {
    it("returns checkout URL", async () => {
      const request = createRequest({ plan: "PRO", interval: "monthly" });
      const response = await checkoutPOST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.url).toBe("https://checkout.stripe.com/test");
    });

    it("calls createCheckoutSession with correct params", async () => {
      const request = createRequest({ plan: "PRO", interval: "annual" });
      await checkoutPOST(request);

      expect(createCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: "test-user-id",
          email: "test@example.com",
          priceId: expect.any(String),
          successUrl: expect.stringContaining("/dashboard/billing"),
          cancelUrl: expect.stringContaining("/dashboard/billing"),
        })
      );
    });
  });

  describe("Error handling", () => {
    it("returns 500 when Stripe throws", async () => {
      vi.mocked(createCheckoutSession).mockRejectedValueOnce(new Error("Stripe error"));

      const request = createRequest({ plan: "PRO", interval: "monthly" });
      const response = await checkoutPOST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.error).toBe("Failed to create checkout session");
    });
  });
});

describe("/api/subscription/portal integration", () => {
  const mockSession = {
    user: {
      id: "test-user-id",
      email: "test@example.com",
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(mockSession);
    vi.mocked(createBillingPortalSession).mockResolvedValue({ url: "https://billing.stripe.com/test" });
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  function createRequest() {
    return new NextRequest("http://localhost:3000/api/subscription/portal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
  }

  it("returns 401 when not authenticated", async () => {
    vi.mocked(auth).mockResolvedValueOnce(null);

    const request = createRequest();
    const response = await portalPOST(request);
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.error).toBe("Unauthorized");
  });

  it("returns billing portal URL", async () => {
    const request = createRequest();
    const response = await portalPOST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.url).toBe("https://billing.stripe.com/test");
  });

  it("returns 500 when portal creation fails", async () => {
    vi.mocked(createBillingPortalSession).mockRejectedValueOnce(new Error("No customer"));

    const request = createRequest();
    const response = await portalPOST(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe("Failed to create portal session");
  });
});

describe("/api/subscription/webhook integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  function createRequest(body: Record<string, unknown>, signature: string = "valid_signature") {
    vi.mocked(headers).mockResolvedValueOnce(new Map([["stripe-signature", signature]]));
    return new NextRequest("http://localhost:3000/api/subscription/webhook", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": signature,
      },
      body: JSON.stringify(body),
    });
  }

  it("returns 400 when signature missing", async () => {
    vi.mocked(headers).mockResolvedValueOnce(new Map());

    const request = new NextRequest("http://localhost:3000/api/subscription/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const response = await webhookPOST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Missing stripe-signature header");
  });

  it("returns 500 when webhook secret not configured", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;

    const request = createRequest({}, "sig");
    const response = await webhookPOST(request);
    const data = await response.json();

    expect(response.status).toBe(500);
    expect(data.error).toBe("Webhook secret not configured");
  });

  it("returns 400 for invalid signature", async () => {
    const { getStripe } = await import("@/lib/stripe");
    vi.mocked(getStripe).mockReturnValue({
      webhooks: {
        constructEvent: vi.fn().mockImplementation(() => { throw new Error("Invalid signature"); }),
      },
    });

    const request = createRequest({}, "invalid_sig");
    const response = await webhookPOST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toBe("Invalid signature");
  });

  it("handles checkout.session.completed", async () => {
    const mockSubscription = {
      id: "sub_test",
      status: "active",
      current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30,
      cancel_at_period_end: false,
      items: { data: [{ price: { id: "price_pro_monthly" } }] },
      customer: "cus_test",
    };

    const { getStripe } = await import("@/lib/stripe");
    vi.mocked(getStripe).mockReturnValue({
      webhooks: {
        constructEvent: vi.fn().mockReturnValue({
          type: "checkout.session.completed",
          data: {
            object: {
              metadata: { userId: "test-user-id" },
              subscription: "sub_test",
              customer: "cus_test",
            },
          },
        }),
      },
      subscriptions: {
        retrieve: vi.fn().mockResolvedValue(mockSubscription),
      },
    });

    vi.mocked(prisma.subscription.upsert).mockResolvedValue({});
    vi.mocked(prisma.usageStats.upsert).mockResolvedValue({});

    const request = createRequest({}, "valid_sig");
    const response = await webhookPOST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.received).toBe(true);
    expect(prisma.subscription.upsert).toHaveBeenCalled();
    expect(prisma.usageStats.upsert).toHaveBeenCalled();
  });

  it("handles customer.subscription.updated", async () => {
    const { getStripe } = await import("@/lib/stripe");
    vi.mocked(getStripe).mockReturnValue({
      webhooks: {
        constructEvent: vi.fn().mockReturnValue({
          type: "customer.subscription.updated",
          data: {
            object: {
              id: "sub_test",
              status: "active",
              current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30,
              cancel_at_period_end: false,
              items: { data: [{ price: { id: "price_pro_monthly" } }] },
              customer: "cus_test",
            },
          },
        }),
      },
    });

    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ userId: "test-user-id" });
    vi.mocked(prisma.subscription.update).mockResolvedValue({});

    const request = createRequest({}, "valid_sig");
    const response = await webhookPOST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(prisma.subscription.update).toHaveBeenCalled();
  });

  it("handles customer.subscription.deleted", async () => {
    const { getStripe } = await import("@/lib/stripe");
    vi.mocked(getStripe).mockReturnValue({
      webhooks: {
        constructEvent: vi.fn().mockReturnValue({
          type: "customer.subscription.deleted",
          data: {
            object: {
              customer: "cus_test",
              current_period_end: Math.floor(Date.now() / 1000),
            },
          },
        }),
      },
    });

    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ userId: "test-user-id" });
    vi.mocked(prisma.subscription.update).mockResolvedValue({});

    const request = createRequest({}, "valid_sig");
    const response = await webhookPOST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(prisma.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "CANCELED" }),
      })
    );
  });

  it("handles invoice.payment_failed", async () => {
    const { getStripe } = await import("@/lib/stripe");
    vi.mocked(getStripe).mockReturnValue({
      webhooks: {
        constructEvent: vi.fn().mockReturnValue({
          type: "invoice.payment_failed",
          data: { object: { customer: "cus_test" } },
        }),
      },
    });

    vi.mocked(prisma.subscription.findUnique).mockResolvedValue({ userId: "test-user-id" });
    vi.mocked(prisma.subscription.update).mockResolvedValue({});

    const request = createRequest({}, "valid_sig");
    const response = await webhookPOST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(prisma.subscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PAST_DUE" }),
      })
    );
  });

  it("ignores unhandled event types", async () => {
    const { getStripe } = await import("@/lib/stripe");
    vi.mocked(getStripe).mockReturnValue({
      webhooks: {
        constructEvent: vi.fn().mockReturnValue({
          type: "unknown.event.type",
          data: { object: {} },
        }),
      },
    });

    const request = createRequest({}, "valid_sig");
    const response = await webhookPOST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.received).toBe(true);
  });
});