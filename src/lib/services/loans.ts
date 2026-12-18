import { prisma, withDbRetry } from "@/lib/db";
import { Prisma, type Loan, type LoanCategory, type LoanFrequency, type LoanStatus } from "@prisma/client";
import { D, money, sumMoney } from "@/lib/money";
import { allocateToInstallments } from "@/lib/allocation";
import { computeInstallmentStatus, installmentOutstanding } from "@/lib/installments";
import { buildSchedule } from "@/lib/schedule";
import {
  allocateInterestToPeriods,
  buildMonthlyInterestSchedule,
  calculateMonthlyInterest,
  computeInterestPeriodStatus,
} from "@/lib/vatti-engine";
import { buildWeeklyInterestSchedule, calculateWeeklyInterest } from "@/lib/run-vati-engine";
import { formatLoanReference, temporaryReference } from "@/lib/references";
import { generateDueDates, getIndiaTodayISO, isoToUtcMidnight, type ISODate } from "@/lib/dates";
import { writeAudit } from "@/lib/audit";
import type { LoanInput, LoanUpdateInput } from "@/lib/validation";
import { paymentBreakdownByLoan, outstandingFrom } from "@/lib/services/balances";
import { syncInstallmentStatuses } from "@/lib/services/status-sync";
import { assertLoanCategoryEnabled, isRunVatiFlexibleDaysEnabled } from "@/lib/services/feature-guard";
import { buildExtendedInterestPeriods } from "@/lib/vatti-horizon";
import { logServerError } from "@/lib/errors";
import type { PaymentErrorCode } from "@/lib/offline/types";

export class ServiceError extends Error {
  code?: PaymentErrorCode;
  constructor(message: string, code?: PaymentErrorCode) {
    super(message);
    this.name = "ServiceError";
    if (code) this.code = code;
  }
}

