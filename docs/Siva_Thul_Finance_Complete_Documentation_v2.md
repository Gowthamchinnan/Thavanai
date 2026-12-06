# SIVA THUL FINANCE — Complete Project Documentation (v2 — Synchronized Edition)

**Document Version:** `2.0.0` (Synchronized with [Siva_Thul_Finance_Revised_Architecture_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Revised_Architecture_v2.md))  
**Application Version:** `1.0.0` (verified in `package.json`)  
**Generated On:** December 5, 2026  
**Audit & Correction Mode:** Read-Only Codebase Inspection + Architecture Documentation Synchronization (zero source-code, Prisma schema, database, environment, or deployment modifications)  
**Target Audience:** Onboarding Software Engineers, SaaS Architects, Database Administrators, and Security Reviewers  

> **Implementation Status Legend Used Throughout This Document**
> - **IMPLEMENTED**: Verified directly in the existing repository source files and Prisma schema.
> - **PARTIALLY IMPLEMENTED**: Core backend or schema exists, but UI/API exposure or operational integration is incomplete.
> - **PLANNED**: Target multi-client SaaS capability designed for post-approval Phases B–J; **not** present in the current codebase. Implementation has **not** started.
> - **NOT VERIFIED**: Could not be executed or confirmed during this read-only audit (e.g., live production DB contents, integration/E2E test runs against live Postgres, production build).

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Product Overview](#2-product-overview)
3. [Technology Stack](#3-technology-stack)
4. [Complete Codebase Structure](#4-complete-codebase-structure)
5. [Database Architecture](#5-database-architecture)
6. [Authentication and Security](#6-authentication-and-security)
7. [Complete Business Functionality](#7-complete-business-functionality)
8. [Complete User Workflows](#8-complete-user-workflows)
9. [Demo Mode Architecture](#9-demo-mode-architecture)
10. [Current Deployment and Environment](#10-current-deployment-and-environment)
11. [Testing and Quality Status](#11-testing-and-quality-status)
12. [Known Issues and Technical Debt](#12-known-issues-and-technical-debt)
13. [Planned SaaS Architecture (Not Implemented — Pending Approval)](#13-planned-saas-architecture-not-implemented--pending-approval)
14. [Development Roadmap (Phases A–J)](#14-development-roadmap-phases-aj)
15. [Glossary of Technical & Domain Terms](#15-glossary-of-technical--domain-terms)
16. [Verification & Unverified Items Ledger](#16-verification--unverified-items-ledger)

---

## 1. Executive Summary

**Siva Thul Finance** is a working, single-business, mobile-first loan and manual cash collection management web application built with **Next.js 15 App Router**, **React 19**, **TypeScript**, **Prisma ORM 6**, **Neon PostgreSQL**, and **Auth.js v5**.

It replaces paper ledgers and spreadsheets for private lending operations across three distinct Indian lending models:
1. **Thavanai** (fixed-installment repayment loans: Daily, Weekly, or Monthly),
2. **Monthly Vatti** (monthly simple or reducing-balance interest-only loans where interest never reduces principal), and
3. **Weekly Run Vati** (weekly simple or reducing-balance interest-only loans where interest never reduces principal).

All financial math uses `decimal.js` (`precision: 40`, `ROUND_HALF_UP`) and `Asia/Kolkata` timezone semantics. Mutations execute inside `Serializable` PostgreSQL transactions with row-level `FOR UPDATE` locking, idempotency keys, immutable void/correction trails, PDF receipt/statement generation (`pdfkit`), 6-sheet Excel reporting (`exceljs`), encrypted/hashed read-only customer tracking links (`/track/[token]`), transactional loan write-off archival (`WrittenOffLoanArchive`), and a schema-isolated **Try Demo** workspace (`DEMO_DATABASE_URL`).

**Current State vs. Planned Multi-Client Direction:** Today, the repository is strictly **single-tenant** (`Admin` table + `AppSettings` `id = "singleton"`). Transforming it into a multi-client SaaS platform with **one physically isolated Neon PostgreSQL project per client**, a **separate Platform Control Database (`prisma/control.prisma`)**, a **reservation-first onboarding state machine**, a **transactional outbox for public tracking routing synchronization**, **Vercel Blob logo storage**, **Platform-Admin-only branding**, and **per-client loan category controls** is **PLANNED (Pending Explicit User Approval)** and documented cleanly in [Section 13](#13-planned-saas-architecture-not-implemented--pending-approval) and [Siva_Thul_Finance_Revised_Architecture_v2.md](file:///d:/Sivaprabhu/docs/Siva_Thul_Finance_Revised_Architecture_v2.md).

---

## 2. Product Overview

### Purpose & Problem Solved
Private money lenders and micro-finance operators commonly track loans manually using physical notebooks or ad-hoc spreadsheets. This creates frequent errors in installment tracking, principal vs. interest separation, overdue calculation, receipt numbering, and customer balance inquiries. **Siva Thul Finance** provides a single-lender digital register where:
- Every collection is recorded **manually** (cash, bank transfer, offline UPI, or other—no payment gateway or automatic bank debit is connected).
- Every customer can hold multiple simultaneous loans across all three categories without mixing formulas or balances.
- Every modification to a customer, loan, or payment requires a documented reason and writes an append-only `AuditLog` entry.
- Borrowers can view their own read-only repayment progress via a revocable URL without creating a borrower account.

### Target Users & Roles (Current vs. Planned)
| Role / Surface | Status | Access & Capabilities |
| :--- | :--- | :--- |
| **Administrator (`Admin` model)** | **IMPLEMENTED** | Full operational control over customers, loans, schedules, collections, reversals, corrections, write-offs, PDF/Excel exports, tracking links, and business settings. |
| **Demo Guest (`DEMO_ADMIN_ID`)** | **IMPLEMENTED** | Temporary 1-hour isolated sandbox workspace seeded with sample customers/loans; profile/password/admin governance actions are blocked. |
| **Public Borrower (`/track/[token]`)** | **IMPLEMENTED** | Unauthenticated, read-only access to a single customer's `ACTIVE` and `COMPLETED` loan balances, payment schedule, and payment history using a 256-bit secret link. |
| **Platform Admin (`PlatformAdmin`) & Multi-Client Owners** | **PLANNED** | Separate platform owner identity (`/admin`, zero client financial access) and 1 isolated owner login per onboarded business (no staff/borrower logins). |

### Application Lifecycle & Important Product Decisions `[IMPLEMENTED]`
- **Manual Bookkeeping Only**: Explicitly stated in UI footers (`src/app/(auth)/login/page.tsx`, `src/lib/pdf/receipt.ts`, `src/lib/pdf/statement.ts`).
- **Fixed Thavanai Repayment Rule**: `validation.ts` and `services/loans.ts` enforce `totalRepayment === nominalAmount` on `THAVANAI` loans—lender profit is captured through the upfront `deductionAmount` (`netDisbursed = nominalAmount - deductionAmount`), not by inflating `totalRepayment` above `nominalAmount`.
- **No Silent Interest Capitalization**: `MONTHLY_VATTI` and `WEEKLY_RUN_VATI` use simple interest per period (`principal * rate / 100`); unpaid interest accumulates as pending interest and never compounds into principal.
- **Immutable Financial Ledger**: Posted payments are never edited in place or deleted by normal corrections; corrections void the original receipt (`PaymentReversal`) and issue a new receipt atomically (`correctPayment()`).
- **Hard Deletion on Write-Off After Archival**: Writing off an active loan (`writeOffLoan()`) snapshots the complete loan, schedule, and payments into `WrittenOffLoanArchive` and deletes the operational `Loan` and dependent rows so written-off balances are cleanly removed from active ledgers and public tracking.

---

## 3. Technology Stack `[IMPLEMENTED]`

All versions below are verified directly from `package.json` and configuration files:

| Technology | Verified Version | Purpose & Usage | Why Included |
| :--- | :--- | :--- | :--- |
| **Next.js** | `15.5.29` | Full-stack App Router framework (`src/app/`), Server Components, Server Actions (`src/app/actions/`), Route Handlers (`src/app/api/`), Middleware (`src/middleware.ts`). | Server-first rendering and zero-API-boilerplate Server Actions for mutations. |
| **React** | `19.1.0` | UI rendering (`react`, `react-dom`) including React 19 `useActionState` (`login-form.tsx`) and `React.cache` (`auth-guard.ts`, `settings.ts`). | Modern RSC + concurrent UI transitions. |
| **TypeScript** | `^5` (`strict: true`) | End-to-end static type safety across services, validation, and components (`tsconfig.json`). | Prevents financial and schema type drift. |
| **Tailwind CSS** | `^4` (`@tailwindcss/postcss`) | CSS-first styling via `@import "tailwindcss";` and `@theme inline` in `src/app/globals.css`. *(Note: `README.md` still mentions v3, which is outdated.)* | Utility-first responsive mobile/desktop UI with dark mode support. |
| **shadcn/ui (Radix UI)** | `@radix-ui/react-*` (`dialog`, `alert-dialog`, `dropdown-menu`, `label`, `slot`), `class-variance-authority`, `clsx`, `tailwind-merge` | Accessible UI primitives in `src/components/ui/` configured via `components.json` (`new-york` style). | Predictable, customizable accessible dialogs and forms. |
| **Prisma ORM** | `6.19.3` (`prisma`, `@prisma/client`) | Schema modeling (`prisma/schema.prisma`), migrations, type-safe queries, `$extends` read-retry middleware, `Serializable` transactions, raw `FOR UPDATE` locks. | Strong PostgreSQL typing and migration management. |
| **Neon PostgreSQL** | `@neondatabase/serverless` `^1.2.1` + `ws` | Hosted serverless PostgreSQL for Production (`DATABASE_URL`) and Demo (`DEMO_DATABASE_URL` via WebSocket `Pool`). | Serverless Postgres scaling with isolated schema provisioning for Demo mode. |
| **Auth.js v5** | `next-auth@^5.0.0-beta.32` | Credentials authentication (`credentials` & `demo` providers) and encrypted JWT session cookies (`src/auth.ts`). | Integrated Next.js App Router session management. |
| **Argon2id** | `@node-rs/argon2@^2.2.2` | Password hashing & verification (`src/lib/password.ts`: `memoryCost: 19_456`, `timeCost: 2`, `parallelism: 1`, `outputLen: 32`). | Memory-hard modern password hashing resistant to GPU cracking. |
| **Decimal.js** | `decimal.js@^10.6.0` | Arbitrary-precision INR arithmetic (`src/lib/money.ts`: 40-digit precision, `ROUND_HALF_UP`). | Eliminates IEEE-754 floating-point rounding bugs in money calculations. |
| **React Hook Form + Zod** | `react-hook-form@^7.62.0`, `zod@^3.25.76`, `@hookform/resolvers@^5.2.2` | Shared client + server input validation schemas (`src/lib/validation.ts`). | Enforces identical validation rules on UI forms and Server Actions. |
| **PDFKit** | `pdfkit@^0.17.2` | Server-side A4 PDF generation for receipts and statements (`src/lib/pdf/`) using bundled `assets/fonts/NotoSans-*.ttf`. | Crisp printable receipts/statements with ₹ symbol glyph support. |
| **ExcelJS** | `exceljs@^4.4.0` | Server-side `.xlsx` multi-sheet workbook generation (`src/lib/excel.ts`, `src/lib/services/reports.ts`). | Generates formatted financial workbooks with totals and auto-filters. |
| **Recharts / Sonner / Lucide / next-themes** | `recharts@^3.10.1`, `sonner@^2.0.7`, `lucide-react@^0.545.0`, `next-themes@^0.4.6` | Dashboard charts, toast notifications, icons, and light/dark theme switching. | Polished operational UX. |
| **Vitest & Playwright** | `vitest@^3.2.4`, `@playwright/test@^1.56.1`, `tsx@^4.20.6` | Unit/integration test runner (`tests/unit`, `tests/integration`) and browser E2E runner (`tests/e2e`). | Automated regression protection for financial integrity. |
| **Vercel** | `.vercel/project.json`, `next.config.ts` | Serverless Node.js hosting (`binaryTargets = ["native", "rhel-openssl-3.0.x"]`, `outputFileTracingIncludes` for fonts). | Zero-ops deployment for Next.js App Router. |

---

## 4. Complete Codebase Structure `[IMPLEMENTED]`

```text
D:\Sivaprabhu\
├── assets/fonts/                  # NotoSans-Regular.ttf & NotoSans-Bold.ttf for PDFKit ₹ rendering
├── prisma/
│   ├── schema.prisma              # 14 models & 8 enums (single-tenant PostgreSQL schema)
│   ├── seed.ts                    # Settings initialization & optional SEED_DEMO_DATA seeder
│   └── migrations/                # 7 SQL migrations (20261116180622_init -> 20261202210000_written_off_loan_archive)
├── public/                        # Static favicon.ico & logo.png
├── scripts/
│   ├── bootstrap-admin.ts         # CLI: npm run admin:setup (creates/updates Admin via Argon2id)
│   └── migrate-demo-db.ts         # Safety-checked migration script targeting DEMO_DATABASE_URL
├── src/
│   ├── auth.ts                    # NextAuth v5 config (Credentials + Demo providers, JWT/Session callbacks)
│   ├── middleware.ts              # Cookie-presence guard on page routes (excludes /api/*)
│   ├── types/                     # next-auth.d.ts (Session/JWT augmentation), ws.d.ts
│   ├── app/
│   │   ├── globals.css            # Tailwind v4 tokens, dark theme, splash/loader animations
│   │   ├── layout.tsx             # Root layout: Geist fonts, ThemeProvider, SplashScreen, Toaster
│   │   ├── page.tsx               # Redirects "/" -> "/dashboard"
│   │   ├── loading.tsx / error.tsx / not-found.tsx
│   │   ├── (auth)/login/page.tsx  # Branded split login page + Try Demo trigger
│   │   ├── (app)/                 # Protected authenticated workspace route group
│   │   │   ├── layout.tsx         # Calls requireAdmin() + getSettings(), renders DemoBanner & AppNav
│   │   │   ├── dashboard/page.tsx
│   │   │   ├── customers/         # list, new, [id] detail, [id]/edit
│   │   │   ├── loans/             # list, new, [id] detail
│   │   │   ├── collections/       # index redirect, today, overdue, upcoming
│   │   │   ├── payments/          # list, [id] receipt detail
│   │   │   ├── reports/page.tsx   # Workbook & report export UI + summary counts
│   │   │   └── settings/          # Business/Admin settings + settings/entries (Entry Management)
│   │   ├── track/[token]/page.tsx # Public read-only customer tracking page (IP rate-limited)
│   │   ├── actions/               # 7 Server Action files: auth, customers, demo, loans, payments, settings, tracking
│   │   └── api/                   # auth/[...nextauth], health, demo/cleanup, loans/[id]/statement, payments/[id]/receipt, reports/export
│   ├── components/
│   │   ├── collections/           # collections-view.tsx (shared Due Today / Overdue / Upcoming view)
│   │   ├── customers/             # customer-detail-view.tsx, tracking-link-card.tsx
│   │   ├── dashboard/             # dashboard-view.tsx (metrics, category cards, charts, due/recent lists)
│   │   ├── forms/                 # customer/loan/payment/login/report/settings forms & dialogs + try-demo-button
│   │   ├── layout/                # app-nav.tsx (desktop sidebar, mobile bottom nav), demo-banner.tsx
│   │   ├── settings/              # entry-management-client.tsx, entry-edit-dialogs.tsx
│   │   ├── shared/                # brand-logo, loan-action-buttons, void-payment-button, archive-customer-button, whatsapp-share, royal-loader, splash-screen, status-badge, pagination, empty-state, error-view, page-header
│   │   ├── tracking/              # public-tracking-view.tsx
│   │   └── ui/                    # button, card, dialog, alert-dialog, dropdown-menu, input, badge, label, separator, indian-currency-input
│   └── lib/
│       ├── db.ts                  # Proxy-based Prisma router (productionPrisma vs demo schema client) + withDbRetry
│       ├── db-context.ts          # AsyncLocalStorage<{ isDemo, demoSessionId }>
│       ├── auth-guard.ts          # requireAdmin, resolveActiveAdmin, getApiAdmin
│       ├── password.ts / rate-limit.ts / session-epoch.ts / request-ip.ts
│       ├── money.ts / dates.ts / constants.ts / references.ts / validation.ts / errors.ts / action-result.ts / utils.ts
│       ├── schedule.ts / allocation.ts / installments.ts / vatti-engine.ts / run-vati-engine.ts
│       ├── tracking.ts / whatsapp.ts / audit.ts / excel.ts
│       ├── demo/                  # demo-engine.ts, demo-seed.ts, compiled-ddl.ts, embedded-ddl.json
│       ├── pdf/                   # base.ts, receipt.ts, statement.ts
│       └── services/              # balances, collections, customers, dashboard, entries, loans, payments, reports, settings, status-sync, tracking
└── tests/
    ├── setup.ts
    ├── unit/                      # 20 unit test suites (108 tests total)
    ├── integration/               # lifecycle.test.ts (requires TEST_DATABASE_URL with "_test")
    └── e2e/                       # global-setup.ts, workflow.spec.ts (requires E2E_DATABASE_URL)
```

> **Note on Hooks**: Although `components.json` defines an alias `"hooks": "@/hooks"`, there is **no `src/hooks/` directory** in the repository; components use React built-in hooks (`useState`, `useEffect`, `useMemo`, `useRef`, `useTransition`, `useActionState`) directly.

### Architectural Layering
1. **Presentation Layer (`src/app/(app)/`, `src/components/`)**: Server Components verify auth (`requireAdmin()`), fetch data from `src/lib/services/*` (with 3 pages—`loans/new/page.tsx`, `customers/[id]/edit/page.tsx`, and `reports/page.tsx`—calling `prisma` directly), and pass serialized props to `"use client"` interactive forms/dialogs.
2. **Mutation & Export Layer (`src/app/actions/`, `src/app/api/`)**: Server Actions validate input with Zod (`src/lib/validation.ts`), verify auth, call services with `admin.id` and client IP (`getActionIp()`), and call `revalidatePath()`. API routes stream binary PDFs/XLSX with `Cache-Control: no-store`.
3. **Domain & Math Layer (`src/lib/services/`, `src/lib/*-engine.ts`, `schedule.ts`, `allocation.ts`)**: Pure financial calculation functions sit outside Prisma; service modules orchestrate `Serializable` transactions, row locks, audit logging, and status synchronization.

---

## 5. Database Architecture `[IMPLEMENTED]`

The Prisma schema (`prisma/schema.prisma`) defines **8 enums** and **14 models** targeting PostgreSQL.

### Entity-Relationship Diagram

```mermaid
erDiagram
    Admin ||--o{ Loan : "createdBy"
    Admin ||--o{ Payment : "createdBy"
    Admin ||--o{ AuditLog : "actor"
    Customer ||--o{ Loan : "has"
    Customer ||--o{ Payment : "has"
    Customer ||--o{ CustomerTrackingLink : "has"
    Loan ||--o{ Installment : "has (THAVANAI)"
    Loan ||--o{ InterestPeriod : "has (VATTI/RUN_VATI)"
    Loan ||--o{ Payment : "receives"
    Payment ||--o{ PaymentAllocation : "allocates to"
    Installment ||--o{ PaymentAllocation : "paid by"
    Payment ||--o{ InterestAllocation : "allocates to"
    InterestPeriod ||--o{ InterestAllocation : "paid by"
    Payment ||--o| PaymentReversal : "voided by"
    WrittenOffLoanArchive {
        string id PK
        string originalLoanId UK
        string customerId
        jsonb loanSnapshot
        jsonb paymentsArchive
        jsonb schedulesArchive
    }
    AppSettings {
        string id PK
        string businessName
    }
    LoginAttempt {
        string id PK
        string email
    }
```

### Enums
- `LoanCategory`: `THAVANAI`, `MONTHLY_VATTI`, `WEEKLY_RUN_VATI`
- `InterestCalculationMethod`: `FLAT_SIMPLE`, `REDUCING_BALANCE`
- `LoanFrequency`: `DAILY`, `WEEKLY`, `MONTHLY`
- `LoanStatus`: `DRAFT`, `ACTIVE`, `COMPLETED`, `CANCELLED`, `WRITTEN_OFF`
- `InstallmentStatus`: `UPCOMING`, `DUE_TODAY`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`
- `PaymentMode`: `CASH`, `BANK_TRANSFER`, `UPI`, `OTHER`
- `PaymentStatus`: `POSTED`, `VOIDED`
- `TrackingLinkStatus`: `ACTIVE`, `REVOKED`

### Complete Model Inventory

| Model | Purpose | PK & Key Fields | Foreign Keys & Relations | Unique Constraints & Indexes |
| :--- | :--- | :--- | :--- | :--- |
| **`Admin`** | Single-tenant administrator login identity. | `id` (`cuid`), `email`, `name`, `passwordHash`, `lastLoginAt`, `createdAt`, `updatedAt`. | Reverse: `loans`, `payments`, `auditLogs`. | Unique: `email`. |
| **`AppSettings`** | Business display & receipt metadata. | `id` (`@default("singleton")`), `businessName`, `currency` (`"INR"`), `timezone` (`"Asia/Kolkata"`), `receiptHeader`, `receiptFooter`, `updatedAt`, `updatedById` (no FK). | None (unlinked `updatedById`). | PK only. |
| **`Customer`** | Borrower profile. | `id` (`cuid`), `seq` (`autoincrement`), `code` (`TM-C0001`), `fullName`, `mobile`, `alternateMobile?`, `address?`, `notes?`, `archivedAt?`. | Reverse: `loans`, `payments`, `trackingLinks`. | Unique: `seq`, `code`. Indexes: `[fullName]`, `[mobile]`, `[archivedAt]`. |
| **`CustomerTrackingLink`** | Public tracking token store (1 active per customer enforced in TX). | `id` (`cuid`), `customerId`, `tokenHash`, `encryptedToken`, `status`, `revokedAt?`. | FK `customerId -> Customer.id` (`Cascade`). | Unique: `tokenHash`. Index: `[customerId, status]`. |
| **`Loan`** | Core loan contract across all 3 categories. | `id`, `seq` (`autoincrement`), `reference` (`TM-L...`/`TM-V...`/`TM-RV...`), `customerId`, `category`, `nominalAmount`, `deductionAmount`, `netDisbursed`, `totalRepayment`, `installmentAmount`, `installmentCount`, `frequency`, `firstDueDate?` (`Date`), `interestRate?` (`Decimal(6,3)`), `interestType?`, `collectionDay?`, `maturityDate?` (`Date`), `principalRepaymentArrangement?`, `unpaidInterestHandling?`, `startDate` (`Date`), `disbursementDate?` (`Date`), `status`, `notes?`, `terms?`, `createdById?`, `activatedAt?`, `closedAt?`. | FK `customerId -> Customer.id` (`Restrict`); FK `createdById -> Admin.id` (`SetNull`). Reverse: `installments`, `interestPeriods`, `payments`. | Unique: `seq`, `reference`. Indexes: `[customerId, status]`, `[category, status]`, `[status]`, `[status, firstDueDate]`, `[status, startDate]`. |
| **`Installment`** | Fixed repayment rows for `THAVANAI`. | `id`, `loanId`, `sequence`, `dueDate` (`Date`), `scheduledAmount` (`Decimal(14,2)`), `paidAmount`, `status`. | FK `loanId -> Loan.id` (`Cascade`). Reverse: `allocations`. | Unique: `[loanId, sequence]`. Indexes: `[loanId, dueDate]`, `[status, dueDate]`. |
| **`InterestPeriod`** | Scheduled interest cycles for `MONTHLY_VATTI` & `WEEKLY_RUN_VATI`. | `id`, `loanId`, `sequence`, `fromDate` (`Date`), `dueDate` (`Date`), `principalBase`, `interestRate`, `scheduledAmount`, `paidAmount`, `status`. | FK `loanId -> Loan.id` (`Cascade`). Reverse: `allocations`. | Unique: `[loanId, sequence]`. Indexes: `[loanId, dueDate]`, `[status, dueDate]`. |
| **`Payment`** | Immutable collection ledger + balance snapshots. | `id`, `seq` (`autoincrement`), `receiptNumber`, `loanId`, `customerId`, `amount`, `principalAmount`, `interestAmount`, `previousPrincipal?`, `newPrincipal?`, `previousInterest?`, `newInterest?`, `paidAt`, `mode`, `status`, `notes?`, `idempotencyKey?`, `createdById?`, `voidedAt?`, `voidReason?`. | FK `loanId -> Loan.id` (`Restrict`); FK `customerId -> Customer.id` (`Restrict`); FK `createdById -> Admin.id` (`SetNull`). Reverse: `allocations`, `interestAllocations`, `reversal`. | Unique: `seq`, `receiptNumber`, `idempotencyKey`. Indexes: `[loanId, paidAt]`, `[loanId, status]`, `[customerId, paidAt]`, `[status, paidAt]`. |
| **`PaymentAllocation`** | Links a `Payment` to `Installment` rows (`THAVANAI`). | `id`, `paymentId`, `installmentId`, `amount`, `createdAt`. | FK `paymentId -> Payment.id` (`Cascade`); FK `installmentId -> Installment.id` (`Cascade`). | Unique: `[paymentId, installmentId]`. Index: `[installmentId]`. |
| **`InterestAllocation`** | Links a `Payment` to `InterestPeriod` rows (`VATTI` / `RUN_VATI`). | `id`, `paymentId`, `interestPeriodId`, `amount`, `createdAt`. | FK `paymentId -> Payment.id` (`Cascade`); FK `interestPeriodId -> InterestPeriod.id` (`Cascade`). | Unique: `[paymentId, interestPeriodId]`. Index: `[interestPeriodId]`. |
| **`PaymentReversal`** | Audit detail when a `POSTED` payment is voided. | `id`, `paymentId`, `amount`, `reason`, `reversedById?` (no FK), `reversedAt`. | FK `paymentId -> Payment.id` (`Restrict`). | Unique: `paymentId`. Index: `[reversedAt]`. |
| **`AuditLog`** | Append-only operational audit log. | `id`, `actorId?`, `action`, `entityType`, `entityId`, `summary`, `metadata` (`Json?`), `ipAddress?`, `createdAt`. | FK `actorId -> Admin.id` (`SetNull`). | Indexes: `[entityType, entityId]`, `[action, entityType, createdAt]`, `[createdAt]`, `[actorId]`. |
| **`LoginAttempt`** | Tracks login attempts for IP/email rate limiting. | `id`, `email`, `ipAddress?`, `success`, `createdAt`. | None. | Indexes: `[email, createdAt]`, `[ipAddress, createdAt]`. |
| **`WrittenOffLoanArchive`** | Historical snapshot of written-off loans after operational deletion. | `id`, `originalLoanId`, `loanReference`, `customerId`, `customerCode`, `customerName`, `category`, `reason`, `writtenOffById?`, `writtenOffByName?`, `writtenOffAt`, `nominalAmount`, `netDisbursed`, `totalCollected`, `principalPaid`, `interestPaid`, `remainingAtWriteOff`, `archivedPaymentsCount`, `loanSnapshot` (`Json`), `paymentsArchive` (`Json`), `schedulesArchive` (`Json`). | None (no FKs; intentional so operational loan deletion succeeds and archive remains standalone). | Unique: `originalLoanId`. Indexes: `[customerId, writtenOffAt]`, `[loanReference]`, `[writtenOffAt]`. |

### Database Integrity Observations
- **Unused / Unreferenced Enum Value**: `LoanStatus.WRITTEN_OFF` exists in the enum and filter UI (`loans/page.tsx`), but `writeOffLoan()` archives and **deletes** the `Loan` row rather than updating `status = 'WRITTEN_OFF'`—so no operational `Loan` row ever remains in `WRITTEN_OFF` status via the current workflow.
- **Unused UI Read Paths**: `WrittenOffLoanArchive` is written by `writeOffLoan()`, but **no page or API endpoint currently reads `WrittenOffLoanArchive`**.
- **Missing Relational Constraints**:
  - `Payment` stores both `loanId` and `customerId` via independent FKs without a DB constraint guaranteeing `Payment.customerId === Loan.customerId`.
  - `PaymentAllocation` / `InterestAllocation` do not enforce at the DB level that the `Installment`/`InterestPeriod` belongs to the same `loanId` as the `Payment`.
  - `AppSettings.updatedById` and `PaymentReversal.reversedById` lack FK constraints to `Admin`.
  - `Loan.principalRepaymentArrangement` is stored in the schema and validated in `loanInputSchema`, but is not exposed/used in loan calculations.

---

## 6. Authentication and Security `[IMPLEMENTED]`

### Step-by-Step Authentication Flow (`src/auth.ts`, `src/app/actions/auth.ts`)
1. **Submission**: `/login` renders `LoginForm` (`src/components/forms/login-form.tsx`), which submits `email` and `password` to `loginAction`.
2. **Cookie Cleanup**: `loginAction` deletes any leftover `siva_demo_session` cookie so a prior demo session cannot hijack the login database context.
3. **Rate Limiting**: `src/auth.ts` (`authorize`) extracts client IP via `clientIpFromHeaders(request.headers)` (`x-forwarded-for` first hop, fallback `x-real-ip`) and checks `isLoginRateLimited(email, ipAddress)` in `src/lib/rate-limit.ts` (**5 failed attempts within 15 minutes** matching either `email` or `ipAddress`). Note: `recordLoginAttempt()` also prunes rows older than 7 days probabilistically (5% chance per login).
4. **Credential Verification**: Looks up `prisma.admin.findUnique({ where: { email } })`, verifies `passwordHash` with Argon2id (`verifyPassword()` in `src/lib/password.ts`), records `LoginAttempt`, updates `lastLoginAt`, and returns `{ id, email, name, sessionEpoch }`.
5. **JWT & Session Callbacks**: Auth.js uses `strategy: "jwt"` (`maxAge: 8 hours`, `updateAge: 15 minutes`). `sessionEpoch` is computed via `sessionFingerprint(admin.passwordHash)` (`SHA-256("session-epoch:" + passwordHash)` truncated to 16 hex chars).
6. **Per-Request Server Validation (`src/lib/auth-guard.ts`)**:
   - `resolveActiveAdmin()` (wrapped in `React.cache`) verifies the JWT via `auth()`.
   - For production admins, it sets `DbSessionContext({ isDemo: false })`, fetches the `Admin` row from DB, and verifies `session.user.sessionEpoch === sessionFingerprint(admin.passwordHash)`. Changing a password (via `changePasswordAction` or `consolidateAdminsAction` or `npm run admin:setup --force`) immediately invalidates all existing JWTs.
   - `requireAdmin()` redirects to `/login` (or `/login?error=db_unavailable` on DB outage). `getApiAdmin()` returns `null` so API routes return HTTP `401`.
7. **Logout (`logoutAction`)**: Cleans up any active Demo schema/cookie and invokes `signOut({ redirectTo: "/login" })`.

### Route Protection & Tracking Security
- **Middleware (`src/middleware.ts`)**: Runs on `/`, `/login`, `/dashboard/:path*`, `/customers/:path*`, `/loans/:path*`, `/collections/:path*`, `/payments/:path*`, `/reports/:path*`, `/settings/:path*`. Checks **cookie presence only** (`authjs.session-token`, `__Secure-authjs.session-token`, `siva_demo_session`)—not cryptographic validity—and **does not match `/api/*`**. Real enforcement relies on `requireAdmin()` / `getApiAdmin()`.
- **Password Reset**: Self-service "forgot password" email reset is **NOT IMPLEMENTED**. Passwords are changed while authenticated in `/settings` (`changePasswordAction`) or via CLI (`npm run admin:setup -- --force`).
- **Public Tracking Security (`src/lib/tracking.ts`, `next.config.ts`)**:
  - Tokens are 256-bit random `base64url` (`^[A-Za-z0-9_-]{32,128}$`).
  - Stored hashed (`SHA-256` in `tokenHash`) for lookup and encrypted (`AES-256-GCM` in `encryptedToken` using `TRACKING_TOKEN_SECRET` or `AUTH_SECRET`) so the admin can retrieve and re-copy the active link.
  - `/track/:path*` sets `Cache-Control: private, no-store...`, `X-Robots-Tag: noindex, nofollow, noarchive`, and `Referrer-Policy: no-referrer` in `next.config.ts`.
  - In-memory IP rate limiter (`120 req/min`, `25 invalid attempts / 15 min`).

---

## 7. Complete Business Functionality `[IMPLEMENTED]`

### A. Customer Management (`src/lib/services/customers.ts`)
- **Creation**: Validates `fullName`, 10-digit Indian mobile (`normalizeMobile()` in `whatsapp.ts`: strips `+91` / leading `0`, requires `^[6-9]\d{9}$`), optional `alternateMobile`, `address`, `notes`.
- **Sequential Code**: Creates row with `temporaryReference("CUS")`, then updates `code = formatCustomerCode(seq)` -> `TM-C0001`.
- **Idempotency & Duplicate Guard**: Checks `AuditLog` (`CUSTOMER_CREATED` within 24h matching `metadata.idempotencyKey`) and checks recent duplicate (`fullName` + `mobile` created within 15 seconds).
- **Optional Initial Loan**: `CustomerForm` supports `createInitialLoan: true`, creating and activating the customer's first loan inside the same `prisma.$transaction` via `createLoanInTransaction()`.
- **Editing & Archival**: `updateCustomer()` logs `before`/`after` diffs with optional `reason`. `setCustomerArchived()` blocks archiving a customer who has any `ACTIVE` or `DRAFT` loan; archived customers remain readable for historical reports but cannot receive new loans.

### B. Loan Categories (`src/lib/services/loans.ts`, `schedule.ts`, `vatti-engine.ts`, `run-vati-engine.ts`)

| Dimension | 1. Thavanai (`THAVANAI`) | 2. Monthly Vatti (`MONTHLY_VATTI`) | 3. Weekly Run Vati (`WEEKLY_RUN_VATI`) |
| :--- | :--- | :--- | :--- |
| **Concept** | Fixed installment repayment loan | Monthly interest-only loan + flexible principal repayments | Weekly interest-only loan + flexible principal repayments |
| **Required Inputs** | `nominalAmount`, `deductionAmount`, `totalRepayment` (must equal `nominalAmount`), `installmentAmount`, `frequency` (`DAILY`/`WEEKLY`/`MONTHLY`), `startDate`, `firstDueDate`, optional `installmentCount`. | `nominalAmount`, `deductionAmount`, `interestRate` (`0.01%–100%`), `interestType` (`FLAT_SIMPLE`/`REDUCING_BALANCE`), optional `collectionDay` (`1–31`), `startDate`, optional `maturityDate`. | `nominalAmount`, `deductionAmount`, `interestRate` (`0.01%–100%`), `interestType` (`FLAT_SIMPLE`/`REDUCING_BALANCE`), optional `collectionDay` (`0=Sun..6=Sat`), `startDate`, optional `maturityDate`. |
| **Net Cash Disbursed** | `nominalAmount - deductionAmount` | `nominalAmount - deductionAmount` | `nominalAmount - deductionAmount` |
| **Reference Prefix** | `TM-L<YYYY>-<5-digit seq>` | `TM-V<YYYY>-<5-digit seq>` | `TM-RV<YYYY>-<5-digit seq>` |
| **Schedule Rows** | `Installment` rows (max `1000` via `MAX_INSTALLMENTS`). Last installment absorbs remainder: `total - sum(prev)`. | `InterestPeriod` rows (default `12` months horizon if no `maturityDate`; capped at `120` if `maturityDate` set). | `InterestPeriod` rows (default `26` weeks horizon if no `maturityDate`; capped at `520` if `maturityDate` set). |
| **Due Date Calculation** | `DAILY`: `+1 day`; `WEEKLY`: `+7 days`; `MONTHLY`: month-clamped (`addMonthsClampedISO`). | Next month clamped to `daysInMonth` using `collectionDay` or start day (`computeNextMonthlyDueDate`). | First occurrence of `collectionDay` strictly after `startDate` (`1..7` days), then `+7 days` (`computeFirstWeeklyDueDate`). |
| **Interest Formula** | Implicit in upfront deduction; `totalRepayment = nominalAmount`. | `principal * (rate / 100)` per month (`calculateMonthlyInterest`). | `principal * (rate / 100)` per week (`calculateWeeklyInterest`). |
| **Payment Allocation** | Oldest unpaid `Installment` (`sequence ASC`) via `allocateToInstallments()`. | Interest portion allocates oldest-first to `InterestPeriod` (`allocateInterestToPeriods`); principal portion reduces principal only. | Same as Monthly Vatti. |
| **Reducing Balance Behavior** | N/A | When `principalPortion > 0`, future periods (`dueDate > today && paidAmount == 0`) recalculate `principalBase` & `scheduledAmount`. | Same as Monthly Vatti. |
| **Completion Condition** | `sum(POSTED payments) >= totalRepayment` | `remainingPrincipal <= 0 && pendingInterest <= 0` | `remainingPrincipal <= 0 && pendingInterest <= 0` |

### C & D. Installment & Interest Management
- **Status Computation**: `computeInstallmentStatus()` (`src/lib/installments.ts`) and `computeInterestPeriodStatus()` (`src/lib/vatti-engine.ts`) derive `PAID`, `OVERDUE` (`dueDate < today`), `DUE_TODAY` (`dueDate === today`), `PARTIALLY_PAID` (`paidAmount > 0`), or `UPCOMING`.
- **Automatic Sync (`src/lib/services/status-sync.ts`)**: `syncInstallmentStatuses()` executes raw SQL `UPDATE` statements on open `Installment` and `InterestPeriod` rows for `ACTIVE` loans against India's current date (`getIndiaTodayISO()`), gated by a 5-minute TTL cache.
- **Loan Editing & Rescheduling (`updateLoan()` in `loans.ts`)**:
  - **Metadata-only path**: Updates `startDate`, `firstDueDate`, `disbursementDate`, `notes`, `terms` (and shifts due dates on existing installments/periods without altering amounts).
  - **Core financial recalculation path**: Validates new principal >= already paid principal/collected; regenerates `Installment` / `InterestPeriod` rows, and **replays all `POSTED` payments chronologically** to rebuild `PaymentAllocation` / `InterestAllocation`, `previousPrincipal`/`newPrincipal` snapshots, and `ACTIVE`/`COMPLETED` status.

### E. Payment Management (`src/lib/services/payments.ts`)
When `recordPayment()` runs:
1. Checks `prisma.payment.findUnique({ where: { idempotencyKey } })`; if already present, returns `{ duplicate: true }` with existing receipt without creating a duplicate charge.
2. Parses `paidAt` in `Asia/Kolkata` (`indiaLocalInputToDate`), rejecting dates more than 5 minutes in the future (`FUTURE_TOLERANCE_MS`).
3. Opens a `Serializable` transaction (`timeout: 20_000`) and executes `SELECT "id", "status", "category" FROM "Loan" WHERE "id" = $1 FOR UPDATE`. Rejects non-`ACTIVE` loans.
4. **Thavanai**: Verifies `amount <= sum(scheduledAmount - paidAmount)` (overpayments rejected); allocates oldest-first; creates `Payment` with `TM-R<YYYY>-<seq>` and `PaymentAllocation` rows; updates `Installment.paidAmount` & `status`; marks loan `COMPLETED` if fully repaid.
5. **Vatti / Run Vati**: Computes `currentRemainingPrincipal` and `totalPendingInterest`; resolves `principalPortion` and `interestPortion` from `paymentType` (`FULL_SETTLEMENT`, `INTEREST_ONLY`, `PRINCIPAL_ONLY`) or auto-split (pays pending interest first, remainder to principal); validates `principalPortion <= currentRemainingPrincipal`; allocates interest to `InterestPeriod` rows; recalculates future unpaid periods if `REDUCING_BALANCE`; marks loan `COMPLETED` if `newRemainingPrincipal <= 0 && newInterest <= 0`.
6. Writes `PAYMENT_RECORDED` to `AuditLog`.
7. **Voiding & Correcting**:
   - `voidPayment()` locks `Payment` `FOR UPDATE`, sets `status = "VOIDED"`, creates `PaymentReversal`, subtracts allocations from `Installment`/`InterestPeriod`, restores `REDUCING_BALANCE` future periods if principal was voided, re-opens `COMPLETED` loans back to `ACTIVE`, and writes `PAYMENT_VOIDED`.
   - `correctPayment()` runs `voidPaymentInTx` + `postPaymentInTx` inside **one atomic `Serializable` transaction** and writes `PAYMENT_CORRECTED` linking `originalPaymentId` and `newPaymentId`.

### F. Write-Off Management (`writeOffLoan()` in `src/lib/services/loans.ts`)
- **Eligibility**: Only `ACTIVE` loans (`status === "ACTIVE"`), requiring a `reason` >= 5 characters (`writeOffSchema`).
- **Implemented Behavior**:
  1. Locks `Loan` `FOR UPDATE` in a `Serializable` transaction.
  2. Calculates `totalCollected`, `principalPaid`, `interestPaid`, and `remainingAtWriteOff`.
  3. Writes full JSON snapshots (`loanSnapshot`, `paymentsArchive` including voided payments & reversals, `schedulesArchive`) into `WrittenOffLoanArchive`.
  4. Writes `LOAN_WRITTEN_OFF` to `AuditLog`.
  5. **Deletes** all operational rows in FK-safe order: `PaymentReversal` -> `PaymentAllocation` -> `InterestAllocation` -> `Payment` -> `Installment` -> `InterestPeriod` -> `Loan`.
  6. Counts remaining `ACTIVE`/`COMPLETED` loans for the customer; if `0`, automatically revokes the customer's active `CustomerTrackingLink` and logs `TRACKING_LINK_REVOKED`.
- **Read-Only Archive UI Status**: **NOT IMPLEMENTED** — `WrittenOffLoanArchive` is currently DB-only (no UI page or API endpoint displays archived write-offs yet).

### G. Customer Tracking (`src/lib/services/tracking.ts`, `src/app/track/[token]/page.tsx`)
- **Admin Management**: `TrackingLinkCard` on `/customers/[id]` allows generating (reuses active token by decrypting `encryptedToken`), regenerating (revokes previous + creates new), or revoking links.
- **Public View (`/track/[token]`)**:
  - Validates token syntax, hashes with SHA-256, looks up `CustomerTrackingLink` (`ACTIVE` & `revokedAt === null`).
  - Queries `Loan` where `customerId` matches and `status IN ["ACTIVE", "COMPLETED"]` (drafts, cancelled, and deleted written-off loans are excluded).
  - Returns customer first/full name, portfolio summary (`totalOriginalLoan`, `totalRemaining`, `thavanaiRemaining`, `vattiRemainingPrincipal`, `vattiPendingInterest`), per-loan cards, payment history timestamps/amounts, and paginated/expandable Thavanai schedule. Excludes sensitive internal notes, mobile numbers, addresses, and internal IDs.

### H. Reports and Receipts
- **PDF Receipt (`/api/payments/[id]/receipt`)**: `buildReceiptPdf()` generates A4 PDF with receipt #, void banner (if voided), amount received, Vatti principal/interest breakdown, customer & loan summary, account position grid, and configurable `receiptHeader`/`receiptFooter`.
- **PDF Statement (`/api/loans/[id]/statement`)**: `buildStatementPdf()` generates multi-page A4 statement with terms, position metrics, full installment or interest-period schedule table, and payment ledger.
- **Excel Exports (`/api/reports/export`)**: `generateReport()` (`src/lib/services/reports.ts`) supports 8 report types: `full-workbook` (6 sheets: Overall Summary, Thavanai Loans, Vatti Loans, Run Vati Loans, Payment Collections, Outstanding Balances), `thavanai`, `monthly-vatti`, `run-vati`, `collections` (date-filtered), `ledger`, `outstanding`, and `customers`.

---

## 8. Complete User Workflows `[IMPLEMENTED]`

```mermaid
flowchart LR
    UI["Client UI / Form (React 19)"] -->|"FormData / Server Action / Fetch"| Auth["requireAdmin() / getApiAdmin()"]
    Auth -->|"Sets DbSessionContext"| Val["Zod Schema (validation.ts)"]
    Val -->|"Validated DTO"| Svc["Service Layer (Serializable TX + FOR UPDATE)"]
    Svc -->|"Proxy -> Prod or Demo DB"| DB[(Neon PostgreSQL)]
    Svc -->|"writeAudit()"| Audit[(AuditLog)]
    Svc -->|"revalidatePath()"| UI
```

1. **Owner Login**: User enters email/password on `/login` (`LoginForm`) -> `loginAction` clears demo cookie -> `signIn("credentials")` checks `LoginAttempt` rate limit + Argon2id hash -> sets JWT cookie -> redirects to `/dashboard`. *Error*: invalid credentials, 15m rate limit lockout, or DB unavailable banner.
2. **Dashboard Navigation**: `(app)/layout.tsx` validates session (`requireAdmin()`), loads `AppSettings`, renders `AppNav` (sidebar on desktop, bottom bar + drawer on mobile) -> `/dashboard` runs `getDashboardData()` -> renders collection cards, portfolio summary, 3 category cards, 14-day trend, due-today & recent payments.
3. **Creating a Customer**: `/customers/new` or `CustomerCreateDialog` (`CustomerForm`) -> `createCustomerAction` -> `customerInputSchema` -> `createCustomer()` assigns `TM-Cxxxx`, writes `CUSTOMER_CREATED` audit (and optionally creates initial loan) -> redirects to `/customers/[id]`. *Error*: invalid 10-digit mobile, invalid initial loan fields.
4. **Creating a Loan**: `/loans/new` or `LoanCreateDialog` (`LoanForm`) -> `createLoanAction` -> `loanInputSchema` -> `createLoan()` validates customer not archived, checks 15s/idempotency duplicates, creates `Loan` (`TM-L`/`TM-V`/`TM-RV`), generates schedule if `activate: true`, writes audit -> refreshes/redirects to `/loans/[id]`.
5. **Generating Installments**: Occurs automatically on active loan creation (`createLoanInTransaction`) or when clicking **Activate loan** on a `DRAFT` (`LoanActionButtons` -> `activateLoanAction` -> `activateLoan()`), or recalculated on edit (`updateLoan()`).
6. **Recording a Payment**: `/loans/[id]` (`Pay` button or `?pay=1`) opens `PaymentDialog` (`PaymentForm`) -> `recordPaymentAction` -> `paymentInputSchema` -> `recordPayment()` in `Serializable` TX -> returns receipt number and updated balance. *Error*: overpayment, inactive loan, future date, breakdown mismatch.
7. **Allocating Payment**: Executed atomically inside `postPaymentInTx()`: Thavanai calls `allocateToInstallments()` (`PaymentAllocation` + `Installment` status updates); Vatti/Run Vati splits principal vs. interest, calls `allocateInterestToPeriods()` (`InterestAllocation` + `InterestPeriod` status updates), and updates reducing-balance future periods.
8. **Generating a Receipt**: Clicking **Receipt PDF** or sharing via WhatsApp calls `GET /api/payments/[id]/receipt` -> `getApiAdmin()` -> `getPaymentDetail(id)` + `getSettings()` -> `buildReceiptPdf()` streams inline PDF.
9. **Viewing Customer Tracking**: Admin clicks **Generate Link** in `TrackingLinkCard` -> `generateTrackingLinkAction` -> `getOrCreateCustomerTrackingLink()` saves hash + AES-256-GCM token -> shares `/track/<token>` -> Customer opens page -> `PublicTrackingPage` checks IP rate limit -> `getPublicCustomerTracking()` renders `PublicTrackingView`.
10. **Reversing / Correcting a Payment**:
    - *Void*: `VoidPaymentButton` -> `voidPaymentAction` -> `voidPayment()` marks `VOIDED`, inserts `PaymentReversal`, rolls back installment/period `paidAmount`, re-opens `COMPLETED` loan.
    - *Correct*: `/settings/entries` -> `PaymentCorrectDialog` -> `correctPaymentAction` -> `correctPayment()` atomically voids original + posts replacement receipt in one TX.
11. **Writing Off a Loan**: `/loans/[id]` **Close Loan** (`LoanActionButtons`) -> `writeOffLoanAction` -> `writeOffLoan()` archives JSON snapshots to `WrittenOffLoanArchive`, deletes operational loan/payments/schedules, auto-revokes tracking link if no active/completed loans remain -> redirects to `/customers/[id]`.
12. **Viewing Archived Records**: **NOT IMPLEMENTED in UI** — archived records are stored in `WrittenOffLoanArchive` in PostgreSQL; only summary `LOAN_WRITTEN_OFF` audit entries appear in `/settings` and `/settings/entries` audit logs.
13. **Generating Reports**: `/reports` (`ReportDownloadForm`) -> `GET /api/reports/export?type=...&from=...&to=...` -> `getApiAdmin()` -> `generateReport()` + `buildWorkbookBuffer()` downloads `.xlsx` workbook.

---

## 9. Demo Mode Architecture `[IMPLEMENTED]`

```mermaid
flowchart TD
    Btn["Try Demo Button (/login)"] --> Act["startDemoAction()"]
    Act --> Rate["In-Memory IP Rate Limit (10 / 10m)"]
    Rate --> Reg["Insert demo_<hex> in public._demo_session_registry (1h TTL)"]
    Reg --> DDL["CREATE SCHEMA + compiled-ddl + generateDemoSeedSQL()"]
    DDL --> Cookie["Set siva_demo_session cookie + NextAuth 'demo' JWT"]
    Cookie --> Req["Authenticated Request -> resolveActiveAdmin()"]
    Req -->|"isDemo=true & active in registry"| Ctx["setDbContext({ isDemo: true, demoSessionId })"]
    Ctx --> Proxy["prisma Proxy -> getDemoPrisma(sessionId) (?schema=demo_<hex>)"]
```

- **Why It Exists**: Lets prospective users or reviewers test all 3 loan categories, payments, receipts, and reports on `/login` without touching live financial records.
- **Dedicated Demo DB & Isolation**: `validateDemoDatabaseUrl()` in `src/lib/demo/demo-engine.ts` strictly enforces `DEMO_DATABASE_URL !== DATABASE_URL` and rejects matching host + database pathname. Each session gets its own PostgreSQL schema (`demo_<24-hex-chars>`) seeded by `demo-seed.ts` with 4 customers and 3 active loans (`THAVANAI`, `MONTHLY_VATTI`, `WEEKLY_RUN_VATI`).
- **Expiration & Cleanup**: `DEMO_SESSION_TTL_MS = 1 hour`. Cleaned up on explicit logout (`logoutAction`, `exitDemoAction`), lazily during new demo creation (up to 20 expired schemas), or via `GET /api/demo/cleanup`.
- **Critical Verification Finding (Fail-Closed Gap)**: While `resolveActiveAdmin()` in `auth-guard.ts` deletes cookies and returns `null` if a demo session is inactive, **`resolveActivePrisma()` in `src/lib/db.ts` (lines 156–159, 174–177, 193–196) catches demo client errors and logs `"falling back to production"` returning `productionPrisma`**. This violates the strict rule that Demo must **never** fall back to Production and is queued for **Phase B** hardening.

---

## 10. Current Deployment and Environment `[IMPLEMENTED]`

### Prerequisites & Local Setup
- **Software**: Node.js 22+ (matches `@types/node: ^22.18.0`), npm, PostgreSQL (local or Neon).
- **Install**: `npm install` (runs `postinstall`: `prisma generate`).
- **Environment Variables (Names Only — Never Commit `.env`)**:
  - **Core**: `DATABASE_URL` (fallbacks: `POSTGRES_PRISMA_URL`, `POSTGRES_URL`, `DATABASE_URL_UNPOOLED`, `POSTGRES_URL_NON_POOLING`), `DEMO_DATABASE_URL` (fallbacks: `DEMO_URL`, `DEMO_POSTGRES_URL`, `POSTGRES_DEMO_URL`, `NEXT_PUBLIC_DEMO_DATABASE_URL`), `AUTH_SECRET` (fallback: `NEXTAUTH_SECRET`), `AUTH_TRUST_HOST`, `NEXTAUTH_URL`
  - **Security & Ops**: `TRACKING_TOKEN_SECRET` (optional; falls back to `AUTH_SECRET`), `CRON_SECRET`
  - **Bootstrap & Seed**: `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD`, `BUSINESS_NAME`, `SEED_DEMO_DATA`
  - **Testing & Build**: `TEST_DATABASE_URL`, `E2E_DATABASE_URL`, `NEXT_DIST_DIR`, `E2E_SCREENSHOT_DIR`

### Verified Commands (`package.json`)
- **Development**: `npm run dev` (`next dev`)
- **Prisma**: `npm run db:generate`, `npm run db:migrate`, `npm run db:deploy`, `npm run db:seed`, `npm run db:studio`
- **Admin Bootstrap**: `npm run admin:setup` (`tsx scripts/bootstrap-admin.ts`, supports `--force`)
- **Demo Migration**: `npx tsx scripts/migrate-demo-db.ts` (checks `ep-twilight-glitter` hostname safety guard)
- **Quality & Tests**: `npm run typecheck`, `npm run lint`, `npm run test`, `npm run test:unit`, `npm run test:integration`, `npm run test:e2e`
- **Build & Start**: `npm run build` (`prisma generate && next build`), `npm run start`

### Vercel & Neon Configuration
- `src/lib/db.ts` auto-appends `connection_limit=3` in production/Vercel (`VERCEL === "1"`), `connect_timeout=20`, `pool_timeout=20`, and `pgbouncer=true` when hostname includes `-pooler.` or `.pooler.`.
- `next.config.ts` marks `pdfkit` and `exceljs` as `serverExternalPackages` and traces `./assets/fonts/**/*` for `/api/loans/[id]/statement` and `/api/payments/[id]/receipt`.

---

## 11. Testing and Quality Status `[VERIFIED / NOT VERIFIED]`

| Check / Suite | Command | Audit Verification Status | Details |
| :--- | :--- | :--- | :--- |
| **TypeScript Check** | `npm run typecheck` (`tsc --noEmit`) | **PASSED (Executed)** | Exited with code `0`, zero type errors. |
| **ESLint Check** | `npm run lint` (`eslint .`) | **PASSED (Executed)** | Exited with code `0`, zero lint errors. |
| **Unit Test Suite** | `npm run test:unit` (`vitest run tests/unit`) | **PASSED (Executed — Mocked DB)** | **20 test files, 108 tests passed** (`35.51s`); 0 skipped tests found across `tests/`. Uses pure functions and mocked `@/lib/db` / `@/auth`. |
| **Integration Suite** | `npm run test:integration` | **NOT EXECUTED (Not Verified)** | `tests/integration/lifecycle.test.ts` requires a live local `*_test` Postgres DB (`TEST_DATABASE_URL`). |
| **E2E Suite** | `npm run test:e2e` | **NOT EXECUTED (Not Verified)** | `tests/e2e/workflow.spec.ts` requires `E2E_DATABASE_URL` and runs `next build && next start` on port `3100`. |
| **Production Build** | `npm run build` | **NOT EXECUTED (Not Verified)** | Skipped to avoid mutating build artifacts during read-only audit. |

---

## 12. Known Issues and Technical Debt `[IMPLEMENTED FINDINGS]`

### Critical
1. **Demo-to-Production Fallback in `src/lib/db.ts`** (lines 151–202): `resolveActivePrisma()` falls back to `productionPrisma` if Demo client initialization or session lookup fails. **Fix (Phase B)**: Fail closed by throwing `DemoUnavailableError` whenever demo context or demo cookie is present.
2. **`consolidateToSingleAdmin()` Cross-Account Deletion Hazard** (`src/lib/services/settings.ts`, `actions/settings.ts`, `settings-forms.tsx`): Any authenticated admin can list and delete all other `Admin` accounts and reassign their loans/payments/audits. **Fix (Phase B)**: Remove completely before any multi-client evolution.

### High
3. **Module-Global Status-Sync Cache (`src/lib/services/status-sync.ts`)**: `lastSyncedDay` and `lastSyncedAtMs` (`SYNC_TTL_MS = 5 * 60_000`) are process-wide globals; a Demo session suppresses overdue sync for Production (and vice versa). **Fix (Phase B)**: Key TTL map by scope (`demo:<sessionId>` / `client:<clientId>`).
4. **`exitDemoAction(sessionId)` Trusts Client Argument (`src/app/actions/demo.ts`)**: Accepts `sessionId` from `DemoBanner` without verifying cookie/session ownership, allowing any caller to drop another active demo schema. **Fix (Phase B)**: Derive `sessionId` exclusively from verified server session/cookie.
5. **Demo Cookie Bleed on Unauthenticated Routes (`/track/[token]`, `/api/health`)**: `resolveActivePrisma()` checks `cookies().get("siva_demo_session")` even on public routes. If a browser holds a demo cookie and opens a real customer's `/track/[token]`, it queries the Demo DB instead of Production. **Fix (Phase B/D)**: Bypass demo cookies on public tracking and `/api/health`; route via `PublicTrackingRouteIndex` + `ClientDbManager`.

### Medium
6. **`GET /api/demo/cleanup` Over-Broad Authorization (`src/app/api/demo/cleanup/route.ts`)**: Permits any `getApiAdmin()` (including demo guests) when `CRON_SECRET` is absent. **Fix (Phase B)**: Require valid `CRON_SECRET` or `PlatformAdmin` only.
7. **Cookie-Only Check in `src/middleware.ts`**: Middleware checks cookie presence rather than JWT signature and omits `/api/*`. Real enforcement remains inside server-side `requireAdmin()` / `getApiAdmin()`.
8. **Missing Composite DB Constraints & Unused Fields (`prisma/schema.prisma`)**: `Payment.customerId` is not constrained to match `Loan.customerId`; `AppSettings.updatedById` and `PaymentReversal.reversedById` lack FKs; `LoanStatus.WRITTEN_OFF` and `Loan.principalRepaymentArrangement` are unused functionally.
9. **In-Memory Rate Limiters (`demo-engine.ts`, `tracking.ts`)**: `Map`-based rate limits reset on every Vercel serverless cold start and do not share state across instances.
10. **No UI for `WrittenOffLoanArchive`**: Written-off loan snapshots are stored in PostgreSQL but have no read-only viewer UI yet.
11. **`compiled-ddl.ts` Enum Skip**: `src/lib/demo/compiled-ddl.ts` skips `CREATE TYPE` statements when bootstrapping schema SQL; multi-client Client DB provisioning will replace this with a full Prisma-compatible migration runner tested on an isolated clone.

### Low
12. **Direct Prisma Calls in 3 App Pages**: `loans/new/page.tsx`, `customers/[id]/edit/page.tsx`, and `reports/page.tsx` bypass `src/lib/services/*`.
13. **Stale Documentation & Unused References**: `README.md` says "Tailwind CSS v3" while `package.json` uses Tailwind v4. `ReportParams.customerId` exists in `reports.ts` without UI/query exposure.

---

## 13. Planned SaaS Architecture (Not Implemented — Pending Approval) `[PLANNED]`

> **IMPORTANT BOUNDARY NOTICE**: Everything in Sections 13 and 14 describes **PLANNED TARGET ARCHITECTURE** awaiting explicit user approval. **None of these multi-client features, Neon projects, Vercel Blob stores, or schemas exist in the repository today.**

### A. Confirmed Architectural Decisions
1. **Globally Unique Client Owner Emails (`ClientOwnerIndex.emailNormalized` `@unique`)**: Disallows duplicate owner email addresses across all reserved and active clients; `/admin` rejects duplicates before provisioning begins, ensuring common `/login` maps an email unambiguously to `0` or `1` client. `PlatformAdmin` stays a completely separate identity system.
2. **Vercel Blob Logo Storage (`BLOB_READ_WRITE_TOKEN` server-only)**: Stores permanent client logo assets via `/admin` server handlers, enforcing extension, MIME type, magic-byte signature, and `<= 1 MB` size validation for **PNG, JPEG, and WebP only** (rejecting **SVG and HTML**). Logo URL and metadata reside in Control DB `ClientBranding`.
3. **Platform-Admin-Only Branding (`ClientBranding` Authoritative)**: Only `PlatformAdmin` can create or update client branding and upload logos. Client Owners have read-only access (enforced in `/settings` UI + Server Actions + API routes). Legacy `AppSettings` remains in Client DB schema for backward compatibility and Demo sandbox use; Siva's existing `AppSettings` values and crest are migrated non-destructively into Siva's `ClientBranding` during Phase I registration.
4. **Separate Platform Control Database (`prisma/control.prisma`)**: Hosted on its own dedicated Neon PostgreSQL project (reusing neither Siva Production DB nor Demo DB), isolating platform identity, tenant registry, encrypted credentials, branding, feature permissions, and routing metadata from client financial ledgers.

### B. Target Platform Control DB Schema & Explicit Lifecycle States
Entities in `prisma/control.prisma` (dedicated client output path `src/generated/control-prisma`):
- **Consistent Lifecycle Enums (Zero Undefined States):**
  - `ClientStatus`: `PROVISIONING | ACTIVE | SUSPENDED | FAILED | CANCELLED | ARCHIVED`
  - `ProvisioningStep`: `RESERVED | CONNECTION_VALIDATED | DB_VERIFIED | SCHEMA_INITIALIZED | OWNER_CREATED | BRANDING_VERIFIED | FINAL_CHECK_PASSED | COMPLETED`
  - `ReservationStatus`: `RESERVED | ACTIVE`
  - `TrackingRouteStatus`: `ACTIVE | REVOKED`
  - `PlatformAuditAction`: `CLIENT_PROVISION_RESERVED`, `CLIENT_PROVISION_RESUMED`, `CLIENT_PROVISION_STEP_FAILED`, `CLIENT_PROVISION_COMPLETED`, `CLIENT_PROVISION_CANCELLED`, `CLIENT_ACTIVATED`, `CLIENT_SUSPENDED`, `CLIENT_ARCHIVED`, `CLIENT_BRANDING_UPDATED`, `CLIENT_LOGO_UPDATED`, `CLIENT_FEATURES_UPDATED`, `CLIENT_DB_ROTATED`, `TRACKING_INDEX_SYNCED`, `TRACKING_INDEX_REVOKED`, `PLATFORM_LOGIN_SUCCESS`, `PLATFORM_LOGIN_FAILED`
- **Models:** `PlatformAdmin`, `PlatformLoginAttempt`, `Client` (including `provisioningIdempotencyKey @unique`, `provisioningHeartbeatAt`, `lastProvisioningError`, category flags `enableThavanai`/`enableMonthlyVatti`/`enableWeeklyRunVati`, `isLegacyProduction`), `ClientOwnerIndex` (`emailNormalized @unique`, `clientId @unique`, `reservationStatus`), `ClientDatabaseCredential` (`clientId @unique`, `connectionFingerprint @unique`, AES-256-GCM `encryptedUrl` + `iv` + `authTag` + `keyVersion`, `reservationStatus`, sanitized host/DB name), `ClientBranding` (authoritative display/print/contact fields + Vercel Blob URL/pathname/hash/MIME/size), `PublicTrackingRouteIndex` (`tokenHash @unique`, `clientId`, `status`, `lastSyncEventId`, zero PII), and `PlatformAuditLog`.

### C. Reservation-First Client Onboarding & Concurrency Safety
Because Control DB and the target Client DB are two independent Neon databases (never one cross-DB atomic transaction), onboarding executes a **reservation-first 8-step provisioning state machine**:
1. **Step 0 (Pre-Check):** Normalize owner email, require PostgreSQL TLS URI (`postgres://` or `postgresql://`), compute canonical HMAC-SHA256 `connectionFingerprint`, reject matches against `CONTROL_DATABASE_URL`, `DEMO_DATABASE_URL`, or legacy `DATABASE_URL` (for new clients).
2. **Step 1 (Control DB Reservation TX — Before Any External DB Call):** In one `Serializable` Control DB TX: check/reuse `provisioningIdempotencyKey` if resuming; otherwise insert `Client` (`status = PROVISIONING`, `provisioningStep = RESERVED`, `provisioningHeartbeatAt = now()`), reserve `ClientOwnerIndex` (`emailNormalized @unique`, `RESERVED`), reserve `ClientDatabaseCredential` (`connectionFingerprint @unique`, AES-256-GCM encrypted with `clientId` AAD, `RESERVED`), create base `ClientBranding`, and log `CLIENT_PROVISION_RESERVED`. Concurrent requests colliding on email, fingerprint, slug, or idempotency key fail immediately inside Postgres before any external DB operation begins.
3. **Step 2 (Connection, DNS & Anti-Rebinding Validation):** Decrypt credential in memory; require `sslmode=require`/`verify-full`; resolve all DNS A/AAAA records; block private, loopback, link-local/metadata, CGNAT, and multicast ranges; pin validated public IP with TLS SNI `servername` during socket connect to defeat DNS rebinding TOCTOU; verify `SELECT 1` with `connect_timeout <= 5s`.
4. **Step 3 (Ownership, Compatibility & Empty-Schema Check):** Verify PG version (`>= 15`), schema `CREATE` privileges, and empty `public` schema (0 tables/enums for new clients; idempotent `_prisma_migrations` check on same-client retry).
5. **Step 4 (Isolated-Validated Schema Initialization):** Run ordered `prisma/migrations/*/migration.sql` files sequentially (respecting per-migration TX compatibility rather than wrapping all migrations into one giant TX) and populate `_prisma_migrations` SHA-256 checksums for full `prisma migrate deploy` parity.
6. **Step 5 (Initial Owner & Fallback Settings):** Insert single Argon2id `Admin` owner (`emailNormalized`, idempotent on same-email retry) + fallback `AppSettings` row in Client DB.
7. **Step 6 (Logo Upload & Branding Persistence):** Validate optional PNG/JPEG/WebP logo (`<= 1 MB`, magic bytes, rejecting SVG/HTML) -> upload via server-only `BLOB_READ_WRITE_TOKEN` -> save into `ClientBranding`.
8. **Step 7 & Step 8 (Verification & Activation):** Re-verify decrypted connection, migrations, owner row, and branding completeness -> commit Control DB TX setting `Client.status = ACTIVE`, `provisioningStep = COMPLETED`, and `ReservationStatus = ACTIVE` for owner index & credentials.
- **Timeout / Crash Recovery & Cancellation:** Browser timeouts **never** auto-release reservations; stale `PROVISIONING` attempts (`now() - provisioningHeartbeatAt > 10m`) are flagged in `/admin` for explicit **Resume/Retry** or explicit authorized **Cancel (`CANCELLED`)**, which releases `ClientOwnerIndex` & `ClientDatabaseCredential`, logs full metadata in `PlatformAuditLog`, cleans up orphaned Blob logos, and **never deletes an external Neon DB automatically**.

### D. Cross-Database Public Tracking Synchronization (Transactional Outbox Pattern)
- **Dual Authority Guarantee:** Client DB `CustomerTrackingLink` is always authoritative for authorization (`ACTIVE` + `revokedAt === null`). Control DB `PublicTrackingRouteIndex` stores only `tokenHash -> clientId` + `status` (zero PII).
- **Client DB `TrackingSyncOutbox` Model (Additive):** Stores `eventType` (`UPSERT_ACTIVE` | `MARK_REVOKED`), `trackingLinkId`, `tokenHash`, unique deterministic `idempotencyKey`, `status` (`PENDING` | `SYNCED` | `FAILED_PERMANENT`), `attempts`, `nextRetryAt`, `lastError`.
- **Creation / Regeneration:** Client DB `Serializable` TX writes `CustomerTrackingLink` (revoking old link + queueing `MARK_REVOKED` first when regenerating) AND inserts `TrackingSyncOutbox` rows atomically -> best-effort immediate idempotent push to Control DB -> marks `SYNCED` (or queues exponential backoff retry `30s -> 2m -> 10m -> 30m -> 2h -> 6h`, max `10` attempts).
- **Fail-Closed Revocation:** `revokeTrackingLink()` / `writeOffLoan()` marks `CustomerTrackingLink = REVOKED` and queues `MARK_REVOKED` inside Client DB TX first. Even if Control DB sync fails temporarily, any `/track/[token]` visitor reaches the Client DB, sees `REVOKED`, and **fails closed (`404`)** while triggering async routing cleanup. If the Client DB is unreachable, `/track/[token]` fails closed (`503`) with zero cross-tenant fallback.
- **Reconciliation:** `CRON_SECRET`-protected reconciliation job periodically flushes pending outbox events and diffs active Client DB links against Control DB `PublicTrackingRouteIndex` per `ACTIVE` client.

### E. Runtime Tenant Isolation, Branding Delivery, Category Toggles & Siva Protection
- **Tenant Pool & Auth:** Bounded LRU `ClientDbManager` (`~20` pools, `~6m` idle eviction, fail-closed `AsyncLocalStorage` `DbContext`). `requireAdmin()` / `getApiAdmin()` verify `Client.status === ACTIVE`, `Admin.isActive`, and `sessionEpoch` on every request. Separate `siva_platform_session` (`Path=/admin`, `PLATFORM_AUTH_SECRET`) prevents `/admin` from querying client financial records.
- **Branding Delivery & Owner Lock:** `(app)/layout.tsx`, `BrandLogo`, `SplashScreen`, `PublicTrackingView`, `pdfkit` generators, and `exceljs` exporters consume authoritative `ClientBranding`. `/settings` renders branding read-only and blocks `updateSettingsAction` (`403`) for Client Owners.
- **Loan Category Controls:** `enableThavanai`, `enableMonthlyVatti`, `enableWeeklyRunVati` hide disallowed categories in UI and reject them server-side in `createLoan()`, `createCustomer({ createInitialLoan: true })`, and `activateLoan()`, while preserving existing active/completed collections, reversals, receipts, and reports.
- **Existing Client 1 (Siva) Protection:** Non-destructive Phase I registration reads Siva's `Admin`, `AppSettings`, `/logo.png`, and active tracking token hashes read-only to populate Control DB (`isLegacyProduction = true`); applies only the validated, purely additive `TrackingSyncOutbox` migration under explicit operator approval after Phase H isolated QA passes; never resets, rewrites, or alters any existing Customer, Loan, Installment, InterestPeriod, Payment, Allocation, Reversal, AuditLog, or `WrittenOffLoanArchive` data or calculation.

---

## 14. Development Roadmap (Phases A–J) `[PLANNED — IMPLEMENTATION NOT STARTED]`

| Phase | Deliverables & Scope | DB / Infra Target | Approval & Safety Gate |
| :--- | :--- | :--- | :--- |
| **Phase A** | Architecture correction, documentation synchronization & validation checklist. | None (`docs/` only). | **PENDING USER APPROVAL** — implementation has not begun. |
| **Phase B** | Single-tenant hardening (`db.ts` fail-closed Demo, scoped `status-sync.ts`, server-derived `exitDemoAction`, cleanup auth, remove `consolidateToSingleAdmin`, remove direct page `prisma`). | Isolated `TEST_DATABASE_URL` only (**No Prod/Demo**). | Requires Phase A approval. Gate: `typecheck`, `lint`, `test:unit` + hardening tests. |
| **Phase C** | Create dedicated **Platform Control Neon DB**; build `prisma/control.prisma`, AES-256-GCM vault, DNS/IP rebinding validator, reservation-first engine & SQL migration runner. | **New Control DB Neon project** + isolated empty test branch. | Control DB created **only** after Phase C approval; isolated clone migration validation must pass (`prisma migrate status` clean). |
| **Phase D** | Build LRU `ClientDbManager`, strict `DbContext`, `/admin/login` (`PlatformAdmin`), common `/login` (`ClientOwnerIndex`), active-client JWT guard. | Control DB + isolated test client branches. | Cross-DB isolation & immediate suspension lockout tests pass. |
| **Phase E** | Build private `/admin` panel (8-step reservation-first wizard, stale `PROVISIONING` monitor, retry, explicit `CANCELLED` release, `SUSPEND`/`ARCHIVE`, credential rotation, `PlatformAuditLog`). | Control DB + isolated test client branches. | Race-condition, retry, cancel & zero-financial-access tests pass. |
| **Phase F** | Provision **Vercel Blob** (`BLOB_READ_WRITE_TOKEN`); implement magic-byte PNG/JPEG/WebP upload, `/admin` `ClientBranding` editor, owner read-only Settings lock (`403`), dynamic UI/PDF/Excel/Tracking branding. | **Vercel Blob** setup + Control DB + test client branches. | Blob created **only** in Phase F; SVG/HTML upload & owner mutation rejection verified. |
| **Phase G** | Enforce per-client loan category toggles across UI + 3 creation/activation paths; add `TrackingSyncOutbox` + `PublicTrackingRouteIndex` outbox retry & reconciliation jobs. | Control DB + isolated test client branches. | Category rules & outbox fail-closed revocation / reconciliation tests pass. |
| **Phase H** | Complete multi-DB security, race-condition, migration, and financial regression suite (`unit`, `integration`, Playwright `e2e`) + `npm run build`. | Dedicated `TEST_CONTROL_DATABASE_URL`, `TEST_CLIENT_1/2`, `E2E_*`. | **MANDATORY GATE**: All suites + `build` pass (`0` failed/skipped) before Phase I. |
| **Phase I** | Non-destructive Client 1 (Siva) registration (`isLegacyProduction = true`), migrate `AppSettings` -> `ClientBranding`, apply validated additive `TrackingSyncOutbox` migration, backfill active tracking index, smoke-verify cutover. | Verified Neon snapshot + `pg_dump` backup of Siva Prod first; Control DB + read-mostly Siva Prod. | **SEPARATE EXPLICIT APPROVAL REQUIRED** before touching Siva Production DB or deploying. |
| **Phase J** | Production PITR / automated off-site backup setup, tracking reconciliation cron verification, manual onboarding of Client 2 & Client 3 via `/admin`. | Production Neon + Control DB + Client 2/3 Neon DBs. | **SEPARATE APPROVAL**; verify Clients 1, 2, 3, `/admin`, `/track/[token]` & Demo isolated in prod. |

---

## 15. Glossary of Technical & Domain Terms

- **Thavanai**: Fixed-total installment loan (Daily, Weekly, or Monthly) where total repayment equals nominal principal and lender margin comes from upfront deduction.
- **Vatti (Monthly Vatti)**: Monthly interest-only loan where interest payments never reduce principal; supports Flat Simple or Reducing Balance calculation.
- **Run Vati (Weekly Run Vati)**: Weekly interest-only loan with admin-configured weekly interest rate and collection weekday (`0–6`).
- **Upfront Deduction**: Amount deducted at disbursement (`netDisbursed = nominalAmount - deductionAmount`).
- **Idempotency Key**: Client-generated UUID stored on `Payment` (and `AuditLog` metadata for Customer/Loan, plus planned `Client.provisioningIdempotencyKey` and `TrackingSyncOutbox.idempotencyKey`) to prevent duplicate entries on double-clicks or retries.
- **Session Epoch (`sessionFingerprint`)**: Truncated SHA-256 hash of `passwordHash` embedded in JWTs so password changes immediately revoke old sessions.
- **WrittenOffLoanArchive**: Standalone JSON-snapshot table preserving full loan, schedule, and payment history when an active loan is written off and deleted from operational tables.
- **Platform Control DB (`prisma/control.prisma` — Planned)**: Separate Neon database project storing client registry, unique owner email & DB fingerprint reservations, encrypted DB credentials, authoritative branding metadata, category permissions, tracking route index, and `PlatformAdmin` audit logs.
- **Transactional Outbox (`TrackingSyncOutbox` — Planned)**: Client DB table recording `UPSERT_ACTIVE` / `MARK_REVOKED` tracking index sync events inside the same database transaction as `CustomerTrackingLink` changes, ensuring reliable idempotent cross-DB synchronization.

---

## 16. Verification & Unverified Items Ledger

### Verified Directly in Repository
- All 14 Prisma models, 8 enums, and 7 SQL migrations (`prisma/schema.prisma`, `prisma/migrations/`).
- All App Router pages, 7 Server Action files, 6 API routes, 11 service modules, PDF/Excel generators, and Demo engine.
- Static & unit test execution on December 5, 2026:
  - `npm run typecheck`: Passed (exit `0`).
  - `npm run lint`: Passed (exit `0`).
  - `npm run test:unit`: Passed — `20` test files, `108` tests (mocked DB, `0` skipped).

### Explicitly Marked **NOT VERIFIED** (Not Executed / Outside Read-Only Scope)
- **Live Production & Demo Database Contents / Row Counts**: Not queried to preserve strict read-only safety.
- **Integration Tests (`npm run test:integration`)**: Not executed (requires local `*_test` Postgres instance).
- **Playwright E2E Tests (`npm run test:e2e`)**: Not executed (requires `E2E_DATABASE_URL` and server startup).
- **Production Next.js Build (`npm run build`)**: Not executed during this documentation/architecture review pass.
- **Live Vercel Dashboard Settings / Neon Project Quotas**: Environment variable *names* were verified in `.env` and code; Vercel project runtime dashboard settings and live Neon account billing/usage metrics were not inspected.
