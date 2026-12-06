# SIVA THUL FINANCE — Multi-Client SaaS Architecture & Implementation Proposal (v2 — Corrected)

**Document Version:** `2.0.0` (Architecture Correction & Validation Release)  
**Date:** December 5, 2026  
**Scope & Status:** **PROPOSED ARCHITECTURE ONLY — PENDING USER APPROVAL.** Zero source code, Prisma schemas, migrations, packages, environment variables, Neon projects, Vercel Blob stores, or deployments have been created or modified.  
**Reference Documents:** Preserved originals [Siva_Thul_Finance_Complete_Project_Documentation.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Complete_Project_Documentation.md) (v1.0.0) and codebase audit findings.

> **Evidence Distinction Standard Used Throughout This Document**
> - **[VERIFIED FACT]**: Directly observed in the current repository (`package.json`, `prisma/schema.prisma`, `src/`, `tests/`, `.env` variable names).
> - **[PROPOSED ARCHITECTURE]**: Target multi-client SaaS design proposed for implementation after user approval.
> - **[RECOMMENDATION]**: Operational, billing, backup, or hardening guidance beyond code changes.

---

## 1. Confirmed Business & Architecture Decisions

All four foundational architectural decisions have been finalized by the platform owner and are incorporated uniformly throughout this specification:

1. **Decision 1 — Globally Unique Client Owner Emails:** Duplicate owner email addresses across clients are **disallowed**. `ClientOwnerIndex.emailNormalized` in the Platform Control DB enforces a global PostgreSQL `@unique` constraint. Onboarding rejects emails belonging to any existing owner reservation or active client, guaranteeing `/login` resolves unambiguously to `0` or `1` client. Platform Admin (`PlatformAdmin`) remains a completely separate identity system.
2. **Decision 2 — Vercel Blob Logo Storage:** Client logos use **Vercel Blob** (`BLOB_READ_WRITE_TOKEN` kept strictly server-side behind `/admin`). Uploaded URLs and metadata are persisted in Control DB `ClientBranding`. Uploads validate extension, HTTP `Content-Type`, raw magic-byte file signature, and file size (`<= 1 MB`), permitting **PNG, JPEG, and WebP only** and explicitly rejecting **SVG and HTML**.
3. **Decision 3 — Platform-Admin-Only Branding Permissions:** Only `PlatformAdmin` can create or modify `ClientBranding` and upload logos. Client Owners can view their branding in read-only mode (enforced in UI, Server Actions, and API routes). Control DB `ClientBranding` is authoritative over legacy Client DB `AppSettings`, with Siva's existing `AppSettings` values copied cleanly into `ClientBranding` during Client 1 registration.
4. **Decision 4 — Separate Platform Control Database:** A dedicated, independent Neon PostgreSQL project hosts the Platform Control DB (`prisma/control.prisma`). Neither Siva Production DB (`DATABASE_URL`) nor Demo DB (`DEMO_DATABASE_URL`) is reused. All client financial tables stay physically isolated inside each client's own Neon project.

---

## 2. Existing Single-Business Audit Baseline `[VERIFIED FACT]`