function parseProvidedCount(value?: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

export function scheduleForLoanInput(
  input: LoanInput,
  options: { runVatiPerDayRate?: boolean } = {},
) {
  if (input.category === "MONTHLY_VATTI") {
    return buildMonthlyInterestSchedule({
      startDate: input.startDate,
      principal: input.nominalAmount,
      rate: input.interestRate || "0",
      method: input.interestType ?? "FLAT_SIMPLE",
      collectionDay: input.collectionDay ? Number(input.collectionDay) : null,
      maturityDate: input.maturityDate || null,
    });
  }
  if (input.category === "WEEKLY_RUN_VATI") {
    const freq = input.frequency ?? "WEEKLY";
    return buildWeeklyInterestSchedule({
      startDate: input.startDate,
      principal: input.nominalAmount,
      rate: input.interestRate || "0",
      method: input.interestType ?? "FLAT_SIMPLE",
      frequency: freq,
      collectionDay: freq === "DAILY" ? null : input.collectionDay ? Number(input.collectionDay) : null,
      maturityDate: input.maturityDate || null,
      perDayRate: options.runVatiPerDayRate ?? false,
    });
  }

  return buildSchedule({
    firstDueDate: input.firstDueDate || input.startDate,
    frequency: input.frequency ?? "WEEKLY",
    installmentAmount: input.installmentAmount || "0",
    totalRepayment: input.nominalAmount || "0",
    installmentCount: parseProvidedCount(input.installmentCount),
  });
}

export async function createLoanInTransaction(
  tx: Prisma.TransactionClient,
  input: LoanInput,
  customer: { fullName: string },
  adminId: string,
  ipAddress?: string | null,
): Promise<Loan> {
  const nominal = D(input.nominalAmount);
  const deduction = D(input.deductionAmount || "0");
  const net = nominal.minus(deduction);
  const today = getIndiaTodayISO();
  const year = Number(input.startDate.slice(0, 4));
  const category: LoanCategory = input.category ?? "THAVANAI";
  await assertLoanCategoryEnabled(category, input.frequency);
  const runVatiPerDayRate =
    category === "WEEKLY_RUN_VATI" ? await isRunVatiFlexibleDaysEnabled() : false;
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  let installmentCount = 0;
  let thavanaiSchedule: ReturnType<typeof buildSchedule> | null = null;
  let vattiSchedule: ReturnType<typeof buildMonthlyInterestSchedule> | null = null;
  let runVatiSchedule: ReturnType<typeof buildWeeklyInterestSchedule> | null = null;

  if (category === "THAVANAI") {
    if (input.totalRepayment && input.totalRepayment.trim() !== "" && !D(input.totalRepayment).eq(nominal)) {
      throw new ServiceError("Repayment amount must equal the loan amount.");
    }
    thavanaiSchedule = buildSchedule({
      firstDueDate: input.firstDueDate || input.startDate,
      frequency: input.frequency ?? "WEEKLY",
      installmentAmount: input.installmentAmount || "0",
      totalRepayment: money(nominal),
      installmentCount: parseProvidedCount(input.installmentCount),
    });
    if (!thavanaiSchedule.ok) throw new ServiceError(thavanaiSchedule.errors[0] ?? "The installment schedule is invalid.");
    installmentCount = thavanaiSchedule.installmentCount;
  } else if (category === "MONTHLY_VATTI") {
    vattiSchedule = buildMonthlyInterestSchedule({
      startDate: input.startDate,
      principal: input.nominalAmount,
      rate: input.interestRate || "0",
      method: input.interestType ?? "FLAT_SIMPLE",
      collectionDay: input.collectionDay ? Number(input.collectionDay) : null,
      maturityDate: input.maturityDate || null,
    });
    if (!vattiSchedule.ok) throw new ServiceError(vattiSchedule.errors[0] ?? "The interest schedule is invalid.");
    installmentCount = vattiSchedule.rows.length;
  } else if (category === "WEEKLY_RUN_VATI") {
    const runVatiFreq = input.frequency ?? "WEEKLY";
    runVatiSchedule = buildWeeklyInterestSchedule({
      startDate: input.startDate,
      principal: input.nominalAmount,
      rate: input.interestRate || "0",
      method: input.interestType ?? "FLAT_SIMPLE",
      frequency: runVatiFreq,
      collectionDay: runVatiFreq === "DAILY" ? null : input.collectionDay ? Number(input.collectionDay) : null,
      maturityDate: input.maturityDate || null,
      perDayRate: runVatiPerDayRate,
    });
    if (!runVatiSchedule.ok) throw new ServiceError(runVatiSchedule.errors[0] ?? "The interest schedule is invalid.");
    installmentCount = runVatiSchedule.rows.length;
  }

  const resolvedFrequency: LoanFrequency =
    category === "THAVANAI"
      ? (input.frequency ?? "WEEKLY")
      : category === "WEEKLY_RUN_VATI"
        ? (input.frequency ?? "WEEKLY")
        : "MONTHLY";

  const resolvedCollectionDay =
    category === "WEEKLY_RUN_VATI" && resolvedFrequency === "DAILY"
      ? null
      : input.collectionDay
        ? Number(input.collectionDay)
        : null;

  const created = await tx.loan.create({
    data: {
      reference: temporaryReference("LN"),
      customerId: input.customerId,
      category,
      nominalAmount: money(nominal),
      deductionAmount: money(deduction),
      netDisbursed: money(net),
      totalRepayment: money(nominal),
      installmentAmount: category === "THAVANAI" ? money(input.installmentAmount || "0") : "0.00",
      installmentCount,
      frequency: resolvedFrequency,
      startDate: isoToUtcMidnight(input.startDate),
      firstDueDate: input.firstDueDate ? isoToUtcMidnight(input.firstDueDate) : null,
      disbursementDate: isoToUtcMidnight(input.disbursementDate || input.startDate),
      interestRate: input.interestRate ? D(input.interestRate).toFixed(3) : null,
      interestType: input.interestType ?? "FLAT_SIMPLE",
      collectionDay: resolvedCollectionDay,
      maturityDate: input.maturityDate ? isoToUtcMidnight(input.maturityDate) : null,
      principalRepaymentArrangement: input.principalRepaymentArrangement?.trim() || null,
      unpaidInterestHandling: input.unpaidInterestHandling?.trim() || "PENDING_ACCUMULATION",
      status: input.activate ? "ACTIVE" : "DRAFT",
      notes: input.notes?.trim() || null,
      terms: input.terms?.trim() || null,
      createdById: adminId,
      activatedAt: input.activate ? new Date() : null,
    },
  });

  const updated = await tx.loan.update({
    where: { id: created.id },
    data: { reference: formatLoanReference(created.seq, year, category) },
  });

  if (input.activate) {
    if (category === "THAVANAI" && thavanaiSchedule) {
      await tx.installment.createMany({
        data: thavanaiSchedule.rows.map((row) => ({
          loanId: created.id,
          sequence: row.sequence,
          dueDate: isoToUtcMidnight(row.dueDate),
          scheduledAmount: row.scheduledAmount,
          paidAmount: "0.00",
          status: computeInstallmentStatus({
            dueDate: row.dueDate,
            scheduledAmount: row.scheduledAmount,
            paidAmount: "0",
            today,
          }),
        })),
      });
    } else if (category === "MONTHLY_VATTI" && vattiSchedule) {
      await tx.interestPeriod.createMany({
        data: vattiSchedule.rows.map((row) => ({
          loanId: created.id,
          sequence: row.sequence,
          fromDate: isoToUtcMidnight(row.fromDate),
          dueDate: isoToUtcMidnight(row.dueDate),
          principalBase: row.principalBase,
          interestRate: row.interestRate,
          scheduledAmount: row.scheduledAmount,
          paidAmount: "0.00",
          status: computeInterestPeriodStatus({
            dueDate: row.dueDate,
            scheduledAmount: row.scheduledAmount,
            paidAmount: "0",
            today,
          }),
        })),
      });
    } else if (category === "WEEKLY_RUN_VATI" && runVatiSchedule) {
      await tx.interestPeriod.createMany({
        data: runVatiSchedule.rows.map((row) => ({
          loanId: created.id,
          sequence: row.sequence,
          fromDate: isoToUtcMidnight(row.fromDate),
          dueDate: isoToUtcMidnight(row.dueDate),
          principalBase: row.principalBase,
          interestRate: row.interestRate,
          scheduledAmount: row.scheduledAmount,
          paidAmount: "0.00",
          status: computeInterestPeriodStatus({
            dueDate: row.dueDate,
            scheduledAmount: row.scheduledAmount,
            paidAmount: "0",
            today,
          }),
        })),
      });
    }
  }

  await writeAudit(tx, {
    actorId: adminId,
    action: input.activate ? "LOAN_CREATED_ACTIVE" : "LOAN_CREATED_DRAFT",
    entityType: "Loan",
    entityId: created.id,
    summary: `Loan ${updated.reference} (${category}) for ${customer.fullName}: ₹${money(net)} disbursed`,
    metadata: {
      category,
      nominalAmount: money(nominal),
      deductionAmount: money(deduction),
      netDisbursed: money(net),
      interestRate: input.interestRate,
      interestType: input.interestType,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
    ipAddress,
  });

  return updated;
}

export async function createLoan(input: LoanInput, adminId: string, ipAddress?: string | null): Promise<Loan> {
  const customer = await prisma.customer.findUnique({ where: { id: input.customerId } });
  if (!customer) throw new ServiceError("Customer not found.");
  if (customer.archivedAt) throw new ServiceError("Cannot create a loan for an archived customer.");

  const nominal = D(input.nominalAmount);
  const category: LoanCategory = input.category ?? "THAVANAI";
  const idempotencyKey = input.idempotencyKey?.trim() || null;

  return withDbRetry(async () => {
    if (idempotencyKey) {
      const priorAudit = await prisma.auditLog.findFirst({
        where: {
          action: { in: ["LOAN_CREATED_ACTIVE", "LOAN_CREATED_DRAFT"] },
          entityType: "Loan",
          metadata: { path: ["idempotencyKey"], equals: idempotencyKey },
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
        orderBy: { createdAt: "desc" },
      });
      if (priorAudit) {
        const existing = await prisma.loan.findUnique({ where: { id: priorAudit.entityId } });
        if (existing) return existing;
      }
    }

    // Backend duplicate protection: check if a matching loan was submitted within the last 15 seconds
    const recentDuplicate = await prisma.loan.findFirst({
      where: {
        customerId: input.customerId,
        category,
        nominalAmount: money(nominal),
        createdAt: { gte: new Date(Date.now() - 15_000) },
      },
    });
    if (recentDuplicate) {
      return recentDuplicate;
    }

    return prisma.$transaction((tx) => createLoanInTransaction(tx, input, customer, adminId, ipAddress));
  }, { context: "createLoan" });
}

export async function activateLoan(id: string, adminId: string, ipAddress?: string | null): Promise<Loan> {
  const today = getIndiaTodayISO();
  return withDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; status: string; category: string }[]>`
      SELECT "id", "status"::text AS "status", "category"::text AS "category" FROM "Loan" WHERE "id" = ${id} FOR UPDATE
    `;
    if (!locked[0]) throw new ServiceError("Loan not found.");
    if (locked[0].status !== "DRAFT") throw new ServiceError("Only draft loans can be activated.");
    await assertLoanCategoryEnabled(locked[0].category as LoanCategory);

    const loan = await tx.loan.findUnique({ where: { id }, include: { customer: true } });
    if (!loan) throw new ServiceError("Loan not found.");

    if (loan.category === "THAVANAI") {
      const schedule = buildSchedule({
        firstDueDate: loan.firstDueDate ? loan.firstDueDate.toISOString().slice(0, 10) : loan.startDate.toISOString().slice(0, 10),
        frequency: loan.frequency,
        installmentAmount: loan.installmentAmount.toString(),
        totalRepayment: loan.totalRepayment.toString(),
        installmentCount: loan.installmentCount,
      });
      if (!schedule.ok) throw new ServiceError(schedule.errors[0] ?? "The installment schedule is invalid.");

      await tx.installment.deleteMany({ where: { loanId: id } });
      await tx.installment.createMany({
        data: schedule.rows.map((row) => ({
          loanId: id,
          sequence: row.sequence,
          dueDate: isoToUtcMidnight(row.dueDate),
          scheduledAmount: row.scheduledAmount,
          paidAmount: "0.00",
          status: computeInstallmentStatus({
            dueDate: row.dueDate,
            scheduledAmount: row.scheduledAmount,
            paidAmount: "0",
            today,
          }),
        })),
      });

      const updated = await tx.loan.update({
        where: { id },
        data: { status: "ACTIVE", activatedAt: new Date(), closedAt: null, installmentCount: schedule.installmentCount },
      });

      await writeAudit(tx, {
        actorId: adminId,
        action: "LOAN_ACTIVATED",
        entityType: "Loan",
        entityId: id,
        summary: `Draft Thavanai loan ${loan.reference} activated with ${schedule.installmentCount} installments`,
        ipAddress,
      });
      return updated;
    } else if (loan.category === "MONTHLY_VATTI") {
      const schedule = buildMonthlyInterestSchedule({
        startDate: loan.startDate.toISOString().slice(0, 10),
        principal: loan.nominalAmount.toString(),
        rate: loan.interestRate?.toString() || "0",
        method: loan.interestType ?? "FLAT_SIMPLE",
        collectionDay: loan.collectionDay,
        maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
      });
      if (!schedule.ok) throw new ServiceError(schedule.errors[0] ?? "The interest schedule is invalid.");

      await tx.interestPeriod.deleteMany({ where: { loanId: id } });
      await tx.interestPeriod.createMany({
        data: schedule.rows.map((row) => ({
          loanId: id,
          sequence: row.sequence,
          fromDate: isoToUtcMidnight(row.fromDate),
          dueDate: isoToUtcMidnight(row.dueDate),
          principalBase: row.principalBase,
          interestRate: row.interestRate,
          scheduledAmount: row.scheduledAmount,
          paidAmount: "0.00",
          status: computeInterestPeriodStatus({
            dueDate: row.dueDate,
            scheduledAmount: row.scheduledAmount,
            paidAmount: "0",
            today,
          }),
        })),
      });

      const updated = await tx.loan.update({
        where: { id },
        data: { status: "ACTIVE", activatedAt: new Date(), closedAt: null, installmentCount: schedule.rows.length },
      });

      await writeAudit(tx, {
        actorId: adminId,
        action: "LOAN_ACTIVATED",
        entityType: "Loan",
        entityId: id,
        summary: `Draft Vatti loan ${loan.reference} activated`,
        ipAddress,
      });
      return updated;
    } else {
      // WEEKLY_RUN_VATI
      const runVatiFreq = loan.frequency ?? "WEEKLY";
      const runVatiPerDayRate = await isRunVatiFlexibleDaysEnabled();
      const schedule = buildWeeklyInterestSchedule({
        startDate: loan.startDate.toISOString().slice(0, 10),
        principal: loan.nominalAmount.toString(),
        rate: loan.interestRate?.toString() || "0",
        method: loan.interestType ?? "FLAT_SIMPLE",
        frequency: runVatiFreq,
        collectionDay: runVatiFreq === "DAILY" ? null : loan.collectionDay,
        maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
        perDayRate: runVatiPerDayRate,
      });
      if (!schedule.ok) throw new ServiceError(schedule.errors[0] ?? "The interest schedule is invalid.");

      await tx.interestPeriod.deleteMany({ where: { loanId: id } });
      await tx.interestPeriod.createMany({
        data: schedule.rows.map((row) => ({
          loanId: id,
          sequence: row.sequence,
          fromDate: isoToUtcMidnight(row.fromDate),
          dueDate: isoToUtcMidnight(row.dueDate),
          principalBase: row.principalBase,
          interestRate: row.interestRate,
          scheduledAmount: row.scheduledAmount,
          paidAmount: "0.00",
          status: computeInterestPeriodStatus({
            dueDate: row.dueDate,
            scheduledAmount: row.scheduledAmount,
            paidAmount: "0",
            today,
          }),
        })),
      });

      const updated = await tx.loan.update({
        where: { id },
        data: { status: "ACTIVE", activatedAt: new Date(), closedAt: null, installmentCount: schedule.rows.length },
      });

      await writeAudit(tx, {
        actorId: adminId,
        action: "LOAN_ACTIVATED",
        entityType: "Loan",
        entityId: id,
        summary: `Draft Run Vati loan ${loan.reference} activated`,
        ipAddress,
      });
      return updated;
    }
      }),
    { context: "activateLoan" },
  );
}

export async function cancelDraftLoan(id: string, adminId: string, ipAddress?: string | null): Promise<void> {
  await withDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
        const loan = await tx.loan.findUnique({ where: { id } });
        if (!loan) throw new ServiceError("Loan not found.");
        if (loan.status !== "DRAFT") throw new ServiceError("Only draft loans can be cancelled.");
        await tx.loan.update({ where: { id }, data: { status: "CANCELLED", closedAt: new Date() } });
        await writeAudit(tx, {
          actorId: adminId,
          action: "LOAN_CANCELLED",
          entityType: "Loan",
          entityId: id,
          summary: `Draft loan ${loan.reference} cancelled`,
          ipAddress,
        });
      }),
    { context: "cancelDraftLoan" },
  );
}

export interface WriteOffLoanResult {
  loanId: string;
  reference: string;
  customerId: string;
  archiveId: string;
  archivedPaymentsCount: number;
  trackingRevoked: boolean;
}

