# Penetration Testing Checklist — ShouldISay

This checklist covers security testing for the ShouldISay application. It should be run before each production release and after any significant security-related change.

## 1. Authentication & Session Management

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 1.1 | Login with valid credentials | User authenticated, JWT session created | ☐ |
| 1.2 | Login with invalid password | 401 Unauthorized, failed attempt logged | ☐ |
| 1.3 | Login after 5 failed attempts | Account locked for 15 minutes | ☐ |
| 1.4 | Login with valid credentials on locked account | 403 Forbidden until lockout expires | ☐ |
| 1.5 | Session expiration after 30 days | Session invalid, user redirected to login | ☐ |
| 1.6 | Logout invalidates session | JWT cleared, subsequent requests 401 | ☐ |
| 1.7 | Concurrent session limits per tier | Free tier limited to 3 sessions, Pro/Premium higher | ☐ |
| 1.8 | OAuth login (GitHub/Google) | User authenticated via provider, account created/linked | ☐ |
| 1.9 | Registration with weak password (< 8 chars) | Rejected with validation error | ☐ |
| 1.10 | Registration with existing email | Error: "Email already registered" | ☐ |

## 2. Two-Factor Authentication (2FA)

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 2.1 | Enable 2FA with valid TOTP code | 2FA enabled, backup codes generated | ☐ |
| 2.2 | Enable 2FA with invalid code | Error: "Invalid code", 2FA not enabled | ☐ |
| 2.3 | Login with 2FA enabled, no code | Error: "2FA_REQUIRED" | ☐ |
| 2.4 | Login with 2FA enabled, valid TOTP | User authenticated | ☐ |
| 2.5 | Login with 2FA enabled, valid backup code | User authenticated, code consumed | ☐ |
| 2.6 | Login with 2FA enabled, used backup code | Error: "Invalid backup code" | ☐ |
| 2.7 | Disable 2FA with valid code + password | 2FA disabled, secret cleared | ☐ |
| 2.8 | Disable 2FA with wrong password | Error: "Invalid password" | ☐ |
| 2.9 | Disable 2FA with wrong TOTP code | Error: "Invalid code" | ☐ |
| 2.10 | Regenerate backup codes | Old codes invalidated, new codes generated | ☐ |

## 3. Authorization & Access Control

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 3.1 | Access `/api/analyze` without auth | 401 Unauthorized | ☐ |
| 3.2 | Access admin routes without admin role | 403 Forbidden | ☐ |
| 3.3 | Access another user's analysis | 403 Forbidden or 404 Not Found | ☐ |
| 3.4 | Free tier accessing Pro-only features | 403 Forbidden with upgrade message | ☐ |
| 3.5 | API key without valid scopes | 403 Forbidden | ☐ |
| 3.6 | Revoked API key | 401 Unauthorized | ☐ |

## 4. Input Validation & Injection

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 4.1 | SQL injection in login email | Rejected, no database error exposed | ☐ |
| 4.2 | XSS in analysis text | Sanitized, no script execution | ☐ |
| 4.3 | Oversized analysis text (> tier limit) | 400 Bad Request | ☐ |
| 4.4 | Invalid JSON in API request | 400 Bad Request | ☐ |
| 4.5 | Missing required fields | 400 Bad Request with field details | ☐ |
| 4.6 | Path traversal in file upload | Rejected, no file system access | ☐ |

## 5. Rate Limiting & Brute Force

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 5.1 | 6 login attempts from same IP in 15 min | 429 Too Many Requests on 6th | ☐ |
| 5.2 | 4 register attempts from same IP in 15 min | 429 Too Many Requests on 4th | ☐ |
| 5.3 | 11 2FA verification attempts in 15 min | 429 Too Many Requests on 11th | ☐ |
| 5.4 | Rate limit headers in 429 response | `Retry-After` header present | ☐ |
| 5.5 | Rate limit resets after window | Requests allowed again after window expires | ☐ |

## 6. Security Headers

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 6.1 | Content-Security-Policy header present | CSP with `frame-ancestors 'none'`, `base-uri 'self'` | ☐ |
| 6.2 | Strict-Transport-Security header (production) | `max-age=31536000; includeSubDomains; preload` | ☐ |
| 6.3 | X-Frame-Options header | `DENY` | ☐ |
| 6.4 | X-Content-Type-Options header | `nosniff` | ☐ |
| 6.5 | Referrer-Policy header | `strict-origin-when-cross-origin` | ☐ |
| 6.6 | Permissions-Policy header | Disables camera, microphone, geolocation, etc. | ☐ |
| 6.7 | X-Powered-By header absent | Header removed | ☐ |

## 7. Audit Logging

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 7.1 | Login logged with IP and user agent | AuditLog entry created | ☐ |
| 7.2 | Failed login logged | AuditLog entry with `LOGIN_FAILED` action | ☐ |
| 7.3 | 2FA enable/disable logged | AuditLog entries for `2FA_ENABLED`/`2FA_DISABLED` | ☐ |
| 7.4 | Password change logged | AuditLog entry with `PASSWORD_CHANGE` action | ☐ |
| 7.5 | New device login logged | AuditLog entry with `NEW_DEVICE_LOGIN` action | ☐ |
| 7.6 | Audit logs not tamperable | No endpoint to modify/delete audit logs | ☐ |

## 8. Data Protection

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 8.1 | Passwords hashed with bcrypt (12 rounds) | No plaintext passwords in database | ☐ |
| 8.2 | TOTP secrets encrypted at rest | AES-256-GCM encrypted | ☐ |
| 8.3 | Backup codes hashed | PBKDF2 with 100k iterations | ☐ |
| 8.4 | Sensitive fields not in API responses | Password hash, TOTP secret excluded | ☐ |
| 8.5 | HTTPS enforced in production | HTTP requests redirected to HTTPS | ☐ |
| 8.6 | JWT tokens signed with strong secret | NEXTAUTH_SECRET ≥ 32 chars | ☐ |

## 9. API Security

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 9.1 | API endpoints require authentication | 401 for unauthenticated requests | ☐ |
| 9.2 | CORS configured correctly | Only allowed origins can make requests | ☐ |
| 9.3 | Error messages don't leak internals | No stack traces, DB details, or paths | ☐ |
| 9.4 | Request size limits enforced | Oversized payloads rejected | ☐ |
| 9.5 | API key authentication works | Valid key grants access, invalid key rejected | ☐ |

## 10. Infrastructure & Deployment

| # | Test | Expected Result | Status |
|---|------|-----------------|--------|
| 10.1 | Dependabot alerts resolved | No high/critical vulnerability alerts open | ☐ |
| 10.2 | Environment secrets not in code | No hardcoded API keys, passwords, or secrets | ☐ |
| 10.3 | Database backups encrypted | Backups encrypted or stored securely | ☐ |
| 10.4 | Health endpoints accessible | `/api/health/live` and `/api/health/ready` respond | ☐ |
| 10.5 | Docker image runs as non-root | `nextjs` user, not root | ☐ |

## How to Run

1. **Manual testing**: Use the checklist above with a staging environment
2. **Automated scanning**: Dependabot creates PRs for dependency updates weekly
3. **CI/CD**: Lint, type-check, unit tests, and integration tests run on every push
4. **External audit**: Consider a third-party penetration test annually

## Reporting Security Issues

If you discover a security vulnerability, please report it responsibly:
- Email: security@shouldisay.app
- Do not create public GitHub issues for security vulnerabilities
- Include steps to reproduce and potential impact
