import Stripe from "stripe";

// Lazy-initialized Stripe client to avoid build-time errors when env vars are not set
let stripeInstance: Stripe | null = null;

export function getStripe(): Stripe {
  if (!stripeInstance) {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error("STRIPE_SECRET_KEY is not configured");
    }
    stripeInstance = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: "2026-11-18.endive",
      typescript: true,
    });
  }
  return stripeInstance;
}

// For backwards compatibility - throws if used without env var
export const stripe = new Proxy({} as Stripe, {
  get(_, prop) {
    return getStripe()[prop as keyof Stripe];
  },
});

export async function createCheckoutSession({
  userId,
  email,
  priceId,
  successUrl,
  cancelUrl,
}: {
  userId: string;
  email: string;
  priceId: string;
  successUrl: string;
  cancelUrl: string;
}) {
  // Create or retrieve Stripe customer
  const customer = await getOrCreateCustomer(userId, email);

  const session = await getStripe().checkout.sessions.create({
    customer,
    mode: "subscription",
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    metadata: { userId },
  });

  return { sessionId: session.id, url: session.url };
}

export async function createBillingPortalSession({
  userId,
  returnUrl,
}: {
  userId: string;
  returnUrl: string;
}) {
  const customer = await getCustomerByUserId(userId);
  if (!customer) throw new Error("No Stripe customer found");

  const session = await getStripe().billingPortal.sessions.create({
    customer,
    return_url: returnUrl,
  });

  return { url: session.url };
}

async function getOrCreateCustomer(userId: string, email: string): Promise<string> {
  // Try to find existing customer by metadata
  const existing = await getStripe().customers.search({
    query: `metadata['userId']:'${userId}'`,
    limit: 1,
  });

  if (existing.data.length > 0) {
    return existing.data[0].id;
  }

  // Create new customer
  const customer = await getStripe().customers.create({
    email,
    metadata: { userId },
  });

  return customer.id;
}

async function getCustomerByUserId(userId: string): Promise<string | null> {
  const existing = await getStripe().customers.search({
    query: `metadata['userId']:'${userId}'`,
    limit: 1,
  });

  return existing.data[0]?.id ?? null;
}

export const STRIPE_PRICE_IDS = {
  PRO_MONTHLY: process.env.STRIPE_PRO_MONTHLY_PRICE_ID!,
  PRO_ANNUAL: process.env.STRIPE_PRO_ANNUAL_PRICE_ID!,
  PREMIUM_MONTHLY: process.env.STRIPE_PREMIUM_MONTHLY_PRICE_ID!,
  PREMIUM_ANNUAL: process.env.STRIPE_PREMIUM_ANNUAL_PRICE_ID!,
} as const;

export type StripePriceKey = keyof typeof STRIPE_PRICE_IDS;

export function getPriceId(plan: "PRO" | "PREMIUM", interval: "monthly" | "annual"): string {
  const key = `${plan}_${interval.toUpperCase()}` as StripePriceKey;
  return STRIPE_PRICE_IDS[key];
}