export async function writeOffLoan(
  id: string,
  reason: string,
  adminId: string,
  ipAddress?: string | null,
): Promise<WriteOffLoanResult> {
  const today = getIndiaTodayISO();
  const cleanReason = reason.trim();

  return withDbRetry(
    () =>
      prisma.$transaction(
        async (tx) => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "Loan" WHERE "id" = ${id} FOR UPDATE
          `;
          if (!locked[0]) throw new ServiceError("Loan not found.");

          const loan = await tx.loan.findUnique({
            where: { id },
            include: {
              customer: true,
              installments: { orderBy: { sequence: "asc" } },
              interestPeriods: { orderBy: { sequence: "asc" } },
              payments: {
                orderBy: [{ paidAt: "asc" }, { seq: "asc" }],
                include: {
                  reversal: true,
                  allocations: { include: { installment: { select: { sequence: true } } } },
                  interestAllocations: { include: { interestPeriod: { select: { sequence: true } } } },
                },
              },
            },
          });
          if (!loan) throw new ServiceError("Loan not found.");
          if (loan.status !== "ACTIVE") throw new ServiceError("Only active loans can be written off.");

          const actor =
            adminId && tx.admin?.findUnique
              ? await tx.admin.findUnique({ where: { id: adminId }, select: { name: true } })
              : null;

          const writtenOffAt = new Date();
          const postedPayments = loan.payments.filter((p) => p.status === "POSTED");
          const totalCollected = sumMoney(postedPayments.map((p) => p.amount));
          const principalPaid = sumMoney(postedPayments.map((p) => p.principalAmount));
          const interestPaid = sumMoney(postedPayments.map((p) => p.interestAmount));

          let remainingAtWriteOff = "0.00";
          if (loan.category === "THAVANAI") {
            remainingAtWriteOff = outstandingFrom(loan.totalRepayment, totalCollected);
          } else {
            const remainingPrincipal = D(loan.nominalAmount).minus(principalPaid).clamp(0, Infinity);
            const accrued = sumMoney(
              loan.interestPeriods
                .filter((p) => p.dueDate.toISOString().slice(0, 10) <= today)
                .map((p) => p.scheduledAmount),
            );
            const pendingInterest = accrued.minus(interestPaid).clamp(0, Infinity);
            remainingAtWriteOff = money(remainingPrincipal.plus(pendingInterest));
          }

          const loanSnapshot = {
            id: loan.id,
            seq: loan.seq,
            reference: loan.reference,
            customerId: loan.customerId,
            category: loan.category,
            nominalAmount: money(loan.nominalAmount),
            deductionAmount: money(loan.deductionAmount),
            netDisbursed: money(loan.netDisbursed),
            totalRepayment: money(loan.totalRepayment),
            installmentAmount: money(loan.installmentAmount),
            installmentCount: loan.installmentCount,
            frequency: loan.frequency,
            startDate: loan.startDate.toISOString().slice(0, 10),
            firstDueDate: loan.firstDueDate ? loan.firstDueDate.toISOString().slice(0, 10) : null,
            disbursementDate: loan.disbursementDate ? loan.disbursementDate.toISOString().slice(0, 10) : null,
            interestRate: loan.interestRate ? loan.interestRate.toString() : null,
            interestType: loan.interestType ?? null,
            collectionDay: loan.collectionDay,
            maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
            notes: loan.notes,
            terms: loan.terms,
            statusAtWriteOff: loan.status,
            createdById: loan.createdById,
            createdAt: loan.createdAt.toISOString(),
            activatedAt: loan.activatedAt ? loan.activatedAt.toISOString() : null,
          };

          const paymentsArchive = loan.payments.map((p) => ({
            id: p.id,
            seq: p.seq,
            receiptNumber: p.receiptNumber,
            amount: money(p.amount),
            principalAmount: money(p.principalAmount),
            interestAmount: money(p.interestAmount),
            previousPrincipal: p.previousPrincipal !== null ? money(p.previousPrincipal) : null,
            newPrincipal: p.newPrincipal !== null ? money(p.newPrincipal) : null,
            previousInterest: p.previousInterest !== null ? money(p.previousInterest) : null,
            newInterest: p.newInterest !== null ? money(p.newInterest) : null,
            paidAt: p.paidAt.toISOString(),
            mode: p.mode,
            status: p.status,
            notes: p.notes,
            idempotencyKey: p.idempotencyKey,
            createdById: p.createdById,
            createdAt: p.createdAt.toISOString(),
            voidedAt: p.voidedAt ? p.voidedAt.toISOString() : null,
            voidReason: p.voidReason,
            reversal: p.reversal
              ? {
                  id: p.reversal.id,
                  amount: money(p.reversal.amount),
                  reason: p.reversal.reason,
                  reversedById: p.reversal.reversedById,
                  reversedAt: p.reversal.reversedAt.toISOString(),
                }
              : null,
            installmentAllocations: p.allocations.map((a) => ({
              installmentSequence: a.installment.sequence,
              amount: money(a.amount),
            })),
            interestAllocations: p.interestAllocations.map((a) => ({
              periodSequence: a.interestPeriod.sequence,
              amount: money(a.amount),
            })),
          }));

          const schedulesArchive = {
            installments: loan.installments.map((i) => ({
              sequence: i.sequence,
              dueDate: i.dueDate.toISOString().slice(0, 10),
              scheduledAmount: money(i.scheduledAmount),
              paidAmount: money(i.paidAmount),
              status: i.status,
            })),
            interestPeriods: loan.interestPeriods.map((ip) => ({
              sequence: ip.sequence,
              fromDate: ip.fromDate.toISOString().slice(0, 10),
              dueDate: ip.dueDate.toISOString().slice(0, 10),
              principalBase: money(ip.principalBase),
              interestRate: ip.interestRate.toString(),
              scheduledAmount: money(ip.scheduledAmount),
              paidAmount: money(ip.paidAmount),
              status: ip.status,
            })),
          };

          const archive = await tx.writtenOffLoanArchive.create({
            data: {
              originalLoanId: loan.id,
              loanReference: loan.reference,
              customerId: loan.customerId,
              customerCode: loan.customer.code,
              customerName: loan.customer.fullName,
              category: loan.category,
              reason: cleanReason,
              writtenOffById: adminId || null,
              writtenOffByName: actor?.name ?? null,
              writtenOffAt,
              nominalAmount: money(loan.nominalAmount),
              netDisbursed: money(loan.netDisbursed),
              totalCollected: money(totalCollected),
              principalPaid: money(principalPaid),
              interestPaid: money(interestPaid),
              remainingAtWriteOff,
              archivedPaymentsCount: loan.payments.length,
              loanSnapshot,
              paymentsArchive,
              schedulesArchive,
            },
          });

          await writeAudit(tx, {
            actorId: adminId,
            action: "LOAN_WRITTEN_OFF",
            entityType: "Loan",
            entityId: loan.id,
            summary: `Loan ${loan.reference} (${loan.customer.fullName}) written off, archived (${archive.id}), and removed from operational records: ${cleanReason}`,
            metadata: {
              archiveId: archive.id,
              reason: cleanReason,
              loanId: loan.id,
              loanReference: loan.reference,
              customerId: loan.customerId,
              customerCode: loan.customer.code,
              customerName: loan.customer.fullName,
              category: loan.category,
              nominalAmount: money(loan.nominalAmount),
              totalCollected: money(totalCollected),
              remainingAtWriteOff,
              archivedPaymentsCount: loan.payments.length,
              writtenOffAt: writtenOffAt.toISOString(),
            },
            ipAddress,
          });

          // Remove dependent operational rows in strict FK-safe order, then delete the loan itself
          await Promise.all([
            tx.paymentReversal.deleteMany({ where: { payment: { loanId: loan.id } } }),
            tx.paymentAllocation.deleteMany({ where: { payment: { loanId: loan.id } } }),
            tx.interestAllocation.deleteMany({ where: { payment: { loanId: loan.id } } }),
          ]);
          await Promise.all([
            tx.payment.deleteMany({ where: { loanId: loan.id } }),
            tx.installment.deleteMany({ where: { loanId: loan.id } }),
            tx.interestPeriod.deleteMany({ where: { loanId: loan.id } }),
          ]);
          await tx.loan.delete({ where: { id: loan.id } });

          // Revoke customer tracking link when no operational tracked loans remain
          const remainingTrackedLoans = await tx.loan.count({
            where: { customerId: loan.customerId, status: { in: ["ACTIVE", "COMPLETED"] } },
          });
          let trackingRevoked = false;
          if (remainingTrackedLoans === 0) {
            const revoked = await tx.customerTrackingLink.updateMany({
              where: { customerId: loan.customerId, status: "ACTIVE" },
              data: { status: "REVOKED", revokedAt: writtenOffAt },
            });
            if (revoked.count > 0) {
              trackingRevoked = true;
              await writeAudit(tx, {
                actorId: adminId,
                action: "TRACKING_LINK_REVOKED",
                entityType: "Customer",
                entityId: loan.customerId,
                summary: `Public tracking link automatically revoked after write-off of ${loan.reference} (${loan.customer.code})`,
                metadata: { loanId: loan.id, loanReference: loan.reference, reason: cleanReason },
                ipAddress,
              });
            }
          }

          return {
            loanId: loan.id,
            reference: loan.reference,
            customerId: loan.customerId,
            archiveId: archive.id,
            archivedPaymentsCount: loan.payments.length,
            trackingRevoked,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 45_000 },
      ),
    { context: "writeOffLoan" },
  );
}

export interface DeleteLoanResult {
  loanId: string;
  reference: string;
  customerId: string;
  statusAtDelete: LoanStatus;
  deletedPaymentsCount: number;
  deletedInstallmentsCount: number;
  deletedInterestPeriodsCount: number;
  trackingRevoked: boolean;
}

/**
 * Permanently deletes a mistaken or duplicate loan (of any status, including WRITTEN_OFF)
 * and all dependent schedule/payment/reversal rows inside a Serializable transaction.
 * Records a LOAN_DELETED audit log and revokes customer tracking if no active/completed
 * loans remain.
 */
export async function deleteLoan(
  id: string,
  reason: string,
  adminId: string,
  ipAddress?: string | null,
  options?: { confirmReference?: string },
): Promise<DeleteLoanResult> {
  const cleanReason = reason.trim();

  return withDbRetry(
    () =>
      prisma.$transaction(
        async (tx) => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "Loan" WHERE "id" = ${id} FOR UPDATE
          `;
          if (!locked[0]) throw new ServiceError("Loan not found.");

          const loan = await tx.loan.findUnique({
            where: { id },
            include: {
              customer: { select: { id: true, code: true, fullName: true } },
              installments: { select: { id: true } },
              interestPeriods: { select: { id: true } },
              payments: {
                select: {
                  id: true,
                  receiptNumber: true,
                  status: true,
                  amount: true,
                  principalAmount: true,
                  interestAmount: true,
                },
              },
            },
          });
          if (!loan) throw new ServiceError("Loan not found.");

          if (
            options?.confirmReference !== undefined &&
            options.confirmReference.trim().toUpperCase() !== loan.reference.toUpperCase()
          ) {
            throw new ServiceError(`Confirmation reference does not match "${loan.reference}".`);
          }

          const deletedAt = new Date();
          const postedPayments = loan.payments.filter((p) => p.status === "POSTED");
          const totalCollected = money(sumMoney(postedPayments.map((p) => p.amount)));
          const principalPaid = money(sumMoney(postedPayments.map((p) => p.principalAmount)));
          const interestPaid = money(sumMoney(postedPayments.map((p) => p.interestAmount)));
          const deletedReceipts = loan.payments.map((p) => p.receiptNumber);

          const archiveModel = (
            tx as unknown as {
              writtenOffLoanArchive?: {
                deleteMany?: (args: { where: { originalLoanId: string } }) => Promise<{ count: number }>;
              };
            }
          ).writtenOffLoanArchive;

          // Delete dependent operational records in strict FK-safe order (PaymentReversal -> Payment -> Loan)
          await Promise.all([
            tx.paymentReversal.deleteMany({ where: { payment: { loanId: loan.id } } }),
            tx.paymentAllocation.deleteMany({ where: { payment: { loanId: loan.id } } }),
            tx.interestAllocation.deleteMany({ where: { payment: { loanId: loan.id } } }),
          ]);
          await Promise.all([
            tx.payment.deleteMany({ where: { loanId: loan.id } }),
            tx.installment.deleteMany({ where: { loanId: loan.id } }),
            tx.interestPeriod.deleteMany({ where: { loanId: loan.id } }),
            typeof archiveModel?.deleteMany === "function"
              ? archiveModel.deleteMany({ where: { originalLoanId: loan.id } })
              : Promise.resolve({ count: 0 }),
          ]);
          await tx.loan.delete({ where: { id: loan.id } });

          await writeAudit(tx, {
            actorId: adminId,
            action: "LOAN_DELETED",
            entityType: "Loan",
            entityId: loan.id,
            summary: `Loan ${loan.reference} (${loan.customer.fullName}, ${loan.status}) permanently deleted: ${cleanReason}`,
            metadata: {
              reason: cleanReason,
              loanId: loan.id,
              loanReference: loan.reference,
              customerId: loan.customerId,
              customerCode: loan.customer.code,
              customerName: loan.customer.fullName,
              category: loan.category,
              statusAtDelete: loan.status,
              nominalAmount: money(loan.nominalAmount),
              netDisbursed: money(loan.netDisbursed),
              totalCollected,
              principalPaid,
              interestPaid,
              deletedPaymentsCount: loan.payments.length,
              deletedInstallmentsCount: loan.installments.length,
              deletedInterestPeriodsCount: loan.interestPeriods.length,
              deletedReceipts,
              deletedAt: deletedAt.toISOString(),
            },
            ipAddress,
          });

          // Revoke customer tracking link if no operational tracked loans remain
          const remainingTrackedLoans = await tx.loan.count({
            where: { customerId: loan.customerId, status: { in: ["ACTIVE", "COMPLETED"] } },
          });
          let trackingRevoked = false;
          if (remainingTrackedLoans === 0) {
            const revoked = await tx.customerTrackingLink.updateMany({
              where: { customerId: loan.customerId, status: "ACTIVE" },
              data: { status: "REVOKED", revokedAt: deletedAt },
            });
            if (revoked.count > 0) {
              trackingRevoked = true;
              await writeAudit(tx, {
                actorId: adminId,
                action: "TRACKING_LINK_REVOKED",
                entityType: "Customer",
                entityId: loan.customerId,
                summary: `Public tracking link automatically revoked after deletion of ${loan.reference} (${loan.customer.code})`,
                metadata: { loanId: loan.id, loanReference: loan.reference, reason: cleanReason },
                ipAddress,
              });
            }
          }

          return {
            loanId: loan.id,
            reference: loan.reference,
            customerId: loan.customerId,
            statusAtDelete: loan.status,
            deletedPaymentsCount: loan.payments.length,
            deletedInstallmentsCount: loan.installments.length,
            deletedInterestPeriodsCount: loan.interestPeriods.length,
            trackingRevoked,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 45_000 },
      ),
    { context: "deleteLoan" },
  );
}

