# Deployment & Infrastructure Guide

ShouldISay production deployment infrastructure, including blue-green deployments,
feature flags, backup strategy, and disaster recovery procedures.

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Environment Variables](#environment-variables)
3. [CI/CD Pipeline](#ci-cd-pipeline)
4. [Staging Environment](#staging-environment)
5. [Blue-Green Deployment](#blue-green-deployment)
6. [Feature Flags](#feature-flags)
7. [Backup Strategy](#backup-strategy)
8. [Disaster Recovery](#disaster-recovery)
9. [Health Endpoints](#health-endpoints)

---

## Architecture Overview

The application is deployed as a Docker container using a multi-stage build:

- **Dockerfile**: 3-stage build (deps → builder → runner) with standalone Next.js output
- **Runtime**: Non-root user (`nextjs`), Node.js 20-alpine
- **Database**: PostgreSQL 16-alpine with connection pooling (max 20 connections)
- **Cache**: Redis 7-alpine (optional, falls back to in-memory)
- **Orchestration**: Docker Compose for self-hosted, GitHub Actions for CI/CD

```
┌─────────────────┐      ┌─────────────────┐
│   GitHub Actions│─────▶│  GHCR Registry  │
└─────────────────┘      └─────────────────┘
       │                       │
       ▼                       ▼
┌─────────────────┐      ┌─────────────────┐
│   Staging       │      │   Production    │
│  (develop branch│      │   (main branch) │
└─────────────────┘      └─────────────────┘
```

---

## Environment Variables

Copy `.env.example` to `.env` and fill in production values:

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `NEXTAUTH_SECRET` | Yes | NextAuth secret (min 32 chars) |
| `NEXTAUTH_URL` | Yes | Public URL of the app |
| `GITHUB_ID` / `GITHUB_SECRET` | No | GitHub OAuth |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | No | Google OAuth |
| `STRIPE_SECRET_KEY` | No* | Stripe secret key (required for billing) |
| `STRIPE_PUBLISHABLE_KEY` | No* | Stripe publishable key |
| `STRIPE_WEBHOOK_SECRET` | No | Stripe webhook secret |
| `STRIPE_*_PRICE_ID` | No | Stripe price IDs for subscription tiers |
| `ADMIN_EMAILS` | No | Comma-separated admin emails |
| `ML_MOCK_MODE` | No | Set `true` to skip model loading (testing) |
| `ONNX_MODEL_PATH` | No | Path to ONNX models (default: `./models`) |
| `REDIS_URL` | No | Redis URL (falls back to in-memory) |
| `FF_<FLAG_NAME>` | No | Feature flag override (e.g. `FF_ML_CROSS_ENCODER=true`) |
| `S3_BUCKET` | No | S3 bucket for offsite backups |
| `S3_REGION` | No | S3 region (default: `us-east-1`) |

\* Stripe variables are required if billing/monetization is enabled.

---

## CI/CD Pipeline

The pipeline (`.github/workflows/ci.yml`) has the following jobs:

| Job | Trigger | Description |
|-----|---------|-------------|
| `lint-and-test` | push/PR | Lint, type-check, unit tests, integration tests |
| `build` | push to main/develop | Build and push Docker image to GHCR |
| `deploy-preview` | PR | Build image for PR preview (no push) |
| `deploy-staging` | push to develop | Deploy to staging environment |
| `deploy-production` | push to main | Blue-green deploy to production |

All jobs run on `ubuntu-latest` GitHub-hosted runners. The `lint-and-test` job has a 15-minute timeout.

**Required repository secrets:**
- `STAGING_SSH_KEY`, `STAGING_HOST`, `STAGING_USER` — for staging deployment
- `PROD_SSH_KEY`, `PROD_HOST`, `PROD_USER` — for production deployment

---

## Staging Environment

Staging is deployed from the `develop` branch. It mirrors production as closely as possible
to catch environment-specific issues before they reach production.

### Setting up staging

1. Create a staging server with Docker and Docker Compose
2. Add the following GitHub repository secrets:
   - `STAGING_SSH_KEY` — SSH private key for the staging server
   - `STAGING_HOST` — Staging server hostname/IP
   - `STAGING_USER` — SSH user on the staging server
3. Push to `develop` branch to trigger the `deploy-staging` job

The staging deployment currently places a placeholder in the workflow. Replace the placeholder
in `.github/workflows/ci.yml` with your actual staging deployment commands (e.g.,
`docker-compose -f docker-compose.prod.yml pull && docker-compose -f docker-compose.prod.yml up -d`).

---

## Blue-Green Deployment

Production uses blue-green deployment for zero-downtime releases. Two identical environments
(blue and green) run side by side; only one receives traffic at a time.

### Procedure

1. **Detect active color** — Read from `/tmp/shouldisay-active-color` (defaults to `blue`)
2. **Start inactive color** — Pull the new image and start the inactive color container
3. **Health check** — Wait for the new color to pass `/api/health/live` (30s interval, 30 attempts)
4. **Switch traffic** — Update the active color file (and reverse proxy upstream if applicable)
5. **Stop old color** — Stop and remove the previous color container

### Running manually

```bash
./scripts/blue-green-deploy.sh ghcr.io/shouldisay/shouldisay:abc123 docker-compose.prod.yml
```

### In CI/CD

The `deploy-production` job calls the blue-green script on push to `main`. Configure
`PROD_SSH_KEY`, `PROD_HOST`, and `PROD_USER` secrets, then replace the placeholder
in `.github/workflows/ci.yml` with:

```bash
ssh -i "$PROD_SSH_KEY" "$PROD_USER@$PROD_HOST" \
  "cd /app && ./scripts/blue-green-deploy.sh ${REGISTRY}/${IMAGE_NAME}:${{ github.sha }} docker-compose.prod.yml"
```

### Rollback

To rollback, simply re-run the script with the previous image tag, or switch the active
color file back and restart the old container.

---

## Feature Flags

Feature flags enable gradual rollout of new functionality. Flags are defined in
`src/lib/feature-flags.ts` and resolved in this order:

1. **Environment variable override**: `FF_<FLAG_NAME>="true"` or `"false"`
2. **Percentage-based rollout**: Deterministic hash of `userId`/`sessionId`
3. **Default enabled state**: From the flag registry

### Adding a new flag

1. Add the flag name to the `FeatureFlagName` type
2. Add a config entry to `FEATURE_FLAGS` in `src/lib/feature-flags.ts`
3. Use `isFeatureEnabled("flag-name")` in server code
4. Use `isFeatureEnabledForRequest(flagName, headers)` in API routes

### Gradual rollout example

To roll out `ml-cross-encoder` to 10% of users:

```ts
// In FEATURE_FLAGS:
"ml-cross-encoder": {
  defaultEnabled: true,
  rolloutPercentage: 10,
  productionSafe: false,
},
```

Or override via environment variable:
```
FF_ML_CROSS_ENCODER=true
```

### Viewing all flags

Use `getAllFeatureFlags({ userId, sessionId })` to get the resolved state of every flag
for debugging or admin UI.

---

## Backup Strategy

### Database backups

The `scripts/backup-db.ts` script creates compressed logical backups of the PostgreSQL
database using `pg_dump`.

#### Running a backup

```bash
# Set required environment variables
export DATABASE_URL="postgresql://user:pass@host:5432/db"

# Run backup (outputs to backups/shouldisay-YYYY-MM-DDTHH-MM-SS.sql.gz)
npx tsx scripts/backup-db.ts

# Specify output file
npx tsx scripts/backup-db.ts ./backups/manual-backup.sql.gz
```

#### Offsite storage (S3)

Set `S3_BUCKET` and `S3_REGION` to upload backups to S3 automatically after creation.

#### Retention

Old local backups are cleaned up automatically based on `BACKUP_RETENTION_DAYS` (default: 7 days).

### What to back up

| Item | Method | Frequency |
|------|--------|-----------|
| PostgreSQL database | `scripts/backup-db.ts` (pg_dump + gzip) | Daily (cron) |
| ONNX ML models | Volume backup or re-download from Hugging Face | On model update |
| Application config | `.env` file (store in secret manager) | On change |
| Uploaded avatars | Volume backup | Daily |

### Recommended cron schedule

Add to your server's crontab:

```cron
# Daily database backup at 2 AM
0 2 * * * cd /app && DATABASE_URL=... npx tsx scripts/backup-db.ts
```

---

## Disaster Recovery

### Scenario: Database corruption or data loss

1. Stop the application: `docker compose -f docker-compose.prod.yml stop app`
2. Restore from the most recent backup:
   ```bash
   gunzip < backups/shouldisay-YYYY-MM-DDTHH-MM-SS.sql.gz | \
     psql -h <host> -p <port> -U <user> -d <database>
   ```
3. Run Prisma migrations to ensure schema is up to date:
   ```bash
   npx prisma migrate deploy
   ```
4. Restart the application: `docker compose -f docker-compose.prod.yml up -d`

### Scenario: Complete server loss

1. Provision a new server with Docker and Docker Compose
2. Copy `.env` and `docker-compose.prod.yml` from secure storage
3. Restore the database from the latest S3 or local backup
4. Run `npx prisma migrate deploy`
5. Start the application: `docker compose -f docker-compose.prod.yml up -d`
6. Verify health: `curl http://localhost:3000/api/health/ready`

### Scenario: Bad deployment (regression)

1. Rollback using blue-green: switch active color back to previous version
2. Or re-run `blue-green-deploy.sh` with the previous stable image tag
3. Investigate the issue in staging before re-deploying

### Scenario: ML models unavailable

The health endpoint (`/api/health`) reports model status. If models are degraded or unhealthy:
- The system falls back to rule-based heuristic analysis
- The `/api/health/ready` endpoint returns 200 (models are optional)
- Investigate model loading logs and model file integrity

### RTO and RPO targets

| Metric | Target |
|--------|--------|
| RTO (Recovery Time Objective) | < 30 minutes |
| RPO (Recovery Point Objective) | < 24 hours (daily backups) |

---

## Secrets Rotation

### Rotating Application Secrets

ShouldISay uses several categories of secrets that should be rotated on a regular schedule:

| Secret Type | Rotation Frequency | Method |
|-------------|-------------------|--------|
| `NEXTAUTH_SECRET` | Every 90 days | Update env var, restart app |
| `ENCRYPTION_KEY` | Every 90 days | Update env var, re-encrypt TOTP secrets |
| `STRIPE_SECRET_KEY` | Every 90 days | Stripe dashboard → Developers → API keys |
| `STRIPE_WEBHOOK_SECRET` | Every 90 days | Stripe dashboard → Developers → Webhooks |
| `RESEND_API_KEY` | Every 90 days | Resend dashboard → API Keys |
| `DATABASE_URL` password | Every 90 days | Database admin, update connection string |
| GitHub repository secrets | Every 90 days | GitHub repo Settings → Secrets and variables |
| SSH deploy keys | Every 180 days | Generate new key, update server + GitHub secret |

### Rotation Procedure

1. **Generate new secret** — Create the new value (e.g., `openssl rand -base64 32` for `NEXTAUTH_SECRET`)
2. **Update in secret manager** — Add the new secret to your secret manager or GitHub repository secrets
3. **Deploy updated environment** — Deploy the new environment variables to staging first
4. **Verify staging** — Confirm the app starts and health endpoints respond
5. **Rotate production** — Deploy to production via blue-green deployment
6. **Re-encrypt data if needed** — For `ENCRYPTION_KEY` rotation, re-encrypt all TOTP secrets with the new key
7. **Revoke old secret** — Remove the old value from the secret manager after confirming stability

### `ENCRYPTION_KEY` Rotation (Special Case)

The `ENCRYPTION_KEY` is used to encrypt TOTP secrets in the database. Rotating it requires re-encrypting existing secrets:

```bash
# 1. Set both old and new keys temporarily
export OLD_ENCRYPTION_KEY="<old-key>"
export NEW_ENCRYPTION_KEY="<new-key>"

# 2. Run re-encryption script
npx tsx scripts/rotate-encryption-key.ts
```

The re-encryption script decrypts all TOTP secrets with the old key and re-encrypts them with the new key. Run this before removing the old key from the environment.

### Emergency Rotation

If a secret is suspected compromised:

1. **Immediately revoke** the compromised secret (e.g., Stripe API key in Stripe dashboard)
2. **Generate a new secret** and deploy it via the rotation procedure above
3. **Force all sessions to expire** — Set `NEXTAUTH_SECRET` to a new value to invalidate all JWT sessions
4. **Review audit logs** — Check `src/lib/audit.ts` for suspicious activity before and after the compromise
5. **Notify affected users** — If user data may have been exposed, send breach notification emails

---

## Health Endpoints

| Endpoint | Purpose | Returns 200 when |
|----------|---------|------------------|
| `/api/health/live` | Liveness probe (K8s restart decision) | App process is running |
| `/api/health/ready` | Readiness probe (traffic routing) | All required dependencies healthy (DB) |
| `/api/health` | Comprehensive health | Full dependency status + ML model info |

Configure your orchestrator (Kubernetes, Docker Swarm, etc.) to use:
- `live` for liveness probes (restart container if dead)
- `ready` for readiness probes (stop sending traffic if not ready)
