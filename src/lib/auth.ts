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
import crypto from "crypto";
import { Resend } from "resend";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  twoFactorCode: z.string().length(6).optional(), // Optional - only required if 2FA enabled
  backupCode: z.string().optional(), // Optional - backup code for recovery
  rememberMe: z.string().optional(), // "true" when remember me is checked
});

// Type for user object with custom device properties from authorize callback
interface UserWithDevice extends NextAuthUser {
  deviceFingerprint?: string;
  deviceBrowser?: string;
  deviceOs?: string;
  deviceType?: string;
  deviceIp?: string;
  rememberMe?: boolean;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 }, // 30 days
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

        const { email, password, twoFactorCode, backupCode, rememberMe } = validated.data;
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
            emailVerified: user.emailVerified,
            // Store device info for jwt callback
            deviceFingerprint: fingerprint,
            deviceBrowser: browser,
            deviceOs: os,
            deviceType: deviceType,
            deviceIp: ipAddress,
            rememberMe: rememberMe === "true",
          };
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          emailVerified: user.emailVerified,
          rememberMe: rememberMe === "true",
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
        const userWithEmailVerified = user as { emailVerified: Date | null };
        token.emailVerified = !!userWithEmailVerified.emailVerified;
        token.email = user.email ?? undefined;
        token.name = user.name ?? undefined;
        token.image = user.image ?? undefined;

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

        // Store rememberMe flag in token for session duration handling
        if (userWithDevice.rememberMe !== undefined) {
          token.rememberMe = userWithDevice.rememberMe;
        }
      }
      if (account) {
        token.accessToken = account.access_token;
        token.provider = account.provider;
      }

      // Handle session updates
      if (trigger === "update" && sessionToken) {
        token.subscriptionStatus = sessionToken.subscriptionStatus ?? token.subscriptionStatus;
        if (sessionToken.emailVerified !== undefined) {
          token.emailVerified = sessionToken.emailVerified;
        }
      }

      if (!user && token.id && token.emailVerified !== true) {
        const account = await prisma.user.findUnique({
          where: { id: String(token.id) },
          select: { emailVerified: true },
        });
        token.emailVerified = !!account?.emailVerified;
      }

      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        if (token.id) session.user.id = token.id;
        session.user.subscriptionStatus = token.subscriptionStatus ?? "FREE";
        session.user.emailVerified = (token.emailVerified ?? false) as any;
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
  const user = await createUser({ email, passwordHash, name, emailVerified: null });

  // Generate email verification token
  const verificationToken = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

  await prisma.verificationToken.create({
    data: {
      identifier: email,
      token: verificationToken,
      expires,
    },
  });

  // Send verification email
  try {
    await sendVerificationEmail(email, name || "there", verificationToken);
  } catch (emailError) {
    console.error("[Email Verification] Failed to send verification email:", emailError);
    // Don't fail registration if email sending fails
  }

  return user;
}

/**
 * Send email verification email using Resend
 */
export async function sendVerificationEmail(
  email: string,
  name: string,
  token: string
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured");
  }

  const resend = new Resend(apiKey);
  const fromEmail = process.env.RESEND_FROM_EMAIL || "ShouldISay <noreply@shouldisay.app>";
  const baseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
  const verifyUrl = `${baseUrl}/verify-email?token=${token}`;

  await resend.emails.send({
    from: fromEmail,
    to: email,
    subject: "Verify your ShouldISay email",
    html: generateVerificationEmailHtml({
      name,
      verifyUrl,
      expiresIn: "24 hours",
      baseUrl,
    }),
  });
}

