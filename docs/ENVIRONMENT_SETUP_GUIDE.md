# Environment Setup Guide — Siva Thul Finance

**Last Updated:** December 6, 2026  
**Audience:** Platform Owner, Developers, and Local Testers

---

## 1. What `.env` Does & How It Differs From `.env.example`

- **`.env.example`** is a safe, commented template tracked in Git. It shows which variables exist, how they are structured, and contains **zero real passwords or secrets**.
- **`.env`** is your **private local configuration file** (git-ignored) stored on your computer (or inside Vercel Project Settings in production). Next.js, Prisma, and test scripts read actual connection strings and secrets from `.env`.
- **Golden Rule:** Never share `.env`, never paste it into chat, and never commit `.env` to Git.

---

## 2. How to Generate Cryptographic Secrets Safely

Every secret (`AUTH_SECRET`, `TRACKING_TOKEN_SECRET`, `CRON_SECRET`) should be a unique 256-bit random string. Run this Node command inside `d:\Sivaprabhu` once per secret you need:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Never reuse `replace-with-a-long-random-secret` or copy the same secret across `AUTH_SECRET` and `CRON_SECRET`.

---

## 3. Complete Environment Variable Reference

> **Architecture Boundary:** Variables marked **Reserved (Future)** are documented for planning continuity only and are **not required by current local/SaaS runtime**.

