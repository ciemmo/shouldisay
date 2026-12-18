// src/lib/totp.ts
// TOTP (Time-based One-Time Password) utilities for 2FA
// RFC 6238 compliant implementation using Web Crypto API

import { createCipheriv, createDecipheriv, randomBytes, createHash } from "crypto";

/**
 * Generate a random base32 secret for TOTP
 * Returns a 20-byte (160-bit) secret encoded in base32
 */
export function generateTOTPSecret(): string {
  const buffer = randomBytes(20); // 160 bits as per RFC 4226
  return base32Encode(buffer);
}

/**
 * Encode bytes to base32 (RFC 4648, no padding)
 */
function base32Encode(buffer: Buffer): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let output = "";

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;

    while (bits >= 5) {
      output += alphabet[(value >> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += alphabet[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Decode base32 to bytes
 */
function base32Decode(str: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const cleanStr = str.replace(/\s/g, "").toUpperCase();
  const bits: number[] = [];

  for (const char of cleanStr) {
    const index = alphabet.indexOf(char);
    if (index === -1) {
      throw new Error(`Invalid base32 character: ${char}`);
    }
    bits.push(...[(index >> 4) & 1, (index >> 3) & 1, (index >> 2) & 1, (index >> 1) & 1, index & 1]);
  }

  const bytes: number[] = [];
  for (let i = 0; i + 7 < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) {
      byte = (byte << 1) | bits[i + j];
    }
    bytes.push(byte);
  }

  return Buffer.from(bytes);
}

/**
 * Generate TOTP code from secret
 * @param secret - Base32 encoded secret
 * @param timeStep - Time step in seconds (default 30)
 * @param digits - Number of digits (default 6)
 * @param algorithm - Hash algorithm (default SHA-1)
 * @param timestamp - Custom timestamp (default now)
 */
export function generateTOTP(
  secret: string,
  timeStep = 30,
  digits = 6,
  algorithm = "SHA-1",
  timestamp = Date.now()
): string {
  const key = base32Decode(secret);
  const counter = Math.floor(timestamp / 1000 / timeStep);
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter), 0);

  // HMAC using crypto.subtle (Web Crypto API compatible)
  const hmac = createHmac(algorithm, key);
  hmac.update(counterBuffer);
  const hash = hmac.digest();

  // Dynamic truncation (RFC 4226)
  const offset = hash[hash.length - 1] & 0xf;
  const code = ((hash[offset] & 0x7f) << 24) |
    ((hash[offset + 1] & 0xff) << 16) |
    ((hash[offset + 2] & 0xff) << 8) |
    (hash[offset + 3] & 0xff);

  const mod = 10 ** digits;
  return (code % mod).toString().padStart(digits, "0");
}

/**
 * Create HMAC using Node.js crypto (for server-side)
 */
function createHmac(algorithm: string, key: Buffer) {
  const crypto = require("crypto");
  return crypto.createHmac(algorithm.toLowerCase().replace("-", ""), key);
}

/**
 * Verify TOTP code with time drift tolerance
 * @param secret - Base32 encoded secret
 * @param code - 6-digit code to verify
 * @param window - Number of time steps to check before/after (default 1 = ±30s)
 */
export function verifyTOTP(
  secret: string,
  code: string,
  window = 1,
  timeStep = 30,
  digits = 6,
  algorithm = "SHA-1"
): boolean {
  const now = Date.now();

  for (let i = -window; i <= window; i++) {
    const timestamp = now + i * timeStep * 1000;
    const expected = generateTOTP(secret, timeStep, digits, algorithm, timestamp);
    if (timingSafeEqual(expected, code)) {
      return true;
    }
  }
  return false;
}

/**
 * Timing-safe string comparison
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Generate backup codes for 2FA recovery
 * @param count - Number of codes to generate (default 10)
 * @param length - Length of each code (default 8)
 */
export function generateBackupCodes(count = 10, length = 8): string[] {
  const codes: string[] = [];
  const charset = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // No confusing chars

  for (let i = 0; i < count; i++) {
    let code = "";
    const bytes = randomBytes(length);
    for (let j = 0; j < length; j++) {
      code += charset[bytes[j] % charset.length];
    }
    // Format as XXXX-XXXX
    code = code.slice(0, 4) + "-" + code.slice(4);
    codes.push(code);
  }
  return codes;
}

/**
 * Hash backup codes for storage (using bcrypt would be better but this works)
 */
export async function hashBackupCodes(codes: string[]): Promise<string[]> {
  const crypto = require("crypto");
  return codes.map(code => {
    const salt = randomBytes(16);
    const hash = crypto.pbkdf2Sync(code, salt, 100000, 32, "sha256");
    return salt.toString("hex") + ":" + hash.toString("hex");
  });
}

/**
 * Verify a backup code against hashed codes
 */
export async function verifyBackupCode(code: string, hashedCodes: string[]): Promise<{ valid: boolean; remainingCodes: string[] }> {
  const crypto = require("crypto");

  for (let i = 0; i < hashedCodes.length; i++) {
    const [saltHex, hashHex] = hashedCodes[i].split(":");
    const salt = Buffer.from(saltHex, "hex");
    const hash = Buffer.from(hashHex, "hex");

    const computedHash = crypto.pbkdf2Sync(code, salt, 100000, 32, "sha256");
    if (timingSafeEqualBuffer(computedHash, hash)) {
      // Remove used code
      const remaining = [...hashedCodes];
      remaining.splice(i, 1);
      return { valid: true, remainingCodes: remaining };
    }
  }
  return { valid: false, remainingCodes: hashedCodes };
}

function timingSafeEqualBuffer(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a[i] ^ b[i];
  }
  return result === 0;
}

/**
 * Generate otpauth:// URI for QR code
 * @param secret - Base32 secret
 * @param email - User email/account name
 * @param issuer - App name (default "ShouldISay")
 */
export function generateOTPAuthURI(secret: string, email: string, issuer = "ShouldISay"): string {
  const label = `${issuer}:${email}`.replace(/:/g, "%3A");
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/**
 * Encrypt sensitive data (like TOTP secret) for database storage
 * Uses AES-256-GCM with a key derived from environment variable
 */
export function encryptSecret(secret: string, encryptionKey: string): string {
  const iv = randomBytes(12); // 96-bit IV for GCM
  const key = createHash("sha256").update(encryptionKey).digest();

  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Format: iv:authTag:encrypted (all hex)
  return iv.toString("hex") + ":" + authTag.toString("hex") + ":" + encrypted.toString("hex");
}

/**
 * Decrypt secret from database storage
 */
export function decryptSecret(encryptedData: string, encryptionKey: string): string {
  const [ivHex, authTagHex, encryptedHex] = encryptedData.split(":");
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const encrypted = Buffer.from(encryptedHex, "hex");
  const key = createHash("sha256").update(encryptionKey).digest();

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);

  return decrypted.toString("utf8");
}

/**
 * Get encryption key from environment or generate warning
 */
export function getEncryptionKey(): string {
  const key = process.env.ENCRYPTION_KEY;
  if (!key) {
    console.warn("[TOTP] ENCRYPTION_KEY not set in environment! Using fallback (NOT SECURE FOR PRODUCTION)");
    return "fallback-key-change-in-production-32chars!!";
  }
  if (key.length < 32) {
    console.warn("[TOTP] ENCRYPTION_KEY should be at least 32 characters");
  }
  return key;
}