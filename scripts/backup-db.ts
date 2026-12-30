// scripts/backup-db.ts
// PostgreSQL backup script for ShouldISay
//
// Usage:
//   npx tsx scripts/backup-db.ts [output-file]
//
// Environment variables:
//   DATABASE_URL          - PostgreSQL connection string (required)
//   BACKUP_RETENTION_DAYS - Days to keep local backups (default: 7)
//   S3_BUCKET             - S3 bucket for offsite backups (optional)
//   S3_REGION             - S3 region (default: us-east-1)
//
// The script:
// 1. Connects to PostgreSQL and creates a logical backup using pg_dump
// 2. Compresses the backup with gzip
// 3. Optionally uploads to S3 for offsite storage
// 4. Cleans up old local backups based on retention policy

import { execSync } from "child_process";
import { readdirSync, statSync, unlinkSync } from "fs";
import { join } from "path";

const DATABASE_URL = process.env.DATABASE_URL;
const BACKUP_RETENTION_DAYS = parseInt(process.env.BACKUP_RETENTION_DAYS ?? "7", 10);
const S3_BUCKET = process.env.S3_BUCKET;
const S3_REGION = process.env.S3_REGION ?? "us-east-1";

const BACKUP_DIR = join(process.cwd(), "backups");
const TIMESTAMP = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const DEFAULT_OUTPUT = join(BACKUP_DIR, `shouldisay-${TIMESTAMP}.sql.gz`);
const OUTPUT_FILE = process.argv[2] ?? DEFAULT_OUTPUT;

if (!DATABASE_URL) {
  console.error("ERROR: DATABASE_URL environment variable is required");
  process.exit(1);
}

// Parse DATABASE_URL to extract connection details for pg_dump
// Format: postgresql://user:password@host:port/dbname?schema=public
function parseDbUrl(url: string) {
  const match = url.match(/postgresql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/([^?]+)/);
  if (!match) {
    throw new Error(`Cannot parse DATABASE_URL: ${url}`);
  }
  return {
    user: match[1],
    password: match[2],
    host: match[3],
    port: match[4],
    database: match[5],
  };
}

function ensureBackupDir() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("fs").mkdirSync(BACKUP_DIR, { recursive: true });
  } catch {
    // Directory may already exist
  }
}

function cleanupOldBackups() {
  console.log(`[BACKUP] Cleaning up backups older than ${BACKUP_RETENTION_DAYS} days...`);
  const cutoff = Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000;

  let removed = 0;
  try {
    const files = readdirSync(BACKUP_DIR);
    for (const file of files) {
      const filePath = join(BACKUP_DIR, file);
      try {
        const stat = statSync(filePath);
        if (stat.isFile() && stat.mtimeMs < cutoff) {
          unlinkSync(filePath);
          console.log(`[BACKUP] Removed old backup: ${file}`);
          removed++;
        }
      } catch (err) {
        console.warn(`[BACKUP] Could not process ${file}:`, err);
      }
    }
  } catch (err) {
    console.warn("[BACKUP] Could not list backup directory:", err);
  }
  console.log(`[BACKUP] Removed ${removed} old backup(s).`);
}

async function uploadToS3(filePath: string) {
  if (!S3_BUCKET) {
    console.log("[BACKUP] S3_BUCKET not set, skipping offsite upload.");
    return;
  }

  const parts = filePath.split("/");
  const fileName = parts[parts.length - 1] ?? "backup.sql.gz";
  const s3Key = `backups/shouldisay/${fileName}`;

  console.log(`[BACKUP] Uploading to S3: s3://${S3_BUCKET}/${s3Key}...`);

  try {
    // Use AWS CLI if available; falls back gracefully if not installed
    execSync(`aws s3 cp "${filePath}" "s3://${S3_BUCKET}/${s3Key}" --region ${S3_REGION}`, {
      stdio: ["pipe", "pipe", "pipe"],
    });
    console.log("[BACKUP] Upload to S3 complete.");
  } catch (err) {
    console.error("[BACKUP] S3 upload failed:", err);
    // Don't fail the entire backup if S3 upload fails - local backup exists
  }
}

async function main() {
  ensureBackupDir();

  const dbUrl = DATABASE_URL as string;
  const { user, password, host, port, database } = parseDbUrl(dbUrl);

  console.log(`[BACKUP] Starting backup of ${database}@${host}:${port}...`);
  console.log(`[BACKUP] Output: ${OUTPUT_FILE}`);

  // Set PGPASSWORD for pg_dump
  const env = { ...process.env, PGPASSWORD: password };

  try {
    // Use pg_dump to create the backup, pipe through gzip
    execSync(
      `pg_dump -h ${host} -p ${port} -U ${user} -d ${database} --no-owner --no-privileges --verbose | gzip > "${OUTPUT_FILE}"`,
      {
        env,
        stdio: ["pipe", "pipe", "pipe"],
        maxBuffer: 1024 * 1024 * 1024, // 1GB buffer for large databases
      }
    );

    // Verify the backup file exists and has content
    const fs = await import("fs");
    const stat = fs.statSync(OUTPUT_FILE);
    if (stat.size === 0) {
      throw new Error("Backup file is empty - pg_dump may have failed");
    }

    const sizeMB = (stat.size / (1024 * 1024)).toFixed(2);
    console.log(`[BACKUP] Backup complete: ${OUTPUT_FILE} (${sizeMB} MB)`);

    // Upload to S3 if configured
    await uploadToS3(OUTPUT_FILE);

    // Clean up old backups
    cleanupOldBackups();

    console.log("[BACKUP] All done.");
  } catch (err) {
    console.error("[BACKUP] Backup failed:", err);
    process.exit(1);
  }
}

main();
