// src/lib/auth.ts
// NextAuth v5 configuration

import NextAuth, { User as NextAuthUser } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { z } from "zod";
import { createUser, getUserByEmail } from "@/features/user/queries";
import { verifyTOTP, verifyBackupCode, decryptSecret, getEncryptionKey } from "@/lib/totp";
import { createAuditLog, AuditActions } from "@/lib/audit";
import { getOrCreateDevice, getOrCreateDeviceFromInfo, enforceSessionLimits } from "@/lib/device";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  twoFactorCode: z.string().length(6).optional(), // Optional - only required if 2FA enabled
  backupCode: z.string().optional(), // Optional - backup code for recovery
});

// Type for user object with custom device properties from authorize callback
interface UserWithDevice extends NextAuthUser {
  deviceFingerprint?: string;
  deviceBrowser?: string;
  deviceOs?: string;
  deviceType?: string;
  deviceIp?: string;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  trustHost: true,
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        twoFactorCode: { label: "2FA Code", type: "text" },
        backupCode: { label: "Backup Code", type: "text" },
      },
      authorize: async (credentials, req) => {
        const validated = loginSchema.safeParse(credentials);
        if (!validated.success) return null;

        const { email, password, twoFactorCode, backupCode } = validated.data;
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user?.passwordHash) return null;

        const isValid = await bcrypt.compare(password, user.passwordHash);
        if (!isValid) {
          // Track failed login attempts
          await prisma.user.update({
            where: { id: user.id },
            data: {
              failedLoginAttempts: { increment: 1 },
              // Lock after 5 failed attempts for 15 minutes
              lockedUntil: user.failedLoginAttempts >= 4 ? new Date(Date.now() + 15 * 60 * 1000) : null,
            },
          });

          await createAuditLog({
            userId: user.id,
            action: AuditActions.LOGIN_FAILED,
            ipAddress: req?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() || req?.headers?.get("x-real-ip") || "unknown",
            userAgent: req?.headers?.get("user-agent") || "unknown",
            metadata: { reason: "invalid_password", email },
          });
          return null;
        }

        // Check if account is locked
        if (user.lockedUntil && user.lockedUntil > new Date()) {
          await createAuditLog({
            userId: user.id,
            action: AuditActions.ACCOUNT_LOCKED,
            ipAddress: req?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() || req?.headers?.get("x-real-ip") || "unknown",
            userAgent: req?.headers?.get("user-agent") || "unknown",
            metadata: { reason: "too_many_failed_attempts", email },
          });
          return null;
        }

        // Check 2FA if enabled
        if (user.twoFactorEnabled && user.twoFactorSecret) {
          const encryptionKey = getEncryptionKey();
          const secret = decryptSecret(user.twoFactorSecret, encryptionKey);

          let is2FAValid = false;

          if (twoFactorCode) {
            is2FAValid = verifyTOTP(secret, twoFactorCode);
          } else if (backupCode) {
            const { valid, remainingCodes } = await verifyBackupCode(backupCode, user.twoFactorBackupCodes);
            is2FAValid = valid;
            if (valid) {
              await prisma.user.update({
                where: { id: user.id },
                data: { twoFactorBackupCodes: remainingCodes },
              });
            }
          }

          if (!is2FAValid) {
            await createAuditLog({
              userId: user.id,
              action: AuditActions.LOGIN_FAILED,
              ipAddress: req?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() || req?.headers?.get("x-real-ip") || "unknown",
              userAgent: req?.headers?.get("user-agent") || "unknown",
              metadata: { reason: "invalid_2fa", email },
            });
            // Return special error for 2FA required
            throw new Error("2FA_REQUIRED");
          }
        }

        // Reset failed login attempts on successful auth
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
            lastLoginAt: new Date(),
          },
        });

        await createAuditLog({
          userId: user.id,
          action: AuditActions.LOGIN,
          ipAddress: req?.headers?.get("x-forwarded-for")?.split(",")[0]?.trim() || req?.headers?.get("x-real-ip") || "unknown",
          userAgent: req?.headers?.get("user-agent") || "unknown",
          metadata: { provider: "credentials", email },
        });

        // Get or create device record for this session
        // We'll do this in the jwt callback after session is created
        // Store device info in token for later use
        if (req) {
          const { getDeviceFingerprint, parseUserAgent } = await import("@/lib/device");
          const fingerprint = getDeviceFingerprint(req);
          const { browser, os, deviceType } = parseUserAgent(req.headers.get("user-agent") || "");
          const ipAddress = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

          // Store device info in token to use in jwt callback
          return {
            id: user.id,
            email: user.email,
            name: user.name,
            image: user.image,
            // Store device info for jwt callback
            deviceFingerprint: fingerprint,
            deviceBrowser: browser,
            deviceOs: os,
            deviceType: deviceType,
            deviceIp: ipAddress,
          };
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
        };
      },
    }),
    GitHub({
      clientId: process.env.GITHUB_ID,
      clientSecret: process.env.GITHUB_SECRET,
    }),
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
  ],
  callbacks: {
    async jwt({ token, user, account, trigger, session: sessionToken }) {
      if (user) {
        token.id = user.id;
        // Fetch subscription status
        const subscription = await prisma.subscription.findUnique({
          where: { userId: user.id },
        });
        token.subscriptionStatus = subscription?.status || "FREE";

        // Store device info from authorize callback
        const userWithDevice = user as UserWithDevice;
        if (userWithDevice.deviceFingerprint) {
          token.deviceFingerprint = userWithDevice.deviceFingerprint;
          token.deviceBrowser = userWithDevice.deviceBrowser;
          token.deviceOs = userWithDevice.deviceOs;
          token.deviceType = userWithDevice.deviceType;
          token.deviceIp = userWithDevice.deviceIp;

          // Get or create device and link to session
          // For PrismaAdapter with JWT strategy, we need to find the session in the database
          // The session token is the JWT itself (stored in the Session table)
          try {
            // Find the active session for this user
            const activeSession = await prisma.session.findFirst({
              where: {
                userId: user.id,
                expires: { gt: new Date() },
                revokedAt: null,
              },
              orderBy: { lastActiveAt: "desc" },
            });

            if (activeSession) {
              const fingerprint = userWithDevice.deviceFingerprint!;
              const browser = userWithDevice.deviceBrowser || "Unknown";
              const os = userWithDevice.deviceOs || "Unknown";
              const deviceType = userWithDevice.deviceType || "unknown";
              const ipAddress = userWithDevice.deviceIp || "unknown";

              await getOrCreateDeviceFromInfo(user.id as string, {
                fingerprint,
                browser,
                os,
                deviceType,
                ipAddress,
                sessionToken: activeSession.sessionToken as string,
              });

              // Enforce session limits
              await enforceSessionLimits(user.id as string, (token.subscriptionStatus || "FREE") as string);
            }
          } catch (error) {
            console.error("Failed to create/link device:", error);
          }
        }
      }
      if (account) {
        token.accessToken = account.access_token;
        token.provider = account.provider;
      }

      // Handle session updates
      if (trigger === "update" && sessionToken) {
        token.subscriptionStatus = sessionToken.subscriptionStatus ?? token.subscriptionStatus;
      }

      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        if (token.id) session.user.id = token.id;
        session.user.subscriptionStatus = token.subscriptionStatus ?? "FREE";

        // Pass device info to session for frontend
        session.deviceFingerprint = token.deviceFingerprint;
        session.deviceBrowser = token.deviceBrowser;
        session.deviceOs = token.deviceOs;
        session.deviceType = token.deviceType;
        session.deviceIp = token.deviceIp;
      }
      return session;
    },
  },
  events: {
    async signIn(message) {
      // NextAuth v5 signIn event has user and account info
      // The session should be created by now via PrismaAdapter
      const { user, isNewUser } = message;

      if (user?.id && !isNewUser) {
        // For credentials login, we need to get the session token from the JWT
        // This will be handled in the jwt callback when the session is first created
      }

      if (user?.id && isNewUser) {
        await createAuditLog({
          userId: user.id,
          action: AuditActions.REGISTER,
          metadata: { provider: message.account?.provider || "credentials" },
        });
      }
    },
    async signOut(message) {
      // NextAuth v5 signOut event can have token or session
      const token = "token" in message ? message.token : null;
      if (token?.id) {
        await createAuditLog({
          userId: token.id as string,
          action: AuditActions.LOGOUT,
        });
      }
    },
  },
});

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function registerUser(
  email: string,
  password: string,
  name?: string
) {
  const existing = await getUserByEmail(email);
  if (existing) throw new Error("Email already registered");

  const passwordHash = await hashPassword(password);
  return createUser({ email, passwordHash, name });
}