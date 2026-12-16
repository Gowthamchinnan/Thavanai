import { prisma } from "@/lib/db";
import { runWithDbContext } from "@/lib/db-context";
import { resolveEffectiveDbContext } from "@/lib/effective-db-context";
import { getControlPrisma, isControlDbConfigured } from "@/lib/control-db";
import { getActiveClientMetadata } from "@/lib/client-db-manager";
import { isDemoSessionActive, isValidDemoSessionId } from "@/lib/demo/demo-engine";
import type { LoanCategory, LoanFrequency, LoanStatus } from "@prisma/client";
import { writeAudit } from "@/lib/audit";
import { logServerError, sanitizeLogMessage } from "@/lib/errors";
import { getIndiaTodayISO, formatDateTimeIndia } from "@/lib/dates";
import { D, money, percent, sumMoney, type MoneyInput } from "@/lib/money";
import { computeInstallmentStatus, installmentOutstanding } from "@/lib/installments";
import {
  computeRunVatiDayBreakdown,
  isRunVatiPerDayPeriod,
  runVatiPeriodDays,
} from "@/lib/run-vati-engine";
import { getClientControlConfig, PRIMARY_VIRTUAL_CLIENT_ID } from "@/lib/platform-control";
import { buildSchedule } from "@/lib/schedule";
import { outstandingFrom } from "@/lib/services/balances";
import {
  buildTrackingPath,
  decryptTrackingToken,
  encryptTrackingToken,
  generateTrackingToken,
  hashTrackingToken,
  isValidTrackingTokenFormat,
} from "@/lib/tracking";

export type CustomerTrackingStatus = "ACTIVE" | "REVOKED" | "NONE";

export interface AdminTrackingState {
  status: CustomerTrackingStatus;
  trackingPath: string | null;
  updatedAt: string | null;
  revokedAt: string | null;
}

export interface PublicThavanaiPayment {
  paidAtLabel: string;
  amount: string;
}

export type PublicScheduleStatus = "PAID" | "PARTIALLY_PAID" | "PENDING" | "OVERDUE";

export interface PublicScheduleRow {
  sequence: number;
  dueDate: string;
  scheduledAmount: string;
  paidAmount: string;
  remainingAmount: string;
  status: PublicScheduleStatus;
}

export interface PublicScheduleSummary {
  totalInstallments: number;
  paidInstallments: number;
  pendingInstallments: number;
  overdueInstallments: number;
  totalScheduledAmount: string;
  totalPaid: string;
  remainingAmount: string;
}

export interface PublicVattiPayment {
  paidAtLabel: string;
  amount: string;
  interestAmount: string;
  principalAmount: string;
}

export interface PublicVattiDayBreakdown {
  sequence: number;
  dueDate: string;
  status: "PARTIAL" | "OVERDUE";
  totalDays: number;
  paidDays: number;
  pendingDays: number;
  paidAmount: string;
  pendingAmount: string;
}

export interface PublicThavanaiLoan {
  reference: string;
  category: "THAVANAI";
  status: LoanStatus;
  frequency: LoanFrequency;
  originalLoanAmount: string;
  installmentAmount: string;
  totalPaid: string;
  remainingAmount: string;
  installmentsPaid: number;
  installmentsTotal: number;
  installmentsRemaining: number;
  nextDueDate: string | null;
  progressPercent: number;
  payments: PublicThavanaiPayment[];
  schedule: PublicScheduleRow[];
  scheduleSummary: PublicScheduleSummary;
}

