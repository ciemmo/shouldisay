// src/app/api/api-keys/[id]/route.ts
// API key revocation - DELETE a specific API key
// Requires session authentication

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { createAuditLog, AuditActions } from "@/lib/audit";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;

    // Verify the API key belongs to the user
    const apiKey = await prisma.apiKey.findUnique({
      where: { id },
    });

    if (!apiKey) {
      return NextResponse.json({ error: "API key not found" }, { status: 404 });
    }

    if (apiKey.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Revoke (soft delete)
    await prisma.apiKey.update({
      where: { id },
      data: { revokedAt: new Date() },
    });

    // Audit log
    await createAuditLog({
      userId: session.user.id,
      action: AuditActions.API_KEY_REVOKED,
      metadata: { apiKeyId: id, name: apiKey.name },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Revoke API key error:", error);
    return NextResponse.json(
      { error: "Failed to revoke API key" },
      { status: 500 }
    );
  }
}
