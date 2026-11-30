// src/app/api/auth/forgot-password/route.ts
// Forgot password - sends reset link via email

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import crypto from "crypto";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email } = body;

    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { error: "Valid email is required" },
        { status: 400 }
      );
    }

    // Find user by email (case insensitive)
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, email: true, passwordHash: true },
    });

    // Always return success to prevent email enumeration
    if (!user || !user.passwordHash) {
      // Don't reveal if email exists or is OAuth account
      return NextResponse.json({ success: true });
    }

    // Generate secure reset token
    const resetToken = crypto.randomBytes(32).toString("hex");
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // Store token (upsert to handle multiple requests)
    await prisma.passwordResetToken.upsert({
      where: { userId: user.id },
      create: { userId: user.id, token: resetToken, expires },
      update: { token: resetToken, expires },
    });

    // TODO: Send email with reset link
    // For now, log the token (in production, use email service)
    const resetUrl = `${process.env.NEXTAUTH_URL || "http://localhost:3000"}/reset-password?token=${resetToken}`;
    console.log(`[Password Reset] Token for ${user.email}: ${resetUrl}`);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Forgot password error:", error);
    return NextResponse.json(
      { error: "Failed to process request" },
      { status: 500 }
    );
  }
}