export interface PublicVattiLoan {
  reference: string;
  category: "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  status: LoanStatus;
  frequency: LoanFrequency;
  cycleUnit: "day" | "week" | "month";
  originalPrincipal: string;
  interestRate: string | null;
  currentCycleInterest: string;
  totalInterestCollected: string;
  pendingInterest: string;
  overdueInterest: string;
  overdueCycles: number;
  paidCycles: number;
  totalCycles: number;
  principalRepaid: string;
  remainingPrincipal: string;
  remainingAmount: string;
  nextDueDate: string | null;
  /** True when this Run Vati loan stores a per-day rate. */
  isPerDayRate: boolean;
  /** Days covered by one collection period (1 / 7 / 30). */
  periodDays: number;
  /** Daily interest rate, populated only for per-day Run Vati loans. */
  dailyRate: string | null;
  /** Paid/pending day badges for PARTIAL or OVERDUE periods. */
  dayBreakdowns: PublicVattiDayBreakdown[];
  payments: PublicVattiPayment[];
}

export type PublicTrackedLoan = PublicThavanaiLoan | PublicVattiLoan;

export interface PublicTrackingData {
  ok: true;
  customerName: string;
  businessName?: string | null;
  logoUrl?: string | null;
  tamilHelperLabels?: boolean;
  loans: PublicTrackedLoan[];
  summary: {
    totalLoans: number;
    activeLoans: number;
    hasThavanai: boolean;
    hasInterestLoans: boolean;
    totalOriginalLoan: string;
    thavanaiRemaining: string;
    vattiRemainingPrincipal: string;
    vattiPendingInterest: string;
    totalRemaining: string;
  };
}

export type PublicTrackingResult =
  | PublicTrackingData
  | { ok: false; reason: "UNAVAILABLE" };

/** Returns the current admin-facing tracking link state for a customer without creating one. */
export async function getCustomerTrackingStatus(customerId: string): Promise<AdminTrackingState> {
  const ctx = await resolveEffectiveDbContext();
  const demoSessionId = ctx?.isDemo ? ctx.demoSessionId : undefined;
  const links = await prisma.customerTrackingLink.findMany({
    where: { customerId },
    orderBy: [{ createdAt: "desc" }],
    take: 5,
    select: { status: true, encryptedToken: true, updatedAt: true, revokedAt: true },
  });

  const active = links.find((l) => l.status === "ACTIVE" && l.revokedAt === null);
  if (active) {
    const token = decryptTrackingToken(active.encryptedToken);
    if (token) {
      return {
        status: "ACTIVE",
        trackingPath: buildTrackingPath(token, demoSessionId),
        updatedAt: active.updatedAt.toISOString(),
        revokedAt: null,
      };
    }
  }

  const latestRevoked = links.find((l) => l.status === "REVOKED" || l.revokedAt !== null);
  if (latestRevoked) {
    return {
      status: "REVOKED",
      trackingPath: null,
      updatedAt: latestRevoked.updatedAt.toISOString(),
      revokedAt: (latestRevoked.revokedAt ?? latestRevoked.updatedAt).toISOString(),
    };
  }

  return {
    status: "NONE",
    trackingPath: null,
    updatedAt: null,
    revokedAt: null,
  };
}

async function syncTrackingRouteIndex(tokenHash: string): Promise<void> {
  if (process.env.NODE_ENV === "test") return;
  const ctx = await resolveEffectiveDbContext();
  if (!ctx?.clientId || ctx.isDemo || !isControlDbConfigured()) return;
  try {
    const control = getControlPrisma();
    await control.publicTrackingRouteIndex.upsert({
      where: { tokenHash },
      update: { clientId: ctx.clientId, status: "ACTIVE", revokedAt: null, syncedAt: new Date() },
      create: { tokenHash, clientId: ctx.clientId, status: "ACTIVE" },
    });
  } catch (err) {
    if (process.env.NODE_ENV === "development") {
      console.warn(
        "[tracking] Failed to sync PublicTrackingRouteIndex:",
        sanitizeLogMessage(err instanceof Error ? err.message : String(err)),
      );
    } else {
      console.warn("[tracking] Failed to sync PublicTrackingRouteIndex.", (err as Error)?.name ?? "UnknownError");
    }
  }
}

