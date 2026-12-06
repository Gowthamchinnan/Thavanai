# SIVA THUL FINANCE — Architecture Correction & Validation Report

**Date:** December 5, 2026  
**Scope:** Architecture Review, Correction & Cross-Document Validation (Documentation Only — Implementation Not Started)  
**Deliverables Covered:**
1. Preserved Originals: [Siva_Thul_Finance_Complete_Project_Documentation.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Complete_Project_Documentation.md) (v1.0.0 baseline preserved intact)
2. Corrected Architecture Proposal: [Siva_Thul_Finance_Revised_Architecture_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Revised_Architecture_v2.md) (`2.0.0`)
3. Synchronized Complete Project Documentation: [Siva_Thul_Finance_Complete_Documentation_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Complete_Documentation_v2.md) (`2.0.0`)
4. This Report: [Siva_Thul_Finance_Architecture_Correction_Report.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Architecture_Correction_Report.md)

---

## 1. Issues Found During Architecture & Documentation Audit

### Issue #1 — Onboarding Concurrency & Reservation Race Condition (`CRITICAL`)
- **Problem Identified in Prior Proposal:** Although the previous revision stated that duplicate emails and database fingerprints were checked in early steps (Steps 1 & 3), `ClientOwnerIndex` and `ClientDatabaseCredential` rows were only inserted later (Step 6) *after* external Neon DB connectivity checks, DDL migrations, and initial `Admin` owner creation.
- **Concrete Failure Mode:** Two concurrent `/admin` requests (or simultaneous tabs) submitting the same `owner@gmail.com` or Neon DB URL could both pass application-level reads before either committed Step 6—causing double provisioning against an external DB, colliding at the end with orphaned schema/user state or wasted resources.
- **Missing Lifecycle Mechanics:** No `provisioningIdempotencyKey` deduplication on accidental double-submits, no explicit crash/timeout recovery (`stale PROVISIONING` heartbeat threshold), and no clean boundary separating temporary failure retries from explicit authorized cancellation (`CANCELLED`).

### Issue #2 — Public Tracking Cross-Database Consistency (`HIGH`)
- **Problem Identified in Prior Proposal:** The prior proposal required keeping Control DB `PublicTrackingRouteIndex` (`tokenHash -> clientId`) synchronized when tracking links are created, rotated, or revoked in Client DBs, but treated this as a synchronous dual write without handling split-brain failure when one database commits and the other fails.
- **Concrete Failure Mode:**
  - If Client DB commits a new `CustomerTrackingLink` and Control DB fails, visitors opening `/track/[token]` get `404` even though the admin received an active link.
  - Worse, if a link is revoked in Client DB (manually or automatically by `writeOffLoan()`) and Control DB update fails temporarily, stale routing entries must never permit access to borrower balances.
  - Missing retry/backoff, duplicate/out-of-order event idempotency, and automated Client DB <-> Control DB reconciliation.

### Issue #3 — Document Synchronization & Terminology Drift (`HIGH`)
- **Problem Identified:**
  - The v1 architecture summary in [Siva_Thul_Finance_Complete_Project_Documentation.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Complete_Project_Documentation.md) needed full v2 synchronization covering the reservation-first state machine, `TrackingSyncOutbox` transactional outbox design, exact 6-state `ClientStatus` lifecycle, DNS/TOCTOU database validation, isolated migration verification, and aligned Phases A–J.
  - Meanwhile, the v1 proposal mixed undefined lifecycle terms (mentioning "archived" cancellation cleanup without defining `CANCELLED` / `ARCHIVED` in `ClientStatus`), had `Phase A` labeled `"Approved Architecture — Complete"` prematurely before user sign-off, and lacked detailed isolated migration and DNS-rebinding protections.