export function generateVerificationEmailHtml({
  name,
  verifyUrl,
  expiresIn,
  baseUrl,
}: {
  name: string;
  verifyUrl: string;
  expiresIn: string;
  baseUrl: string;
}): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your ShouldISay email</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <tr>
      <td>
        <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="background: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.07); overflow: hidden;">
          <tr>
            <td style="padding: 32px 32px 24px; text-align: center; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);">
              <div style="width: 48px; height: 48px; background: rgba(255,255,255,0.2); border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; margin-bottom: 16px;">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="4" width="20" height="16" rx="2"></rect>
                  <path d="M2 9h20"></path>
                  <path d="M6 4v16"></path>
                  <path d="M10 4v16"></path>
                  <path d="M14 4v16"></path>
                  <path d="M18 4v16"></path>
                </svg>
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700; letter-spacing: -0.02em;">ShouldISay</h1>
              <p style="margin: 8px 0 0; color: rgba(255,255,255,0.9); font-size: 14px;">Tone analysis for thoughtful communication</p>
            </td>
          </tr>

          <tr>
            <td style="padding: 32px;">
              <h2 style="margin: 0 0 16px; color: #111827; font-size: 22px; font-weight: 600; letter-spacing: -0.01em;">Verify your email</h2>

              <p style="margin: 0 0 16px; color: #4b5563; font-size: 16px; line-height: 1.6;">Hi ${name},</p>

              <p style="margin: 0 0 24px; color: #4b5563; font-size: 16px; line-height: 1.6;">
                Thanks for signing up for ShouldISay! Please verify your email address to complete your account setup.
              </p>

              <table role="presentation" cellspacing="0" cellpadding="0" width="100%">
                <tr>
                  <td style="text-align: center; padding: 8px 0 24px;">
                    <a href="${verifyUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 16px; font-weight: 600; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.4); transition: all 0.2s ease;">
                      Verify Email Address
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 8px; color: #6b7280; font-size: 14px; line-height: 1.6;">
                Or copy and paste this link into your browser:
              </p>
              <p style="margin: 0 0 24px; padding: 12px 16px; background: #f9fafb; border-radius: 8px; color: #374151; font-size: 13px; font-family: monospace; word-break: break-all; border: 1px solid #e5e7eb;">
                ${verifyUrl}
              </p>

              <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="background: #fef3c7; border-radius: 8px; border: 1px solid #fde68a;">
                <tr>
                  <td style="padding: 16px;">
                    <table role="presentation" cellspacing="0" cellpadding="0" width="100%">
                      <tr>
                        <td style="width: 24px; vertical-align: top;">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="10"></circle>
                            <path d="M12 8v4"></path>
                            <path d="M12 16h.01"></path>
                          </svg>
                        </td>
                        <td style="padding-left: 12px; color: #92400e; font-size: 14px; line-height: 1.6;">
                          <strong>This link expires in ${expiresIn}.</strong> If you didn't create this account, you can safely ignore this email.
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding: 24px 32px; background: #f9fafb; border-top: 1px solid #e5e7eb; text-align: center;">
              <p style="margin: 0 0 8px; color: #9ca3af; font-size: 13px; line-height: 1.6;">
                Need help? <a href="${baseUrl}/contact" style="color: #f59e0b; text-decoration: none;">Contact support</a>
              </p>
              <p style="margin: 0; color: #9ca3af; font-size: 12px; line-height: 1.6;">
                © ${new Date().getFullYear()} ShouldISay. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

export async function sendNewDeviceLoginEmail(
  email: string,
  name: string,
  deviceInfo: {
    browser: string;
    os: string;
    deviceType: string;
    ipAddress: string;
    timestamp: string;
  }
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured");
  }

  const resend = new Resend(apiKey);
  const fromEmail = process.env.RESEND_FROM_EMAIL || "ShouldISay <noreply@shouldisay.app>";
  const baseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";

  await resend.emails.send({
    from: fromEmail,
    to: email,
    subject: "New device login detected - ShouldISay",
    html: generateNewDeviceLoginEmailHtml({
      name,
      deviceInfo,
      baseUrl,
    }),
  });
}

