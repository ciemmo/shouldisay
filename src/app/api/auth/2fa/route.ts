// src/app/api/auth/2fa/route.ts
// 2FA (TOTP) setup, verification, and management endpoints

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { z } from "zod";
import {
  generateTOTPSecret,
  generateOTPAuthURI,
  verifyTOTP,
  generateBackupCodes,
  hashBackupCodes,
  verifyBackupCode,
  encryptSecret,
  decryptSecret,
  getEncryptionKey,
} from "@/lib/totp";
import { createAuditLog } from "@/lib/audit";
import { rateLimitMiddleware, RATE_LIMITS } from "@/lib/rate-limit";

const setup2FASchema = z.object({
  // Empty for initial setup - just generates secret and QR code
});

const verify2FASchema = z.object({
  code: z.string().length(6, "Code must be 6 digits"),
});

const disable2FASchema = z.object({
  code: z.string().length(6, "Code must be 6 digits"),
  password: z.string().min(1, "Password required to disable 2FA"),
});

const backupCodeSchema = z.object({
  code: z.string().min(1, "Backup code required"),
});

/**
 * GET /api/auth/2fa - Get 2FA status and setup info
 */
export async function GET() {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        twoFactorEnabled: true,
        twoFactorSecret: true,
        twoFactorBackupCodes: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    return NextResponse.json({
      enabled: user.twoFactorEnabled,
      hasBackupCodes: user.twoFactorBackupCodes.length > 0,
      backupCodesCount: user.twoFactorBackupCodes.length,
    });
  } catch (error) {
    console.error("Error fetching 2FA status:", error);
    return NextResponse.json({ error: "Failed to fetch 2FA status" }, { status: 500 });
  }
}

/**
 * POST /api/auth/2fa - Start 2FA setup (generate secret and QR code)
 */
export async function POST(request: NextRequest) {
  try {
    // Rate limiting: 10 2FA setup attempts per 15 minutes per IP
    const rateLimit = await rateLimitMiddleware(request, RATE_LIMITS.TWO_FA_VERIFY, "ip");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many 2FA requests. Please try again later." },
        { status: 429, headers: { "Retry-After": Math.ceil((rateLimit.resetTime - Date.now()) / 1000).toString() } }
      );
    }

    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { email: true, twoFactorEnabled: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (user.twoFactorEnabled) {
      return NextResponse.json({ error: "2FA already enabled" }, { status: 400 });
    }

    // Generate new secret
    const secret = generateTOTPSecret();
    const encryptionKey = getEncryptionKey();
    const encryptedSecret = encryptSecret(secret, encryptionKey);

    // Generate QR code URI
    const otpauthUri = generateOTPAuthURI(secret, user.email);

    // Store encrypted secret temporarily (not enabled yet)
    await prisma.user.update({
      where: { id: session.user.id },
      data: { twoFactorSecret: encryptedSecret },
    });

    // Generate backup codes
    const backupCodes = generateBackupCodes(10, 8);
    const hashedBackupCodes = await hashBackupCodes(backupCodes);

    return NextResponse.json({
      secret,
      qrCodeUri: otpauthUri,
      backupCodes, // Only shown once!
      // Note: secret is NOT saved as enabled yet - user must verify first
    });
  } catch (error) {
    console.error("Error setting up 2FA:", error);
    return NextResponse.json({ error: "Failed to setup 2FA" }, { status: 500 });
  }
}

/**
 * PUT /api/auth/2fa - Verify code and enable 2FA
 */
export async function PUT(request: NextRequest) {
  try {
    // Rate limiting: 10 2FA verification attempts per 15 minutes per IP
    const rateLimit = await rateLimitMiddleware(request, RATE_LIMITS.TWO_FA_VERIFY, "ip");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many 2FA verification attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": Math.ceil((rateLimit.resetTime - Date.now()) / 1000).toString() } }
      );
    }

    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { code } = verify2FASchema.parse(body);

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        twoFactorSecret: true,
        twoFactorEnabled: true,
        email: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (user.twoFactorEnabled) {
      return NextResponse.json({ error: "2FA already enabled" }, { status: 400 });
    }

    if (!user.twoFactorSecret) {
      return NextResponse.json({ error: "No 2FA setup in progress" }, { status: 400 });
    }

    // Decrypt and verify
    const encryptionKey = getEncryptionKey();
    const secret = decryptSecret(user.twoFactorSecret, encryptionKey);

    const isValid = verifyTOTP(secret, code);
    if (!isValid) {
      await createAuditLog({
        userId: session.user.id,
        action: "2FA_VERIFY_FAILED",
        ipAddress: request.headers.get("x-forwarded-for") || "unknown",
        userAgent: request.headers.get("user-agent") || "unknown",
        metadata: { reason: "invalid_code" },
      });
      return NextResponse.json({ error: "Invalid code" }, { status: 400 });
    }

    // Generate and hash backup codes
    const backupCodes = generateBackupCodes(10, 8);
    const hashedBackupCodes = await hashBackupCodes(backupCodes);

    // Enable 2FA
    await prisma.user.update({
      where: { id: session.user.id },
      data: {
        twoFactorEnabled: true,
        twoFactorBackupCodes: hashedBackupCodes,
      },
    });

    await createAuditLog({
      userId: session.user.id,
      action: "2FA_ENABLED",
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    });

    return NextResponse.json({
      success: true,
      backupCodes, // Only shown once!
      message: "2FA enabled successfully. Save your backup codes!",
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input", details: error.flatten() }, { status: 400 });
    }
    console.error("Error enabling 2FA:", error);
    return NextResponse.json({ error: "Failed to enable 2FA" }, { status: 500 });
  }
}

