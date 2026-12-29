# Security Audit — Sadeed (`سَديد`)

Audit date: 2026-12-29

## Summary

- Total API routes audited: **45** (**5** public, **1** first-run owner setup closed once an owner exists, **39** strictly authenticated).
- Every protected route uses `requireAuth` (or `requireOwner`) with SQLite-backed Bearer session verification (`Authorization: Bearer <token>`), never bypassed when `lockEnabled` is `false`.
- Every write route enforces both authentication and role/permission validation (`requireOwner` or `requirePermission(...)`).
- Session tokens are stored **strictly in memory** on the client (never in `localStorage`) and stored as SHA-256 hashes in the SQLite `sessions` table with a 12-hour TTL.
- Hardened `POST /api/outgoing/analyze`:
  - Added `requirePermission('generate:create')`.
  - Moved the 25 MB `uploadJsonParser` **after** `requireAuth`, `requirePermission('generate:create')`, and `outgoingRateLimiter` so unauthenticated or rate-limited requests cannot consume body-parsing memory.
  - Added `outgoingRateLimiter` (`10 req/min/user`, `429` Arabic message).
  - Added per-user concurrency guard (`activeOutgoingByUser`, `429` Arabic message, released in `finally`).
  - Added `checkExternalBinaries()` check for `convert` (ImageMagick) and `gs` (Ghostscript) using `execFile` with `['--version']`; returns `503` naming the missing tool(s) while keeping the UI functional.
  - Confirmed temp working directory (`sadeed-outgoing-*`) is always removed in `finally`.
- Hardened `POST /api/auth/login`:
  - Per-IP limiter via `express-rate-limit` (`10 attempts / 15 min / IP`, `429`).
  - Defense-in-depth sliding window lockout in `server/auth.ts`:
    - Per IP+username pair: `5` failed attempts / `15 min` → `15 min` lockout.
    - Per IP: `20` failed attempts / `15 min` → `15 min` lockout.
    - Per username across all IPs (`user::<normUser>`): `10` failed attempts / `15 min` → `15 min` lockout.

## Helmet CSP Verification (`server/middleware.ts`)

| Directive | Value | Notes |
|---|---|---|
| `defaultSrc` | `["'self'"]` | Strict same-origin default |
| `scriptSrc` | `["'self'"]` | No inline/remote scripts |
| `styleSrc` | `["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"]` | Preserves Google Fonts CSS |
| `fontSrc` | `["'self'", "https://fonts.gstatic.com"]` | Preserves Google Fonts files |
| `imgSrc` | `["'self'", "data:"]` | Local images and data URLs only |
| `connectSrc` | `["'self'"]` | Blocks arbitrary outbound XHR/fetch |
| `objectSrc` | `["'none'"]` | Blocks plugins |
| `baseUri` | `["'self'"]` | Prevents `<base>` hijacking |
| `hsts` | `maxAge: 31536000, includeSubDomains: true` (production only) | Disabled in dev |
| `xContentTypeOptions` | `true` (`nosniff`) | Enabled |
| `xPoweredBy` | `false` | Hidden |

Additional headers: `Permissions-Policy: camera=(), geolocation=(), microphone=(self)`.

## Complete API Route Inventory