### Additional Corrections Identified (Items 6A–6E & Roadmap)
- **6A (Undefined States):** Clarified complete `ClientStatus` enum (`PROVISIONING`, `ACTIVE`, `SUSPENDED`, `FAILED`, `CANCELLED`, `ARCHIVED`), `ProvisioningStep`, `ReservationStatus` (`RESERVED`, `ACTIVE`), and `TrackingRouteStatus` (`ACTIVE`, `REVOKED`).
- **6B (DNS Rebinding / TOCTOU):** Explicit DNS lookup across all A/AAAA records + blocking private/loopback/link-local/CGNAT/reserved ranges + binding socket connection to the validated IP with preserved TLS SNI `servername` + `connect_timeout <= 5s`.
- **6C (Migration Transaction Assumptions):** Replaced implicit "apply all SQL migrations cleanly" assumption with sequential per-migration execution (supporting non-transactional DDL when needed), Prisma-exact SHA-256 checksum parity in `_prisma_migrations`, and a mandatory isolated cloned DB `prisma migrate status` gate.
- **6D (Existing Siva Production Protection):** Explicitly documented full preservation of all existing tables/records/formulas (`Customer`, `Loan`, `Installment`, `InterestPeriod`, `Payment`, `PaymentAllocation`, `InterestAllocation`, `PaymentReversal`, `AuditLog`, `CustomerTrackingLink`, `WrittenOffLoanArchive`), zero data rewrite/reset, read-only legacy registration, and controlled additive-only `TrackingSyncOutbox` migration in Phase I only after Phase H passes.
- **6E (Phase & Infrastructure Gating):** Marked Phase A as `PENDING USER APPROVAL`, gated Neon Control DB creation strictly to approved Phase C, Vercel Blob strictly to approved Phase F, Phase H as mandatory multi-DB QA gate, and Phases I/J requiring separate explicit approval.

---

## 2. Changes Made Across v2 Deliverables

1. **Created [Siva_Thul_Finance_Revised_Architecture_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Revised_Architecture_v2.md):**
   - Redesigned onboarding (Section 5) into a **Reservation-First 8-Step State Machine** where Step 1 commits `Client` (`PROVISIONING`), `ClientOwnerIndex` (`emailNormalized @unique`, `RESERVED`), `ClientDatabaseCredential` (`connectionFingerprint @unique`, AES-256-GCM encrypted, `RESERVED`), `provisioningIdempotencyKey` (`@unique`), and base `ClientBranding` inside a single local Control DB transaction *prior to any external network call*.
   - Added complete crash/timeout recovery rules (`provisioningHeartbeatAt`, `10m` stale detection, safe retry, explicit `PlatformAdmin` cancellation transitioning `PROVISIONING`/`FAILED` -> `CANCELLED` with audited release of index reservations and zero auto-deletion of Neon DBs) plus a 5-case Concurrency Scenario table.
   - Designed the **Transactional Outbox (`TrackingSyncOutbox`)** pattern in Section 6 covering atomic Client DB TX recording (`UPSERT_ACTIVE` / `MARK_REVOKED`), fail-closed ordering guarantees (Client DB `CustomerTrackingLink` checked dynamically on every `/track/[token]` request), exponential backoff (`30s -> 2m -> 10m -> 30m -> 2h -> 6h`, max `10` attempts -> `FAILED_PERMANENT`), monotonic idempotent upsert, and scheduled + manual reconciliation.
   - Added explicit 6-state `ClientStatus` lifecycle (`PROVISIONING | ACTIVE | SUSPENDED | FAILED | CANCELLED | ARCHIVED`), DNS/IP anti-rebinding validation (Section 7.1), isolated clone migration validation gate (Section 7.3), Siva Client 1 preservation specification (Section 7.4), and infrastructure-gated Phases A–J roadmap (Section 8).
2. **Created [Siva_Thul_Finance_Complete_Documentation_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Complete_Documentation_v2.md):**
   - Preserved **all** verified Sections 1–12, 15, and 16 technical documentation intact without truncation (models, formulas, security flow, workflows, Demo engine, env var names, verified `108` unit tests, known issues/tech debt ledger).
   - Fully synchronized Section 13 (`Planned SaaS Architecture`) and Section 14 (`Development Roadmap Phases A–J`) to use identical model names, enum/status names, outbox architecture, reservation-first workflow, DNS/migration gates, Siva protection guarantees, and infrastructure timing as `Siva_Thul_Finance_Revised_Architecture_v2.md`.
3. **Preserved Existing Originals:** Left [Siva_Thul_Finance_Complete_Project_Documentation.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Complete_Project_Documentation.md) untouched on disk as requested.

---

## 3. Important Design Decisions Summary

