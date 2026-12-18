// src/lib/auth.ts
// NextAuth v5 configuration

import NextAuth from "next-auth";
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

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  twoFactorCode: z.string().length(6).optional(), // Optional - only required if 2FA enabled
  backupCode: z.string().optional(), // Optional - backup code for recovery
});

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
      authorize: async (credentials) => {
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
            metadata: { reason: "invalid_password", email },
          });
          return null;
        }

        // Check if account is locked
        if (user.lockedUntil && user.lockedUntil > new Date()) {
          await createAuditLog({
            userId: user.id,
            action: AuditActions.ACCOUNT_LOCKED,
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
          metadata: { provider: "credentials", email },
        });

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
    async jwt({ token, user, account }) {
      if (user) {
        token.id = user.id;
        // Fetch subscription status
        const subscription = await prisma.subscription.findUnique({
          where: { userId: user.id },
        });
        token.subscriptionStatus = subscription?.status || "FREE";
      }
      if (account) {
        token.accessToken = account.access_token;
        token.provider = account.provider;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        if (token.id) session.user.id = token.id;
        session.user.subscriptionStatus = token.subscriptionStatus ?? "FREE";
      }
      return session;
    },
  },
  events: {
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