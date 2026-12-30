// src/app/api/subscription/webhook/route.ts
// Stripe webhook handler for subscription events

import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { getStripe } from "@/lib/stripe";
import { prisma } from "@/lib/db";

type StripeSession = {
  metadata?: { userId?: string };
  subscription?: string;
  customer?: string;
};

type StripeSubscription = {
  id: string;
  customer: string;
  status: string;
  items: { data: Array<{ price: { id: string } }> };
  current_period_end: number;
  cancel_at_period_end: boolean;
};

type StripeInvoice = {
  customer: string;
};

export async function POST(request: Request) {
  try {
    const body = await request.text();
    const headersList = await headers();
    const signature = headersList.get("stripe-signature");

    if (!signature) {
      return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });
    }

    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error("STRIPE_WEBHOOK_SECRET not configured");
      return NextResponse.json({ error: "Webhook secret not configured" }, { status: 500 });
    }

    let event;
    try {
      event = getStripe().webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err) {
      console.error("Webhook signature verification failed:", err);
      return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
    }

    // Handle the event
    switch (event.type) {
      case "checkout.session.completed":
        await handleCheckoutCompleted(event.data.object as unknown as StripeSession);
        break;

      case "customer.subscription.created":
      case "customer.subscription.updated":
        await handleSubscriptionUpdated(event.data.object as unknown as StripeSubscription);
        break;

      case "customer.subscription.deleted":
        await handleSubscriptionDeleted(event.data.object as unknown as StripeSubscription);
        break;

      case "invoice.payment_failed":
        await handlePaymentFailed(event.data.object as unknown as StripeInvoice);
        break;

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Webhook error:", error);
    return NextResponse.json({ error: "Webhook handler failed" }, { status: 500 });
  }
}

async function handleCheckoutCompleted(session: StripeSession) {
  const userId = session.metadata?.userId;
  const subscriptionId = session.subscription;
  const customerId = session.customer;

  if (!userId || !subscriptionId) {
    console.error("Missing userId or subscriptionId in checkout session");
    return;
  }

  // Fetch the subscription to get current period end and price
  const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
  const priceId = subscription.items.data[0]?.price.id;
  const currentPeriodEnd = new Date((subscription as unknown as StripeSubscription).current_period_end * 1000);
  const status = mapStripeStatus(subscription.status);

  await prisma.subscription.upsert({
    where: { userId },
    create: {
      userId,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      stripePriceId: priceId,
      status,
      currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
    },
    update: {
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscriptionId,
      stripePriceId: priceId,
      status,
      currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
    },
  });

  // Initialize usage stats if not exists
  await prisma.usageStats.upsert({
    where: { userId },
    create: { userId, analysesThisMonth: 0, charsThisMonth: 0, lastResetDate: new Date() },
    update: {},
  });
}

async function handleSubscriptionUpdated(subscription: StripeSubscription) {
  const customerId = subscription.customer as string;
  const subscriptionId = subscription.id;
  const priceId = subscription.items.data[0]?.price.id;
  const currentPeriodEnd = new Date(subscription.current_period_end * 1000);
  const status = mapStripeStatus(subscription.status);

  // Find user by customer ID
  const userSubscription = await prisma.subscription.findUnique({
    where: { stripeCustomerId: customerId },
  });

  if (!userSubscription) {
    console.error("No user found for customer:", customerId);
    return;
  }

  await prisma.subscription.update({
    where: { userId: userSubscription.userId },
    data: {
      stripeSubscriptionId: subscriptionId,
      stripePriceId: priceId,
      status,
      currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
    },
  });
}

async function handleSubscriptionDeleted(subscription: StripeSubscription) {
  const customerId = subscription.customer as string;

  const userSubscription = await prisma.subscription.findUnique({
    where: { stripeCustomerId: customerId },
  });

  if (!userSubscription) return;

  await prisma.subscription.update({
    where: { userId: userSubscription.userId },
    data: {
      status: "CANCELED",
      currentPeriodEnd: new Date(subscription.current_period_end * 1000),
      cancelAtPeriodEnd: false,
      stripeSubscriptionId: null,
      stripePriceId: null,
    },
  });
}

async function handlePaymentFailed(invoice: StripeInvoice) {
  const customerId = invoice.customer as string;

  const userSubscription = await prisma.subscription.findUnique({
    where: { stripeCustomerId: customerId },
  });

  if (!userSubscription) return;

  await prisma.subscription.update({
    where: { userId: userSubscription.userId },
    data: { status: "PAST_DUE" },
  });
}

function mapStripeStatus(stripeStatus: string): "FREE" | "ACTIVE" | "PAST_DUE" | "CANCELED" | "TRIALING" {
  switch (stripeStatus) {
    case "active": return "ACTIVE";
    case "trialing": return "TRIALING";
    case "past_due": return "PAST_DUE";
    case "canceled": return "CANCELED";
    case "incomplete":
    case "incomplete_expired":
    case "unpaid":
      return "PAST_DUE";
    default: return "FREE";
  }
}