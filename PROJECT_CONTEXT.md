# GS Portal — Project Context & Engineering Reference

> **Purpose:** Token-efficient architectural, domain, schema, and guardrail reference for AI assistants working on **GS Portal** (package `siva-thul-finance`).

---

## 1. Project Overview & Business Domain

**GS Portal** is a multi-tenant finance management platform tailored for local Indian lending and micro-finance businesses. Each onboarded finance business operates in an isolated tenant workspace while a super-admin control plane manages provisioning, branding, module entitlements, health, and billing holds.

### Core Business Use Cases
1. **Thavanai (`THAVANAI`)**: Fixed-repayment installment loans (Daily, Weekly, or Monthly). Supports upfront deduction (`netDisbursed = nominalAmount - deductionAmount`) with contractual repayment equal to `nominalAmount`, automatic schedule generation, oldest-first payment allocation, and balance tracking.
2. **Monthly Vatti (`MONTHLY_VATTI`)**: Monthly simple-interest loans (`principal * rate / 100`) where interest payments never reduce principal; supports `FLAT_SIMPLE` and `REDUCING_BALANCE` modes, partial payments, and principal reduction.
3. **Run Vatti (`WEEKLY_RUN_VATI`)**: Flexible-frequency simple-interest loans (`DAILY`, `WEEKLY`, `MONTHLY`) with optional per-day interest rate & paid/pending day tracking (`runVatiFlexibleDays`).
4. **Borrower Tracking Links (`/track/[token]`)**: Read-only, unauthenticated, token-secured public status pages for borrowers to view loan balances, installment schedules, and payment history (zero PII/internal notes exposed).
5. **Fund & Partners (`/fund-partners`)**: Optional capital & profit-sharing ledger tracking owner/partner capital inflows (`CAPITAL_IN`), withdrawals (`CAPITAL_OUT`), profit payouts (`PROFIT_PAYOUT`), live deployed-in-market metrics, and monthly profit splits (`FIXED_MONTHLY` + `PROFIT_SHARE`).
6. **Collections, Receipts, Statements & Exports**: Today/Overdue/Upcoming queues, PDF payment receipts & loan statements (`pdfkit`), multi-sheet Excel exports (`exceljs`), and WhatsApp share/onboarding links.

### Tech Stack
- **Framework:** Next.js `15.5.29` (App Router, Server Actions, Turbopack/Webpack), React `19.1.0`, TypeScript `5` (`strict: true`)
- **Database & ORM:** PostgreSQL (Neon serverless `@neondatabase/serverless`) + Prisma `6.19.3` (dual schemas: Tenant `@prisma/client` & Control Plane `@prisma/control-client`)
- **Auth & Crypto:** NextAuth `5.0.0-beta.32` (JWT sessions, Credentials providers), `@node-rs/argon2` (Argon2id), Node `crypto` AES-256-GCM & HMAC-SHA256
- **UI & Styling:** Tailwind CSS `v4`, Radix UI primitives (`dialog`, `alert-dialog`, `dropdown-menu`), Lucide icons, Recharts, Sonner toasts
- **Precision & Validation:** `decimal.js` (`precision: 40`, `ROUND_HALF_UP`), `zod`, `react-hook-form`
- **Testing:** Vitest `3.2.4` (unit & integration), Playwright `1.56.1` (E2E)

---

## 2. Architecture & Multi-Tenancy Model

### Dual-Database Isolation
- **Control Plane DB (`prisma/control.prisma` → `CONTROL_DATABASE_URL`, client in `src/lib/control-db.ts`):**
  - Stores `PlatformAdmin`, `Client`, `ClientOwnerIndex`, `ClientDatabaseCredential`, `ClientBranding`, `PublicTrackingRouteIndex`, `PlatformAuditLog`, `PlatformLoginAttempt`.
  - Also maintains a dynamic JSONB key-value table `_platform_control_config` (`src/lib/platform-control.ts`) for per-tenant feature presets, maintenance/billing flags, health snapshots, error ring buffers, global broadcast banners, admin activity trail, and `fund_partners:<scopeKey>` stores.
- **Tenant DBs (`prisma/schema.prisma` → per-client Neon PostgreSQL URL, routed via `src/lib/db.ts` & `src/lib/client-db-manager.ts`):**
  - Each active client has its own dedicated Neon PostgreSQL database/schema.
  - `src/lib/db.ts` exports a global `prisma` `Proxy` that resolves the target `PrismaClient` per request via AsyncLocalStorage (`src/lib/db-context.ts`) with NextAuth session fallback (`src/lib/effective-db-context.ts`), failing closed if a Demo or Client context cannot be verified.
  - `src/lib/client-db-manager.ts` caches up to `MAX_POOLS = 20` active client pools (`IDLE_TTL_MS = 6 min`, `CREDENTIAL_RECHECK_TTL_MS = 15s`, `METADATA_TTL_MS = 15s`) and immediately evicts pools if `Client.status !== "ACTIVE"` or `reservationStatus !== "ACTIVE"`.
  - Non-`public` schemas use `SET LOCAL search_path TO "<schema>", public` inside `$transaction`.
  - Read operations automatically retry transient connection errors via `withDbRetry` (up to 3–4 attempts with exponential backoff).