async function revokeTrackingRouteIndexes(tokenHashes: string[]): Promise<void> {
  if (process.env.NODE_ENV === "test" || tokenHashes.length === 0) return;
  const ctx = await resolveEffectiveDbContext();
  if (!ctx?.clientId || ctx.isDemo || !isControlDbConfigured()) return;
  try {
    const control = getControlPrisma();
    await control.publicTrackingRouteIndex.updateMany({
      where: { tokenHash: { in: tokenHashes }, clientId: ctx.clientId },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
  } catch (err) {
    if (process.env.NODE_ENV === "development") {
      console.warn(
        "[tracking] Failed to revoke PublicTrackingRouteIndex:",
        sanitizeLogMessage(err instanceof Error ? err.message : String(err)),
      );
    } else {
      console.warn("[tracking] Failed to revoke PublicTrackingRouteIndex.", (err as Error)?.name ?? "UnknownError");
    }
  }
}

/** Reuses the customer's existing active tracking link, or generates one atomically if none is active. */
export async function getOrCreateCustomerTrackingLink(
  customerId: string,
  adminId: string,
  ipAddress?: string | null,
): Promise<AdminTrackingState> {
  const ctx = await resolveEffectiveDbContext();
  const demoSessionId = ctx?.isDemo ? ctx.demoSessionId : undefined;
  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; code: string; fullName: string }[]>`
      SELECT "id", "code", "fullName" FROM "Customer" WHERE "id" = ${customerId} FOR UPDATE
    `;
    const customer = locked[0];
    if (!customer) throw new Error("Customer not found.");

    const existing = await tx.customerTrackingLink.findFirst({
      where: { customerId, status: "ACTIVE", revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, tokenHash: true, encryptedToken: true, updatedAt: true },
    });

    if (existing) {
      const existingToken = decryptTrackingToken(existing.encryptedToken);
      if (existingToken) {
        return {
          tokenHash: existing.tokenHash,
          state: {
            status: "ACTIVE" as const,
            trackingPath: buildTrackingPath(existingToken, demoSessionId),
            updatedAt: existing.updatedAt.toISOString(),
            revokedAt: null,
          },
        };
      }
    }

    const now = new Date();
    await tx.customerTrackingLink.updateMany({
      where: { customerId, status: "ACTIVE" },
      data: { status: "REVOKED", revokedAt: now },
    });

    const rawToken = generateTrackingToken();
    const tokenHash = hashTrackingToken(rawToken);
    const created = await tx.customerTrackingLink.create({
      data: {
        customerId,
        tokenHash,
        encryptedToken: encryptTrackingToken(rawToken),
        status: "ACTIVE",
      },
      select: { updatedAt: true },
    });

    await writeAudit(tx, {
      actorId: adminId,
      action: "TRACKING_LINK_GENERATED",
      entityType: "Customer",
      entityId: customerId,
      summary: `Tracking link generated for customer ${customer.code} (${customer.fullName})`,
      ipAddress,
    });

    return {
      tokenHash,
      state: {
        status: "ACTIVE" as const,
        trackingPath: buildTrackingPath(rawToken, demoSessionId),
        updatedAt: created.updatedAt.toISOString(),
        revokedAt: null,
      },
    };
  });

  await syncTrackingRouteIndex(result.tokenHash);
  return result.state;
}

