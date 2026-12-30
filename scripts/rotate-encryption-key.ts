// scripts/rotate-encryption-key.ts
// Re-encrypts all TOTP secrets with a new ENCRYPTION_KEY
//
// Usage:
//   OLD_ENCRYPTION_KEY=<old-key> NEW_ENCRYPTION_KEY=<new-key> npx tsx scripts/rotate-encryption-key.ts
//
// This script:
// 1. Reads all users with twoFactorSecret set
// 2. Decrypts each secret with OLD_ENCRYPTION_KEY
// 3. Re-encrypts with NEW_ENCRYPTION_KEY
// 4. Saves the re-encrypted secret back to the database
//
// Run this BEFORE removing the old ENCRYPTION_KEY from the environment.

import { prisma } from "@/lib/db";
import {
  decryptSecret,
  encryptSecret,
  getEncryptionKey,
} from "@/lib/totp";

const OLD_KEY = process.env.OLD_ENCRYPTION_KEY as string;
const NEW_KEY = process.env.NEW_ENCRYPTION_KEY as string;

if (!OLD_KEY || !NEW_KEY) {
  console.error(
    "ERROR: OLD_ENCRYPTION_KEY and NEW_ENCRYPTION_KEY environment variables are required"
  );
  process.exit(1);
}

async function main() {
  console.log("[ROTATE] Fetching users with TOTP secrets...");

  const users = await prisma.user.findMany({
    where: {
      twoFactorSecret: { not: null },
      twoFactorEnabled: true,
    },
    select: { id: true, email: true, twoFactorSecret: true },
  });

  console.log(`[ROTATE] Found ${users.length} user(s) with TOTP secrets.`);

  let rotated = 0;
  let failed = 0;

  for (const user of users) {
    if (!user.twoFactorSecret) continue;

    try {
      // Decrypt with old key
      const secret = decryptSecret(user.twoFactorSecret, OLD_KEY);

      // Re-encrypt with new key
      const reEncrypted = encryptSecret(secret, NEW_KEY);

      // Save back to database
      await prisma.user.update({
        where: { id: user.id },
        data: { twoFactorSecret: reEncrypted },
      });

      rotated++;
      console.log(`[ROTATE] Re-encrypted TOTP secret for user ${user.email}`);
    } catch (err) {
      failed++;
      console.error(`[ROTATE] Failed to re-encrypt for user ${user.email}:`, err);
    }
  }

  console.log(`\n[ROTATE] Complete: ${rotated} rotated, ${failed} failed.`);

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("[ROTATE] Fatal error:", err);
  process.exit(1);
});
