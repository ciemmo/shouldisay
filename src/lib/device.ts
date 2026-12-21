// src/lib/device.ts
// Device fingerprinting and management utilities

import { prisma } from "@/lib/db";
import { createHash } from "crypto";
import { sendNewDeviceLoginEmail } from "@/lib/auth";

/**
 * Generate a device fingerprint from request headers
 * This creates a stable identifier for a device/browser combination
 */
export function getDeviceFingerprint(request: Request): string {
  const userAgent = request.headers.get("user-agent") || "";
  const acceptLanguage = request.headers.get("accept-language") || "";
  const acceptEncoding = request.headers.get("accept-encoding") || "";
  const connection = request.headers.get("connection") || "";

  // Create a hash of the fingerprint components
  const fingerprint = createHash("sha256")
    .update(`${userAgent}|${acceptLanguage}|${acceptEncoding}|${connection}`)
    .digest("hex")
    .slice(0, 32); // 32 chars = 128 bits

  return `fp_${fingerprint}`;
}

/**
 * Parse user agent to extract device info
 */
export function parseUserAgent(userAgent: string): {
  browser: string;
  os: string;
  deviceType: "mobile" | "desktop" | "tablet" | "unknown";
  browserVersion?: string;
  osVersion?: string;
} {
  const ua = userAgent.toLowerCase();

  // Detect OS
  let os = "Unknown";
  let osVersion: string | undefined;

  if (ua.includes("windows")) {
    os = "Windows";
    const match = ua.match(/windows nt ([\d.]+)/);
    if (match) osVersion = match[1];
  } else if (ua.includes("mac os x") || ua.includes("macos")) {
    os = "macOS";
    const match = ua.match(/mac os x ([\d_]+)/);
    if (match) osVersion = match[1].replace(/_/g, ".");
  } else if (ua.includes("linux")) {
    os = "Linux";
  } else if (ua.includes("android")) {
    os = "Android";
    const match = ua.match(/android ([\d.]+)/);
    if (match) osVersion = match[1];
  } else if (ua.includes("iphone") || ua.includes("ipad") || ua.includes("ipod")) {
    os = "iOS";
    const match = ua.match(/os ([\d_]+)/);
    if (match) osVersion = match[1].replace(/_/g, ".");
  }

  // Detect browser
  let browser = "Unknown";
  let browserVersion: string | undefined;

  if (ua.includes("edg/")) {
    browser = "Edge";
    const match = ua.match(/edg\/([\d.]+)/);
    if (match) browserVersion = match[1];
  } else if (ua.includes("chrome") && !ua.includes("chromium")) {
    browser = "Chrome";
    const match = ua.match(/chrome\/([\d.]+)/);
    if (match) browserVersion = match[1];
  } else if (ua.includes("firefox")) {
    browser = "Firefox";
    const match = ua.match(/firefox\/([\d.]+)/);
    if (match) browserVersion = match[1];
  } else if (ua.includes("safari") && !ua.includes("chrome")) {
    browser = "Safari";
    const match = ua.match(/version\/([\d.]+)/);
    if (match) browserVersion = match[1];
  } else if (ua.includes("opera") || ua.includes("opr/")) {
    browser = "Opera";
    const match = ua.match(/(?:opera|opr)\/([\d.]+)/);
    if (match) browserVersion = match[1];
  }

  // Detect device type
  let deviceType: "mobile" | "desktop" | "tablet" | "unknown" = "unknown";

  if (ua.includes("mobile") || ua.includes("android") || ua.includes("iphone")) {
    deviceType = "mobile";
  } else if (ua.includes("tablet") || ua.includes("ipad")) {
    deviceType = "tablet";
  } else if (ua.includes("windows") || ua.includes("macintosh") || ua.includes("linux")) {
    deviceType = "desktop";
  }

  return { browser, os, deviceType, browserVersion, osVersion };
}

/**
 * Get or create device record for a session (from Request)
 */
export async function getOrCreateDevice(
  userId: string,
  request: Request,
  sessionToken: string
): Promise<{ deviceId: string; isNew: boolean }> {
  const userAgent = request.headers.get("user-agent") || "";
  const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || request.headers.get("x-real-ip")
    || "unknown";

  const fingerprint = getDeviceFingerprint(request);
  const { browser, os, deviceType } = parseUserAgent(userAgent);

  return getOrCreateDeviceFromInfo(userId, {
    fingerprint,
    browser,
    os,
    deviceType,
    ipAddress,
    sessionToken,
  });
}

/**
 * Get or create device record for a session (from pre-parsed info)
 * Use this when you already have the device info (e.g., from authorize callback)
 */