| Variable | Purpose | Required? | Used By | Example Format |
| :--- | :--- | :--- | :--- | :--- |
| `DATABASE_URL` | PostgreSQL connection URL for local dev app / legacy single-tenant fallback (`?schema=dev_app` locally). *(Aliases accepted: `POSTGRES_PRISMA_URL`, `POSTGRES_URL`, `DATABASE_URL_UNPOOLED`, `POSTGRES_URL_NON_POOLING`)* | **Yes** (Runtime & Tenant Prisma) | [src/lib/db.ts](file:///d:/Sivaprabhu/src/lib/db.ts), Prisma CLI | `postgresql://USER:PASSWORD@HOST/DATABASE?schema=dev_app&sslmode=require` |
| `CONTROL_DATABASE_URL` | PostgreSQL connection URL for the **Platform Control DB** (`?schema=dev_control` on Try Demo locally, or dedicated Control DB in prod). Deployed via `--config=prisma/control.config.ts`. | **Yes** for Multi-Tenant Platform Mode | [src/lib/control-db.ts](file:///d:/Sivaprabhu/src/lib/control-db.ts), `prisma/control.prisma` | `postgresql://USER:PASSWORD@HOST/DATABASE?schema=dev_control&sslmode=require` |
| `CLIENT_DB_ENCRYPTION_KEY` | 32-byte key (64 hex chars) for **AES-256-GCM** encryption of onboarded client database URLs in `ClientDatabaseCredential`. | **Yes** for Multi-Tenant Platform Mode | [src/lib/crypto/client-credentials.ts](file:///d:/Sivaprabhu/src/lib/crypto/client-credentials.ts) | 64 lowercase hex characters |
| `CONTROL_FINGERPRINT_KEY` | 32-byte key (64 hex chars) for HMAC connection fingerprinting to block duplicate client DB onboarding. | **Yes** for Multi-Tenant Platform Mode | [src/lib/provisioning/url-validator.ts](file:///d:/Sivaprabhu/src/lib/provisioning/url-validator.ts) | 64 lowercase hex characters |
| `AUTH_SECRET` | Primary secret signing Auth.js v5 JWT login sessions. *(Fallback alias: `NEXTAUTH_SECRET`)* | **Yes** in Prod; ephemeral fallback in dev | [src/auth.ts](file:///d:/Sivaprabhu/src/auth.ts), [src/lib/tracking.ts](file:///d:/Sivaprabhu/src/lib/tracking.ts) | `base64` 32-byte random string |
| `NEXTAUTH_SECRET` | Optional legacy fallback if `AUTH_SECRET` is omitted | Optional | [src/auth.ts](file:///d:/Sivaprabhu/src/auth.ts) | `base64` 32-byte random string |
| `NEXTAUTH_URL` | Public URL of the app (`http://localhost:3000` locally) | **Yes** | Auth.js v5 redirects/cookies | `http://localhost:3000` |
| `AUTH_TRUST_HOST` | Allows running behind localhost / Vercel proxy headers | Recommended (`"true"`) | Auth.js v5 (`src/auth.ts`) | `true` |
| `TRACKING_TOKEN_SECRET` | Dedicated encryption secret for AES-256-GCM customer tracking URLs (falls back to `AUTH_SECRET`) | Optional (Recommended) | [src/lib/tracking.ts](file:///d:/Sivaprabhu/src/lib/tracking.ts) | `base64` 32-byte random string |
| `DEMO_DATABASE_URL` | Dedicated Neon database (`?schema=public`) for **Try Demo** isolated schemas. **Demo `public` schema must never be targeted as a live app or client DB.** *(Server aliases: `DEMO_URL`, `DEMO_POSTGRES_URL`, `POSTGRES_DEMO_URL`)* | **Yes** to test Demo mode | [src/lib/demo/demo-engine.ts](file:///d:/Sivaprabhu/src/lib/demo/demo-engine.ts) | `postgresql://USER:PASSWORD@DEMO_HOST/neondb?schema=public&sslmode=require` |
| `CRON_SECRET` | Secret token required by `GET /api/demo/cleanup` (`Authorization: Bearer ...` or `x-cron-secret`). **Fails closed (`503`) when missing.** | **Yes** for cleanup endpoint / Vercel Cron | [src/app/api/demo/cleanup/route.ts](file:///d:/Sivaprabhu/src/app/api/demo/cleanup/route.ts) | Strong random secret |
| `ADMIN_EMAIL` | Admin login email created/updated by `npm run admin:setup` | Only for initial local CLI setup | [scripts/bootstrap-admin.ts](file:///d:/Sivaprabhu/scripts/bootstrap-admin.ts) | `dev-admin@sivathul.local` |
| `ADMIN_NAME` | Display name created by `npm run admin:setup` | Optional | [scripts/bootstrap-admin.ts](file:///d:/Sivaprabhu/scripts/bootstrap-admin.ts) | `Siva Thul Admin` |
| `ADMIN_PASSWORD` | Password set by `npm run admin:setup` | Optional CLI | [scripts/bootstrap-admin.ts](file:///d:/Sivaprabhu/scripts/bootstrap-admin.ts) | Strong 10+ char passphrase |
| `BUSINESS_NAME` | Initial business name seeded by `npm run db:seed` | Optional CLI | [prisma/seed.ts](file:///d:/Sivaprabhu/prisma/seed.ts) | `Siva Thul Finance` |
| `SEED_DEMO_DATA` | When `"true"`, `npm run db:seed` seeds sample customers/loans into `DATABASE_URL` *(never enable on Production!)* | Optional (`false`) | [prisma/seed.ts](file:///d:/Sivaprabhu/prisma/seed.ts) | `false` |
| `TEST_DATABASE_URL` | Isolated schema (`?schema=dev_test`) or `*_test` Postgres DB for `npm run test:integration` | Only for Integration tests | [vitest.config.ts](file:///d:/Sivaprabhu/vitest.config.ts), [tests/integration/lifecycle.test.ts](file:///d:/Sivaprabhu/tests/integration/lifecycle.test.ts) | `postgresql://USER:PASSWORD@HOST/neondb?schema=dev_test&sslmode=require` |
| `E2E_DATABASE_URL` | Isolated schema (`?schema=dev_e2e`) or `*_e2e` Postgres DB for `npm run test:e2e` | Only for Playwright E2E | [playwright.config.ts](file:///d:/Sivaprabhu/playwright.config.ts), [tests/e2e/global-setup.ts](file:///d:/Sivaprabhu/tests/e2e/global-setup.ts) | `postgresql://USER:PASSWORD@HOST/neondb?schema=dev_e2e&sslmode=require` |
| `NEXT_DIST_DIR` | Build output folder override (Playwright uses `.next-e2e`) | Internal / E2E | [next.config.ts](file:///d:/Sivaprabhu/next.config.ts) | `.next` |
| `PLATFORM_AUTH_SECRET` | **Reserved (Future)** Independent JWT secret if Platform Admin sessions are split further | Optional / Future | — | — |
| `BLOB_READ_WRITE_TOKEN` | **Reserved (Future)** Vercel Blob token for uploaded client logos | Optional / Future | — | — |

---

## 4. What Is Required by Environment

### A. Mandatory for Local Multi-Tenant SaaS Development & Verification
1. Five schema-isolated URLs on the dedicated `thavanai Try Demo` Neon project (never production client DBs):
   - `DEMO_DATABASE_URL` -> `?schema=public&sslmode=require`
   - `CONTROL_DATABASE_URL` -> `?schema=dev_control&sslmode=require`
   - `DATABASE_URL` -> `?schema=dev_app&sslmode=require`
   - `TEST_DATABASE_URL` -> `?schema=dev_test&sslmode=require`
   - `E2E_DATABASE_URL` -> `?schema=dev_e2e&sslmode=require`
2. Cryptographic secrets: `AUTH_SECRET`, `CLIENT_DB_ENCRYPTION_KEY` (64 hex), `CONTROL_FINGERPRINT_KEY` (64 hex), and `CRON_SECRET`.
3. `NEXTAUTH_URL="http://localhost:3000"` and `AUTH_TRUST_HOST="true"`.

### B. Production-Only Settings (Vercel Dashboard)
- Live `CONTROL_DATABASE_URL`, `DEMO_DATABASE_URL`, strong `AUTH_SECRET`, `CLIENT_DB_ENCRYPTION_KEY`, `CONTROL_FINGERPRINT_KEY`, `TRACKING_TOKEN_SECRET`, `CRON_SECRET`, `NEXTAUTH_URL` (`https://<your-domain>`), and `AUTH_TRUST_HOST="true"`.
- Never put `TEST_DATABASE_URL`, `E2E_DATABASE_URL`, or `SEED_DEMO_DATA=true` into Vercel Production.

### C. Test-Only Settings (Local QA Only)
- `TEST_DATABASE_URL` (target schema or database name **must** contain `_test`, e.g., `?schema=dev_test`, and never `public`).
- `E2E_DATABASE_URL` (target schema or database name **must** contain `_e2e` or `_test`, e.g., `?schema=dev_e2e`, and `playwright.config.ts` blanks `CONTROL_DATABASE_URL` in its isolated test server).
- Unit tests (`npm run test:unit`) do **not** connect to any real Postgres DB—they use in-memory Vitest mocks.

---

## 5. How Demo Database Isolation & PgBouncer Schema Safety Work

- **Target Validation (`validateDemoDatabaseUrl()`):** Parses PostgreSQL URLs via `URL` and checks `(hostname, pathname, schema)` (treating omitted schema as `public`). Allows `DATABASE_URL` (`schema=dev_app`) on the same Neon host/database as `DEMO_DATABASE_URL` (`schema=public`), while rejecting Demo `public` schema as an application or client target.
- **Schema-Per-Demo Session:** Clicking **Try Demo** creates an isolated PostgreSQL schema `demo_<hex>` inside `DEMO_DATABASE_URL` tracked in `public._demo_session_registry` (`1` hour TTL).
- **PgBouncer Transaction Isolation:** Raw SQL helpers (`status-sync.ts`, `db.ts`, `client-db-manager.ts`, `demo-engine.ts`) register each Prisma client's target schema and apply `SET LOCAL search_path TO "<schema>", public` inside `$transaction` blocks so Neon PgBouncer transaction pooling cannot drift back to `public`.
- **Fail-Closed Routing:** As hardened in Phase B ([src/lib/db.ts](file:///d:/Sivaprabhu/src/lib/db.ts)):
  - If a Demo session expires or fails to connect, requests throw `DemoUnavailableError` and redirect cleanly to `/login?error=demo_unavailable` — they **never** fall back to `DATABASE_URL` or any client database.
  - Public tracking (`/track/[token]`) and `/api/health` ignore `siva_demo_session` cookies and always run in non-demo context.

---

## 6. Client 1, Client 2 & Real Client Onboarding Architecture (Important!)

**Do NOT add `CLIENT_1_DATABASE_URL`, `CLIENT_2_DATABASE_URL`, or `CLIENT_3_DATABASE_URL` to `.env`.**
**Schema-based separation is ONLY for local development/testing on `thavanai Try Demo`. Real clients must each use their own separate PostgreSQL/Neon database project.**

Per the multi-tenant SaaS architecture ([Siva_Thul_Finance_Revised_Architecture_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Revised_Architecture_v2.md)):
1. **No Per-Client Env Vars & No Redeploys:** Adding new real clients (`SIVA_Client 1`, `Maha Client 2`, etc.) never requires editing `.env` or redeploying.
2. **Manual Onboarding via Platform Admin (`/platform-admin`):** Each real business gets its own dedicated Neon project/database. Platform Admin creates the client via `/platform-admin/clients/new`.
3. **Encrypted Vault & Reservation State Machine:** The URL is validated (TLS + DNS/IP SSRF guard + PostgreSQL 14+ check via `SELECT current_setting('server_version_num')` + duplicate connection fingerprint check), encrypted server-side with **AES-256-GCM**, and stored inside the separate **Platform Control DB** (`ClientDatabaseCredential`), resolved dynamically per authenticated Client Owner at runtime.
4. **Never Exposed to Browsers:** No `NEXT_PUBLIC_*` variable may ever contain a database URL, encryption key, password, or storage token.

---

## 7. Security Rules — Values That Must NEVER Be Exposed

Never paste, log, expose via `NEXT_PUBLIC_*`, or send to client components:
- `DATABASE_URL`, `DEMO_DATABASE_URL`, `TEST_DATABASE_URL`, `E2E_DATABASE_URL`
- `AUTH_SECRET`, `NEXTAUTH_SECRET`, `TRACKING_TOKEN_SECRET`, `CRON_SECRET`
- `ADMIN_PASSWORD`
- Future Phase C–F secrets (`CONTROL_DATABASE_URL`, `CLIENT_DB_ENCRYPTION_KEY`, `CONTROL_FINGERPRINT_KEY`, `PLATFORM_AUTH_SECRET`, `BLOB_READ_WRITE_TOKEN`)

---

## 8. Troubleshooting Environment Errors

| Error / Symptom | Likely Cause | Fix |
| :--- | :--- | :--- |
| `[db] DATABASE_URL is not set` or `?error=db_unavailable` on `/login` | `DATABASE_URL` is blank in `.env` or target Postgres DB is paused/unreachable. | Paste a valid dev/local PostgreSQL connection string into `DATABASE_URL` in `.env` and restart `npm run dev`. |
| `"Demo database is not configured"` when clicking **Try Demo** | `DEMO_DATABASE_URL` is blank or unset in `.env`. | Configure a separate Demo Neon URL in `DEMO_DATABASE_URL` (never equal to `DATABASE_URL`). |
| `[demo-isolation] Critical Violation` | App `DATABASE_URL` targets the same `(host, database, schema=public)` tuple as `DEMO_DATABASE_URL`. | Give `DATABASE_URL` its own isolated schema (e.g., `?schema=dev_app`) or separate Neon project while keeping Demo on `schema=public`. |
| Control Prisma uses `prisma/migrations` instead of `prisma/control-migrations` | `prisma migrate` invoked without `--config=prisma/control.config.ts`. | Always use `npm run db:control:deploy` / `npm run db:control:generate` (which pass `--config=prisma/control.config.ts`). |
| `503 Demo cleanup service is not configured` on `/api/demo/cleanup` | `CRON_SECRET` is empty/missing in `.env`. | Set a strong random `CRON_SECRET` in `.env`. |
| `Integration tests require TEST_DATABASE_URL pointing at a *_test schema/database` | `TEST_DATABASE_URL` missing or uses `public`/non-`_test` schema. | Point `TEST_DATABASE_URL` to a dedicated `?schema=dev_test` (or local `thavanai_test` DB) with migrations deployed cleanly. |