/** Immediately revokes any active link for the customer and generates a fresh secure replacement. */
export async function regenerateCustomerTrackingLink(
  customerId: string,
  adminId: string,
  ipAddress?: string | null,
): Promise<AdminTrackingState> {
  const ctx = await resolveEffectiveDbContext();
  const demoSessionId = ctx?.isDemo ? ctx.demoSessionId : undefined;
  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; code: string; fullName: string }[]>`
      SELECT "id", "code", "fullName" FROM "Customer" WHERE "id" = ${customerId} FOR UPDATE
    `;
    const customer = locked[0];
    if (!customer) throw new Error("Customer not found.");

    const previousActive = await tx.customerTrackingLink.findMany({
      where: { customerId, status: "ACTIVE" },
      select: { tokenHash: true },
    });

    const now = new Date();
    await tx.customerTrackingLink.updateMany({
      where: { customerId, status: "ACTIVE" },
      data: { status: "REVOKED", revokedAt: now },
    });

    const rawToken = generateTrackingToken();
    const tokenHash = hashTrackingToken(rawToken);
    const created = await tx.customerTrackingLink.create({
      data: {
        customerId,
        tokenHash,
        encryptedToken: encryptTrackingToken(rawToken),
        status: "ACTIVE",
      },
      select: { updatedAt: true },
    });

    await writeAudit(tx, {
      actorId: adminId,
      action: "TRACKING_LINK_REGENERATED",
      entityType: "Customer",
      entityId: customerId,
      summary: `Tracking link regenerated for customer ${customer.code} (${customer.fullName})`,
      ipAddress,
    });

    return {
      oldHashes: previousActive.map((r) => r.tokenHash),
      newHash: tokenHash,
      state: {
        status: "ACTIVE" as const,
        trackingPath: buildTrackingPath(rawToken, demoSessionId),
        updatedAt: created.updatedAt.toISOString(),
        revokedAt: null,
      },
    };
  });

  await revokeTrackingRouteIndexes(result.oldHashes);
  await syncTrackingRouteIndex(result.newHash);
  return result.state;
}

/** Revokes the customer's active tracking link without creating a replacement. */
export async function revokeCustomerTrackingLink(
  customerId: string,
  adminId: string,
  ipAddress?: string | null,
): Promise<AdminTrackingState> {
  const result = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; code: string; fullName: string }[]>`
      SELECT "id", "code", "fullName" FROM "Customer" WHERE "id" = ${customerId} FOR UPDATE
    `;
    const customer = locked[0];
    if (!customer) throw new Error("Customer not found.");

    const previousActive = await tx.customerTrackingLink.findMany({
      where: { customerId, status: "ACTIVE" },
      select: { tokenHash: true },
    });

    const now = new Date();
    await tx.customerTrackingLink.updateMany({
      where: { customerId, status: "ACTIVE" },
      data: { status: "REVOKED", revokedAt: now },
    });

    await writeAudit(tx, {
      actorId: adminId,
      action: "TRACKING_LINK_REVOKED",
      entityType: "Customer",
      entityId: customerId,
      summary: `Tracking link revoked for customer ${customer.code} (${customer.fullName})`,
      ipAddress,
    });

    return {
      oldHashes: previousActive.map((r) => r.tokenHash),
      state: {
        status: "REVOKED" as const,
        trackingPath: null,
        updatedAt: now.toISOString(),
        revokedAt: now.toISOString(),
      },
    };
  });

  await revokeTrackingRouteIndexes(result.oldHashes);
  return result.state;
}

interface ScheduleSourceInstallment {
  sequence: number;
  dueDate: Date;
  scheduledAmount: { toString(): string };
  paidAmount: { toString(): string };
}

function toPublicScheduleStatus(input: {
  dueDate: string;
  scheduledAmount: MoneyInput;
  paidAmount: MoneyInput;
  today: string;
}): PublicScheduleStatus {
  const status = computeInstallmentStatus(input);
  if (status === "PAID") return "PAID";
  if (status === "PARTIALLY_PAID") return "PARTIALLY_PAID";
  if (status === "OVERDUE") return "OVERDUE";
  return "PENDING";
}

/** Builds the public installment statement from the persisted, allocation-aware installment rows. */
function scheduleFromInstallments(installments: ScheduleSourceInstallment[], today: string): PublicScheduleRow[] {
  return installments.map((installment) => {
    const scheduledAmount = money(installment.scheduledAmount as MoneyInput);
    const paidAmount = money(installment.paidAmount as MoneyInput);
    const dueDate = installment.dueDate.toISOString().slice(0, 10);
    return {
      sequence: installment.sequence,
      dueDate,
      scheduledAmount,
      paidAmount,
      remainingAmount: installmentOutstanding(scheduledAmount, paidAmount),
      status: toPublicScheduleStatus({ dueDate, scheduledAmount, paidAmount, today }),
    };
  });
}