| # | Method | Path | Auth | Permission | Rate Limit / Guard |
|---|---|---|---|---|---|
| 1 | `GET` | `/api/health` | Public | — | Standard 1 MB parser |
| 2 | `GET` | `/api/time` | Public | — | `Cache-Control: no-store` |
| 3 | `GET` | `/api/auth/status` | Public (checks Bearer if sent) | — | — |
| 4 | `POST` | `/api/auth/setup-owner` | First-run only (`404` if owner exists or `OWNER_INITIAL_PASSWORD` unset) | — | `checkSetupRateLimit` (10 / 15m / IP) |
| 5 | `POST` | `/api/auth/login` | Public | — | `loginRateLimiter` (10/15m/IP) + per-pair (5), per-IP (20), per-username (10) |
| 6 | `POST` | `/api/auth/logout` | Public (revokes Bearer if sent) | — | — |
| 7 | `GET` | `/api/auth/permissions` | `requireOwner` | Owner only | — |
| 8 | `GET` | `/api/auth/users` | `requireOwner` | Owner only | — |
| 9 | `POST` | `/api/auth/users` | `requireOwner` | Owner only | — |
| 10 | `PUT` | `/api/auth/users/:id/permissions` | `requireOwner` | Owner only | Prevents disabling last active owner |
| 11 | `DELETE` | `/api/auth/users/:id` | `requireOwner` | Owner only | Prevents deleting last active owner |
| 12 | `PUT` | `/api/auth/settings` | `requireOwner` | Owner only | — |
| 13 | `GET` | `/api/book-templates` | `requireAuth` | `templates:read` | Resource filter (`canReadResource`) |
| 14 | `POST` | `/api/book-templates` | `requireAuth` | `templates:create` | `rejectOwnerTampering` |
| 15 | `PUT` | `/api/book-templates/:id` | `requireAuth` | `templates:update` | `canUpdateResource`, `rejectOwnerTampering` |
| 16 | `PATCH` | `/api/book-templates/:id/sharing` | `requireAuth` | `templates:share` | `canShareResource`, `rejectOwnerTampering` |
| 17 | `DELETE` | `/api/book-templates/:id` | `requireAuth` | `templates:delete` | `canDeleteResource`, `rejectOwnerTampering` |
| 18 | `POST` | `/api/book-templates/:id/duplicate` | `requireAuth` | `templates:create` | `canReadResource`, `rejectOwnerTampering` |
| 19 | `PATCH` | `/api/book-templates/:id/toggle` | `requireAuth` | `templates:update` | `canUpdateResource`, `rejectOwnerTampering` |
| 20 | `PATCH` | `/api/book-templates/:id/favorite` | `requireAuth` | `templates:read` | `canReadResource`, `rejectOwnerTampering` |
| 21 | `GET` | `/api/generated-letters` | `requireAuth` | `letters:read` | Resource filter (`canReadResource`) |
| 22 | `POST` | `/api/generated-letters` | `requireAuth` | `letters:create` | `rejectOwnerTampering` |
| 23 | `DELETE` | `/api/generated-letters/:id` | `requireAuth` | `letters:delete` | `canDeleteResource`, `rejectOwnerTampering` |
| 24 | `GET` | `/api/vehicles` | `requireAuth` | `vehicles:read` | Resource filter (`canReadResource`) |
| 25 | `POST` | `/api/vehicles` | `requireAuth` | `vehicles:create` | `rejectOwnerTampering` |
| 26 | `PUT` | `/api/vehicles/:id` | `requireAuth` | `vehicles:update` | `canUpdateResource`, `rejectOwnerTampering` |
| 27 | `PATCH` | `/api/vehicles/:id/sharing` | `requireAuth` | `vehicles:share` | `canShareResource`, `rejectOwnerTampering` |
| 28 | `DELETE` | `/api/vehicles/:id` | `requireAuth` | `vehicles:delete` | `canDeleteResource`, `rejectOwnerTampering` |
| 29 | `POST` | `/api/generate` | `requireAuth` | `generate:create` | `generateRateLimiter` (10/min/user), `rejectOwnerTampering`, ignores client `rawNames`/`memory` |
| 30 | `GET` | `/api/knowledge/examples` | `requireAuth` | `templates:read` | Sanitized examples served server-side only |
| 31 | `GET` | `/api/memory` | `requireAuth` | `memory:read` | User-scoped (`authUser.userId`), `rejectOwnerTampering` |
| 32 | `PUT` | `/api/memory` | `requireAuth` | `memory:update` | User-scoped, `rejectOwnerTampering` |
| 33 | `POST` | `/api/memory/rules` | `requireAuth` | `memory:create` | User-scoped, `rejectOwnerTampering` |
| 34 | `DELETE` | `/api/memory/rules/:id` | `requireAuth` | `memory:delete` | User-scoped, `rejectOwnerTampering` |
| 35 | `POST` | `/api/memory/corrections` | `requireAuth` | `memory:create` | User-scoped, `rejectOwnerTampering` |
| 36 | `DELETE` | `/api/memory/corrections/:id` | `requireAuth` | `memory:delete` | User-scoped, `rejectOwnerTampering` |
| 37 | `GET` | `/api/history` | `requireAuth` | `history:read` | User-scoped, `rejectOwnerTampering` |
| 38 | `POST` | `/api/history` | `requireAuth` | `history:create` | User-scoped, `rejectOwnerTampering` |
| 39 | `DELETE` | `/api/history/:id` | `requireAuth` | `history:delete` | User-scoped, `rejectOwnerTampering` |
| 40 | `DELETE` | `/api/history` | `requireAuth` | `history:delete` | User-scoped, `rejectOwnerTampering` |
| 41 | `POST` | `/api/outgoing/analyze` | `requireAuth` | `generate:create` | `outgoingRateLimiter` (10/min/user) + per-user concurrency guard (`429`) + binary check (`503`) + 25 MB parser |
| 42 | `GET` | `/api/staff-directory` | `requireAuth` | `staff:read` | `rejectOwnerTampering` |
| 43 | `GET` | `/api/staff` | `requireAuth` | `staff:read` | `rejectOwnerTampering` |
| 44 | `PUT` | `/api/staff/private` | `requireAuth` | `staff:update` | User-scoped, `rejectOwnerTampering` |
| 45 | `PUT` | `/api/staff/reference` | `requireAuth` | `staff:manage` | `rejectOwnerTampering` |
