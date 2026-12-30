// src/lib/audit.ts
// Security audit logging utilities

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export interface AuditLogInput {
  userId: string;
  action: string;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Create an audit log entry
 */
export async function createAuditLog(input: AuditLogInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: input.userId,
        action: input.action,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        metadata: input.metadata as unknown as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    // Don't throw - audit logging should never break the main flow
    console.error("[AUDIT] Failed to create audit log:", error);
  }
}

/**
 * Get audit logs for a user (with pagination)
 */
export async function getUserAuditLogs(
  userId: string,
  options: { limit?: number; offset?: number; action?: string } = {}
) {
  const { limit = 50, offset = 0, action } = options;

  return prisma.auditLog.findMany({
    where: {
      userId,
      ...(action ? { action } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    skip: offset,
  });
}

/**
 * Get audit log count for a user
 */
export async function getUserAuditLogCount(userId: string, action?: string): Promise<number> {
  return prisma.auditLog.count({
    where: {
      userId,
      ...(action ? { action } : {}),
    },
  });
}

/**
 * Admin: Get all audit logs with filters
 */
export async function getAllAuditLogs(options: {
  limit?: number;
  offset?: number;
  userId?: string;
  action?: string;
  startDate?: Date;
  endDate?: Date;
}) {
  const { limit = 100, offset = 0, userId, action, startDate, endDate } = options;

  return prisma.auditLog.findMany({
    where: {
      ...(userId ? { userId } : {}),
      ...(action ? { action } : {}),
      ...(startDate || endDate ? {
        createdAt: {
          ...(startDate ? { gte: startDate } : {}),
          ...(endDate ? { lte: endDate } : {}),
        },
      } : {}),
    },
    include: {
      user: {
        select: { id: true, email: true, name: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    skip: offset,
  });
}

/**
 * Standard audit action types
 */
export const AuditActions = {
  // Auth events
  LOGIN: "LOGIN",
  LOGIN_FAILED: "LOGIN_FAILED",
  LOGOUT: "LOGOUT",
  REGISTER: "REGISTER",

  // Password events
  PASSWORD_CHANGE: "PASSWORD_CHANGE",
  PASSWORD_RESET_REQUEST: "PASSWORD_RESET_REQUEST",
  PASSWORD_RESET_COMPLETE: "PASSWORD_RESET_COMPLETE",

  // 2FA events
  TWO_FA_SETUP_STARTED: "2FA_SETUP_STARTED",
  TWO_FA_ENABLED: "2FA_ENABLED",
  TWO_FA_DISABLED: "2FA_DISABLED",
  TWO_FA_VERIFY_FAILED: "2FA_VERIFY_FAILED",
  TWO_FA_BACKUP_CODES_REGENERATED: "2FA_BACKUP_CODES_REGENERATED",
  TWO_FA_BACKUP_CODE_USED: "2FA_BACKUP_CODE_USED",

  // Session events
  SESSION_REVOKED: "SESSION_REVOKED",
  ALL_SESSIONS_REVOKED: "ALL_SESSIONS_REVOKED",
  NEW_DEVICE_LOGIN: "NEW_DEVICE_LOGIN",

  // Device events
  DEVICE_TRUSTED: "DEVICE_TRUSTED",
  DEVICE_UNTRUSTED: "DEVICE_UNTRUSTED",
  DEVICE_REMOVED: "DEVICE_REMOVED",

  // Email events
  EMAIL_VERIFICATION_SENT: "EMAIL_VERIFICATION_SENT",
  EMAIL_VERIFIED: "EMAIL_VERIFIED",
  EMAIL_CHANGED: "EMAIL_CHANGED",

  // Settings events
  SETTINGS_UPDATED: "SETTINGS_UPDATED",
  NOTIFICATION_PREFERENCES_CHANGED: "NOTIFICATION_PREFERENCES_CHANGED",

  // Billing events
  SUBSCRIPTION_CREATED: "SUBSCRIPTION_CREATED",
  SUBSCRIPTION_UPDATED: "SUBSCRIPTION_UPDATED",
  SUBSCRIPTION_CANCELED: "SUBSCRIPTION_CANCELED",
  PAYMENT_METHOD_ADDED: "PAYMENT_METHOD_ADDED",
  PAYMENT_FAILED: "PAYMENT_FAILED",

  // API key events
  API_KEY_CREATED: "API_KEY_CREATED",
  API_KEY_REVOKED: "API_KEY_REVOKED",
  API_KEY_USED: "API_KEY_USED",

  // Security events
  ACCOUNT_LOCKED: "ACCOUNT_LOCKED",
  ACCOUNT_UNLOCKED: "ACCOUNT_UNLOCKED",
  SUSPICIOUS_ACTIVITY: "SUSPICIOUS_ACTIVITY",
} as const;

export type AuditAction = typeof AuditActions[keyof typeof AuditActions];