/**
 * Fallback for legacy loans whose installment rows were never persisted: derives the schedule from the
 * saved loan terms and spreads the recorded payments across the oldest installments first (the same rule
 * used when payments are recorded).
 */
function scheduleFromLoanTerms(
  loan: {
    firstDueDate: Date | null;
    startDate: Date;
    frequency: LoanFrequency;
    installmentAmount: { toString(): string };
    totalRepayment: { toString(): string };
    installmentCount: number;
  },
  totalPaid: string,
  today: string,
): PublicScheduleRow[] {
  const firstDueDate = (loan.firstDueDate ?? loan.startDate).toISOString().slice(0, 10);
  const result = buildSchedule({
    firstDueDate,
    frequency: loan.frequency,
    installmentAmount: money(loan.installmentAmount),
    totalRepayment: money(loan.totalRepayment),
    installmentCount: loan.installmentCount > 0 ? loan.installmentCount : null,
  });
  if (!result.ok) return [];

  let remaining = D(totalPaid);
  return result.rows.map((row) => {
    const scheduled = D(row.scheduledAmount);
    let allocated = D(0);
    if (remaining.gt(0)) {
      allocated = remaining.gte(scheduled) ? scheduled : remaining;
      remaining = remaining.minus(allocated);
    }
    const scheduledAmount = money(scheduled);
    const paidAmount = money(allocated);
    return {
      sequence: row.sequence,
      dueDate: row.dueDate,
      scheduledAmount,
      paidAmount,
      remainingAmount: installmentOutstanding(scheduledAmount, paidAmount),
      status: toPublicScheduleStatus({ dueDate: row.dueDate, scheduledAmount, paidAmount, today }),
    };
  });
}

/**
 * Resolves a public customer tracking token strictly on the server and returns sanitized,
 * read-only loan and payment data for that single customer only.
 */
