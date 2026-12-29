// src/app/api/auth/forgot-password/route.ts
// Forgot password - sends reset link via email using Resend

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import crypto from "crypto";
import { Resend } from "resend";
import { rateLimitMiddleware, RATE_LIMITS } from "@/lib/rate-limit";

function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured");
  }
  return new Resend(apiKey);
}

const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "ShouldISay <noreply@shouldisay.app>";

export async function POST(request: NextRequest) {
  try {
    // Rate limiting: 3 password reset requests per 15 minutes per IP
    const rateLimit = await rateLimitMiddleware(request, RATE_LIMITS.FORGOT_PASSWORD, "ip");
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many password reset requests. Please try again later." },
        { status: 429, headers: { "Retry-After": Math.ceil((rateLimit.resetTime - Date.now()) / 1000).toString() } }
      );
    }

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
      select: { id: true, email: true, passwordHash: true, name: true },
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

    // Send email with reset link
    const baseUrl = process.env.NEXTAUTH_URL || "http://localhost:3000";
    const resetUrl = `${baseUrl}/reset-password?token=${resetToken}`;

    const emailHtml = generateResetEmail({
      name: user.name || "there",
      resetUrl,
      expiresIn: "1 hour",
      baseUrl,
    });

    try {
      const resend = getResendClient();
      await resend.emails.send({
        from: FROM_EMAIL,
        to: user.email,
        subject: "Reset your ShouldISay password",
        html: emailHtml,
      });
      console.log(`[Password Reset] Email sent to ${user.email}`);
    } catch (emailError) {
      console.error("[Password Reset] Failed to send email:", emailError);
      // Don't expose email failure to user (security)
      // In production, you might want to alert admins
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Forgot password error:", error);
    return NextResponse.json(
      { error: "Failed to process request" },
      { status: 500 }
    );
  }
}

interface ResetEmailData {
  name: string;
  resetUrl: string;
  expiresIn: string;
  baseUrl: string;
}

function generateResetEmail({ name, resetUrl, expiresIn, baseUrl }: ResetEmailData): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset your ShouldISay password</title>
</head>
<body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
    <tr>
      <td>
        <!-- Card -->
        <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="background: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.07); overflow: hidden;">
          <!-- Header -->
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

          <!-- Content -->
          <tr>
            <td style="padding: 32px;">
              <h2 style="margin: 0 0 16px; color: #111827; font-size: 22px; font-weight: 600; letter-spacing: -0.01em;">Reset your password</h2>

              <p style="margin: 0 0 16px; color: #4b5563; font-size: 16px; line-height: 1.6;">Hi ${name},</p>

              <p style="margin: 0 0 24px; color: #4b5563; font-size: 16px; line-height: 1.6;">
                We received a request to reset your password for your ShouldISay account.
                Click the button below to create a new password:
              </p>

              <!-- CTA Button -->
              <table role="presentation" cellspacing="0" cellpadding="0" width="100%">
                <tr>
                  <td style="text-align: center; padding: 8px 0 24px;">
                    <a href="${resetUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-size: 16px; font-weight: 600; box-shadow: 0 4px 14px rgba(245, 158, 11, 0.4); transition: all 0.2s ease;">
                      Reset Password
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 8px; color: #6b7280; font-size: 14px; line-height: 1.6;">
                Or copy and paste this link into your browser:
              </p>
              <p style="margin: 0 0 24px; padding: 12px 16px; background: #f9fafb; border-radius: 8px; color: #374151; font-size: 13px; font-family: monospace; word-break: break-all; border: 1px solid #e5e7eb;">
                ${resetUrl}
              </p>

              <!-- Info box -->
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
                          <strong>This link expires in ${expiresIn}.</strong> For security, it can only be used once.
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <p style="margin: 24px 0 0; color: #6b7280; font-size: 14px; line-height: 1.6;">
                If you didn't request this, you can safely ignore this email. Your password won't change unless you click the link above.
              </p>
            </td>
          </tr>

          <!-- Footer -->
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