export function generateNewDeviceLoginEmailHtml({
  name,
  deviceInfo,
  baseUrl,
}: {
  name: string;
  deviceInfo: {
    browser: string;
    os: string;
    deviceType: string;
    ipAddress: string;
    timestamp: string;
  };
  baseUrl: string;
}): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New device login detected</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <tr>
      <td>
        <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="background: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.07); overflow: hidden;">
          <tr>
            <td style="padding: 32px 32px 24px; text-align: center; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);">
              <div style="width: 48px; height: 48px; background: rgba(255,255,255,0.2); border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; margin-bottom: 16px;">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="4" width="20" height="16" rx="2"></rect>
                  <path d="M2 9h20"></path>
                  <path d="M6 4v16"></path>
                  <path d="M10 4v16"></path>
                  <path d="M14 4v16"></path>
                  <path d="M18 4v16"></path>
                </svg>
              </div>
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700; letter-spacing: -0.02em;">ShouldISay</h1>
              <p style="margin: 8px 0 0; color: rgba(255,255,255,0.9); font-size: 14px;">Tone analysis for thoughtful communication</p>
            </td>
          </tr>

          <tr>
            <td style="padding: 32px;">
              <h2 style="margin: 0 0 16px; color: #111827; font-size: 22px; font-weight: 600; letter-spacing: -0.01em;">New device login</h2>

              <p style="margin: 0 0 16px; color: #4b5563; font-size: 16px; line-height: 1.6;">Hi ${name},</p>

              <p style="margin: 0 0 24px; color: #4b5563; font-size: 16px; line-height: 1.6;">
                We detected a sign-in to your ShouldISay account from a new device or browser.
              </p>

              <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="background: #f9fafb; border-radius: 8px; border: 1px solid #e5e7eb;">
                <tr>
                  <td style="padding: 20px;">
                    <table role="presentation" cellspacing="0" cellpadding="0" width="100%">
                      <tr>
                        <td style="width: 40px; vertical-align: top;">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="10"></circle>
                            <path d="M12 8v4"></path>
                            <path d="M12 16h.01"></path>
                          </svg>
                        </td>
                        <td style="padding-left: 12px;">
                          <table role="presentation" cellspacing="0" cellpadding="0" width="100%">
                            <tr>
                              <td style="padding: 4px 0; color: #374151; font-size: 14px;">
                                <strong>Device:</strong> ${deviceInfo.browser} on ${deviceInfo.os}
                              </td>
                            </tr>
                            <tr>
                              <td style="padding: 4px 0; color: #374151; font-size: 14px;">
                                <strong>Type:</strong> ${deviceInfo.deviceType}
                              </td>
                            </tr>
                            <tr>
                              <td style="padding: 4px 0; color: #374151; font-size: 14px;">
                                <strong>IP Address:</strong> ${deviceInfo.ipAddress}
                              </td>
                            </tr>
                            <tr>
                              <td style="padding: 4px 0; color: #374151; font-size: 14px;">
                                <strong>Time:</strong> ${deviceInfo.timestamp}
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <p style="margin: 24px 0 0; color: #4b5563; font-size: 16px; line-height: 1.6;">
                If this was you, you can safely ignore this email. If you don't recognize this login,
                please secure your account immediately:
              </p>

              <table role="presentation" cellspacing="0" cellpadding="0" width="100%">
                <tr>
                  <td style="text-align: center; padding: 16px 0 24px;">
                    <a href="${baseUrl}/dashboard/settings" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 16px; font-weight: 600; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.4);">
                      Review Active Sessions
                    </a>
                  </td>
                </tr>
              </table>

              <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="background: #fef3c7; border-radius: 8px; border: 1px solid #fde68a;">
                <tr>
                  <td style="padding: 16px;">
                    <table role="presentation" cellspacing="0" cellpadding="0" width="100%">
                      <tr>
                        <td style="width: 24px; vertical-align: top;">
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="10"></circle>
                            <path d="M12 8v4"></path>
                            <path d="M12 16h.01"></path>
                          </svg>
                        </td>
                        <td style="padding-left: 12px; color: #92400e; font-size: 14px; line-height: 1.6;">
                          <strong>Not you?</strong> Change your password and revoke all other sessions from the Settings page.
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding: 24px 32px; background: #f9fafb; border-top: 1px solid #e5e7eb; text-align: center;">
              <p style="margin: 0 0 8px; color: #9ca3af; font-size: 13px; line-height: 1.6;">
                Need help? <a href="${baseUrl}/contact" style="color: #f59e0b; text-decoration: none;">Contact support</a>
              </p>
              <p style="margin: 0; color: #9ca3af; font-size: 12px; line-height: 1.6;">
                © ${new Date().getFullYear()} ShouldISay. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}