/**
 * DELETE /api/auth/2fa - Disable 2FA (requires code + password)
 */
export async function DELETE(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { code, password } = disable2FASchema.parse(body);

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        twoFactorSecret: true,
        twoFactorEnabled: true,
        passwordHash: true,
        email: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (!user.twoFactorEnabled) {
      return NextResponse.json({ error: "2FA not enabled" }, { status: 400 });
    }

    // Verify password (reuse existing auth logic)
    const bcrypt = require("bcryptjs");
    const passwordValid = await bcrypt.compare(password, user.passwordHash || "");
    if (!passwordValid) {
      await createAuditLog({
        userId: session.user.id,
        action: "2FA_DISABLE_FAILED",
        ipAddress: request.headers.get("x-forwarded-for") || "unknown",
        userAgent: request.headers.get("user-agent") || "unknown",
        metadata: { reason: "invalid_password" },
      });
      return NextResponse.json({ error: "Invalid password" }, { status: 400 });
    }

    // Verify TOTP code
    const encryptionKey = getEncryptionKey();
    const secret = decryptSecret(user.twoFactorSecret!, encryptionKey);

    const isValid = verifyTOTP(secret, code);
    if (!isValid) {
      await createAuditLog({
        userId: session.user.id,
        action: "2FA_DISABLE_FAILED",
        ipAddress: request.headers.get("x-forwarded-for") || "unknown",
        userAgent: request.headers.get("user-agent") || "unknown",
        metadata: { reason: "invalid_code" },
      });
      return NextResponse.json({ error: "Invalid code" }, { status: 400 });
    }

    // Disable 2FA
    await prisma.user.update({
      where: { id: session.user.id },
      data: {
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorBackupCodes: [],
      },
    });

    await createAuditLog({
      userId: session.user.id,
      action: "2FA_DISABLED",
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    });

    return NextResponse.json({ success: true, message: "2FA disabled" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input", details: error.flatten() }, { status: 400 });
    }
    console.error("Error disabling 2FA:", error);
    return NextResponse.json({ error: "Failed to disable 2FA" }, { status: 500 });
  }
}

/**
 * PATCH /api/auth/2fa - Regenerate backup codes
 */
export async function PATCH(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { code } = verify2FASchema.parse(body);

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        twoFactorSecret: true,
        twoFactorEnabled: true,
      },
    });

    if (!user || !user.twoFactorEnabled) {
      return NextResponse.json({ error: "2FA not enabled" }, { status: 400 });
    }

    // Verify TOTP code
    const encryptionKey = getEncryptionKey();
    const secret = decryptSecret(user.twoFactorSecret!, encryptionKey);

    const isValid = verifyTOTP(secret, code);
    if (!isValid) {
      return NextResponse.json({ error: "Invalid code" }, { status: 400 });
    }

    // Generate new backup codes
    const backupCodes = generateBackupCodes(10, 8);
    const hashedBackupCodes = await hashBackupCodes(backupCodes);

    await prisma.user.update({
      where: { id: session.user.id },
      data: { twoFactorBackupCodes: hashedBackupCodes },
    });

    await createAuditLog({
      userId: session.user.id,
      action: "2FA_BACKUP_CODES_REGENERATED",
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
    });

    return NextResponse.json({
      success: true,
      backupCodes, // Only shown once!
      message: "Backup codes regenerated. Save them securely!",
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input", details: error.flatten() }, { status: 400 });
    }
    console.error("Error regenerating backup codes:", error);
    return NextResponse.json({ error: "Failed to regenerate backup codes" }, { status: 500 });
  }
}