1. **PostgreSQL Constraint Reservations Over Application Locks:** Storing `ClientOwnerIndex.emailNormalized` (`@unique`) and `ClientDatabaseCredential.connectionFingerprint` (`@unique`) inside Step 1 Control DB `Serializable` TX prevents external DB races and eliminates distributed locking dependencies on serverless Vercel.
2. **Delete-on-Cancel Index Rows + Immutable Cancellation Audit:** When an authorized Platform Admin explicitly transitions `PROVISIONING`/`FAILED` -> `CANCELLED`, deleting only the reservation index rows (`ClientOwnerIndex` and `ClientDatabaseCredential`) while preserving the `Client` row (`status = CANCELLED`, reason, timestamp) and full `PlatformAuditLog` metadata allows future email/DB reuse cleanly while maintaining complete traceability and `@unique` schema simplicity.
3. **Client DB Authoritative Truth + Control DB Routing Pointer:** Even if outbox delivery to `PublicTrackingRouteIndex` lags briefly after revocation, `/track/[token]` always verifies `CustomerTrackingLink.status === ACTIVE && revokedAt === null` inside the Client DB before returning any borrower portfolio data—guaranteeing fail-closed revocation without synchronous 2PC.
4. **Siva Zero-Mutation Registration + Controlled Additive Outbox Migration:** Separating initial Siva metadata/branding capture from schema changes protects live financial data. Only the single additive `TrackingSyncOutbox` table (no existing table edits) is introduced on Siva Prod during Phase I under explicit approval and post-snapshot backup.

---

## 4. Remaining Architectural & Operational Risks Requiring Care During Implementation

1. **Neon Free Plan 6-Hour Restore Window (`[VERIFIED LIMIT]`):** Fits initial low-volume onboarding/testing (`100` projects limit), but real production financial ledgers (`Siva Prod` and `Control DB`) should upgrade to paid PITR and run automated off-site encrypted `pg_dump` backups in Phase J.
2. **PDF Generation Remote Blob Latency & SSRF (`pdfkit`):** During Phase F implementation, `buildReceiptPdf()` / `buildStatementPdf()` fetching client logos from `logoUrl` must restrict requests strictly to the trusted `*.public.blob.vercel-storage.com` host with short (`<= 3s`) timeout, size guard (`<= 1 MB`), and local crest fallback.
3. **Short-Lived Control DB Cache vs. Immediate Suspension:** `requireAdmin()` / `getApiAdmin()` must check `Client.status === ACTIVE` against Control DB without multi-minute stale caching so `/admin` suspension locks out active owner JWTs immediately.
4. **Migration Non-Transactional Statements:** Future client DB migrations containing statements incompatible with `BEGIN/COMMIT` (such as `CONCURRENTLY` or certain `ALTER TYPE` operations) must be explicitly flagged/parsed by `migration-runner.ts` and proved in Phase C on an isolated clone before fleet execution.
5. **Pre-Existing Phase B Flaws Remain Present Today:** Until Phase B is approved and implemented, existing codebase issues remain unchanged (Demo-to-Prod fallback in `db.ts`, global `status-sync.ts` TTL, `consolidateToSingleAdmin()`, client-supplied `exitDemoAction` arg, open cleanup auth fallback).

---

## 5. Cross-Document Consistency Results

Compared [Siva_Thul_Finance_Revised_Architecture_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Revised_Architecture_v2.md) and [Siva_Thul_Finance_Complete_Documentation_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Complete_Documentation_v2.md):
- **Control DB Models Verified Identical:** `PlatformAdmin`, `PlatformLoginAttempt`, `Client`, `ClientOwnerIndex`, `ClientDatabaseCredential`, `ClientBranding`, `PublicTrackingRouteIndex`, `PlatformAuditLog`.
- **Client DB Models Verified Identical:** All `14` existing verified models (`Admin`, `AppSettings`, `Customer`, `CustomerTrackingLink`, `Loan`, `Installment`, `InterestPeriod`, `Payment`, `PaymentAllocation`, `InterestAllocation`, `PaymentReversal`, `AuditLog`, `LoginAttempt`, `WrittenOffLoanArchive`) + planned additive `TrackingSyncOutbox`.
- **Enums & Lifecycle States Verified Identical:**
  - `ClientStatus`: `PROVISIONING`, `ACTIVE`, `SUSPENDED`, `FAILED`, `CANCELLED`, `ARCHIVED`.
  - `ProvisioningStep`: `RESERVED`, `CONNECTION_VALIDATED`, `DB_VERIFIED`, `SCHEMA_INITIALIZED`, `OWNER_CREATED`, `BRANDING_VERIFIED`, `FINAL_CHECK_PASSED`, `COMPLETED`.
  - `ReservationStatus`: `RESERVED`, `ACTIVE`.
  - `TrackingRouteStatus`: `ACTIVE`, `REVOKED`.
  - `TrackingOutboxEventType`: `UPSERT_ACTIVE`, `MARK_REVOKED`.
  - `OutboxStatus`: `PENDING`, `SYNCED`, `FAILED_PERMANENT`.
