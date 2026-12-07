// src/app/api/subscription/checkout/route.ts
// Create Stripe Checkout Session for subscription upgrade

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { createCheckoutSession, getPriceId } from "@/lib/stripe";

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id || !session?.user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { plan, interval } = await request.json() as {
      plan: "PRO" | "PREMIUM";
      interval: "monthly" | "annual";
    };

    if (!plan || !interval || !["PRO", "PREMIUM"].includes(plan) || !["monthly", "annual"].includes(interval)) {
      return NextResponse.json({ error: "Invalid plan or interval" }, { status: 400 });
    }

    const priceId = getPriceId(plan, interval);
    if (!priceId) {
      return NextResponse.json({ error: "Price not configured" }, { status: 500 });
    }

    const baseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
    const successUrl = `${baseUrl}/dashboard/billing?success=true&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${baseUrl}/dashboard/billing?canceled=true`;

    const { url } = await createCheckoutSession({
      userId: session.user.id,
      email: session.user.email,
      priceId,
      successUrl,
      cancelUrl,
    });

    if (!url) {
      return NextResponse.json({ error: "Failed to create checkout session" }, { status: 500 });
    }

    return NextResponse.json({ url });
  } catch (error) {
    console.error("Checkout error:", error);
    return NextResponse.json({ error: "Failed to create checkout session" }, { status: 500 });
  }
}