export async function getPublicCustomerTracking(
  rawToken: string,
  options?: { demoSessionId?: string | null },
): Promise<PublicTrackingResult> {
  const token = rawToken.trim();
  if (!isValidTrackingTokenFormat(token)) {
    return { ok: false, reason: "UNAVAILABLE" };
  }

  const tokenHash = hashTrackingToken(token);
  let targetClientId: string | undefined;
  let clientBrandName: string | null = null;
  let clientLogoUrl: string | null = null;

  if (process.env.NODE_ENV !== "test" && isControlDbConfigured()) {
    try {
      const route = await getControlPrisma().publicTrackingRouteIndex.findUnique({
        where: { tokenHash },
        select: {
          clientId: true,
          status: true,
          client: { select: { status: true } },
        },
      });
      if (route) {
        if (route.status !== "ACTIVE" || route.client.status !== "ACTIVE") {
          return { ok: false, reason: "UNAVAILABLE" };
        }
        const meta = await getActiveClientMetadata(route.clientId);
        targetClientId = route.clientId;
        clientBrandName = meta.branding?.businessDisplayName || meta.legalName;
        clientLogoUrl = meta.branding?.logoUrl ?? null;
      }
    } catch {
      return { ok: false, reason: "UNAVAILABLE" };
    }
  }

  let dbContext: { isDemo: false; clientId?: string } | { isDemo: true; demoSessionId: string } = {
    isDemo: false,
    clientId: targetClientId,
  };

  if (!targetClientId && options?.demoSessionId) {
    const candidateDemoId = options.demoSessionId.trim();
    if (!isValidDemoSessionId(candidateDemoId)) {
      return { ok: false, reason: "UNAVAILABLE" };
    }
    let active = false;
    try {
      active = await isDemoSessionActive(candidateDemoId);
    } catch (error) {
      logServerError("tracking.resolveTrackingContext.demoSession", error);
      return { ok: false, reason: "UNAVAILABLE" };
    }
    if (!active) {
      return { ok: false, reason: "UNAVAILABLE" };
    }
    dbContext = { isDemo: true, demoSessionId: candidateDemoId };
  }

  return runWithDbContext(dbContext, async () => {
    const link = await prisma.customerTrackingLink.findUnique({
      where: { tokenHash },
      select: {
        status: true,
        revokedAt: true,
        customerId: true,
        customer: {
          select: {
            fullName: true,
          },
        },
      },
    });

    if (!link || link.status !== "ACTIVE" || link.revokedAt !== null) {
      return { ok: false, reason: "UNAVAILABLE" };
    }

    const today = getIndiaTodayISO();

    const clientControl = dbContext.isDemo
      ? null
      : await getClientControlConfig(targetClientId ?? PRIMARY_VIRTUAL_CLIENT_ID);
    const runVatiFlexibleDays = dbContext.isDemo ? true : Boolean(clientControl?.runVatiFlexibleDays);
    const tamilHelperLabels = dbContext.isDemo ? false : Boolean(clientControl?.tamilHelperLabels);

    const rawLoans = await prisma.loan.findMany({
      where: {
        customerId: link.customerId,
        status: { in: ["ACTIVE", "COMPLETED"] },
      },
      orderBy: [{ createdAt: "desc" }],
      select: {
        reference: true,
        category: true,
        status: true,
        frequency: true,
        nominalAmount: true,
        totalRepayment: true,
        installmentAmount: true,
        installmentCount: true,
        firstDueDate: true,
        startDate: true,
        interestRate: true,
        installments: {
          orderBy: { sequence: "asc" },
          select: {
            sequence: true,
            dueDate: true,
            scheduledAmount: true,
            paidAmount: true,
          },
        },
        interestPeriods: {
          orderBy: { sequence: "asc" },
          select: {
            sequence: true,
            dueDate: true,
            principalBase: true,
            interestRate: true,
            scheduledAmount: true,
            paidAmount: true,
          },
        },
        payments: {
          where: { status: "POSTED" },
          orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
          select: {
            amount: true,
            principalAmount: true,
            interestAmount: true,
            paidAt: true,
          },
        },
      },
    });

    if (rawLoans.length === 0) {
      return { ok: false, reason: "UNAVAILABLE" };
    }

    let thavanaiRemaining = D(0);
    let vattiRemainingPrincipal = D(0);
    let vattiPendingInterest = D(0);

    const loans: PublicTrackedLoan[] = rawLoans.map((loan) => {
      const category: LoanCategory = loan.category;

      if (category === "THAVANAI") {
        const totalPaidDecimal = sumMoney(loan.payments.map((p) => p.amount));
        const totalPaid = money(totalPaidDecimal);
        const remainingStr = loan.status === "ACTIVE" ? outstandingFrom(loan.totalRepayment, totalPaidDecimal) : "0.00";
        if (loan.status === "ACTIVE") {
          thavanaiRemaining = thavanaiRemaining.plus(D(remainingStr));
        }

        const schedule = loan.installments.length
          ? scheduleFromInstallments(loan.installments, today)
          : scheduleFromLoanTerms(loan, totalPaid, today);

        const installmentsTotal = schedule.length || loan.installmentCount;
        const installmentsPaid = schedule.filter((row) => row.status === "PAID").length;
        const installmentsRemaining = Math.max(0, installmentsTotal - installmentsPaid);
        const nextInstallment = schedule.find((row) => row.status !== "PAID");

        return {
          reference: loan.reference,
          category: "THAVANAI",
          status: loan.status,
          frequency: loan.frequency,
          originalLoanAmount: money(loan.nominalAmount),
          installmentAmount: money(loan.installmentAmount),
          totalPaid,
          remainingAmount: remainingStr,
          installmentsPaid,
          installmentsTotal,
          installmentsRemaining,
          nextDueDate: loan.status === "ACTIVE" && nextInstallment ? nextInstallment.dueDate : null,
          progressPercent: Math.min(100, percent(totalPaidDecimal, loan.totalRepayment)),
          payments: loan.payments.map((p) => ({
            paidAtLabel: formatDateTimeIndia(p.paidAt),
            amount: money(p.amount),
          })),
          schedule,
          scheduleSummary: {
            totalInstallments: schedule.length,
            paidInstallments: installmentsPaid,
            pendingInstallments: schedule.filter((row) => row.status === "PENDING" || row.status === "PARTIALLY_PAID").length,
            overdueInstallments: schedule.filter((row) => row.status === "OVERDUE").length,
            totalScheduledAmount: money(sumMoney(schedule.map((row) => row.scheduledAmount))),
            totalPaid,
            remainingAmount: remainingStr,
          },
        };
      }

      // MONTHLY_VATTI or WEEKLY_RUN_VATI — interest payments NEVER reduce principal.
      const principalRepaid = sumMoney(loan.payments.map((p) => p.principalAmount));
      const totalInterestCollected = sumMoney(loan.payments.map((p) => p.interestAmount));
      const remainingPrincipal = D(loan.nominalAmount).minus(principalRepaid).clamp(0, Infinity);
      const rateDecimal = loan.interestRate ? D(loan.interestRate) : D(0);
      const accruedInterest = sumMoney(
        loan.interestPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) <= today).map((p) => p.scheduledAmount),
      );
      const pendingInterest =
        loan.status === "ACTIVE" ? accruedInterest.minus(totalInterestCollected).clamp(0, Infinity) : D(0);

      const openPeriods = loan.interestPeriods.filter((p) => D(p.paidAmount).lt(D(p.scheduledAmount)));
      const overduePeriods = openPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) < today);
      const overdueInterest = sumMoney(overduePeriods.map((p) => D(p.scheduledAmount).minus(D(p.paidAmount))));
      const paidCycles = loan.interestPeriods.filter(
        (p) => D(p.scheduledAmount).gt(0) && D(p.paidAmount).gte(D(p.scheduledAmount)),
      ).length;

      const periodDays = runVatiPeriodDays(loan.frequency);
      const isPerDayRate =
        runVatiFlexibleDays &&
        category === "WEEKLY_RUN_VATI" &&
        periodDays > 1 &&
        loan.interestPeriods.some((p) =>
          isRunVatiPerDayPeriod(
            {
              principalBase: p.principalBase,
              interestRate: p.interestRate ?? "0",
              scheduledAmount: p.scheduledAmount,
            },
            periodDays,
          ),
        );
      const dayBreakdowns: PublicVattiDayBreakdown[] = isPerDayRate
        ? loan.interestPeriods
            .filter((p) => {
              const scheduled = D(p.scheduledAmount);
              const paid = D(p.paidAmount);
              const due = p.dueDate.toISOString().slice(0, 10);
              return (
                scheduled.gt(0) &&
                paid.lt(scheduled) &&
                (paid.gt(0) || due < today)
              );
            })
            .slice(0, 6)
            .map((p) => {
              const scheduled = D(p.scheduledAmount);
              const paid = D(p.paidAmount);
              const daily = D(p.principalBase).times(D(p.interestRate ?? 0).dividedBy(100));
              const breakdown = computeRunVatiDayBreakdown(
                { scheduledAmount: scheduled, paidAmount: paid },
                daily,
              );
              const dueDate = p.dueDate.toISOString().slice(0, 10);
              return {
                sequence: p.sequence,
                dueDate,
                status: dueDate < today ? ("OVERDUE" as const) : ("PARTIAL" as const),
                totalDays: breakdown.totalDays,
                paidDays: breakdown.paidDays,
                pendingDays: breakdown.pendingDays,
                paidAmount: breakdown.paidAmount,
                pendingAmount: breakdown.pendingAmount,
              };
            })
        : [];

      if (loan.status === "ACTIVE") {
        vattiRemainingPrincipal = vattiRemainingPrincipal.plus(remainingPrincipal);
        vattiPendingInterest = vattiPendingInterest.plus(pendingInterest);
      }

      const nextPeriod = openPeriods[0];
      // Reflects the reduced-principal recalculation stored on the next unpaid cycle.
      const currentCycleInterest = nextPeriod
        ? money(nextPeriod.scheduledAmount)
        : loan.status === "ACTIVE"
          ? money(remainingPrincipal.times(rateDecimal.dividedBy(100)).times(isPerDayRate ? periodDays : 1))
          : "0.00";
      const cycleUnit: "day" | "week" | "month" =
        category === "MONTHLY_VATTI"
          ? "month"
          : loan.frequency === "DAILY"
            ? "day"
            : loan.frequency === "MONTHLY"
              ? "month"
              : "week";

      const loanRemaining = loan.status === "ACTIVE" ? remainingPrincipal.plus(pendingInterest) : D(0);

      return {
        reference: loan.reference,
        category: category === "MONTHLY_VATTI" ? "MONTHLY_VATTI" : "WEEKLY_RUN_VATI",
        status: loan.status,
        frequency: loan.frequency,
        cycleUnit,
        originalPrincipal: money(loan.nominalAmount),
        interestRate: loan.interestRate ? loan.interestRate.toString() : null,
        currentCycleInterest,
        totalInterestCollected: money(totalInterestCollected),
        pendingInterest: money(pendingInterest),
        overdueInterest: money(overdueInterest),
        overdueCycles: overduePeriods.length,
        paidCycles,
        totalCycles: loan.interestPeriods.length || loan.installmentCount,
        principalRepaid: money(principalRepaid),
        remainingPrincipal: money(remainingPrincipal),
        remainingAmount: money(loanRemaining),
        nextDueDate: loan.status === "ACTIVE" && nextPeriod ? nextPeriod.dueDate.toISOString().slice(0, 10) : null,
        isPerDayRate,
        periodDays,
        dailyRate: isPerDayRate && loan.interestRate ? loan.interestRate.toString() : null,
        dayBreakdowns,
        payments: loan.payments.map((p) => ({
          paidAtLabel: formatDateTimeIndia(p.paidAt),
          amount: money(p.amount),
          interestAmount: money(p.interestAmount),
          principalAmount: money(p.principalAmount),
        })),
      };
    });

    const activeLoans = loans.filter((l) => l.status === "ACTIVE").length;
    const summaryLoans = activeLoans > 0 ? loans.filter((l) => l.status === "ACTIVE") : loans;
    const totalOriginalLoan = sumMoney(
      summaryLoans.map((l) => (l.category === "THAVANAI" ? l.originalLoanAmount : l.originalPrincipal)),
    );
    const totalRemaining = thavanaiRemaining.plus(vattiRemainingPrincipal).plus(vattiPendingInterest);

    const appSettings =
      clientBrandName === null
        ? await (prisma as { appSettings?: { findUnique?: (args: unknown) => Promise<{ businessName?: string | null } | null> } })
            .appSettings?.findUnique?.({
              where: { id: "singleton" },
              select: { businessName: true },
            })
            .catch(() => null)
        : null;

    return {
      ok: true,
      customerName: link.customer.fullName,
      businessName: clientBrandName ?? appSettings?.businessName ?? null,
      logoUrl: clientLogoUrl,
      tamilHelperLabels,
      loans,
      summary: {
        totalLoans: loans.length,
        activeLoans,
        hasThavanai: loans.some((l) => l.category === "THAVANAI"),
        hasInterestLoans: loans.some((l) => l.category !== "THAVANAI"),
        totalOriginalLoan: money(totalOriginalLoan),
        thavanaiRemaining: money(thavanaiRemaining),
        vattiRemainingPrincipal: money(vattiRemainingPrincipal),
        vattiPendingInterest: money(vattiPendingInterest),
        totalRemaining: money(totalRemaining),
      },
    };
  });
}