- **Confirmed Decisions Verified Identical:** Duplicate emails disallowed (`@unique`); Vercel Blob (`PNG`/`JPEG`/`WebP` only, no SVG/HTML); Platform-Admin-only `ClientBranding` (owner read-only, legacy `AppSettings` preserved/copied for Siva); separate dedicated Control DB Neon project.
- **Roadmap & Infrastructure Timing Verified Identical:** Phases `A–J` match scope, DB isolation boundaries, Phase `A` `PENDING APPROVAL` status, Phase `C` Control DB timing, Phase `F` Vercel Blob timing, and Phase `H` mandatory gate before Phase `I`.

---

## 6. Final Validation Checklist (14 Required Checks)

| # | Validation Criterion | Status | Verification Evidence |
| :--- | :--- | :--- | :--- |
| 1 | No contradictory onboarding transaction descriptions remain | **PASS** | Both `v2` docs explicitly state Control DB + Client DB cannot form one atomic TX and specify the 8-step reservation-first state machine. |
| 2 | Owner email uniqueness is globally enforced across client owners | **PASS** | Both `v2` docs define `ClientOwnerIndex.emailNormalized @unique` enforced inside Step 1 Postgres TX; `PlatformAdmin` remains separate. |
| 3 | Database fingerprint reservations prevent concurrent reuse | **PASS** | Both `v2` docs reserve `ClientDatabaseCredential.connectionFingerprint @unique` inside Step 1 TX before external DB access. |
| 4 | Reservation records support safe retries and cancellation | **PASS** | Both `v2` docs define `provisioningIdempotencyKey`, `provisioningHeartbeatAt` stale detection (`10m`), idempotent retries, and explicit `CANCELLED` release without deleting external Neon DBs. |
| 5 | Tracking synchronization is retryable and idempotent | **PASS** | Both `v2` docs specify `TrackingSyncOutbox` (`idempotencyKey @unique`), exponential backoff (`max 10`), monotonic upsert, and scheduled/manual reconciliation. |
| 6 | Tracking revocation fails closed | **PASS** | Both `v2` docs require Client DB revocation first, runtime Client DB `status === ACTIVE && revokedAt === null` verification, `404` on revoked/stale routes, and `503` fail-closed on DB unreachable. |
| 7 | No undefined provisioning states remain | **PASS** | All client, step, reservation, tracking, and outbox enums are explicitly enumerated and matched across both `v2` docs. |
| 8 | DNS/IP validation is explicitly included in onboarding | **PASS** | Step 2 in both `v2` docs enforces `postgres`/`postgresql` + TLS, `dns.lookup` A/AAAA checks blocking private/loopback/link-local/CGNAT/reserved ranges, IP pinning + SNI to defeat DNS rebinding TOCTOU, and `5s` timeout. |
| 9 | Database migration validation is isolated | **PASS** | Isolated cloned branch validation gate documented (`prisma migrate status` parity, sequential ordered SQL, non-TX handling, SHA-256 `_prisma_migrations` checksums; never targeting Prod/Demo). |
| 10 | Siva Production and Demo remain protected | **PASS** | Explicit Client 1 preservation spec + read-only `isLegacyProduction` workflow in Phase I post-backup/post-Phase-H; Demo remains isolated in `DEMO_DATABASE_URL` with Phase B hardening queued. |
| 11 | All four confirmed architectural decisions are reflected consistently | **PASS** | Globally unique email, Vercel Blob PNG/JPEG/WebP, Platform-Admin-only `ClientBranding`, and dedicated Control DB Neon project match across both `v2` docs. |
| 12 | Implementation has not started | **PASS** | `src/`, `prisma/`, `scripts/`, `tests/`, `package.json`, `.env*` confirmed untouched (`git status --short` shows only `docs/`). |
| 13 | No infrastructure resources have been created | **PASS** | Zero Neon CLI/API calls, zero Vercel Blob stores configured, zero deployments run; Control DB and Blob creation gated to Phases C & F respectively. |
| 14 | No source code, database, environment, or deployment changes have occurred | **PASS** | Verified directly via repository inspection (`git status --short` + command history showing read-only checks and `docs/` file writes only). |

> *(Note on runtime tests/build checks from prior audit baseline: `typecheck`, `lint`, and `test:unit` (20 files, 108 mocked tests) passed earlier on December 5, 2026; live `test:integration`, `test:e2e`, and `npm run build` remain **NOT VERIFIED** because code execution/builds against live DBs are outside this documentation-only phase.)*