### 2.1 Verified Repository & Schema Inventory
- **Application Stack ([package.json](file:///d:/Sivaprabhu/package.json#L1-L74)):** Next.js `15.5.29` (App Router), React `19.1.0`, TypeScript `^5`, Tailwind CSS `^4`, shadcn/ui, Prisma `6.19.3`, `@neondatabase/serverless ^1.2.1`, Auth.js `^5.0.0-beta.32`, `@node-rs/argon2 ^2.2.2`, `decimal.js ^10.6.0`, `pdfkit ^0.17.2`, `exceljs ^4.4.0`, `zod ^3.25.76`, Vitest `^3.2.4`, Playwright `^1.56.1`.
- **Single-Tenant Database Schema ([prisma/schema.prisma](file:///d:/Sivaprabhu/prisma/schema.prisma#L1-L348)):** `8` enums (`LoanCategory`, `InterestCalculationMethod`, `LoanFrequency`, `LoanStatus`, `InstallmentStatus`, `PaymentMode`, `PaymentStatus`, `TrackingLinkStatus`) and `14` models (`Admin`, `AppSettings`, `Customer`, `CustomerTrackingLink`, `Loan`, `Installment`, `InterestPeriod`, `Payment`, `PaymentAllocation`, `InterestAllocation`, `PaymentReversal`, `AuditLog`, `LoginAttempt`, `WrittenOffLoanArchive`), across `7` SQL migrations (`20261116180622_init` through `20261202210000_written_off_loan_archive`).
- **Environment Variable Names Verified (`.env` / [`.env.example`](file:///d:/Sivaprabhu/.env.example#L1-L29)):** `DATABASE_URL`, `AUTH_SECRET`, `AUTH_TRUST_HOST`, `NEXTAUTH_URL`, `ADMIN_EMAIL`, `ADMIN_NAME`, `TEST_DATABASE_URL`, `E2E_DATABASE_URL`, `DEMO_DATABASE_URL`. *(Secret values are never exposed.)*
- **Baseline Checks Executed During Read-Only Audit:** `npm run typecheck` (exit `0`), `npm run lint` (exit `0`), `npm run test:unit` (`20` files, `108` tests passed with mocked `@/lib/db` and `@/auth`, `0` skipped). `npm run test:integration`, `npm run test:e2e`, and `npm run build` were **NOT EXECUTED (Not Verified)**.

### 2.2 Single-Tenant Assumptions & Critical/High Risks to Fix First (Phase B)
1. **Demo-to-Prod Fallback ([db.ts](file:///d:/Sivaprabhu/src/lib/db.ts#L151-L202)):** `resolveActivePrisma()` catches Demo DB errors and falls back to `productionPrisma`, and reads `siva_demo_session` outside `DbContext` (affecting `/track/[token]` and `/api/health`).
2. **Global Admin Deletion Helper ([settings.ts](file:///d:/Sivaprabhu/src/lib/services/settings.ts#L169-L269)):** `listAdminAccounts()` and `consolidateToSingleAdmin()` enumerate and delete all other `Admin` accounts.
3. **Process-Global Status-Sync Cache ([status-sync.ts](file:///d:/Sivaprabhu/src/lib/services/status-sync.ts#L4-L65)):** `lastSyncedDay` and `lastSyncedAtMs` (`SYNC_TTL_MS = 5 * 60_000`) are module-global, allowing a Demo request to suppress Production overdue updates.
4. **Trusting Client Argument on Demo Exit ([demo.ts](file:///d:/Sivaprabhu/src/app/actions/demo.ts#L52)):** `exitDemoAction(sessionId?: string)` accepts a client-supplied `sessionId`.
5. **Over-Broad Demo Cleanup Auth ([cleanup/route.ts](file:///d:/Sivaprabhu/src/app/api/demo/cleanup/route.ts#L24-L30)):** Falls back to `getApiAdmin()` when `CRON_SECRET` is unset.
6. **Hardcoded Branding & Mutable `AppSettings`:** `APP_NAME` ([constants.ts](file:///d:/Sivaprabhu/src/lib/constants.ts)), `/logo.png` ([brand-logo.tsx](file:///d:/Sivaprabhu/src/components/shared/brand-logo.tsx)), `"SIVA THUL CKN"` ([splash-screen.tsx](file:///d:/Sivaprabhu/src/components/shared/splash-screen.tsx)), `#0f766e` ([base.ts](file:///d:/Sivaprabhu/src/lib/pdf/base.ts), [excel.ts](file:///d:/Sivaprabhu/src/lib/excel.ts)), export filename prefix ([reports.ts](file:///d:/Sivaprabhu/src/lib/services/reports.ts#L766)), and mutable `BusinessSettingsForm` / `updateSettingsAction` ([settings-forms.tsx](file:///d:/Sivaprabhu/src/components/forms/settings-forms.tsx#L22-L75), [settings.ts](file:///d:/Sivaprabhu/src/app/actions/settings.ts#L22-L37)).
7. **Direct `prisma` Calls in Pages:** [loans/new/page.tsx](file:///d:/Sivaprabhu/src/app/(app)/loans/new/page.tsx#L22), [customers/[id]/edit/page.tsx](file:///d:/Sivaprabhu/src/app/(app)/customers/[id]/edit/page.tsx#L18), and [reports/page.tsx](file:///d:/Sivaprabhu/src/app/(app)/reports/page.tsx#L19-L22).
8. **Compiled DDL Enum Divergence ([compiled-ddl.ts](file:///d:/Sivaprabhu/src/lib/demo/compiled-ddl.ts#L5-L54)):** Skips `CREATE TYPE` statements; cannot be reused verbatim as the production Client DB provisioner.

---

## 3. Target System Architecture `[PROPOSED ARCHITECTURE]`

```text
                       +-----------------------------------------+
                       |     Shared Next.js 15 App (Vercel)      |
                       +-----------------------------------------+
                         |                    |                |
        +----------------+                    |                +----------------+
        |                                     |                                 |
        v                                     v                                 v
  Common /login                         Private /admin                   Public /track/[token]
  (Neutral Platform UI)                 (PlatformAdmin only)             (Fail-Closed Dual Check)
  - Email -> ClientOwnerIndex           - siva_platform_session          1. Control DB: hash -> clientId
  - Auth against Client DB                (Path=/admin, separate secret) 2. Client DB: CustomerTrackingLink
  - Require status == ACTIVE            - Reservation-first onboarding     (status=ACTIVE, revokedAt=null)
        |                               - Logo upload -> Vercel Blob     3. Render w/ ClientBranding
        |                               - Category flags & lifecycle            |
        v                                     |                                 |
+---------------------------------------------------------------------------------------------+
|                   SEPARATE PLATFORM CONTROL DB (Dedicated Neon Project)                     |
|  PlatformAdmin | PlatformLoginAttempt | Client (6 explicit states) | ClientBranding          |
|  ClientDatabaseCredential | ClientOwnerIndex | PublicTrackingRouteIndex | PlatformAuditLog  |
+---------------------------------------------------------------------------------------------+
        | AES-256-GCM decrypt in memory (CLIENT_DB_ENCRYPTION_KEY + clientId AAD)
        v
+---------------------------------------------------------------------------------------------+
|                    ClientDbManager (Bounded LRU Pool + Strict DbContext)                    |
|   Fail-Closed: NEVER falls back to Siva Prod DB or another Client DB; DNS/IP revalidated    |
+---------------------------------------------------------------------------------------------+
        |                                     |                                 |
        v                                     v                                 v
+-------------------+               +-------------------+               +-------------------+
| Client 1: Siva DB |               | Client 2: Neon DB |               | Client N: Neon DB |
| (Existing Prod DB |               | (Manual Neon Proj |               | (Manual Neon Proj |
|  Protected & Live |               |  + Reservation-   |               |  + Reservation-   |
|  + Additive Outbox|               |    First Machine) |               |    First Machine) |
|  in Phase I)      |               +-------------------+               +-------------------+
+-------------------+                         |                                 |
        |                                     +--- TrackingSyncOutbox --------->+ (Idempotent Sync)
        +-------------------- Transactional Outbox Sync ------------------> Control DB Routing Index
```

---

## 4. Platform Control Database Schema (`prisma/control.prisma`) `[PROPOSED ARCHITECTURE]`

Maintained in a separate Prisma schema (`prisma/control.prisma`) with an isolated client output path (e.g., `src/generated/control-prisma`) so Control DB models never mix with tenant models.

### 4.1 Explicit Enums (No Undefined States Anywhere)
- **`ClientStatus`** (complete 6-state lifecycle):
  - `PROVISIONING` — Reservation acquired; onboarding steps in progress or paused/stale. Blocked from login, runtime DB access, and public tracking.
  - `ACTIVE` — Verification passed; full owner operations and public tracking enabled.
  - `SUSPENDED` — Temporarily disabled by Platform Admin; owner login, active sessions, and tracking links blocked immediately; reservations kept intact; reversible to `ACTIVE`.
  - `FAILED` — External validation, initialization, or verification failed. Blocked from runtime use; reservations (`ClientOwnerIndex` + `ClientDatabaseCredential`) preserved for safe retry/inspection until retried (`PROVISIONING`) or explicitly cancelled (`CANCELLED`).
  - `CANCELLED` — Explicitly cancelled/abandoned prior to activation (`PROVISIONING` / `FAILED` -> `CANCELLED`) by an authorized Platform Admin. Releases active email & DB fingerprint reservations while retaining the `Client` row + audit snapshot; external Neon project is **never** deleted automatically.
  - `ARCHIVED` — Explicitly retired post-activation (`SUSPENDED` -> `ARCHIVED`) by an authorized Platform Admin for permanent offboarding. Blocks all runtime access, preserves immutable audit history, and requires explicit admin authorization if reservations are released.
- **`ProvisioningStep`**:
  `RESERVED`, `CONNECTION_VALIDATED`, `DB_VERIFIED`, `SCHEMA_INITIALIZED`, `OWNER_CREATED`, `BRANDING_VERIFIED`, `FINAL_CHECK_PASSED`, `COMPLETED`
- **`ReservationStatus`**:
  `RESERVED`, `ACTIVE`
- **`TrackingRouteStatus`**:
  `ACTIVE`, `REVOKED`
- **`PlatformAuditAction`**:
  `CLIENT_PROVISION_RESERVED`, `CLIENT_PROVISION_RESUMED`, `CLIENT_PROVISION_STEP_FAILED`, `CLIENT_PROVISION_COMPLETED`, `CLIENT_PROVISION_CANCELLED`, `CLIENT_ACTIVATED`, `CLIENT_SUSPENDED`, `CLIENT_ARCHIVED`, `CLIENT_BRANDING_UPDATED`, `CLIENT_LOGO_UPDATED`, `CLIENT_FEATURES_UPDATED`, `CLIENT_DB_ROTATED`, `TRACKING_INDEX_SYNCED`, `TRACKING_INDEX_REVOKED`, `PLATFORM_LOGIN_SUCCESS`, `PLATFORM_LOGIN_FAILED`

### 4.2 Control DB Models & Constraints
1. **`PlatformAdmin`**
   - `id` (`cuid` PK), `emailNormalized` (`String @unique`), `name`, `passwordHash` (Argon2id), `isActive` (`Boolean @default(true)`), `lastLoginAt?`, `createdAt`, `updatedAt`. *(Session revocation uses `sessionEpoch = SHA-256(passwordHash)` checked per request.)*
2. **`PlatformLoginAttempt`**
   - `id`, `ipAddress`, `emailNormalized`, `attemptCount`, `windowStartedAt`, `lockedUntil?`, `createdAt`, `updatedAt`.
3. **`Client`**
   - `id` (`cuid` PK), `slug` (`String @unique`), `legalName`, `status` (`ClientStatus @default(PROVISIONING)`), `provisioningStep` (`ProvisioningStep @default(RESERVED)`)
   - `provisioningIdempotencyKey` (`String @unique`) — Prevents duplicate provisioning runs on accidental double-submit or retry
   - `provisioningStartedById` (`String`, FK -> `PlatformAdmin`), `provisioningStartedAt` (`DateTime`), `provisioningHeartbeatAt` (`DateTime`), `lastProvisioningError?` (`String`)
   - `provisionedAt?`, `suspendedAt?`, `suspensionReason?`, `cancelledAt?`, `cancellationReason?`, `archivedAt?`
   - Feature permissions: `enableThavanai` (`Boolean @default(true)`), `enableMonthlyVatti` (`Boolean @default(true)`), `enableWeeklyRunVati` (`Boolean @default(true)`)
   - `isLegacyProduction` (`Boolean @default(false)`) — Marks Client 1 (Siva) non-destructive registration path
   - `createdAt`, `updatedAt`.
   - Indexes: `[status, provisioningHeartbeatAt]` (fast stale-provisioning detection).
4. **`ClientOwnerIndex`** *(Issue #1 Reservation + Decision 1 Global Uniqueness)*
   - `id` (`cuid` PK)
   - `emailNormalized` (`String @unique`) — **PostgreSQL-enforced global uniqueness across all reserved & active owners**
   - `clientId` (`String @unique`, FK -> `Client` `Restrict`) — **PostgreSQL-enforced 1:1 owner-to-client constraint**
   - `reservationStatus` (`ReservationStatus @default(RESERVED)`)
   - `reservedAt` (`DateTime @default(now())`), `activatedAt?` (`DateTime`), `updatedAt`.
5. **`ClientDatabaseCredential`** *(Issue #1 Reservation + Secure Vault)*
   - `id` (`cuid` PK)
   - `clientId` (`String @unique`, FK -> `Client` `Restrict`)
   - `connectionFingerprint` (`String @unique`) — **PostgreSQL-enforced global uniqueness** (`HMAC-SHA256(CONTROL_FINGERPRINT_KEY, canonicalHost + ":" + canonicalPort + "/" + canonicalDbName)`) preventing two concurrent or historical onboarding runs from targeting the same Neon database
   - `reservationStatus` (`ReservationStatus @default(RESERVED)`)
   - `encryptedUrl` (`String`), `iv` (`String`), `authTag` (`String`), `keyVersion` (`Int @default(1)`)
   - `hostSanitized` (`String`), `databaseNameSanitized` (`String`) — Non-secret display fields only
   - `lastValidatedAt?`, `lastValidatedResolvedIps?` (`String[]`) — Non-secret audit metadata
   - `reservedAt` (`DateTime @default(now())`), `activatedAt?`, `createdAt`, `updatedAt`.
6. **`ClientBranding`** *(Decision 2 & Decision 3 Authoritative Branding)*
   - `id` (`cuid` PK), `clientId` (`String @unique`, FK -> `Client` `Cascade`)
   - `businessDisplayName`, `tagline?`, `primaryColor` (`#0f766e` default), `secondaryColor` (`#0b1f26` default)
   - Vercel Blob logo metadata: `logoUrl?`, `logoBlobPathname?`, `logoMimeType?`, `logoSizeBytes?`, `logoSha256?`, `logoUploadedAt?`
   - Receipt/print/contact fields: `receiptHeader?`, `receiptFooter?`, `supportPhone?`, `supportEmail?`, `address?`
   - `updatedByPlatformAdminId` (`String`, FK -> `PlatformAdmin`), `createdAt`, `updatedAt`.
7. **`PublicTrackingRouteIndex`** *(Issue #2 Cross-DB Routing Index — Zero PII)*
   - `id` (`cuid` PK)
   - `tokenHash` (`String @unique`) — SHA-256 hash of 256-bit token; **never stores plaintext token or borrower PII**
   - `clientId` (`String`, FK -> `Client` `Restrict`)
   - `status` (`TrackingRouteStatus @default(ACTIVE)`)
   - `lastSyncEventId?` (`String`) — Outbox event ID for idempotent causal ordering
   - `syncedAt` (`DateTime @default(now())`), `revokedAt?` (`DateTime`), `updatedAt`.
   - Indexes: `[clientId, status]`.
8. **`PlatformAuditLog`**
   - `id` (`cuid` PK), `platformAdminId?`, `targetClientId?`, `action` (`PlatformAuditAction`), `metadata` (`Json`), `ipAddress?`, `createdAt`.
   - Indexes: `[targetClientId, createdAt]`, `[action, createdAt]`.

---

## 5. Fix Issue #1 — Reservation-First Onboarding Workflow & Concurrency Design `[PROPOSED ARCHITECTURE]`

### 5.1 Why Reservation-First Is Mandatory
Checking `ClientOwnerIndex` and `ClientDatabaseCredential` in Step 1/3 and writing them in Step 6 creates a **Time-Of-Check to Time-Of-Use (TOCTOU) race condition**: two concurrent requests can pass the initial check, both connect to external Neon DBs, initialize schemas, or create duplicate admin rows before discovering a conflict at the end.

The **Reservation-First Workflow** reverses this order: PostgreSQL unique constraints in the Platform Control DB **acquire exclusive reservations BEFORE any external network connection, DNS lookup, TLS handshake, SQL migration, or remote insert takes place.**

### 5.2 Complete 8-Step Reservation-First Onboarding Sequence

| Step | Execution Boundary | Control DB `Client.status` / `provisioningStep` | Exact Operations & Guarantees |
| :--- | :--- | :--- | :--- |
| **Step 0: Submission & Pre-Normalization** | `/admin` Server Action | N/A | Validate `PlatformAdmin` session, form DTO (`Zod`), initial password policy, slug syntax, and `idempotencyKey`. Canonicalize `emailNormalized` (`trim().toLowerCase()`) and parse PostgreSQL URI syntactically (`postgres://` or `postgresql://` only) to derive canonical `connectionFingerprint`. Verify `connectionFingerprint` does **not** match `CONTROL_DATABASE_URL`, `DEMO_DATABASE_URL`, or legacy `DATABASE_URL` (unless `isLegacyProduction` workflow). Upload optional initial logo to Vercel Blob only **after** Step 1 reservation succeeds (or upload temporary logo keyed to `idempotencyKey` only after Step 1 commits, so rejected conflicts never orphan blobs!). |
| **Step 1: Reservation Transaction (Atomic Local Control DB TX)** | Control DB `Serializable` TX | `PROVISIONING` / `RESERVED` | 1. Query `Client` by `provisioningIdempotencyKey`: if an existing reservation is found for this key and client is `PROVISIONING` or `FAILED`, short-circuit cleanly to resume flow with that `clientId` (idempotent submit).<br>2. Insert `Client` (`status = PROVISIONING`, `provisioningStep = RESERVED`, `provisioningIdempotencyKey`, `provisioningStartedAt`, `provisioningHeartbeatAt = now()`).<br>3. Insert `ClientOwnerIndex` (`emailNormalized @unique`, `clientId @unique`, `reservationStatus = RESERVED`).<br>4. Encrypt URL immediately with AES-256-GCM (`CLIENT_DB_ENCRYPTION_KEY` + `clientId` AAD) and insert `ClientDatabaseCredential` (`clientId @unique`, `connectionFingerprint @unique`, `reservationStatus = RESERVED`, sanitized host/DB name).<br>5. Insert default/submitted `ClientBranding` row (no logo yet if uploaded in Step 6, or attaches validated upload) & `PlatformAuditLog` (`CLIENT_PROVISION_RESERVED`).<br>**Any concurrent email, fingerprint, slug, or key conflict aborts here inside Postgres BEFORE any external DB call!** |
| **Step 2: Connection, DNS & IP Security Validation** | Network / DNS Probe (5s timeout) | `PROVISIONING` / `CONNECTION_VALIDATED` | Decrypt DB URL in memory -> require TLS (`sslmode=require` / `verify-full`) -> run DNS/IP validation (`dns.lookup` all A/AAAA records; block private, loopback, link-local, CGNAT, multicast, reserved ranges) -> bind connection explicitly to validated IP with TLS SNI (`servername`) to prevent DNS rebinding TOCTOU -> execute `SELECT 1`. Update `provisioningStep` + `provisioningHeartbeatAt`. *(Note: `idempotent` on retry.)* |
| **Step 3: Ownership, Compatibility & Empty-Schema Check** | Target Client DB (`read-only` probe) | `PROVISIONING` / `DB_VERIFIED` | Confirm target PostgreSQL `server_version >= 15`; verify current role has `CREATE` privilege on schema `public` (via `has_schema_privilege(current_user, 'public', 'CREATE')`); verify `public` schema contains **0** user tables and **0** user enums (for new clients) OR if `FAILED` retry sees partial migrations from an earlier interrupted run of *this same `clientId`*, compare `_prisma_migrations` checksums cleanly. |
| **Step 4: Schema Initialization (`prisma migrate deploy`-Compatible)** | Target Client DB | `PROVISIONING` / `SCHEMA_INITIALIZED` | Acquire transaction/session advisory lock on target Client DB; apply bundled `prisma/migrations/*/migration.sql` files sequentially in exact directory order with Prisma-accurate SHA-256 checksums recorded in `_prisma_migrations`. Supports per-migration transaction behavior (and handles DDL that cannot be grouped into one multi-file TX). Update `provisioningStep` + `provisioningHeartbeatAt`. |
| **Step 5: Initial Owner & Legacy Fallback Setup** | Target Client DB TX | `PROVISIONING` / `OWNER_CREATED` | Hash initial owner password using Argon2id (`src/lib/password.ts`); inside target Client DB TX, check if `Admin` exists: if 0 rows exist, create initial `Admin` (`email = emailNormalized`); if an `Admin` with matching `emailNormalized` already exists from an interrupted Step 5 retry, verify/update cleanly without duplicating; if a *different* `Admin` email exists, fail closed (`FAILED`). Seed fallback `AppSettings` row (`id = "singleton"`). |
| **Step 6: Logo Upload & Branding Persistence** | Vercel Blob + Control DB | `PROVISIONING` / `BRANDING_VERIFIED` | If logo file was provided, run full magic-byte/MIME/size validation (`PNG`/`JPEG`/`WebP` only; reject `SVG`/`HTML`) and upload via server-side `BLOB_READ_WRITE_TOKEN` to `logos/<clientId>/<uuid>.<ext>`; persist URL & metadata into `ClientBranding`. |
| **Step 7: End-to-End Verification Gate** | Control DB + Target Client DB | `PROVISIONING` / `FINAL_CHECK_PASSED` | Re-read Control DB `ClientDatabaseCredential`, decrypt with AAD, revalidate DNS/IP, open fresh connection to target DB, verify table count, `_prisma_migrations` count/checksums, owner `Admin` presence, and `ClientBranding` validity. |
| **Step 8: Activation (Local Control DB TX)** | Control DB TX | `ACTIVE` / `COMPLETED` | In a single Control DB TX: update `Client.status = ACTIVE`, `provisioningStep = COMPLETED`, `provisionedAt = now()`, set `ClientOwnerIndex.reservationStatus = ACTIVE` and `ClientDatabaseCredential.reservationStatus = ACTIVE`, and append `CLIENT_PROVISION_COMPLETED` to `PlatformAuditLog`. Client can now log in via `/login`. |

### 5.3 Reservation Lifecycle, Crash Recovery, Failure & Cancellation Rules
- **Browser Timeout / Crash Does NOT Release Reservations:**
  - If the admin closes the browser or Vercel hits a serverless timeout during Steps 2–7, the client remains in `status = PROVISIONING` with `ClientOwnerIndex` (`RESERVED`) and `ClientDatabaseCredential` (`RESERVED`) locked in PostgreSQL.
  - Because no timeout clears reservations, another admin cannot steal or double-provision that owner email or DB mid-flight.
- **Stale `PROVISIONING` Detection:**
  - Every step updates `Client.provisioningHeartbeatAt`. Any `Client` in `status = PROVISIONING` whose `now() - provisioningHeartbeatAt > 10 minutes` is surfaced prominently in `/admin` with badge **`STALE PROVISIONING`** alongside exact `provisioningStep`, timestamp, and two explicit admin-only actions: **Resume / Retry** or **Cancel Reservation**.
- **Safe Retry Strategy:**
  - Any `FAILED` or stale `PROVISIONING` client can be **Retried** using the same `clientId`.
  - Steps check state idempotently (`if admin matching emailNormalized already exists in target DB -> reuse; if _prisma_migrations already contains checksum -> skip/verify`).
  - If failure occurred because the admin pasted a wrong password/DB URL (e.g., Step 2/3), an authorized **"Update URL & Retry"** action inside `FAILED` state validates the new canonical `connectionFingerprint` (still enforcing Control DB `@unique`), updates `ClientDatabaseCredential` in a local Control DB TX, and re-enters at Step 2 under the same `clientId`.
- **Explicit Authorized Cancellation & Reservation Release (`CANCELLED`):**
  - Only an authenticated `PlatformAdmin` clicking **Cancel Onboarding** (with mandatory cancellation reason and audit log) can transition a `PROVISIONING` or `FAILED` client to `ClientStatus.CANCELLED`.
  - Inside a single Control DB TX:
    1. Verify `Client.status IN (PROVISIONING, FAILED)`.
    2. Set `Client.status = CANCELLED`, `cancelledAt = now()`, `cancellationReason`.
    3. Record full non-secret cancellation metadata (`emailNormalized`, `hostSanitized`, `databaseNameSanitized`) in `PlatformAuditLog` (`CLIENT_PROVISION_CANCELLED`).
    4. **Delete** the `ClientOwnerIndex` row and `ClientDatabaseCredential` row for that `clientId` (releasing the email and DB fingerprint uniqueness lock cleanly so a future onboarding attempt can reuse them).
    5. Best-effort delete any `ClientBranding.logoBlobPathname` uploaded during the cancelled attempt from Vercel Blob.
    6. **NEVER automatically delete, `DROP DATABASE`, or wipe any external Neon database or Neon project.** The platform owner retains manual control over Neon projects in the Neon console.

### 5.4 Concurrency Scenarios & Expected Outcomes

| Concurrency Scenario | Expected System Behavior | Outcome |
| :--- | :--- | :--- |
| **1. Admin double-clicks "Create Client" (`same idempotencyKey`)** | Request A creates `Client` (`PROVISIONING`) in Step 1. Request B hits `provisioningIdempotencyKey` lookup / `@unique` constraint. | Single `Client` record (`idempotencyKey`); duplicate onboarding prevented; Request B shows live status of Request A. |
| **2. Two admins onboard `owner@gmail.com` simultaneously (`different idempotencyKeys`)** | Request A commits `ClientOwnerIndex` (`emailNormalized`) in Step 1. Request B hits PostgreSQL `@unique` violation `23505` inside Step 1 TX. | Request B aborts before DNS/DB probe; returns clean validation error; zero partial external DBs created. |
| **3. Two requests submit different owner emails for the same Neon DB (`same connectionFingerprint`)** | Request A commits `ClientDatabaseCredential.connectionFingerprint` in Step 1. Request B hits `@unique` violation `23505` in Step 1. | Request B aborts immediately in Control DB; external Neon DB touched only once by Request A. |
| **4. Vercel function times out mid-Step 4 (migration running)** | Client remains `PROVISIONING` (`SCHEMA_INITIALIZED` or `DB_VERIFIED`); after `10m` without heartbeat, `/admin` flags `STALE PROVISIONING`. | Reservations hold; no unauthorized cleanup; Platform Admin clicks **Resume/Retry** safely or explicitly **Cancels**. |
| **5. Step 3/4 fails due to read-only DB role; admin cancels and retries with new DB** | Failed run marks client `FAILED`, preserves audit & `lastProvisioningError`. Explicit Cancel sets `CANCELLED` and releases `ClientOwnerIndex` + `ClientDatabaseCredential`. | Clear audit trail; email & DB cleanly reusable only after explicit authorized cancellation. |

---

## 6. Fix Issue #2 — Public Tracking Cross-Database Consistency (Transactional Outbox) `[PROPOSED ARCHITECTURE]`

### 6.1 Architectural Roles: Source of Truth vs. Routing Index
- **Client DB (`CustomerTrackingLink`):** Sole authoritative source for link existence, active/revoked status (`TrackingLinkStatus`), expiration/revocation timestamp (`revokedAt`), and customer financial portfolio view.
- **Control DB (`PublicTrackingRouteIndex`):** Strictly a **zero-PII routing pointer** mapping `tokenHash -> clientId`. Public requests never authorize purely off `PublicTrackingRouteIndex`.

### 6.2 Client DB Outbox Model (`TrackingSyncOutbox` — Additive Table)
Introduced cleanly as an **additive** Client DB model (no alterations to existing financial tables):
- `id` (`String @id @default(cuid())`)
- `eventType` (`TrackingOutboxEventType`: `UPSERT_ACTIVE` | `MARK_REVOKED`)
- `trackingLinkId` (`String`)
- `tokenHash` (`String`) — SHA-256 hash only (never plaintext token)
- `idempotencyKey` (`String @unique`) — Deterministic per mutation (e.g., `<trackingLinkId>:<eventType>:<versionOrTimestamp>`)
- `status` (`OutboxStatus @default(PENDING)`: `PENDING` | `SYNCED` | `FAILED_PERMANENT`)
- `attempts` (`Int @default(0)`)
- `nextRetryAt` (`DateTime @default(now())`)
- `lastError?` (`String`)
- `syncedAt?` (`DateTime`)
- `createdAt` (`DateTime @default(now())`), `updatedAt` (`DateTime @updatedAt`)
- Index: `[status, nextRetryAt]`, `[tokenHash, createdAt]`.

### 6.3 Exact Creation, Update/Regeneration, and Revocation Sequences

1. **Tracking Link Creation (`getOrCreateCustomerTrackingLink`):**
   - **Step A (Client DB TX):** Create `CustomerTrackingLink` (`ACTIVE`, `tokenHash`, `encryptedToken`) AND insert `TrackingSyncOutbox` row (`UPSERT_ACTIVE`, `tokenHash`, `status = PENDING`) in the **same `Serializable` Client DB transaction**.
   - **Step B (Immediate Best-Effort Sync):** Outside the TX, push `(tokenHash, clientId, ACTIVE, outboxEventId)` to Control DB `PublicTrackingRouteIndex` (idempotent `UPSERT` asserting `existing.clientId === clientId` if already present).
   - **Step C (Ack):** On Control DB success, mark `TrackingSyncOutbox.status = SYNCED`, `syncedAt = now()`. On transient Control DB error, keep `status = PENDING` with `nextRetryAt = now() + 30s`; return the link to the admin with non-blocking sync status `"Link created; public routing propagation retrying automatically"`.

2. **Tracking Link Update / Regeneration:**
   - Tokens are opaque 256-bit secrets; links are **never updated in place to mutate a token** while preserving the old hash.
   - Inside **one Client DB `Serializable` TX**:
     1. Revoke existing active `CustomerTrackingLink` (`status = REVOKED`, `revokedAt = now()`).
     2. Insert `TrackingSyncOutbox` (`MARK_REVOKED`, `oldTokenHash`, `PENDING`).
     3. Insert new `CustomerTrackingLink` (`ACTIVE`, `newTokenHash`, `newEncryptedToken`).
     4. Insert `TrackingSyncOutbox` (`UPSERT_ACTIVE`, `newTokenHash`, `PENDING`).
   - Dispatch both events (`MARK_REVOKED` first, then `UPSERT_ACTIVE`) idempotently to Control DB. Old and new tokens have cryptographically distinct SHA-256 hashes, preventing any routing confusion.

3. **Tracking Link Revocation & Automatic Write-Off Revocation (`revokeTrackingLink`, `writeOffLoan`):**
   - **Fail-Closed Ordering Guarantee:**
     1. Inside Client DB TX: set `CustomerTrackingLink.status = REVOKED`, `revokedAt = now()` AND enqueue `TrackingSyncOutbox` (`MARK_REVOKED`, `PENDING`).
     2. Immediately sync `PublicTrackingRouteIndex.status = REVOKED`, `revokedAt = now()` in Control DB; mark outbox `SYNCED` on success.
   - **Why Control DB Temporary Unavailability CANNOT Leak Data:**
     Suppose Step 1 succeeds (link revoked in Client DB) and Step 2 fails temporarily (Control DB still lists `tokenHash -> clientId` as `ACTIVE`):
     - A public visitor requests `/track/[token]`.
     - Control DB routes the request to `clientId`.
     - `/track/[token]` queries `CustomerTrackingLink` inside `clientId`'s Client DB and enforces `status === "ACTIVE" && revokedAt === null`.
     - Client DB returns `REVOKED` -> **`/track/[token]` immediately fails closed (`404 Not Found`)** and triggers opportunistic repair of the stale `PublicTrackingRouteIndex` row (`MARK_REVOKED`).
   - **What If Client DB Is Unreachable During `/track/[token]`?**
     - `/track/[token]` **fails closed immediately** (503 unavailable error page) — it **NEVER** serves cached financial data from Control DB (Control DB holds zero PII/financial data) and **NEVER** falls back to Siva Production DB, Demo DB, or another client's DB.

### 6.4 Outbox Retry, Backoff & Cross-DB Reconciliation Strategy
- **Retry Schedule & Permanent Failure Detection:**
  - Backoff progression on consecutive failures: `30s -> 2m -> 10m -> 30m -> 2h -> 6h` (max `10` attempts over ~24 hours).
  - Exceeding `10` failed sync attempts marks the outbox event `FAILED_PERMANENT` and records a high-priority `PlatformAuditLog` / `/admin` health warning so the platform operator can inspect why Control DB sync failed for that client.
  - **Duplicate Event Safety:** Every Control DB write checks `tokenHash`:
    - If missing -> insert `(tokenHash, clientId, status, lastSyncEventId)`.
    - If present with same `clientId` -> apply monotonic state update (never regress a `REVOKED` link with an older `lastSyncEventId`; compare `eventCreatedAt >= existing.syncedAt`).
    - If present with a **different `clientId`** -> reject immediately as a critical anomaly (`SecurityConflictError`) and log to `PlatformAuditLog`.
- **Periodic Reconciliation Job (Scheduled Cron + Manual `/admin` Action):**
  - Runs per `ACTIVE` client via `CRON_SECRET`-protected job (`/api/internal/reconcile-tracking`):
    1. Flush any overdue `PENDING` `TrackingSyncOutbox` rows (`status = PENDING AND nextRetryAt <= now()`).
    2. Diff active `CustomerTrackingLink.tokenHash` values in the Client DB against active `PublicTrackingRouteIndex` rows for `clientId`:
       - Active in Client DB, missing/revoked in Control DB -> enqueue/sync `UPSERT_ACTIVE` (automatically handles backfills too).
       - Missing or `REVOKED` in Client DB, still `ACTIVE` in Control DB -> mark `PublicTrackingRouteIndex.status = REVOKED`.
  - Runs under `Client.status === ACTIVE`; for `SUSPENDED` / `ARCHIVED` clients, Control DB already blocks `/track/[token]` directly without touching the client DB.

---

## 7. Security & Infrastructure Hardening Corrections `[PROPOSED ARCHITECTURE]`

### 7.1 Database Connection Validation, DNS Resolution & Anti-DNS-Rebinding (TOCTOU)
Every onboarding probe and `ClientDbManager` connection check executes strict defense-in-depth:
1. **Protocol & Format:** Allow `postgres://` or `postgresql://` only; reject UNIX socket paths, `file://`, `http://`, or multi-host injection strings; require TLS (`sslmode=require` or `sslmode=verify-full`, rejecting `disable` or `allow`).
2. **Literal & DNS-Resolved IP Blocking:**
   - Parse hostname; reject IP literals directly matching non-public ranges.
   - Perform `dns.lookup(hostname, { all: true, verbatim: true })` and inspect **every** returned IPv4/IPv6 address (including IPv4-mapped IPv6 `::ffff:x.x.x.x`), blocking:
     - Loopback (`127.0.0.0/8`, `::1/128`), Unspecified (`0.0.0.0/8`, `::/128`)
     - Private RFC1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) & IPv6 ULA (`fc00::/7`)
     - Link-Local / Cloud Metadata (`169.254.0.0/16`, `fe80::/10`)
     - Carrier-Grade NAT (`100.64.0.0/10`) & Multicast/Reserved (`224.0.0.0/4`, `240.0.0.0/4`, `ff00::/8`, documentation/benchmark ranges)
3. **DNS Rebinding / TOCTOU Mitigation:**
   - Pass a custom Node/TLS connection hook (validated single-resolution `lookup` callback returning the pre-verified public IP address from Step 2 during socket creation while preserving the original hostname as TLS SNI `servername` for Neon certificate verification), eliminating the window between DNS validation and TCP connect.
   - Apply bounded connection & statement timeouts (`connect_timeout <= 5s` during probes, `statement_timeout` bounds) so unresponsive targets cannot exhaust serverless workers.
4. **Zero URL Exposure:** Sanitize all caught exceptions (`postgresql://...` regex scrubbing) before writing `lastProvisioningError`, audit logs, or HTTP/Action errors.

### 7.2 Vercel Blob Logo Security Pipeline (Decision 2)
- Server-only upload via `/admin` (`POST /api/admin/clients/[id]/logo`) guarded by `requirePlatformAdmin()`. `BLOB_READ_WRITE_TOKEN` is never exposed to browsers.
- Enforce `<= 1 MB` (`1_048_576` bytes), allowed extensions (`.png`, `.jpg`, `.jpeg`, `.webp`), allowed `Content-Type` (`image/png`, `image/jpeg`, `image/webp`), raw magic-byte verification (PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, WebP `RIFF...WEBP`), and explicit signature scanning rejecting `<svg`, `<html`, `<script`, and `<!DOCTYPE`.
- Replace prior logo blob only **after** new upload and Control DB `ClientBranding` update succeed; delete previous `logoBlobPathname` best-effort afterward.
- Pin Vercel Blob hostname in `next.config.ts` `images.remotePatterns` and CSP `img-src`. For `pdfkit` receipts/statements, fetch logos from the verified Blob origin only with short timeout (`3s`) and size cap, falling back gracefully to initials/text crest if unavailable.

### 7.3 Database Migration Validation Strategy (Isolated Cloned DB Gate)
The Client DB migration runner (`src/lib/provisioning/migration-runner.ts`) replaces `compiled-ddl.ts`'s enum-skipping behavior and follows strict safety rules:
1. **No Single-Transaction Assumption:** Migrations are discovered in strict lexical timestamp order from `prisma/migrations/*/migration.sql`. Each migration executes individually according to PostgreSQL transaction compatibility (supporting optional `-- prisma:no-tx` / non-transactional statement splitting where DDL cannot execute inside a `BEGIN/COMMIT` block, while keeping standard DDL migrations transactional).
2. **Exact `_prisma_migrations` Checksum Parity:** Create/verify `_prisma_migrations` and compute exact SHA-256 hex digest of each `migration.sql` so subsequent `prisma migrate deploy` CLI runs see **0 pending migrations** and **0 checksum mismatches**.
3. **Mandatory Isolated Clone Validation Gate (Phase C & Phase H):** Before any Client 2+ onboarding or Siva Phase I cutover:
   - Provision a clean isolated cloned test DB/branch (e.g., Neon branch clone of empty/schema state).
   - Execute the bundled migration runner cleanly, assert exact table/enum/index/constraint inventory (`14` existing + `1` `TrackingSyncOutbox` model in Phase G), then execute `prisma migrate status` against that isolated DB to confirm `"Database schema is up to date"`.
   - **Never** test or probe the migration runner against Siva Production DB or Demo DB.

### 7.4 Explicit Protection of Existing Client 1 (Siva Production DB)
Siva's existing Production database (`DATABASE_URL`) holds live business financial records and is protected by hard architectural rules:
- **Zero Financial Rewrites:** Existing `Customer`, `Loan` (`THAVANAI`, `MONTHLY_VATTI`, `WEEKLY_RUN_VATI`), `Installment`, `InterestPeriod`, `Payment`, `PaymentAllocation`, `InterestAllocation`, `PaymentReversal`, `AuditLog`, `CustomerTrackingLink`, and `WrittenOffLoanArchive` rows and formulas remain **100% untouched**.
- **Separate Controlled Legacy Registration Workflow (Phase I Only):**
  - Preceded by verified Neon snapshot + external `pg_dump` backup AND mandatory green completion of Phase H multi-DB integration & E2E tests on isolated branches.
  - Registers Client 1 (`isLegacyProduction = true`) using **read-only reads** on Siva Prod (`Admin`, `AppSettings`, active `CustomerTrackingLink.tokenHash` values) to populate Control DB (`Client`, `ClientOwnerIndex`, `ClientDatabaseCredential`, `ClientBranding`, initial `PublicTrackingRouteIndex`).
  - Existing Siva `AppSettings` values (`businessName`, `receiptHeader`, `receiptFooter`) and `/logo.png` crest are preserved verbatim into Siva's `ClientBranding` record so Client 1 experiences **zero visual or operational loss** when `ClientBranding` becomes authoritative.
  - Any additive schema addition needed on Siva Prod post-cutover (specifically adding the `TrackingSyncOutbox` table for Phase G reliability) uses a pre-validated, strictly **additive** `prisma migrate deploy` step under an explicit maintenance approval in Phase I — never an automatic schema mutation, database reset, or destructive migration.

### 7.5 Client Owner Branding Lockdown (Decision 3) & Category Controls
- **Branding Read-Only for Client Owners:** Replace editable `BusinessSettingsForm` with a read-only Branding & Modules card in `/settings`; return HTTP `403` / `FORBIDDEN` if a Client Owner attempts to invoke `updateSettingsAction` or branding APIs (except inside isolated Demo sessions for sandbox interactivity). Only `/admin` (`PlatformAdmin`) mutates `ClientBranding`.
- **Server-Side Category Enforcement:** `enableThavanai`, `enableMonthlyVatti`, and `enableWeeklyRunVati` block new creation in `loans/new` UI, `createLoan()`, `createCustomer({ createInitialLoan: true })` (`createLoanInTransaction()`), and `activateLoan()`. Existing active/completed loans retain full collection, void, correction, receipt, statement, and report functionality.

### 7.6 Neon Free Plan & Scaling Considerations `[RECOMMENDATION]`
- Confirmed `neon.com/pricing` Free tier quotas (`100` projects, `10` branches/project, `1 GB` storage/project up to `20 GB` total, `100` CU-hours/project/mo, `5` min scale-to-zero, `5 GB` egress/project/mo, **6-hour** instant restore).
- Five initial Neon projects (`Control DB`, `Siva Prod`, `Demo DB`, `Client 2`, `Client 3`) fit Free project count limits easily, **however** a 6-hour restore window is insufficient for real-money Production ledgers (`Siva Prod` and `Control DB`). Recommend paid PITR + scheduled off-site encrypted `pg_dump` backups before commercial multi-client production operation.

---

## 8. Updated Phased Implementation Plan (Phases A–J) `[PROPOSED ARCHITECTURE]`

> **Strict Timing & Safety Rules:**
> - **Phase A is PENDING APPROVAL** (implementation has NOT started).
> - **Platform Control Neon DB creation** occurs ONLY in approved **Phase C**.
> - **Vercel Blob setup** occurs ONLY in approved **Phase F**.
> - **Zero per-client Vercel environment variables** are ever added.
> - **Phases B–H** operate exclusively on dedicated non-production test/dev Neon branches or local test Postgres instances (**Siva Prod DB and live Demo DB remain untouched**).
> - **Production deployment & Siva cutover** in **Phases I–J** require separate explicit approval after Phase H passes 100%.

| Phase | Objective | Key Modules / Files | Database & Infra Scope | Security & Verification Gate | Rollback |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **A** *(Current — Pending Approval)* | Complete architecture review, cross-doc synchronization, and explicit user sign-off. | `docs/` only (`*_v2.md`, correction report). | **No DBs, no Neon projects, no Blob stores, no env changes.** | Checklist verified; `git status` shows only `docs/` additions. | N/A |
| **B** *(Immediate Hardening)* | Fix single-tenant/Demo isolation flaws before multi-tenancy (`db.ts`, `status-sync.ts`, `exitDemoAction`, cleanup cron, remove `consolidateToSingleAdmin`). | `src/lib/db.ts`, `db-context.ts`, `status-sync.ts`, `actions/demo.ts`, `api/demo/cleanup/route.ts`, `services/settings.ts`, `actions/settings.ts`, 3 page direct queries. | Existing local/branch **`TEST_DATABASE_URL`** only. **No Prod/Demo changes.** | `typecheck`, `lint`, `test:unit` + new fail-closed Demo fallback & scoped cache unit tests. | `git revert` |
| **C** *(Control DB & Reservation Engine)* | Provision dedicated **Control DB Neon project** (upon Phase C approval); implement `control.prisma`, AES-256-GCM vault, DNS/IP rebinding validator, reservation-first engine & isolated migration validator. | `prisma/control.prisma`, `prisma/control-migrations/*`, `src/lib/control-db.ts`, `src/lib/crypto/*`, `src/lib/provisioning/*`, `scripts/bootstrap-platform-admin.ts`. | **Create Control DB Neon project** + isolated empty **Test Client DB branch** for migration validation. **No Siva Prod touch.** | Isolated clone migration test verifies exact SQL order, non-TX handling & `_prisma_migrations` parity (`prisma migrate status` clean); unit/integration tests verify Step 1 unique reservation collision blocks concurrent emails & DB fingerprints before network calls. | Drop/reset Control DB & test branches |
| **D** *(Tenant Pool & Split Auth)* | Build bounded LRU `ClientDbManager`, `DbContext`, separate `/admin/login` (`PlatformAdmin`), common `/login` (`ClientOwnerIndex`), and active-client enforcement in `requireAdmin()`/`getApiAdmin()`. | `src/lib/client-db-manager.ts`, `src/auth.ts`, `src/lib/auth-guard.ts`, `src/lib/platform-auth.ts`, `src/middleware.ts`, `src/types/next-auth.d.ts`, `src/app/admin/login/*`, `src/app/(auth)/login/*`. | Control DB + `TEST_CLIENT_1_URL`, `TEST_CLIENT_2_URL` (isolated branches). | Cross-DB isolation tests; instant suspension lockout test (`SUSPENDED`/`CANCELLED`/`ARCHIVED` rejected); cookie/secret separation verified (`PLATFORM_AUTH_SECRET !== AUTH_SECRET`). | `git revert` |
| **E** *(`/admin` Panel & Lifecycle UI)* | Build `/admin` client onboarding wizard (idempotent reservation-first 8-step machine), stale `PROVISIONING` monitor, retry/explicit cancel/suspend/archive controls, DB credential rotation, and `PlatformAuditLog` viewer. | `src/app/admin/(panel)/*`, `src/app/actions/platform-clients.ts`, `src/lib/services/platform-clients.ts`, `src/components/admin/*`. | Control DB + isolated Test Client DBs. | Verify stale detection (`>10m`), retry idempotency, explicit `CANCELLED` reservation release (without external DB deletion), zero financial imports in `/admin`, zero credential leakage in responses/logs. | `git revert` |
| **F** *(Vercel Blob & Admin-Only Branding)* | Configure **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`) upon Phase F approval; build magic-byte PNG/JPEG/WebP logo upload, `/admin` `ClientBranding` editor, read-only owner Settings view + `403` server lock, and dynamic UI/PDF/Excel/Tracking branding. | `package.json` (`@vercel/blob`), `next.config.ts`, `src/lib/storage/logo-upload.ts`, `src/app/api/admin/clients/[id]/logo/route.ts`, `src/lib/services/branding.ts`, `(app)/layout.tsx`, `brand-logo.tsx`, `splash-screen.tsx`, `settings-forms.tsx`, `actions/settings.ts`, `pdf/*`, `excel.ts`, `public-tracking-view.tsx`. | **Create Vercel Blob store** (dev/prod scoped) + Control DB `ClientBranding`. | Unit tests reject disguised `.svg`/`.html`; integration test proves Client Owner receives `403` on branding writes; visual verification of themed UI, PDF, and Excel for 2 differently branded test clients. | Fallback to default palette/crest |
| **G** *(Feature Toggles & Tracking Outbox)* | Implement per-client loan category toggles (`createLoan`, `createCustomer` initial loan, `activateLoan`, UI) and additive `TrackingSyncOutbox` + `PublicTrackingRouteIndex` retry/reconciliation jobs. | `prisma/schema.prisma` (additive `TrackingSyncOutbox` + migration), `src/lib/services/feature-guard.ts`, `loans.ts`, `customers.ts`, `tracking.ts`, `reconcile-tracking.ts`, `/track/[token]/page.tsx`, `/api/internal/reconcile-tracking`. | Control DB + isolated Test Client DBs (validated additive migration). | Unit/integration tests verify category toggles allow existing collections/reports; outbox crash/Control-DB-down tests verify **fail-closed tracking revocation** and idempotent reconciliation recovery. | `git revert` / additive rollback |
| **H** *(Mandatory Multi-DB Security & QA Gate)* | Run full adversarial, isolation, regression, and build verification before touching anything near Siva Prod. | `tests/unit/*`, `tests/integration/*`, `tests/e2e/*`. | Dedicated isolated `TEST_CONTROL_DATABASE_URL`, `TEST_CLIENT_1_URL`, `TEST_CLIENT_2_URL`, `E2E_*`. **Siva Prod untouched.** | `npm run typecheck`, `lint`, `build`, `test:unit`, `test:integration`, `test:e2e` **all pass (0 failed/skipped)** covering cross-tenant ID probes, race-condition onboarding, outbox failure/recovery, SSRF/DNS checks, and Siva regression math. | Fix before Phase I |
| **I** *(Separate Approval — Client 1 Siva Cutover)* | Register Siva existing Production DB cleanly as Client 1 (`isLegacyProduction = true`), migrate Siva `AppSettings` + `/logo.png` to `ClientBranding`, apply validated additive `TrackingSyncOutbox` migration, backfill active tracking hashes, verify live cutover. | `scripts/register-legacy-siva-client.ts` + operational checklist. | **Verified Neon snapshot + `pg_dump` backup first.** Read-only Siva metadata read -> Control DB entries; additive-only `TrackingSyncOutbox` migration via `prisma migrate deploy` (zero financial row mutation). | Smoke test Siva owner login, branding, customer/loan/payment read accuracy, existing `/track/[token]`, PDF receipt, Excel export. | Restore previous single-tenant Vercel deployment cleanly |
| **J** *(Separate Approval — Production Launch & Client 2/3)* | Operationalize PITR/off-site backups, tracking reconciliation & demo cleanup crons, and manually onboard Client 2 & Client 3 via `/admin`. | Ops runbooks, cron monitoring. | Client 2 & Client 3 independent Neon projects provisioned cleanly via `/admin`. | Verify Clients 1, 2, 3, `/admin`, `/track/[token]`, and Demo mode operate completely isolated in production. | Per-client `SUSPEND` without impacting Client 1 |
