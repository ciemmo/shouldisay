---
name: phase-11-2-security-hardening-complete
description: Phase 11.2 Security Hardening fully implemented and verified
---

Phase 11.2 Security Hardening fully implemented and verified.

**Files created:**
- `src/middleware.ts` — Security headers middleware applied to all responses (pages + API routes):
  - Content-Security-Policy (frame-ancestors 'none', base-uri 'self', form-action 'self', upgrade-insecure-requests in prod)
  - Strict-Transport-Security (HSTS: max-age=31536000, includeSubDomains, preload — production only)
  - X-Frame-Options: DENY (clickjacking protection)
  - X-Content-Type-Options: nosniff (MIME sniffing protection)
  - Referrer-Policy: strict-origin-when-cross-origin
  - Permissions-Policy (disables camera, microphone, geolocation, payment, USB, motion sensors)
  - X-XSS-Protection: 1; mode=block
  - Removes X-Powered-By header
- `.github/dependabot.yml` — Automated dependency scanning (weekly npm + GitHub Actions updates, PRs auto-created, major versions require manual review)
- `PENETRATION_TESTING.md` — Comprehensive penetration testing checklist (10 categories: auth, 2FA, authorization, injection, rate limiting, security headers, audit logging, data protection, API security, infrastructure)
- `scripts/rotate-encryption-key.ts` — TOTP secret re-encryption script for ENCRYPTION_KEY rotation

**Files modified:**
- `DEPLOYMENT.md` — Added "Secrets Rotation" section with rotation frequency table, step-by-step procedure, ENCRYPTION_KEY special case, emergency rotation procedure

**Verification:**
- `tsc --noEmit`: 0 errors ✅
- `eslint`: 0 errors ✅ (warnings don't fail CI)
- Unit tests: 230 passed ✅
- Integration tests: 65 passed ✅

**Why:** Phase 11.2 Security Hardening from the plan: security headers, dependency scanning, penetration testing checklist, secrets rotation procedure.

**How to apply:** Security headers are automatic via Next.js middleware. Dependabot creates PRs weekly. Run penetration testing checklist before production releases. Rotate secrets per DEPLOYMENT.md schedule using rotate-encryption-key.ts for ENCRYPTION_KEY rotation.