export async function updateLoan(
  input: LoanUpdateInput,
  adminId: string,
  ipAddress?: string | null,
): Promise<Loan> {
  const today = getIndiaTodayISO();
  const reason = input.reason.trim();

  return withDbRetry(
    () =>
      prisma.$transaction(
        async (tx) => {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT "id" FROM "Loan" WHERE "id" = ${input.loanId} FOR UPDATE
          `;
          if (!locked[0]) throw new ServiceError("Loan not found.");

          const loan = await tx.loan.findUnique({ where: { id: input.loanId } });
          if (!loan) throw new ServiceError("Loan not found.");

          const postedPayments = await tx.payment.findMany({
            where: { loanId: loan.id, status: "POSTED" },
            orderBy: [{ paidAt: "asc" }, { seq: "asc" }],
          });
          const postedPaymentsCount = postedPayments.length;
          const isClosedLoan = loan.status === "CANCELLED" || loan.status === "WRITTEN_OFF";

          const existingStartDate = loan.startDate.toISOString().slice(0, 10);
          const existingFirstDue = loan.firstDueDate ? loan.firstDueDate.toISOString().slice(0, 10) : "";
          const existingMaturity = loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : "";

          const nextNominal = input.nominalAmount ? D(input.nominalAmount) : D(loan.nominalAmount);
          const nextDeduction = input.deductionAmount !== undefined ? D(input.deductionAmount) : D(loan.deductionAmount);
          const nextInstallmentAmount =
            input.installmentAmount !== undefined ? D(input.installmentAmount) : D(loan.installmentAmount);
          const nextFrequency = input.frequency ?? loan.frequency;
          const nextStartDate = input.startDate || existingStartDate;
          const nextFirstDue = input.firstDueDate !== undefined ? input.firstDueDate : existingFirstDue;
          const nextInterestRate =
            input.interestRate !== undefined && input.interestRate !== ""
              ? D(input.interestRate).toFixed(3)
              : loan.interestRate
                ? loan.interestRate.toFixed(3)
                : null;
          const nextInterestType = input.interestType ?? loan.interestType ?? "FLAT_SIMPLE";
          const nextCollectionDay =
            input.collectionDay !== undefined
              ? input.collectionDay === ""
                ? null
                : Number(input.collectionDay)
              : loan.collectionDay;
          const nextMaturity = input.maturityDate !== undefined ? input.maturityDate : existingMaturity;

          const coreFinancialChanged =
            !nextNominal.eq(D(loan.nominalAmount)) ||
            !nextDeduction.eq(D(loan.deductionAmount)) ||
            nextFrequency !== loan.frequency ||
            (loan.category === "THAVANAI" &&
              (!nextInstallmentAmount.eq(D(loan.installmentAmount)) ||
                (input.installmentCount !== undefined &&
                  input.installmentCount !== "" &&
                  Number(input.installmentCount) !== loan.installmentCount))) ||
            (loan.category !== "THAVANAI" &&
              (nextInterestRate !== (loan.interestRate ? loan.interestRate.toFixed(3) : null) ||
                nextInterestType !== (loan.interestType ?? "FLAT_SIMPLE") ||
                nextCollectionDay !== loan.collectionDay ||
                nextMaturity !== existingMaturity));

          const useMetadataOnlyPath = isClosedLoan || (postedPaymentsCount > 0 && !coreFinancialChanged);

          if (useMetadataOnlyPath) {
            if (isClosedLoan && coreFinancialChanged) {
              throw new ServiceError(
                "Financial terms are locked because the loan is closed or cancelled. Update dates, notes, and terms only.",
              );
            }

            if (loan.category !== "THAVANAI" && existingMaturity && existingMaturity < nextStartDate) {
              throw new ServiceError("Maturity date cannot be before the start date.");
            }

            const startDateChanged = nextStartDate !== existingStartDate;
            const firstDueChanged = loan.category === "THAVANAI" && nextFirstDue !== existingFirstDue;
            const canResyncStatuses = loan.status === "DRAFT" || loan.status === "ACTIVE";

            const updated = await tx.loan.update({
              where: { id: loan.id },
              data: {
                startDate: startDateChanged ? isoToUtcMidnight(nextStartDate as ISODate) : loan.startDate,
                firstDueDate:
                  loan.category === "THAVANAI" && firstDueChanged
                    ? nextFirstDue
                      ? isoToUtcMidnight(nextFirstDue as ISODate)
                      : null
                    : loan.firstDueDate,
                disbursementDate: input.disbursementDate
                  ? isoToUtcMidnight(input.disbursementDate)
                  : loan.disbursementDate,
                notes: input.notes !== undefined ? input.notes.trim() || null : loan.notes,
                terms: input.terms !== undefined ? input.terms.trim() || null : loan.terms,
              },
            });

            if (loan.category === "THAVANAI" && (firstDueChanged || (!loan.firstDueDate && startDateChanged))) {
              const existingInstallments = await tx.installment.findMany({
                where: { loanId: loan.id },
                orderBy: { sequence: "asc" },
              });
              if (existingInstallments.length > 0) {
                const effectiveFirstDue = (nextFirstDue || nextStartDate) as ISODate;
                const dueDates = generateDueDates(effectiveFirstDue, loan.frequency, existingInstallments.length);
                for (let i = 0; i < existingInstallments.length; i += 1) {
                  const inst = existingInstallments[i];
                  const nextDueIso = dueDates[i];
                  if (!inst || !nextDueIso) continue;
                  await tx.installment.update({
                    where: { id: inst.id },
                    data: {
                      dueDate: isoToUtcMidnight(nextDueIso),
                      ...(canResyncStatuses
                        ? {
                            status: computeInstallmentStatus({
                              dueDate: nextDueIso,
                              scheduledAmount: inst.scheduledAmount.toString(),
                              paidAmount: inst.paidAmount.toString(),
                              today,
                            }),
                          }
                        : {}),
                    },
                  });
                }
              }
            } else if (loan.category !== "THAVANAI" && startDateChanged) {
              const existingPeriods = await tx.interestPeriod.findMany({
                where: { loanId: loan.id },
                orderBy: { sequence: "asc" },
              });
              if (existingPeriods.length > 0) {
                const interestSchedule =
                  loan.category === "MONTHLY_VATTI"
                    ? buildMonthlyInterestSchedule({
                        startDate: nextStartDate as ISODate,
                        principal: money(loan.nominalAmount),
                        rate: loan.interestRate ? loan.interestRate.toString() : "0",
                        method: loan.interestType ?? "FLAT_SIMPLE",
                        collectionDay: loan.collectionDay,
                        maturityDate: null,
                        periodCount: existingPeriods.length,
                      })
                    : buildWeeklyInterestSchedule({
                        startDate: nextStartDate as ISODate,
                        principal: money(loan.nominalAmount),
                        rate: loan.interestRate ? loan.interestRate.toString() : "0",
                        method: loan.interestType ?? "FLAT_SIMPLE",
                        frequency: loan.frequency ?? "WEEKLY",
                        collectionDay: (loan.frequency ?? "WEEKLY") === "DAILY" ? null : loan.collectionDay,
                        maturityDate: null,
                        periodCount: existingPeriods.length,
                      });
                if (!interestSchedule.ok) {
                  throw new ServiceError(interestSchedule.errors[0] ?? "The interest schedule is invalid.");
                }
                for (let i = 0; i < existingPeriods.length; i += 1) {
                  const period = existingPeriods[i];
                  const row = interestSchedule.rows[i];
                  if (!period || !row) continue;
                  await tx.interestPeriod.update({
                    where: { id: period.id },
                    data: {
                      fromDate: isoToUtcMidnight(row.fromDate),
                      dueDate: isoToUtcMidnight(row.dueDate),
                      ...(canResyncStatuses
                        ? {
                            status: computeInterestPeriodStatus({
                              dueDate: row.dueDate,
                              scheduledAmount: period.scheduledAmount.toString(),
                              paidAmount: period.paidAmount.toString(),
                              today,
                            }),
                          }
                        : {}),
                    },
                  });
                }
              }
            }

            await writeAudit(tx, {
              actorId: adminId,
              action: "LOAN_METADATA_UPDATED",
              entityType: "Loan",
              entityId: loan.id,
              summary: `Loan ${loan.reference} details updated: ${reason}`,
              metadata: {
                reason,
                before: {
                  startDate: existingStartDate,
                  firstDueDate: existingFirstDue || null,
                  disbursementDate: loan.disbursementDate ? loan.disbursementDate.toISOString().slice(0, 10) : null,
                  notes: loan.notes,
                  terms: loan.terms,
                },
                after: {
                  startDate: updated.startDate.toISOString().slice(0, 10),
                  firstDueDate: updated.firstDueDate ? updated.firstDueDate.toISOString().slice(0, 10) : null,
                  disbursementDate: updated.disbursementDate ? updated.disbursementDate.toISOString().slice(0, 10) : null,
                  notes: updated.notes,
                  terms: updated.terms,
                },
              },
              ipAddress,
            });
            return updated;
          }

          if (nextDeduction.gte(nextNominal)) {
            throw new ServiceError("Deduction must be less than the loan amount.");
          }
          const totalCollectedAmount = sumMoney(postedPayments.map((p) => p.amount));
          const totalPrincipalPaid = sumMoney(postedPayments.map((p) => p.principalAmount));
          if (loan.category === "THAVANAI" && totalCollectedAmount.gt(nextNominal)) {
            throw new ServiceError(
              `Loan amount (₹${money(nextNominal)}) cannot be less than ₹${money(totalCollectedAmount)} already received from payments. Void excess payments first.`,
            );
          }
          if (loan.category !== "THAVANAI" && totalPrincipalPaid.gt(nextNominal)) {
            throw new ServiceError(
              `Loan amount (₹${money(nextNominal)}) cannot be less than ₹${money(totalPrincipalPaid)} principal already repaid. Void excess payments first.`,
            );
          }
          const nextNet = nextNominal.minus(nextDeduction);

          let nextInstallmentCount = loan.installmentCount;
          let thavanaiSchedule: ReturnType<typeof buildSchedule> | null = null;
          let vattiSchedule: ReturnType<typeof buildMonthlyInterestSchedule> | null = null;
          let runVatiSchedule: ReturnType<typeof buildWeeklyInterestSchedule> | null = null;

          if (loan.category === "THAVANAI") {
            const effectiveFirstDue = nextFirstDue || nextStartDate;
            const amountOrInstallmentChanged =
              !nextNominal.eq(D(loan.nominalAmount)) || !nextInstallmentAmount.eq(D(loan.installmentAmount));
            const providedCount =
              input.installmentCount !== undefined
                ? parseProvidedCount(input.installmentCount)
                : amountOrInstallmentChanged
                  ? null
                  : loan.installmentCount;

            thavanaiSchedule = buildSchedule({
              firstDueDate: effectiveFirstDue,
              frequency: nextFrequency,
              installmentAmount: money(nextInstallmentAmount),
              totalRepayment: money(nextNominal),
              installmentCount: providedCount,
            });
            if (!thavanaiSchedule.ok) {
              throw new ServiceError(thavanaiSchedule.errors[0] ?? "The installment schedule is invalid.");
            }
            nextInstallmentCount = thavanaiSchedule.installmentCount;
          } else if (loan.category === "MONTHLY_VATTI") {
            if (!nextInterestRate || Number(nextInterestRate) <= 0) {
              throw new ServiceError("Interest percentage is required.");
            }
            if (nextMaturity && nextMaturity < nextStartDate) {
              throw new ServiceError("Maturity date cannot be before the start date.");
            }
            vattiSchedule = buildMonthlyInterestSchedule({
              startDate: nextStartDate,
              principal: money(nextNominal),
              rate: nextInterestRate,
              method: nextInterestType,
              collectionDay: nextCollectionDay,
              maturityDate: nextMaturity || null,
              periodCount: Math.max(loan.installmentCount, postedPayments.length),
            });
            if (!vattiSchedule.ok) {
              throw new ServiceError(vattiSchedule.errors[0] ?? "The interest schedule is invalid.");
            }
            nextInstallmentCount = vattiSchedule.rows.length;
          } else {
            if (!nextInterestRate || Number(nextInterestRate) <= 0) {
              throw new ServiceError("Interest percentage is required.");
            }
            if (nextMaturity && nextMaturity < nextStartDate) {
              throw new ServiceError("Maturity date cannot be before the start date.");
            }
            runVatiSchedule = buildWeeklyInterestSchedule({
              startDate: nextStartDate,
              principal: money(nextNominal),
              rate: nextInterestRate,
              method: nextInterestType,
              frequency: nextFrequency,
              collectionDay: nextFrequency === "DAILY" ? null : nextCollectionDay,
              maturityDate: nextMaturity || null,
              periodCount: Math.max(loan.installmentCount, postedPayments.length),
            });
            if (!runVatiSchedule.ok) {
              throw new ServiceError(runVatiSchedule.errors[0] ?? "The interest schedule is invalid.");
            }
            nextInstallmentCount = runVatiSchedule.rows.length;
          }

          const updatedFrequency: LoanFrequency =
            loan.category === "THAVANAI"
              ? nextFrequency
              : loan.category === "WEEKLY_RUN_VATI"
                ? nextFrequency
                : "MONTHLY";

          const updatedCollectionDay =
            loan.category === "WEEKLY_RUN_VATI" && updatedFrequency === "DAILY" ? null : nextCollectionDay;

          const updated = await tx.loan.update({
            where: { id: loan.id },
            data: {
              nominalAmount: money(nextNominal),
              deductionAmount: money(nextDeduction),
              netDisbursed: money(nextNet),
              totalRepayment: money(nextNominal),
              installmentAmount: loan.category === "THAVANAI" ? money(nextInstallmentAmount) : "0.00",
              installmentCount: nextInstallmentCount,
              frequency: updatedFrequency,
              startDate: isoToUtcMidnight(nextStartDate),
              firstDueDate: loan.category === "THAVANAI" ? isoToUtcMidnight(nextFirstDue || nextStartDate) : null,
              disbursementDate: input.disbursementDate
                ? isoToUtcMidnight(input.disbursementDate)
                : loan.disbursementDate,
              interestRate: nextInterestRate,
              interestType: nextInterestType,
              collectionDay: updatedCollectionDay,
              maturityDate: nextMaturity ? isoToUtcMidnight(nextMaturity) : null,
              notes: input.notes !== undefined ? input.notes.trim() || null : loan.notes,
              terms: input.terms !== undefined ? input.terms.trim() || null : loan.terms,
            },
          });

          let nextStatus = loan.status;
          let nextClosedAt = loan.closedAt;

          if (loan.status === "ACTIVE" || loan.status === "COMPLETED") {
            if (loan.category === "THAVANAI" && thavanaiSchedule) {
              await tx.installment.deleteMany({ where: { loanId: loan.id } });
              await tx.installment.createMany({
                data: thavanaiSchedule.rows.map((row) => ({
                  loanId: loan.id,
                  sequence: row.sequence,
                  dueDate: isoToUtcMidnight(row.dueDate),
                  scheduledAmount: row.scheduledAmount,
                  paidAmount: "0.00",
                  status: computeInstallmentStatus({
                    dueDate: row.dueDate,
                    scheduledAmount: row.scheduledAmount,
                    paidAmount: "0",
                    today,
                  }),
                })),
              });

              if (postedPayments.length > 0) {
                const createdInstallments = await tx.installment.findMany({
                  where: { loanId: loan.id },
                  orderBy: { sequence: "asc" },
                });
                const trackInsts = createdInstallments.map((inst) => ({
                  id: inst.id,
                  sequence: inst.sequence,
                  dueDate: inst.dueDate.toISOString().slice(0, 10),
                  scheduledAmount: money(inst.scheduledAmount),
                  paidAmount: "0.00",
                  touched: false,
                }));
                let runningOutstanding = nextNominal;

                for (const p of postedPayments) {
                  const pAmt = D(p.amount);
                  const allocation = allocateToInstallments(money(pAmt), trackInsts);
                  if (D(allocation.unallocated).gt(0)) {
                    throw new ServiceError("Existing payments exceed the recalculated installment schedule.");
                  }
                  const afterOutstanding = runningOutstanding.minus(pAmt).clamp(0, Infinity);
                  await tx.payment.update({
                    where: { id: p.id },
                    data: {
                      principalAmount: money(pAmt),
                      interestAmount: "0.00",
                      previousPrincipal: money(runningOutstanding),
                      newPrincipal: money(afterOutstanding),
                    },
                  });
                  runningOutstanding = afterOutstanding;

                  for (const alloc of allocation.allocations) {
                    await tx.paymentAllocation.create({
                      data: { paymentId: p.id, installmentId: alloc.installmentId, amount: alloc.amount },
                    });
                    const target = trackInsts.find((t) => t.id === alloc.installmentId);
                    if (target) {
                      target.paidAmount = money(D(target.paidAmount).plus(D(alloc.amount)));
                      target.touched = true;
                    }
                  }
                }

                for (const inst of trackInsts) {
                  if (!inst.touched) continue;
                  await tx.installment.update({
                    where: { id: inst.id },
                    data: {
                      paidAmount: inst.paidAmount,
                      status: computeInstallmentStatus({
                        dueDate: inst.dueDate,
                        scheduledAmount: inst.scheduledAmount,
                        paidAmount: inst.paidAmount,
                        today,
                      }),
                    },
                  });
                }
              }

              const completedNow = totalCollectedAmount.gte(nextNominal);
              nextStatus = completedNow ? "COMPLETED" : "ACTIVE";
              nextClosedAt = completedNow ? (loan.closedAt ?? new Date()) : null;
            } else if ((loan.category === "MONTHLY_VATTI" && vattiSchedule) || (loan.category === "WEEKLY_RUN_VATI" && runVatiSchedule)) {
              const scheduleRows = loan.category === "MONTHLY_VATTI" ? vattiSchedule!.rows : runVatiSchedule!.rows;
              await tx.interestPeriod.deleteMany({ where: { loanId: loan.id } });
              await tx.interestPeriod.createMany({
                data: scheduleRows.map((row) => ({
                  loanId: loan.id,
                  sequence: row.sequence,
                  fromDate: isoToUtcMidnight(row.fromDate),
                  dueDate: isoToUtcMidnight(row.dueDate),
                  principalBase: row.principalBase,
                  interestRate: row.interestRate,
                  scheduledAmount: row.scheduledAmount,
                  paidAmount: "0.00",
                  status: computeInterestPeriodStatus({
                    dueDate: row.dueDate,
                    scheduledAmount: row.scheduledAmount,
                    paidAmount: "0",
                    today,
                  }),
                })),
              });

              let runningPrincipal = nextNominal;
              if (postedPayments.length > 0) {
                const createdPeriods = await tx.interestPeriod.findMany({
                  where: { loanId: loan.id },
                  orderBy: { sequence: "asc" },
                });
                const trackPeriods = createdPeriods.map((period) => ({
                  id: period.id,
                  sequence: period.sequence,
                  dueDate: period.dueDate.toISOString().slice(0, 10),
                  scheduledAmount: money(period.scheduledAmount),
                  paidAmount: "0.00",
                  touched: false,
                }));

                for (const p of postedPayments) {
                  const pPrin = D(p.principalAmount);
                  const pInt = D(p.interestAmount);
                  const nextPrin = runningPrincipal.minus(pPrin).clamp(0, Infinity);
                  await tx.payment.update({
                    where: { id: p.id },
                    data: {
                      previousPrincipal: money(runningPrincipal),
                      newPrincipal: money(nextPrin),
                    },
                  });
                  runningPrincipal = nextPrin;

                  if (pInt.gt(0)) {
                    const openPeriods = trackPeriods.filter((tp) => D(tp.paidAmount).lt(D(tp.scheduledAmount)));
                    const intAlloc = allocateInterestToPeriods(money(pInt), openPeriods);
                    if (D(intAlloc.unallocated).gt(0)) {
                      throw new ServiceError("Existing interest payments exceed the recalculated interest schedule.");
                    }
                    for (const alloc of intAlloc.allocations) {
                      await tx.interestAllocation.create({
                        data: { paymentId: p.id, interestPeriodId: alloc.interestPeriodId, amount: alloc.amount },
                      });
                      const target = trackPeriods.find((t) => t.id === alloc.interestPeriodId);
                      if (target) {
                        target.paidAmount = money(D(target.paidAmount).plus(D(alloc.amount)));
                        target.touched = true;
                      }
                    }
                  }
                }

                for (const tp of trackPeriods) {
                  if (!tp.touched) continue;
                  await tx.interestPeriod.update({
                    where: { id: tp.id },
                    data: {
                      paidAmount: tp.paidAmount,
                      status: computeInterestPeriodStatus({
                        dueDate: tp.dueDate,
                        scheduledAmount: tp.scheduledAmount,
                        paidAmount: tp.paidAmount,
                        today,
                      }),
                    },
                  });
                }

                if (nextInterestType === "REDUCING_BALANCE" && runningPrincipal.lt(nextNominal)) {
                  const rateStr = nextInterestRate || "0";
                  for (const tp of trackPeriods) {
                    if (tp.dueDate > today && D(tp.paidAmount).eq(0)) {
                      const newSched =
                        loan.category === "MONTHLY_VATTI"
                          ? calculateMonthlyInterest({ principal: runningPrincipal, rate: rateStr, method: "REDUCING_BALANCE" })
                          : calculateWeeklyInterest({ principal: runningPrincipal, rate: rateStr, method: "REDUCING_BALANCE" });
                      await tx.interestPeriod.update({
                        where: { id: tp.id },
                        data: { principalBase: money(runningPrincipal), scheduledAmount: newSched },
                      });
                    }
                  }
                }

                const pendingInterest = sumMoney(
                  trackPeriods.map((tp) => D(tp.scheduledAmount).minus(D(tp.paidAmount)).clamp(0, Infinity)),
                );
                const completedNow = runningPrincipal.lte(0) && pendingInterest.lte(0);
                nextStatus = completedNow ? "COMPLETED" : "ACTIVE";
                nextClosedAt = completedNow ? (loan.closedAt ?? new Date()) : null;
              }
            }

            let finalLoan = updated;
            if (nextStatus !== updated.status || nextClosedAt !== updated.closedAt) {
              finalLoan = await tx.loan.update({
                where: { id: loan.id },
                data: { status: nextStatus, closedAt: nextClosedAt },
              });
            }

            await writeAudit(tx, {
              actorId: adminId,
              action: "LOAN_UPDATED",
              entityType: "Loan",
              entityId: loan.id,
              summary: `Loan ${loan.reference} corrected: ${reason}`,
              metadata: {
                reason,
                reappliedPaymentsCount: postedPayments.length,
                before: {
                  nominalAmount: money(loan.nominalAmount),
                  deductionAmount: money(loan.deductionAmount),
                  installmentAmount: money(loan.installmentAmount),
                  installmentCount: loan.installmentCount,
                  frequency: loan.frequency,
                  startDate: existingStartDate,
                  firstDueDate: existingFirstDue || null,
                  disbursementDate: loan.disbursementDate ? loan.disbursementDate.toISOString().slice(0, 10) : null,
                  interestRate: loan.interestRate?.toString() ?? null,
                  interestType: loan.interestType ?? "FLAT_SIMPLE",
                  collectionDay: loan.collectionDay,
                  maturityDate: existingMaturity || null,
                  notes: loan.notes,
                  terms: loan.terms,
                },
                after: {
                  nominalAmount: money(finalLoan.nominalAmount),
                  deductionAmount: money(finalLoan.deductionAmount),
                  installmentAmount: money(finalLoan.installmentAmount),
                  installmentCount: finalLoan.installmentCount,
                  frequency: finalLoan.frequency,
                  startDate: finalLoan.startDate.toISOString().slice(0, 10),
                  firstDueDate: finalLoan.firstDueDate ? finalLoan.firstDueDate.toISOString().slice(0, 10) : null,
                  disbursementDate: finalLoan.disbursementDate ? finalLoan.disbursementDate.toISOString().slice(0, 10) : null,
                  interestRate: finalLoan.interestRate?.toString() ?? null,
                  interestType: finalLoan.interestType ?? "FLAT_SIMPLE",
                  collectionDay: finalLoan.collectionDay,
                  maturityDate: finalLoan.maturityDate ? finalLoan.maturityDate.toISOString().slice(0, 10) : null,
                  notes: finalLoan.notes,
                  terms: finalLoan.terms,
                },
              },
              ipAddress,
            });

            return finalLoan;
          }

          await writeAudit(tx, {
            actorId: adminId,
            action: "LOAN_UPDATED",
            entityType: "Loan",
            entityId: loan.id,
            summary: `Loan ${loan.reference} corrected: ${reason}`,
            metadata: {
              reason,
              reappliedPaymentsCount: 0,
              before: {
                nominalAmount: money(loan.nominalAmount),
                deductionAmount: money(loan.deductionAmount),
                installmentAmount: money(loan.installmentAmount),
                installmentCount: loan.installmentCount,
                frequency: loan.frequency,
                startDate: existingStartDate,
                firstDueDate: existingFirstDue || null,
                disbursementDate: loan.disbursementDate ? loan.disbursementDate.toISOString().slice(0, 10) : null,
                interestRate: loan.interestRate?.toString() ?? null,
                interestType: loan.interestType ?? "FLAT_SIMPLE",
                collectionDay: loan.collectionDay,
                maturityDate: existingMaturity || null,
                notes: loan.notes,
                terms: loan.terms,
              },
              after: {
                nominalAmount: money(updated.nominalAmount),
                deductionAmount: money(updated.deductionAmount),
                installmentAmount: money(updated.installmentAmount),
                installmentCount: updated.installmentCount,
                frequency: updated.frequency,
                startDate: updated.startDate.toISOString().slice(0, 10),
                firstDueDate: updated.firstDueDate ? updated.firstDueDate.toISOString().slice(0, 10) : null,
                disbursementDate: updated.disbursementDate ? updated.disbursementDate.toISOString().slice(0, 10) : null,
                interestRate: updated.interestRate?.toString() ?? null,
                interestType: updated.interestType ?? "FLAT_SIMPLE",
                collectionDay: updated.collectionDay,
                maturityDate: updated.maturityDate ? updated.maturityDate.toISOString().slice(0, 10) : null,
                notes: updated.notes,
                terms: updated.terms,
              },
            },
            ipAddress,
          });

          return updated;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 45_000 },
      ),
    { context: "updateLoan" },
  );
}

export interface LoanListParams {
  q?: string;
  category?: string;
  status?: string;
  frequency?: string;
  page?: number;
  pageSize?: number;
}

export async function listLoans(params: LoanListParams) {
  const today = getIndiaTodayISO();
  await syncInstallmentStatuses(today);
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, params.pageSize ?? 20));
  const where: Prisma.LoanWhereInput = {};
  if (params.category && params.category !== "ALL") where.category = params.category as LoanCategory;
  if (params.status && params.status !== "ALL") where.status = params.status as LoanStatus;
  if (params.frequency && params.frequency !== "ALL") where.frequency = params.frequency as LoanFrequency;
  if (params.q?.trim()) {
    const q = params.q.trim();
    where.OR = [
      { reference: { contains: q, mode: "insensitive" } },
      { customer: { fullName: { contains: q, mode: "insensitive" } } },
      { customer: { mobile: { contains: q } } },
      { customer: { code: { contains: q, mode: "insensitive" } } },
    ];
  }

  const [total, loans, sums, paymentsSum, statusGroups, allMatchingLoans] = await Promise.all([
    prisma.loan.count({ where }),
    prisma.loan.findMany({
      where,
      include: {
        customer: { select: { id: true, fullName: true, mobile: true, code: true } },
        installments: {
          orderBy: { dueDate: "asc" },
          select: { dueDate: true, scheduledAmount: true, paidAmount: true },
        },
        interestPeriods: {
          orderBy: { dueDate: "asc" },
          select: { dueDate: true, scheduledAmount: true, paidAmount: true },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.loan.aggregate({ where, _sum: { totalRepayment: true, netDisbursed: true, nominalAmount: true } }),
    prisma.payment.aggregate({ where: { status: "POSTED", loan: where }, _sum: { amount: true } }),
    prisma.loan.groupBy({ by: ["status"], where, _count: { _all: true } }),
    prisma.loan.findMany({
      where,
      select: {
        id: true,
        category: true,
        status: true,
        nominalAmount: true,
        totalRepayment: true,
        interestPeriods: {
          where: { dueDate: { lte: isoToUtcMidnight(today) } },
          select: { scheduledAmount: true },
        },
      },
    }),
  ]);

  const breakdowns = await paymentBreakdownByLoan(allMatchingLoans.map((l) => l.id));

  const items = loans.map((loan) => {
    const b = breakdowns.get(loan.id) ?? { totalAmount: "0.00", principalAmount: "0.00", interestAmount: "0.00" };
    const paid = b.totalAmount;
    let outstanding = "0.00";
    let nextDueDate: string | null = null;
    let nextDueAmount: string | null = null;

    if (loan.category === "THAVANAI") {
      outstanding = outstandingFrom(loan.totalRepayment, paid);
      const next = loan.installments.find((i) => D(i.paidAmount).lt(D(i.scheduledAmount)));
      nextDueDate = next ? next.dueDate.toISOString().slice(0, 10) : null;
      nextDueAmount = next ? installmentOutstanding(next.scheduledAmount, next.paidAmount) : null;
    } else {
      // Vatti or Run Vati: remaining principal + accrued pending interest (dueDate <= today)
      const principalRemaining = D(loan.nominalAmount).minus(D(b.principalAmount)).clamp(0, Infinity);
      const accrued = sumMoney(
        loan.interestPeriods
          .filter((p) => p.dueDate.toISOString().slice(0, 10) <= today)
          .map((p) => p.scheduledAmount),
      );
      const safePendingInterest = accrued.minus(D(b.interestAmount)).clamp(0, Infinity);
      outstanding = money(principalRemaining.plus(safePendingInterest));

      const nextPeriod = loan.interestPeriods.find((p) => D(p.paidAmount).lt(D(p.scheduledAmount)));
      nextDueDate = nextPeriod ? nextPeriod.dueDate.toISOString().slice(0, 10) : null;
      nextDueAmount = nextPeriod ? money(D(nextPeriod.scheduledAmount).minus(D(nextPeriod.paidAmount))) : null;
    }

    return {
      id: loan.id,
      reference: loan.reference,
      category: loan.category,
      customer: loan.customer,
      status: loan.status,
      frequency: loan.frequency,
      nominalAmount: money(loan.nominalAmount),
      deductionAmount: money(loan.deductionAmount),
      netDisbursed: money(loan.netDisbursed),
      totalRepayment: money(loan.totalRepayment),
      installmentAmount: money(loan.installmentAmount),
      installmentCount: loan.installmentCount,
      interestRate: loan.interestRate ? loan.interestRate.toString() : null,
      interestType: loan.interestType,
      collectionDay: loan.collectionDay,
      startDate: loan.startDate.toISOString().slice(0, 10),
      firstDueDate: loan.firstDueDate ? loan.firstDueDate.toISOString().slice(0, 10) : null,
      createdAt: loan.createdAt,
      collected: paid,
      outstanding,
      nextDueDate,
      nextDueAmount,
    };
  });

  const totalRepayment = money(sums._sum.totalRepayment ?? 0);
  const totalDisbursed = money(sums._sum.netDisbursed ?? 0);
  const totalNominal = money(sums._sum.nominalAmount ?? 0);
  const totalCollected = money(paymentsSum._sum.amount ?? 0);
  const statusCounts: Record<string, number> = {};
  for (const group of statusGroups) statusCounts[group.status] = group._count._all;

  const totalOutstanding = money(
    sumMoney(
      allMatchingLoans.map((loan) => {
        if (loan.status === "COMPLETED" || loan.status === "CANCELLED" || loan.status === "WRITTEN_OFF") {
          return D(0);
        }
        const b = breakdowns.get(loan.id) ?? { totalAmount: "0.00", principalAmount: "0.00", interestAmount: "0.00" };
        if (loan.category === "THAVANAI") {
          return D(outstandingFrom(loan.totalRepayment, b.totalAmount));
        }
        const principalRemaining = D(loan.nominalAmount).minus(D(b.principalAmount)).clamp(0, Infinity);
        const accrued = sumMoney(loan.interestPeriods.map((p) => p.scheduledAmount));
        const pendingInterest = accrued.minus(D(b.interestAmount)).clamp(0, Infinity);
        return principalRemaining.plus(pendingInterest);
      }),
    ),
  );

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    summary: {
      totalRepayment,
      totalDisbursed,
      totalNominal,
      totalCollected,
      totalOutstanding,
      statusCounts,
    },
  };
}

export async function getLoanDetail(id: string) {
  await syncInstallmentStatuses();
  const loan = await prisma.loan.findUnique({
    where: { id },
    include: {
      customer: true,
      createdBy: { select: { name: true } },
      installments: { orderBy: { sequence: "asc" } },
      interestPeriods: { orderBy: { sequence: "asc" } },
      payments: {
        orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
        include: {
          createdBy: { select: { name: true } },
          reversal: true,
          allocations: { select: { amount: true, installment: { select: { sequence: true } } } },
          interestAllocations: { select: { amount: true, interestPeriod: { select: { sequence: true } } } },
        },
      },
    },
  });
  if (!loan) return null;

  const today = getIndiaTodayISO();
  const posted = loan.payments.filter((p) => p.status === "POSTED");
  const collected = money(sumMoney(posted.map((p) => p.amount)));
  const principalPaid = money(sumMoney(posted.map((p) => p.principalAmount)));
  const interestPaid = money(sumMoney(posted.map((p) => p.interestAmount)));

  if (loan.category === "THAVANAI") {
    const outstanding = outstandingFrom(loan.totalRepayment, collected);
    const nextInstallment = loan.installments.find((i) => D(i.paidAmount).lt(D(i.scheduledAmount)));
    const groMargin = D(loan.totalRepayment).minus(D(loan.netDisbursed));
    const overdueInstallments = loan.installments.filter((i) => i.status === "OVERDUE");
    const overdueAmount = money(
      sumMoney(overdueInstallments.map((i) => D(i.scheduledAmount).minus(D(i.paidAmount)))),
    );

    return {
      loan,
      customer: loan.customer,
      payments: loan.payments,
      installments: loan.installments,
      interestPeriods: [],
      stats: {
        originalPrincipal: money(loan.nominalAmount),
        deductionAmount: money(loan.deductionAmount),
        netDisbursed: money(loan.netDisbursed),
        collected,
        outstanding,
        principalPaid: collected,
        interestPaid: "0.00",
        outstandingPrincipal: outstanding,
        interestAccrued: "0.00",
        interestPending: "0.00",
        expectedGrossMargin: money(groMargin),
        overdueAmount,
        overdueCount: overdueInstallments.length,
        paidInstallments: loan.installments.filter((i) => i.status === "PAID").length,
        nextDueDate: nextInstallment ? nextInstallment.dueDate.toISOString().slice(0, 10) : null,
        nextDueAmount: nextInstallment ? installmentOutstanding(nextInstallment.scheduledAmount, nextInstallment.paidAmount) : null,
        nextDueSequence: nextInstallment?.sequence ?? null,
      },
    };
  }

  // MONTHLY_VATTI or WEEKLY_RUN_VATI
  // 0. Keep the rolling buffer of unpaid future periods current on view so the
  // schedule table, next due and payment form always have open periods ahead.
  if (loan.status === "ACTIVE" && loan.interestRate) {
    try {
      if (loan.interestPeriods.length === 0) {
        // Bootstrap the initial schedule for an active loan that has none.
        const perDayRate = loan.category === "WEEKLY_RUN_VATI" ? await isRunVatiFlexibleDaysEnabled() : false;
        const bootstrap =
          loan.category === "MONTHLY_VATTI"
            ? buildMonthlyInterestSchedule({
                startDate: loan.startDate.toISOString().slice(0, 10),
                principal: loan.nominalAmount.toString(),
                rate: loan.interestRate.toString(),
                method: loan.interestType ?? "FLAT_SIMPLE",
                collectionDay: loan.collectionDay,
                maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
              })
            : buildWeeklyInterestSchedule({
                startDate: loan.startDate.toISOString().slice(0, 10),
                principal: loan.nominalAmount.toString(),
                rate: loan.interestRate.toString(),
                method: loan.interestType ?? "FLAT_SIMPLE",
                frequency: loan.frequency ?? "WEEKLY",
                collectionDay: (loan.frequency ?? "WEEKLY") === "DAILY" ? null : loan.collectionDay,
                maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
                perDayRate,
              });
        if (bootstrap.ok && bootstrap.rows.length > 0) {
          await prisma.interestPeriod.createMany({
            skipDuplicates: true,
            data: bootstrap.rows.map((row) => ({
              loanId: loan.id,
              sequence: row.sequence,
              fromDate: isoToUtcMidnight(row.fromDate),
              dueDate: isoToUtcMidnight(row.dueDate),
              principalBase: row.principalBase,
              interestRate: row.interestRate,
              scheduledAmount: row.scheduledAmount,
              paidAmount: "0.00",
              status: computeInterestPeriodStatus({
                dueDate: row.dueDate,
                scheduledAmount: row.scheduledAmount,
                paidAmount: "0",
                today,
              }),
            })),
          });
          if (bootstrap.rows.length > loan.installmentCount) {
            await prisma.loan.update({ where: { id: loan.id }, data: { installmentCount: bootstrap.rows.length } });
            loan.installmentCount = bootstrap.rows.length;
          }
          loan.interestPeriods = await prisma.interestPeriod.findMany({
            where: { loanId: loan.id },
            orderBy: { sequence: "asc" },
          });
        }
      }
      const remainingPrincipal = D(loan.nominalAmount).minus(D(principalPaid)).clamp(0, Infinity);
      const extendedRows = buildExtendedInterestPeriods({
        category: loan.category,
        frequency: loan.frequency,
        startDate: loan.startDate.toISOString().slice(0, 10),
        collectionDay: loan.collectionDay,
        maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
        interestRate: loan.interestRate.toString(),
        remainingPrincipal,
        interestType: loan.interestType,
        originalPrincipal: loan.nominalAmount,
        minUnpaidPeriodsAhead: 6,
        existingPeriods: loan.interestPeriods.map((p) => ({
          sequence: p.sequence,
          fromDate: p.fromDate.toISOString().slice(0, 10),
          dueDate: p.dueDate.toISOString().slice(0, 10),
          principalBase: p.principalBase,
          interestRate: p.interestRate,
          scheduledAmount: p.scheduledAmount,
          paidAmount: p.paidAmount,
        })),
        today,
      });
      if (extendedRows.length > 0) {
        await prisma.interestPeriod.createMany({
          skipDuplicates: true,
          data: extendedRows.map((row) => ({
            loanId: loan.id,
            sequence: row.sequence,
            fromDate: isoToUtcMidnight(row.fromDate),
            dueDate: isoToUtcMidnight(row.dueDate),
            principalBase: row.principalBase,
            interestRate: row.interestRate,
            scheduledAmount: row.scheduledAmount,
            paidAmount: row.paidAmount,
            status: row.status,
          })),
        });
        const maxSeq = extendedRows[extendedRows.length - 1]!.sequence;
        if (maxSeq > loan.installmentCount) {
          await prisma.loan.update({ where: { id: loan.id }, data: { installmentCount: maxSeq } });
          loan.installmentCount = maxSeq;
        }
        loan.interestPeriods = await prisma.interestPeriod.findMany({
          where: { loanId: loan.id },
          orderBy: { sequence: "asc" },
        });
      }
    } catch (error) {
      logServerError("getLoanDetail.ensureInterestHorizon", error);
    }
  }

  // 1. Original Principal: loan.nominalAmount
  const originalPrincipal = money(loan.nominalAmount);
  // 2. Upfront Deduction: loan.deductionAmount
  const deductionAmount = money(loan.deductionAmount);
  // 3. Actual Cash Disbursed: loan.netDisbursed = nominal - deduction
  const netDisbursed = money(loan.netDisbursed);
  // 4. Monthly / Weekly Interest Rate:
  const interestRate = loan.interestRate ? loan.interestRate.toString() : "0";
  // 7. Total Principal Repaid: principalPaid
  // 8. Remaining Principal = Original Principal - Total Principal Repaid
  const outstandingPrincipal = money(D(loan.nominalAmount).minus(D(principalPaid)).clamp(0, Infinity));
  
  // Accrued interest up to today
  const accruedPeriods = loan.interestPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) <= today);
  const interestAccrued = money(sumMoney(accruedPeriods.map((p) => p.scheduledAmount)));
  // 6. Pending Interest: Accrued interest minus interest collected
  const interestPending = money(D(interestAccrued).minus(D(interestPaid)).clamp(0, Infinity));
  // Interest still open across ALL generated periods (due or not): the maximum a
  // regular interest payment can allocate right now.
  const openInterest = money(
    sumMoney(
      loan.interestPeriods
        .filter((p) => D(p.paidAmount).lt(D(p.scheduledAmount)))
        .map((p) => D(p.scheduledAmount).minus(D(p.paidAmount))),
    ),
  );
  // Total Outstanding exposure = remaining principal + pending interest
  const totalOutstanding = money(D(outstandingPrincipal).plus(D(interestPending)));

  const overduePeriods = loan.interestPeriods.filter((p) => p.status === "OVERDUE");
  const overdueAmount = money(sumMoney(overduePeriods.map((p) => D(p.scheduledAmount).minus(D(p.paidAmount)))));

  const nextPeriod = loan.interestPeriods.find((p) => D(p.paidAmount).lt(D(p.scheduledAmount)));

  return {
    loan,
    customer: loan.customer,
    payments: loan.payments,
    installments: [],
    interestPeriods: loan.interestPeriods,
    stats: {
      originalPrincipal,
      deductionAmount,
      netDisbursed,
      interestRate,
      collected,
      outstanding: totalOutstanding,
      principalPaid,
      interestPaid,
      outstandingPrincipal,
      interestAccrued,
      interestPending,
      openInterest,
      expectedGrossMargin: interestAccrued,
      overdueAmount,
      overdueCount: overduePeriods.length,
      paidInstallments: loan.interestPeriods.filter((p) => p.status === "PAID").length,
      nextDueDate: nextPeriod ? nextPeriod.dueDate.toISOString().slice(0, 10) : null,
      nextDueAmount: nextPeriod ? money(D(nextPeriod.scheduledAmount).minus(D(nextPeriod.paidAmount))) : null,
      nextDueSequence: nextPeriod?.sequence ?? null,
    },
  };
}

export function isoDateOf(value: Date): ISODate {
  return value.toISOString().slice(0, 10);
}
