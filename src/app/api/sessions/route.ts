// src/app/api/sessions/route.ts
// Session management API endpoints

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { z } from "zod";
import { createAuditLog, AuditActions } from "@/lib/audit";
import { getDeviceFingerprint } from "@/lib/device";

const revokeSessionSchema = z.object({
  sessionId: z.string().min(1, "Session ID required"),
});

const revokeAllSchema = z.object({
  // Empty - just revokes all other sessions
});

const updateSessionSchema = z.object({
  sessionId: z.string().min(1, "Session ID required"),
  deviceName: z.string().max(50).optional(),
  trusted: z.boolean().optional(),
});

/**
 * GET /api/sessions - List active sessions for current user
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sessions = await prisma.session.findMany({
      where: {
        userId: session.user.id,
        expires: { gt: new Date() },
        revokedAt: null,
      },
      orderBy: { lastActiveAt: "desc" },
      include: {
        device: true,
      },
    });

    // Get current session token from cookie to mark current session
    const cookieHeader = request.headers.get("cookie") || "";
    const sessionTokenMatch = cookieHeader.match(/next-auth\.session-token=([^;]+)/);
    const currentSessionToken = sessionTokenMatch ? sessionTokenMatch[1] : null;

    return NextResponse.json({
      sessions: sessions.map(s => ({
        id: s.id,
        deviceId: s.deviceId,
        deviceName: s.deviceName || s.device?.name || "Unknown Device",
        deviceType: s.deviceType || s.device?.type || "unknown",
        browser: s.browser || s.device?.browser || "unknown",
        os: s.os || s.device?.os || "unknown",
        ipAddress: s.ipAddress,
        country: s.country,
        trusted: s.device?.trusted || false,
        lastActiveAt: s.lastActiveAt,
        createdAt: s.expires, // Use expires as createdAt proxy
        expiresAt: s.expires,
        isCurrent: false, // Will be determined by frontend
      })),
    });
  } catch (error) {
    console.error("Error fetching sessions:", error);
    return NextResponse.json({ error: "Failed to fetch sessions" }, { status: 500 });
  }
}

/**
 * DELETE /api/sessions - Revoke a specific session
 */
export async function DELETE(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { sessionId } = revokeSessionSchema.parse(body);

    // Find the session to revoke
    const targetSession = await prisma.session.findUnique({
      where: { id: sessionId },
    });

    if (!targetSession) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    // Verify ownership
    if (targetSession.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Don't allow revoking current session via this endpoint (use revoke-all-others)
    // Actually, we should allow it but warn the user

    await prisma.session.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });

    await createAuditLog({
      userId: session.user.id,
      action: AuditActions.SESSION_REVOKED,
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
      metadata: { revokedSessionId: sessionId, deviceId: targetSession.deviceId },
    });

    return NextResponse.json({ success: true, message: "Session revoked" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input", details: error.flatten() }, { status: 400 });
    }
    console.error("Error revoking session:", error);
    return NextResponse.json({ error: "Failed to revoke session" }, { status: 500 });
  }
}

/**
 * POST /api/sessions/revoke-all - Revoke all other sessions
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    revokeAllSchema.parse(body); // Validate empty body

    // Get current session token to exclude from revocation
    // The current session token is in the auth cookie
    const cookieHeader = request.headers.get("cookie") || "";
    const sessionTokenMatch = cookieHeader.match(/next-auth\.session-token=([^;]+)/);
    const currentSessionToken = sessionTokenMatch ? sessionTokenMatch[1] : null;

    // Revoke all other sessions
    const result = await prisma.session.updateMany({
      where: {
        userId: session.user.id,
        revokedAt: null,
        expires: { gt: new Date() },
        ...(currentSessionToken ? { sessionToken: { not: currentSessionToken } } : {}),
      },
      data: { revokedAt: new Date() },
    });

    await createAuditLog({
      userId: session.user.id,
      action: AuditActions.ALL_SESSIONS_REVOKED,
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
      metadata: { revokedCount: result.count },
    });

    return NextResponse.json({
      success: true,
      message: `Revoked ${result.count} other session(s)`,
      revokedCount: result.count,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input", details: error.flatten() }, { status: 400 });
    }
    console.error("Error revoking all sessions:", error);
    return NextResponse.json({ error: "Failed to revoke sessions" }, { status: 500 });
  }
}

/**
 * PATCH /api/sessions - Update session metadata (device name, trusted status)
 */
export async function PATCH(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { sessionId, deviceName, trusted } = updateSessionSchema.parse(body);

    const targetSession = await prisma.session.findUnique({
      where: { id: sessionId },
      include: { device: true },
    });

    if (!targetSession) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    if (targetSession.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Update session
    if (deviceName !== undefined) {
      await prisma.session.update({
        where: { id: sessionId },
        data: { deviceName },
      });
    }

    // Update device trust status
    if (trusted !== undefined && targetSession.deviceId) {
      await prisma.device.update({
        where: { deviceId: targetSession.deviceId },
        data: { trusted },
      });
    }

    await createAuditLog({
      userId: session.user.id,
      action: trusted ? AuditActions.DEVICE_TRUSTED : AuditActions.DEVICE_UNTRUSTED,
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
      userAgent: request.headers.get("user-agent") || "unknown",
      metadata: { sessionId, deviceId: targetSession.deviceId, trusted, deviceName },
    });

    return NextResponse.json({ success: true, message: "Session updated" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid input", details: error.flatten() }, { status: 400 });
    }
    console.error("Error updating session:", error);
    return NextResponse.json({ error: "Failed to update session" }, { status: 500 });
  }
}