- **Demo Sandbox Isolation (`src/lib/demo/demo-engine.ts`):**
  - Uses `DEMO_DATABASE_URL` (strictly validated never to equal `DATABASE_URL` or share its `public` schema).
  - Creates ephemeral PostgreSQL schemas (`demo_<24-hex>`) registered in `public._demo_session_registry` with a 1-hour TTL (`DEMO_SESSION_TTL_MS`), seeded from compiled DDL (`src/lib/demo/compiled-ddl.ts`, `src/lib/demo/demo-seed.ts`).
  - Cleaned up on logout (`exitDemoAction`) or lazily via `cleanupExpiredSessions()` / `/api/demo/cleanup`.

### Credential Encryption & Deduplication
- **AES-256-GCM (`src/lib/crypto/client-credentials.ts`):** Tenant `databaseUrl` is encrypted using `CLIENT_DB_ENCRYPTION_KEY` with 12-byte random IV, 16-byte authTag, and Additional Authenticated Data (AAD) `client:${clientId}` so credential rows cannot be swapped across tenants. Decrypted only in memory.
- **HMAC-SHA256 DB Fingerprinting (`computeConnectionFingerprint`):** Computes deterministic HMAC-SHA256 (keyed by `CONTROL_FINGERPRINT_KEY`) over canonical `host:port/database?schema=schema` stored in `ClientDatabaseCredential.connectionFingerprint` (`@unique`), preventing duplicate DB registration across clients.
- **SSRF & URL Validation (`src/lib/provisioning/url-validator.ts`):** Enforces `postgresql://`/`postgres://`, mandatory TLS (`sslmode=require`/`verify-full`), blocks loopback/RFC1918/link-local/CGNAT/reserved IPv4 & IPv6 ranges (both syntactic and via `dns.lookup` resolution), and blocks registering `CONTROL_DATABASE_URL` or `DEMO_DATABASE_URL` (`public` schema).

### Provisioning Flow (`src/lib/provisioning/state-machine.ts`)
1. **Reservation-first (`onboardNewClient`):** Validates logo PNG (`<= 300 KB`, magic bytes check) and URL syntax, checks `idempotencyKey`, and runs a `Serializable` Control DB transaction creating `Client` (`PROVISIONING`/`RESERVED`), `ClientOwnerIndex`, `ClientDatabaseCredential`, `ClientBranding`, and `PlatformAuditLog`.
2. **External Steps (`executeExternalProvisioningSteps`):**
   - `CONNECTION_VALIDATED`: Decrypts URL in memory, validates DNS/IPs, runs `SELECT 1`.
   - `DB_VERIFIED`: Checks PostgreSQL >= 14, `CREATE` privilege, and empty schema (or resumable `_prisma_migrations` owned by same email).
   - `SCHEMA_INITIALIZED`: Runs bundled migrations from `prisma/migrations/` via `src/lib/provisioning/migration-runner.ts` and writes `_prisma_migrations` checksums.
   - `OWNER_CREATED`: Hashes owner password with Argon2id, inserts single `Admin` row and `AppSettings` singleton.
   - `BRANDING_VERIFIED` → `FINAL_CHECK_PASSED` → `COMPLETED` (`ACTIVE` or `SUSPENDED` + `reservationStatus: ACTIVE`).
3. **Attach Existing DB (`attachExistingClient`):** Strictly read-only inspection of live legacy DBs (`isLegacyProduction: true`), verifies required tables & existing `Admin` email, syncs active `CustomerTrackingLink` hashes to `PublicTrackingRouteIndex`, and never alters tenant data.

### Authentication & Session Roles (`src/auth.ts`, `src/lib/auth-guard.ts`)
- **JWT Strategy (`maxAge: 8h`, `updateAge: 15m`):** `httpOnly`, `sameSite: "lax"`, `__Secure-authjs.session-token` in production.
- **Roles (`AppUserRole` in `src/types/next-auth.d.ts`):**
  - `PLATFORM_ADMIN`: Authenticates against `PlatformAdmin` in Control DB (`requirePlatformAdmin()`, redirected to `/platform-admin`; blocked from tenant DB access).
  - `CLIENT_OWNER`: Resolves `emailNormalized` via `ClientOwnerIndex` (must be `ACTIVE`), then verifies password against `Admin` in the tenant's isolated DB (`requireAdmin()`).
  - `LEGACY_ADMIN`: Single-tenant fallback when `CONTROL_DATABASE_URL` is unconfigured (`productionPrisma`).
  - `DEMO_GUEST`: Signs in via `"demo"` Credentials provider (`demoSessionId` validated against `_demo_session_registry`).
- **Session Revocation (`src/lib/session-epoch.ts`):** `sessionFingerprint(passwordHash)` stores a 16-hex SHA-256 slice in JWT `sessionEpoch`. Any password change/reset immediately invalidates older JWTs. `ClientControlConfig.forceLogoutBefore` also invalidates sessions issued prior to that timestamp.
- **Rate Limiting (`src/lib/rate-limit.ts`):** 5 failed login attempts per 15 min per email/IP, 20 IP-wide auth failures per 15 min, 120 tenant writes/min, 60 platform writes/min.

