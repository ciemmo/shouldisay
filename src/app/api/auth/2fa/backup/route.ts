// src/app/api/auth/2fa/backup/route.ts
// Verify backup code for 2FA recovery

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { z } from "zod";
import { verifyBackupCode } from "@/lib/totp";
import { createAuditLog, AuditActions } from "@/lib/audit";
import { rateLimitMiddleware, RATE_LIMITS } from "@/lib/rate-limit";

const verifyBackupSchema = z.object({
  code: z.string().min(1, "Backup code required"),
});

/**
 * POST /api/auth/2fa/backup - Verify a backup code
 */
export async function POST(request: NextRequest) {
  try {
    // Rate limiting: 10 backup code verification attempts per 15 minutes per IP
    const rateLimit = await rateLimitMiddleware(request, RATE_LIMITS.TWO_FA_VERIFY, "ip");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many backup code attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": Math.ceil((rateLimit.resetTime - Date.now()) / 1000).toString() } }
      );
    }

    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { code } = verifyBackupSchema.parse(body);

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        twoFactorEnabled: true,
        twoFactorBackupCodes: true,
      },
    });

    if (!user || !user.twoFactorEnabled) {
      return NextResponse.json({ error: "2FA not enabled" }, { status: 400 });
    }

    if (user.twoFactorBackupCodes.length === 0) {
      return NextResponse.json({ error: "No backup codes available" }, { status: 400 });
    }

    // Verify backup code
    const { valid, remainingCodes } = await verifyBackupCode(code, user.twoFactorBackupCodes);

    if (!valid) {
      await createAuditLog({
        userId: session.user.id,
        action: AuditActions.TWO_FA_VERIFY_FAILED,
        ipAddress: request.headers.get("x-forwarded-for") || "unknown",
        userAgent: request.headers.get("user-agent") || "unknown",
        metadata: { reason: "invalid_backup_code" },
      });
      return NextResponse.json({ error: "Invalid backup code" }, { status: 400 });
    }

    // Update remaining backup codes
    await prisma.user.update({
      where: { id: session.user.id },
      data: { twoFactorBackupCodes: remainingCodes },
    });

    await createAuditLog({
      userId: session.user.id,
      action: AuditActions.TWO_FA_BACKUP_CODE_USED,
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
      metadata: { remainingCodes: remainingCodes.length },
    });

    return NextResponse.json({
      success: true,
      remainingCodes: remainingCodes.length,
      message: `Backup code accepted. ${remainingCodes.length} codes remaining.`,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input", details: error.flatten() }, { status: 400 });
    }
    console.error("Error verifying backup code:", error);
    return NextResponse.json({ error: "Failed to verify backup code" }, { status: 500 });
  }
}