export async function getOrCreateDeviceFromInfo(
  userId: string,
  info: {
    fingerprint: string;
    browser: string;
    os: string;
    deviceType: string;
    ipAddress: string;
    sessionToken: string;
  }
): Promise<{ deviceId: string; isNew: boolean }> {
  const { fingerprint, browser, os, deviceType, ipAddress, sessionToken } = info;

  // Try to find existing device
  let device = await prisma.device.findUnique({
    where: { deviceId: fingerprint },
  });

  let isNew = false;

  if (!device) {
    // Create new device
    device = await prisma.device.create({
      data: {
        userId,
        deviceId: fingerprint,
        name: `${browser} on ${os}`,
        type: deviceType as "mobile" | "desktop" | "tablet" | "unknown",
        browser,
        os,
        ipAddress,
        trusted: false,
      },
    });
    isNew = true;

    // Log new device login
    const { createAuditLog, AuditActions } = await import("@/lib/audit");
    await createAuditLog({
      userId,
      action: AuditActions.NEW_DEVICE_LOGIN,
      ipAddress,
      userAgent: `${browser} on ${os}`,
      metadata: { deviceId: fingerprint, deviceType, browser, os },
    });

    // Send new device login email notification
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, name: true },
      });
      if (user?.email) {
        await sendNewDeviceLoginEmail(user.email, user.name || "there", {
          browser,
          os,
          deviceType,
          ipAddress,
          timestamp: new Date().toLocaleString(),
        });
      }
    } catch (emailError) {
      console.error("[Device] Failed to send new device login email:", emailError);
      // Don't fail device creation if email sending fails
    }
  } else {
    // Update last seen
    await prisma.device.update({
      where: { deviceId: fingerprint },
      data: {
        lastSeenAt: new Date(),
        ipAddress, // Update IP in case it changed
      },
    });
  }

  // Link session to device
  await prisma.session.update({
    where: { sessionToken },
    data: {
      deviceId: fingerprint,
      deviceName: device.name,
      deviceType: deviceType as "mobile" | "desktop" | "tablet" | "unknown",
      browser,
      os,
      ipAddress,
      lastActiveAt: new Date(),
    },
  });

  return { deviceId: fingerprint, isNew };
}

/**
 * Check if device is trusted
 */
export async function isDeviceTrusted(deviceId: string): Promise<boolean> {
  const device = await prisma.device.findUnique({
    where: { deviceId },
    select: { trusted: true },
  });
  return device?.trusted ?? false;
}

/**
 * Get all devices for a user
 */
export async function getUserDevices(userId: string) {
  return prisma.device.findMany({
    where: { userId },
    orderBy: { lastSeenAt: "desc" },
    include: {
      sessions: {
        where: { expires: { gt: new Date() }, revokedAt: null },
        select: { id: true, lastActiveAt: true },
      },
    },
  });
}

/**
 * Get session limits per tier
 */
export function getSessionLimits(subscriptionStatus: string): { maxConcurrent: number; maxDevices: number } {
  switch (subscriptionStatus) {
    case "PREMIUM":
      return { maxConcurrent: 10, maxDevices: 10 };
    case "ACTIVE": // Pro
      return { maxConcurrent: 5, maxDevices: 5 };
    case "FREE":
    default:
      return { maxConcurrent: 3, maxDevices: 3 };
  }
}

/**
 * Enforce session limits - revoke oldest sessions if over limit
 */
export async function enforceSessionLimits(userId: string, subscriptionStatus: string): Promise<number> {
  const { maxConcurrent } = getSessionLimits(subscriptionStatus);

  const activeSessions = await prisma.session.findMany({
    where: {
      userId,
      revokedAt: null,
      expires: { gt: new Date() },
    },
    orderBy: { lastActiveAt: "asc" }, // Oldest first
  });

  if (activeSessions.length <= maxConcurrent) {
    return 0;
  }

  const toRevoke = activeSessions.slice(0, activeSessions.length - maxConcurrent);

  for (const session of toRevoke) {
    await prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
  }

  return toRevoke.length;
}

/**
 * Calculate a trust score for a device (0-100).
 * Factors: trusted flag, age, session count, recency of last seen.
 */
export function calculateDeviceTrustScore(device: {
  trusted: boolean;
  createdAt: Date | string;
  lastSeenAt: Date | string;
  sessions?: { id: string }[];
}): number {
  let score = 0;

  // Trusted status is the biggest factor
  if (device.trusted) score += 50;

  // Device age (older = more trusted, up to 30 days for full points)
  const createdAt = new Date(device.createdAt);
  const daysOld = (Date.now() - createdAt.getTime()) / (1000 * 60 * 60 * 24);
  score += Math.min(daysOld / 30, 1) * 20;

  // Recency of last seen (recently seen = more trusted, up to 7 days)
  const lastSeenAt = new Date(device.lastSeenAt);
  const daysSinceLastSeen = (Date.now() - lastSeenAt.getTime()) / (1000 * 60 * 60 * 24);
  if (daysSinceLastSeen <= 7) score += 15;
  else if (daysSinceLastSeen <= 30) score += 10;
  else if (daysSinceLastSeen <= 90) score += 5;

  // Session count (more sessions = more established)
  const sessionCount = device.sessions?.length ?? 0;
  score += Math.min(sessionCount * 2, 15);

  return Math.round(Math.min(score, 100));
}

export type DeviceTrustLevel = "low" | "medium" | "high";

/**
 * Map a trust score to a trust level label.
 */
export function getDeviceTrustLevel(score: number): DeviceTrustLevel {
  if (score >= 70) return "high";
  if (score >= 40) return "medium";
  return "low";
}