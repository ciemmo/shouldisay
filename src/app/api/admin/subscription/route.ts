// src/app/api/admin/subscription/route.ts
// Admin-only endpoint to change subscription tier for testing

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

function isAdmin(email: string | null | undefined): boolean {
  if (!email) return false;
  const adminEmails = process.env.ADMIN_EMAILS?.split(",").map(e => e.trim().toLowerCase()) || [];
  return adminEmails.includes(email.toLowerCase());
}

export async function POST(request: Request) {
  try {
    const session = await auth();

    // Check if user is admin
    if (!session?.user?.email || !isAdmin(session.user.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { tier } = await request.json() as { tier: "FREE" | "ACTIVE" | "PREMIUM" };

    if (!tier || !["FREE", "ACTIVE", "PREMIUM"].includes(tier)) {
      return NextResponse.json({ error: "Invalid tier. Must be FREE, ACTIVE, or PREMIUM" }, { status: 400 });
    }

    const userId = session.user.id;

    // Update or create subscription
    const subscription = await prisma.subscription.upsert({
      where: { userId },
      create: {
        userId,
        status: tier,
        currentPeriodEnd: tier !== "FREE" ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) : null, // 1 year for paid tiers
        cancelAtPeriodEnd: false,
      },
      update: {
        status: tier,
        currentPeriodEnd: tier !== "FREE" ? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000) : null,
        cancelAtPeriodEnd: false,
        stripeSubscriptionId: null,
        stripePriceId: null,
      },
    });

    return NextResponse.json({
      success: true,
      subscription: {
        status: subscription.status,
        currentPeriodEnd: subscription.currentPeriodEnd,
      }
    });
  } catch (error) {
    console.error("Admin subscription update error:", error);
    return NextResponse.json({ error: "Failed to update subscription" }, { status: 500 });
  }
}

export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.email || !isAdmin(session.user.email)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json({
      isAdmin: true,
      availableTiers: ["FREE", "ACTIVE", "PREMIUM"],
    });
  } catch (error) {
    return NextResponse.json({ error: "Failed to check admin status" }, { status: 500 });
  }
}