---

## 3. Database Schema Summary

### Tenant Database (`prisma/schema.prisma`)
- **Enums:** `LoanCategory` (`THAVANAI`, `MONTHLY_VATTI`, `WEEKLY_RUN_VATI`), `InterestCalculationMethod` (`FLAT_SIMPLE`, `REDUCING_BALANCE`), `LoanFrequency` (`DAILY`, `WEEKLY`, `MONTHLY`), `LoanStatus` (`DRAFT`, `ACTIVE`, `COMPLETED`, `CANCELLED`, `WRITTEN_OFF`), `InstallmentStatus` (`UPCOMING`, `DUE_TODAY`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`), `PaymentMode` (`CASH`, `BANK_TRANSFER`, `UPI`, `OTHER`), `PaymentStatus` (`POSTED`, `VOIDED`), `TrackingLinkStatus` (`ACTIVE`, `REVOKED`).
- **`Admin`**: `id`, `email` (`@unique`), `name`, `passwordHash`, `lastLoginAt`.
- **`AppSettings`**: Singleton (`id = "singleton"`): `businessName`, `currency` (`INR`), `timezone` (`Asia/Kolkata`), `receiptHeader`, `receiptFooter`.
- **`Customer`**: `id`, `seq` (`autoincrement`), `code` (`@unique`, `TM-C0001`), `fullName`, `mobile`, `alternateMobile?`, `address?`, `notes?`, `archivedAt?`. Relations: `loans`, `payments`, `trackingLinks`.
- **`CustomerTrackingLink`**: `customerId`, `tokenHash` (`@unique`, SHA-256), `encryptedToken` (AES-256-GCM), `status`, `revokedAt?`.
- **`Loan`**: `id`, `seq`, `reference` (`@unique`: `TM-L` / `TM-V` / `TM-RV` + `YYYY-00001`), `customerId`, `category`, `nominalAmount`, `deductionAmount`, `netDisbursed`, `totalRepayment`, `installmentAmount`, `installmentCount`, `frequency`, `firstDueDate?`, `interestRate?` (`Decimal(6,3)`), `interestType?`, `collectionDay?`, `maturityDate?`, `principalRepaymentArrangement?`, `unpaidInterestHandling?`, `startDate`, `disbursementDate?`, `status`, `createdById?`, `activatedAt?`, `closedAt?`. Relations: `installments`, `interestPeriods`, `payments`.
- **`Installment`** *(Thavanai)*: `(loanId, sequence)` unique, `dueDate`, `scheduledAmount`, `paidAmount`, `status`.
- **`InterestPeriod`** *(Monthly Vatti & Run Vatti)*: `(loanId, sequence)` unique, `fromDate`, `dueDate`, `principalBase`, `interestRate`, `scheduledAmount`, `paidAmount`, `status`.
- **`Payment`**: `id`, `seq`, `receiptNumber` (`@unique`: `TM-RYYYY-00001`), `loanId`, `customerId`, `amount`, `principalAmount`, `interestAmount`, `previousPrincipal?`, `newPrincipal?`, `previousInterest?`, `newInterest?`, `paidAt`, `mode`, `status`, `idempotencyKey?` (`@unique`), `voidedAt?`, `voidReason?`. Relations: `allocations` (`PaymentAllocation`), `interestAllocations` (`InterestAllocation`), `reversal` (`PaymentReversal`).
- **`AuditLog`**, **`LoginAttempt`**, **`WrittenOffLoanArchive`**: Full immutable audit trail, DB-backed login rate-limiting, and JSON snapshots (`loanSnapshot`, `paymentsArchive`, `schedulesArchive`) created when `writeOffLoan` deletes an operational loan.

### Control Plane Database (`prisma/control.prisma`)
- **`PlatformAdmin`**: `id`, `emailNormalized` (`@unique`), `name`, `passwordHash`, `isActive`, `lastLoginAt`.
- **`PlatformLoginAttempt`**: `(ipAddress, emailNormalized)` unique, `attemptCount`, `windowStartedAt`, `lockedUntil?`.
- **`Client`**: `id`, `slug` (`@unique`), `legalName`, `status` (`PROVISIONING`, `ACTIVE`, `SUSPENDED`, `FAILED`, `CANCELLED`, `ARCHIVED`), `provisioningStep` (`RESERVED` → `COMPLETED`), `provisioningIdempotencyKey` (`@unique`), `enableThavanai`, `enableMonthlyVatti`, `enableWeeklyRunVati`, `isLegacyProduction`.
- **`ClientOwnerIndex`**: `emailNormalized` (`@unique`), `ownerName`, `clientId` (`@unique`), `reservationStatus`.
- **`ClientDatabaseCredential`**: `clientId` (`@unique`), `connectionFingerprint` (`@unique`), `encryptedUrl`, `iv`, `authTag`, `keyVersion`, `hostSanitized`, `databaseNameSanitized`, `schemaSanitized`, `lastValidatedResolvedIps`.
- **`ClientBranding`**: `clientId` (`@unique`), `businessDisplayName`, `tagline?`, `primaryColor`, `secondaryColor`, `logoUrl?` (data URL), `logoSha256?`, `receiptHeader?`, `receiptFooter?`, `supportPhone?`, `supportEmail?`, `address?`.
- **`PublicTrackingRouteIndex`**: `tokenHash` (`@unique`), `clientId`, `status` (`ACTIVE`, `REVOKED`) — routes `/track/[token]` to the right tenant DB.
- **`PlatformAuditLog`**: `platformAdminId?`, `targetClientId?`, `action` (`PlatformAuditAction`), `metadata` (`Json`), `ipAddress?`.
- **`_platform_control_config`** *(managed raw SQL JSONB table in Control DB)*: Stores `global_broadcast`, `client_control:<id>` (`ClientControlConfig`), `client_health:<id>`, `client_errors:<id>`, `admin_activity`, `db_test_pass:<id>`, and `fund_partners:<scopeKey>`.

### Strict Schema Safety Rules
- **NEVER** modify `prisma/schema.prisma`, `prisma/control.prisma`, or run `prisma db push` / `prisma migrate` against live production/control DBs without explicit user approval.
- Tenant DBs are migrated exclusively through `prisma/migrations/` (which `migration-runner.ts` checksums and replays during provisioning).

---

## 4. Core Financial Logic & Calculation Rules

All monetary math uses `decimal.js` (`D()`, `safeD()`, `money()`, `precision: 40`, `ROUND_HALF_UP`) in `src/lib/money.ts`. Dates use India Standard Time (`Asia/Kolkata`, UTC+05:30) via `src/lib/dates.ts`.

### A. Thavanai (`THAVANAI` — `src/lib/schedule.ts`, `src/lib/allocation.ts`)
- **Amounts:**
  - `netDisbursed = nominalAmount - deductionAmount` (`deductionAmount < nominalAmount`).
  - `totalRepayment === nominalAmount` (enforced in `validation.ts` and `createLoanInTransaction`).
  - Expected gross margin = `totalRepayment - netDisbursed` (i.e., `deductionAmount`).
- **Schedule Generation (`buildSchedule`):**
  - Supports `DAILY`, `WEEKLY`, `MONTHLY` up to `MAX_INSTALLMENTS = 1000`.
  - If `installmentCount` is omitted: `count = ceil(totalRepayment / installmentAmount)`.
  - If `installmentCount` is provided: validates `last = totalRepayment - installmentAmount * (count - 1)` satisfies `0 < last <= installmentAmount`.
  - Rows `1..N-1` get `installmentAmount`; row `N` absorbs the exact remainder (`total - running`) so `sum(scheduledAmount) === totalRepayment`.
- **Payment Allocation & Balance Tracking (`postPaymentInTx`):**
  - Overpayments (`amount > sum(scheduledAmount - paidAmount)`) are rejected.
  - `allocateToInstallments` allocates oldest (`sequence` ascending) open installments first.
  - `principalAmount = amount`, `interestAmount = 0.00`.
  - Loan marks `COMPLETED` when `totalCollected >= totalRepayment`.
- **Realized Profit (`src/lib/profit.ts`):**
  - `realizedLoanMargin = max(0, sum(POSTED payment.amount) - netDisbursed)` — profit is only realized once collected cash exceeds actual `netDisbursed`.

### B. Monthly Vatti (`MONTHLY_VATTI` — `src/lib/vatti-engine.ts`) & Run Vatti (`WEEKLY_RUN_VATI` — `src/lib/run-vati-engine.ts`)
- **Core Invariants:**
  - `netDisbursed = nominalAmount - deductionAmount`.
  - Simple interest only — **unpaid interest is never compounded or capitalized**.
  - **Interest payments NEVER reduce principal.**
  - `remainingPrincipal = max(0, nominalAmount - sum(POSTED principalAmount))`.
  - `accruedInterest = sum(interestPeriods where dueDate <= today).scheduledAmount`.
  - `pendingInterest = max(0, accruedInterest - sum(POSTED interestAmount))`.
  - `totalOutstanding = remainingPrincipal + pendingInterest`.
- **Interest Calculation:**
  - **Monthly Vatti:** `scheduledAmount = principal * (rate / 100)`. Default horizon = 12 periods (or derived up to `maturityDate`, capped at 120). Supports `collectionDay` (`1..31`, clamped to `daysInMonth`).
  - **Run Vatti:** Supports `DAILY` (default 90 periods, `periodDays = 1`), `WEEKLY` (default 26 periods, `periodDays = 7`, optional `collectionDay` `0..6`), and `MONTHLY` (default 12 periods, `periodDays = 30`).
- **Flexible Per-Day Rate (`runVatiFlexibleDays`):**
  - When enabled, the entered rate is a **daily rate** (`dailyInterest = principal * rate / 100`), and each period schedules `dailyInterest * periodDays` (`1`, `7`, or `30`).
  - `isRunVatiPerDayPeriod` infers per-day mode from persisted `(principalBase, interestRate, scheduledAmount)` without a schema column.
  - `computeRunVatiDayBreakdown` computes `totalDays`, `paidDays = floor(paid / daily)`, `pendingDays`, and exact `remainder` for partial/overdue periods.
- **Payment Allocation (`postPaymentInTx`):**
  - `paymentType`:
    - `INTEREST_ONLY` (or default when no breakdown given): `interestPortion = amount`, `principalPortion = 0`.
    - `PRINCIPAL_ONLY`: `principalPortion = amount`, `interestPortion = 0`.
    - `COMBINED`: honors explicit `interestAmount + principalAmount === amount`.
    - `FULL_SETTLEMENT`: `interestPortion = accruedPendingInterest`, `principalPortion = currentRemainingPrincipal`.
  - Interest allocates oldest-first across open `InterestPeriod` rows (`allocateInterestToPeriods`); overpaying total open interest is rejected.
  - **Principal Reduction Re-basing:** Whenever `principalPortion > 0` (regardless of `FLAT_SIMPLE` or `REDUCING_BALANCE` in `postPaymentInTx`), all future unpaid `InterestPeriod` rows (`dueDate > paymentDateISO && paidAmount == 0`) are recalculated against `newRemainingPrincipal` (`recalculateMonthlyPeriodForPrincipal` / `recalculateRunVatiPeriodForPrincipal`).
  - **Loan Closure & Void Reversal:** Closes as `COMPLETED` when `newRemainingPrincipal <= 0 && newInterest <= 0` and deletes unaccrued future placeholder periods (`dueDate > today && paidAmount <= 0`). `voidPaymentInTx` reverses `PaymentAllocation`/`InterestAllocation`, re-bases future periods back to restored principal, re-opens `COMPLETED` loans to `ACTIVE`, and recreates missing placeholder periods.
- **Realized Profit (`src/lib/profit.ts`):** `sum(POSTED payment.interestAmount)`.

### C. Fund & Partners (`src/lib/fund-partners-calc.ts`, `src/lib/services/fund-partners.ts`)
- Stored per-tenant in Control DB (`_platform_control_config` under `fund_partners:<scopeKey>`). Demo mode auto-seeds sample owner & partner records.
- **Partner Balances (`computePartnerSummaries`):** `netInvestedCapital = sum(CAPITAL_IN) - sum(CAPITAL_OUT)`. `CAPITAL_OUT` cannot exceed `netInvestedCapital` (and `CAPITAL_IN` deletion is blocked if it would make net capital negative).
- **Fund Health (`computeFundHealthMetrics`):**
  - `totalInvestedFund` = sum of `netInvestedCapital` for `ACTIVE` partners.
  - `deployedInMarket` (`computePortfolioFinanceFromRecords`): for `ACTIVE` `THAVANAI` loans, `max(0, netDisbursed - totalPaid * (netDisbursed / totalRepayment))`; for `ACTIVE` Vatti/Run Vatti loans, `max(0, nominalAmount - principalPaid)`.
  - `totalCollectedInterestProfit`: for `THAVANAI`, proportional `payment.amount * (deductionAmount / totalRepayment)`; for Vatti/Run Vatti, `payment.interestAmount`.
  - `availableCashInHand = totalInvestedFund + totalCollectedInterestProfit - deployedInMarket - totalProfitDistributed`.
- **Profit Distribution (`computeMonthlyProfitSplit`):**
  1. `distributableProfit` = `customProfitOverride` (if provided) or `monthCollectedInterestProfit`.
  2. `FIXED_MONTHLY` active partners receive `netInvestedCapital * (ratePercent / 100)` first.
  3. `remainingSharePool = max(0, distributableProfit - totalFixedMonthlyCommitment)`.
  4. `PROFIT_SHARE` active partners receive `remainingSharePool * (ratePercent / 100)` (sum of active `PROFIT_SHARE` percentages cannot exceed `100%`).

---

## 5. Routes, Server Actions & Feature Flags Map

### App Routes (`src/app/`)
| Route Group | Paths | Responsibility |
|---|---|---|
| **Public / Auth** | `/login`, `/post-login`, `/track/[token]` | Login + Demo launch, role-based redirect (`/platform-admin` vs `/dashboard`), public borrower tracking |
| **Tenant App (`(app)/`)** | `/dashboard` | 4 KPI cards (today's collection, balance to collect, overdue, given on active loans) + due-today queue; category breakdown, recent payments and net profit inside one collapsed "View details" group |
| | `/customers`, `/customers/new`, `/customers/[id]`, `/customers/[id]/edit` | Borrower CRUD, archive/restore, tracking link management, unified post-create loan dialog |
| | `/loans`, `/loans/new`, `/loans/[id]` | Loan listing, creation (`THAVANAI`/`MONTHLY_VATTI`/`WEEKLY_RUN_VATI`), detail schedule, payment dialog, edit/write-off |
| | `/collections`, `/collections/today`, `/collections/overdue`, `/collections/upcoming` | Collection queues across installments & interest periods |
| | `/payments`, `/payments/[id]` | Payment ledger, receipt details, void & correct-and-replace |
| | `/fund-partners` | Partner capital ledger, health summary, monthly profit split *(gated by `enableCapitalLedger`)* |
| | `/reports` | Report builder UI (8 report types incl. 6-sheet workbook) |
| | `/settings`, `/settings/entries` | Business/profile/password settings + unified entry management & correction UI |
| **Super-Admin** | `/platform-admin` | Super-Control Fleet Dashboard (health ping, storage, maintenance, billing hold, module presets, DB rotation, broadcast) |
| | `/platform-admin/clients`, `.../clients/new`, `.../clients/attach`, `.../clients/[id]` | Client directory, 8-step provisioning, read-only legacy DB attach, branding/logo, features, password reset |
| | `/platform-admin/settings` | Platform Admin password rotation |
| **API Routes (`api/`)** | `/api/auth/[...nextauth]` | NextAuth handlers |
| | `/api/health` | Production DB healthcheck (`SELECT 1`) |
| | `/api/demo/cleanup` | Expired demo schema cleanup (`CRON_SECRET` or non-demo admin) |
| | `/api/loans/[id]/statement` | PDF loan statement (`pdfkit`) |
| | `/api/payments/[id]/receipt` | PDF payment receipt (`pdfkit`) |
| | `/api/reports/export` | Excel `.xlsx` workbook download (`exceljs`) |
| | `/api/platform-admin/clients/[id]/snapshot` | Read-only safe JSON snapshot export for super-admin |

### Server Actions (`src/app/actions/`)
- `auth.ts`: `loginAction`, `logoutAction`
- `demo.ts`: `startDemoAction`, `exitDemoAction`
- `customers.ts`: `createCustomerAction`, `updateCustomerAction`, `setCustomerArchivedAction`
- `loans.ts`: `createLoanAction`, `activateLoanAction`, `cancelLoanAction`, `writeOffLoanAction`, `updateLoanAction`
- `payments.ts`: `recordPaymentAction`, `voidPaymentAction`, `correctPaymentAction`
- `fund-partners.ts`: `loadFundPartnersMonthAction`, `createFundPartnerAction`, `toggleFundPartnerStatusAction`, `recordFundTransactionAction`, `deleteFundTransactionAction`
- `settings.ts`: `updateSettingsAction` (blocked for `CLIENT_OWNER` since Control DB branding is authoritative), `updateProfileAction`, `changePasswordAction`
- `tracking.ts`: `generateTrackingLinkAction`, `regenerateTrackingLinkAction`, `revokeTrackingLinkAction`
- `platform-clients.ts`: `createClientAction`, `attachExistingClientAction`, `updateClientBrandingAction`, `updateClientFeaturesAction`, `updateClientStatusAction`, `retryClientProvisioningAction`, `cancelClientProvisioningAction`, `uploadClientLogoAction`, `removeClientLogoAction`, `deleteClientAction`, `changePlatformPasswordAction`, `listClientUsersAction`, `resetClientUserPasswordAction`
- `platform-super-control.ts`: `saveGlobalBroadcastAction`, `getGlobalBroadcastStateAction`, `refreshClientHealthAction`, `updateClientDisplayNameAction`, `clearClientErrorLogsAction`, `updateClientAccessControlsAction`, `forceLogoutClientSessionsAction`, `updateClientModulePresetsAction`, `testClientDbUrlAction`, `saveRotatedClientDbUrlAction`

### Core Libraries (`src/lib/`)
- **DB & Security:** `db.ts`, `db-context.ts`, `effective-db-context.ts`, `control-db.ts`, `client-db-manager.ts`, `auth-guard.ts`, `password.ts`, `session-epoch.ts`, `security.ts`, `rate-limit.ts`, `request-ip.ts`, `errors.ts`, `audit.ts`, `action-result.ts`
- **Financial & Domain:** `money.ts`, `dates.ts`, `schedule.ts`, `allocation.ts`, `installments.ts`, `vatti-engine.ts`, `run-vati-engine.ts`, `profit.ts`, `fund-partners-calc.ts`, `references.ts`, `constants.ts`, `validation.ts`, `loan-permissions.ts`, `tracking.ts`, `whatsapp.ts`
- **Exports & i18n:** `pdf/base.ts`, `pdf/receipt.ts`, `pdf/statement.ts`, `excel.ts`, `i18n/tamil-labels.ts`, `branding-logo.ts`
- **Platform & Provisioning:** `platform-control.ts`, `platform/whatsapp-onboarding.ts`, `provisioning/state-machine.ts`, `provisioning/migration-runner.ts`, `provisioning/url-validator.ts`, `crypto/client-credentials.ts`
- **Demo:** `demo/demo-engine.ts`, `demo/demo-seed.ts`, `demo/compiled-ddl.ts`, `demo/embedded-ddl.json`
- **Services (`src/lib/services/`):** `balances.ts`, `collections.ts`, `customers.ts`, `dashboard.ts`, `entries.ts`, `feature-guard.ts`, `fund-partners.ts`, `loans.ts`, `payments.ts`, `platform-clients.ts`, `platform-fleet.ts`, `reports.ts`, `settings.ts`, `status-sync.ts`, `tracking.ts`

### Feature Flags Storage & Enforcement (`src/lib/services/feature-guard.ts` & `src/lib/platform-control.ts`)
| Flag | Storage Location | Default | Enforcement |
|---|---|---|---|
| `enableThavanai` | `Client.enableThavanai` (Control DB) / `ClientControlConfig` (`__primary__`) | `true` | `getActiveLoanCategoryPermissions()`, `assertLoanCategoryEnabled("THAVANAI")`, UI category tabs |
| `enableMonthlyVatti` | `Client.enableMonthlyVatti` (Control DB) / `ClientControlConfig` (`__primary__`) | `true` | `getActiveLoanCategoryPermissions()`, `assertLoanCategoryEnabled("MONTHLY_VATTI")`, UI category tabs |
| `enableWeeklyRunVati` | `Client.enableWeeklyRunVati` (Control DB) / `ClientControlConfig` (`__primary__`) | `true` | `getActiveLoanCategoryPermissions()`, `assertLoanCategoryEnabled("WEEKLY_RUN_VATI")`, UI category tabs |
| `enableCapitalLedger` *(Fund & Partners)* | `ClientControlConfig.enableCapitalLedger` (`_platform_control_config`) | `false` (`true` in Demo) | `isFundPartnersEnabled()`, `assertFundPartnersEnabled()`, nav link in `app-nav.tsx`, `/fund-partners` page & actions |
| `runVatiFlexibleDays` | `ClientControlConfig.runVatiFlexibleDays` (`_platform_control_config`) | `false` (`true` in Demo) | `isRunVatiFlexibleDaysEnabled()`, per-day rate & day-breakdown UI in `LoanForm`, `PaymentForm`, `PublicTrackingView` |
| `tamilHelperLabels` | `ClientControlConfig.tamilHelperLabels` (`_platform_control_config`) | `false` (`true` in Demo) | `isTamilHelperLabelsEnabled()`, `<TamilSubLabel>` rendering across forms/cards/tracking |
| `allowedRunVatiFrequencies` | `ClientControlConfig.allowedRunVatiFrequencies` | `["DAILY","WEEKLY","MONTHLY"]` | `assertLoanCategoryEnabled("WEEKLY_RUN_VATI", freq)` & `LoanForm` |
| `maintenanceMode` / `billingHold` | `ClientControlConfig` (`_platform_control_config`) | `false` | `app/(app)/layout.tsx` (maintenance lockout / billing banner), `assertTenantWritable()` on all write actions |

---

## 6. Super-Admin (`/platform-admin`) & Onboarding Workflows

1. **Tenant Provisioning (`/platform-admin/clients/new`, `CreateClientForm`):**
   - Collects business info, branding/logo PNG, single owner email + initial password (8+ chars, letter + digit, or random generator), Neon PostgreSQL URL, and loan module toggles (`enableThavanai`, `enableMonthlyVatti`, `enableWeeklyRunVati`).
   - Confirmed via `AlertDialog`, executes `createClientAction` → 8-step reservation-first state machine (`onboardNewClient`).
   - Failed/interrupted provisions can be retried (`retryClientProvisioningAction`) or cleanly cancelled (`cancelClientProvisioningAction`) to release unique email/DB reservations without touching external Neon DBs.
   - Immediately opens `OnboardingCredentialsDialog` upon completion.
2. **Super-Admin Password Reset (`ClientUsersResetSection` & `ResetPasswordDialog`):**
   - Embedded in `/platform-admin/clients/[id]` and Super-Control drawer (`super-control-dashboard.tsx`).
   - `listClientUsersAction` queries `Admin` rows (excluding `passwordHash`) from the client's isolated DB (even if `SUSPENDED`/`ARCHIVED` via transient connection).
   - `resetClientUserPasswordAction` → `resetClientUserPassword` hashes new password with **Argon2id** (`memoryCost: 19456, timeCost: 2, parallelism: 1`), updates `Admin.passwordHash`, automatically invalidating all active user JWTs via `sessionFingerprint(passwordHash)`, logs to `PlatformAuditLog`, and displays `OnboardingCredentialsPanel` with the new credentials.
3. **Bilingual WhatsApp Onboarding (`src/lib/platform/whatsapp-onboarding.ts`, `src/components/platform-admin/whatsapp-onboarding-card.tsx`):**
   - Generates Tamil (`"ta"`, default) or English (`"en"`) onboarding messages branded for **GS Portal** containing login URL, User ID, Password, dynamic bullets matching enabled features (`thavanai`, `vatti`/`runVati`, `fundPartners`), quick-start steps, and security tip.
   - `normalizeWhatsAppOnboardingPhone` converts 10-digit Indian numbers (or 11-digit `0`-prefixed) to `91<digits>` for `https://wa.me/<digits>?text=...` (falls back to `https://wa.me/?text=...` if no valid phone).
   - Provides one-click **Share on WhatsApp** and **Copy Message** buttons.

---

## 7. UI/UX Conventions, Mobile Standards & i18n

- **Mobile Viewport Standards (`360px–430px`):**
  - Touch-friendly interactive targets (`min-h-10` / `min-h-11` on buttons, inputs, nav items), `touch-action: manipulation` in `globals.css`, tabular numbers (`.num`), responsive grids (`grid-cols-1` / `sm:grid-cols-2`), and sticky form action footers (`sticky bottom-0`).
  - Dialogs use `w-[calc(100vw-1.5rem)] max-w-lg max-h-[90dvh] overflow-y-auto` so modals fit `360px` screens without horizontal overflow or clipped footers.
- **Single-Close-Button (`×`) Dialog Rule:**
  - `DialogContent` (`src/components/ui/dialog.tsx`) renders one top-right `×` `DialogPrimitive.Close` button by default (`hideCloseButton = false`), and `DialogHeader` applies `pr-10` to prevent title overlap. Do **not** add duplicate custom `×` close buttons inside dialog bodies/headers (use `hideCloseButton` if a custom close is strictly required, and prefer `Cancel` / `Done / Close` footer actions).
- **Unified Post-Customer-Creation Loan Flow (`src/components/forms/customer-create-dialog.tsx` & `customer-form.tsx`):**
  - `CustomerForm` includes a **"Create first loan immediately"** checkbox (`createInitialLoan`). When checked, the customer is saved first (`createCustomerAction` with `createInitialLoan: false`), and `CustomerCreateDialog` / `NewCustomerFlow` immediately opens the full `LoanCreateDialog` (`LoanForm`) pre-selected to the newly created customer—giving access to all categories (`THAVANAI`, `MONTHLY_VATTI`, `WEEKLY_RUN_VATI`), schedules, rates, and flexible day options without duplicating loan form fields.
- **Spoken Tamil Helper Labels (`src/lib/i18n/tamil-labels.ts`, `src/components/shared/tamil-sub-label.tsx`):**
  - Gated by `tamilHelperLabels` (`false` by default, `true` in Demo).
  - `<TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.<key>} />` renders everyday spoken Tamil sub-labels beneath English UI terms (e.g., `thavanai` → `வாரத் தவணை`, `monthlyVatti` → `மாத வட்டி`, `runVati` → `நாள் வட்டி`, `netDisbursed` → `கையில் கொடுத்தது`, `principal` → `அசல்`, `interest` → `வட்டி`, `collected` → `வசூல் ஆனது`, `balance` → `பாக்கி`, `dueToday` → `இன்று வசூல்`, `overdue` → `தாமதம்`, `netProfit` → `மொத்த லாபம்`).
- **UI conventions (`UI_DECLUTTER.md`):**
  - 12px minimum for secondary text (`text-xs`); never `text-[9/10/11px]`. Cards use `p-4`, inputs `text-base`, tap targets `min-h-11`.
  - Collapsible groups use native `<details>` with a `min-h-11` `<summary>` and `.details-chevron`; content stays mounted (never conditionally rendered).
  - Lists show at most 3 data points + 1 primary action; status badges only for attention states; category badges only when more than one loan module is enabled.
  - Forms keep 4-5 essentials visible and put everything else in ONE "Advanced Options" `<details>` that auto-opens on validation errors but stays user-toggleable.
  - Dialogs keep exactly one × (the `DialogContent` default) and primary actions use `size="lg"`.
- **Customer list read fields (`src/lib/services/customers.ts`):** `CustomerListRow.singleActiveLoanId` and `activeLoanSummaries` (`{ id, category, frequency, nominalAmount, balance }[]`) are presentation-only values derived from the same per-loan balances already summed into `outstanding`; they never feed calculations and are not part of any write payload.

---

## 8. Coding Guardrails & Verification Commands

### Strict Guardrails
1. **No Unapproved Live DB Schema Alterations:** Never run `prisma db push`, `prisma migrate deploy`, or alter live Control/Tenant schemas without explicit user approval. All client schema changes must go through versioned `prisma/migrations/`.
2. **Never Leak Secrets or Credentials:** Never log, serialize, or expose `DATABASE_URL`, `CONTROL_DATABASE_URL`, `DEMO_DATABASE_URL`, `encryptedUrl`, `iv`, `authTag`, encryption keys, or password hashes (`sanitizeLogMessage` in `src/lib/errors.ts`).
3. **Decimal & Timezone Discipline:** Always use `D()`/`safeD()`/`money()` from `src/lib/money.ts` for financial math (never raw JS floating-point arithmetic) and `src/lib/dates.ts` (`Asia/Kolkata`) for date boundaries.
4. **Tenant Write & Feature Enforcement:** Every tenant mutation action must call `requireAdmin()`, `checkWriteRateLimit()`, and `assertTenantWritable()`, and loan/module actions must enforce `assertLoanCategoryEnabled()` / `assertFundPartnersEnabled()`.
5. **No Build During Routine Verification:** Do **not** run `npm run build` or `next build` for routine verification (avoids mutating `.next` / triggering DB-bound build side effects).

### Verification Commands
Run these non-destructive static and unit checks after code changes:
- **TypeScript check:** `npm run typecheck` (`tsc --noEmit`)
- **ESLint check:** `npm run lint` (`eslint .`)
- **Unit tests (32 test files in `tests/unit/`):** `npm run test:unit` (`vitest run tests/unit`)

*(Note: `npm run test:integration` and `npm run test:e2e` require configured test databases/Playwright environment and are separate from routine unit verification.)*
