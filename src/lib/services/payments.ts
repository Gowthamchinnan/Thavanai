import { randomUUID } from "node:crypto";
import { prisma, withDbRetry } from "@/lib/db";
import { Prisma } from "@prisma/client";
import type { LoanCategory, PaymentMode, PaymentStatus } from "@prisma/client";
import { D, money, safeD, sumMoney } from "@/lib/money";
import { allocateToInstallments } from "@/lib/allocation";
import { computeInstallmentStatus } from "@/lib/installments";
import {
  allocateInterestToPeriods,
  buildMonthlyInterestSchedule,
  computeInterestPeriodStatus,
  recalculateMonthlyPeriodForPrincipal,
} from "@/lib/vatti-engine";
import {
  buildWeeklyInterestSchedule,
  isRunVatiPerDayPeriod,
  recalculateRunVatiPeriodForPrincipal,
  runVatiPeriodDays,
} from "@/lib/run-vati-engine";
import { buildExtendedInterestPeriods } from "@/lib/vatti-horizon";
import { formatReceiptNumber, temporaryReference } from "@/lib/references";
import {
  getIndiaTodayISO,
  indiaDayRangeUTC,
  indiaLocalInputToDate,
  isoToUtcMidnight,
  isValidISODate,
} from "@/lib/dates";
import { writeAudit } from "@/lib/audit";
import type { CorrectPaymentInput, PaymentInput } from "@/lib/validation";
import { ServiceError } from "@/lib/services/loans";
import { outstandingFrom } from "@/lib/services/balances";
import {
  isOfflineQueueAllowedPaymentType,
  OFFLINE_PAYMENT_TYPE_NOT_ALLOWED_MESSAGE,
} from "@/lib/offline/payment-rules";
import type { PaymentErrorCode } from "@/lib/offline/types";

/**
 * Infers whether a Run Vati loan was built with a per-day rate and how many
 * days each collection period covers. This is derived from the persisted
 * principal base, rate, and scheduled amount, so no schema flag is required.
 */
function resolveRunVatiRateContext(loan: {
  frequency: string | null;
  interestPeriods: Array<{
    principalBase: { toString(): string };
    interestRate: { toString(): string } | null;
    scheduledAmount: { toString(): string };
  }>;
}): { perDayRate: boolean; periodDays: number } {
  const periodDays = runVatiPeriodDays(loan.frequency);
  const perDayRate = loan.interestPeriods.some((period) =>
    isRunVatiPerDayPeriod(
      {
        principalBase: period.principalBase,
        interestRate: period.interestRate ?? "0",
        scheduledAmount: period.scheduledAmount,
      },
      periodDays,
    ),
  );
  return { perDayRate, periodDays };
}

export type RecordPaymentResult =
  | {
      ok: true;
      paymentId: string;
      receiptNumber: string;
      duplicate: boolean;
      alreadyProcessed?: boolean;
      completed: boolean;
      outstandingAfter: string;
    }
  | { ok: false; code?: PaymentErrorCode; message: string };

const FUTURE_TOLERANCE_MS = 5 * 60_000;

function resolveIdempotencyKey(input: Pick<PaymentInput, "idempotencyKey" | "clientMutationId">): string {
  return input.clientMutationId?.trim() || input.idempotencyKey?.trim() || "";
}

function assertIdempotentPayloadMatch(
  existing: { loanId: string; amount?: Prisma.Decimal | string | number },
  input: Pick<PaymentInput, "loanId">,
  amount: ReturnType<typeof D>,
): boolean {
  if (existing.loanId !== input.loanId) return false;
  if (existing.amount !== undefined && !D(existing.amount).eq(amount)) return false;
  return true;
}

export type CorrectPaymentResult =
  | {
      ok: true;
      originalPaymentId: string;
      newPaymentId: string;
      newReceiptNumber: string;
      outstandingAfter: string;
    }
  | { ok: false; message: string };

export async function postPaymentInTx(
  tx: Prisma.TransactionClient,
  input: PaymentInput,
  paidAt: Date,
  amount: ReturnType<typeof D>,
  idempotencyKey: string,
  adminId: string,
  options: { skipAudit?: boolean; ipAddress?: string | null; validateStartDate?: boolean } = {},
) {
  const today = getIndiaTodayISO();
  const receiptYear = Number(getIndiaTodayISO(paidAt).slice(0, 4));

  const locked = await tx.$queryRaw<{ id: string; status: string; category: string }[]>`
    SELECT "id", "status"::text AS "status", "category"::text AS "category" FROM "Loan" WHERE "id" = ${input.loanId} FOR UPDATE
  `;
  if (!locked[0]) {
    const archiveModel = (
      tx as unknown as {
        writtenOffLoanArchive?: {
          findFirst?: (args: unknown) => Promise<{ writtenOffAt: Date } | null>;
        };
      }
    ).writtenOffLoanArchive;
    const archived = archiveModel?.findFirst
      ? await archiveModel.findFirst({ where: { originalLoanId: input.loanId }, select: { writtenOffAt: true } })
      : null;
    if (archived) {
      throw new ServiceError(
        `This loan was written off on ${archived.writtenOffAt.toISOString().slice(0, 10)} and can no longer receive payments.`,
        "LOAN_WRITTEN_OFF",
      );
    }
    throw new ServiceError("Loan not found.", "LOAN_NOT_FOUND");
  }

  // Check idempotency inside the locked transaction so retries after serialization
  // conflicts or concurrent duplicate submissions return the committed receipt cleanly.
  const existingInTx = await tx.payment.findUnique({
    where: { idempotencyKey },
    select: { id: true, receiptNumber: true, loanId: true, amount: true, status: true },
  });
  if (existingInTx) {
    if (!assertIdempotentPayloadMatch(existingInTx, input, amount)) {
      throw new ServiceError(
        "This submission key was already used for a different loan or payment amount.",
        "IDEMPOTENCY_KEY_REUSED",
      );
    }
    const existingLoan = await tx.loan.findUnique({
      where: { id: existingInTx.loanId },
      include: {
        installments: { orderBy: { sequence: "asc" } },
        interestPeriods: { orderBy: { sequence: "asc" } },
      },
    });
    let outstandingAfter = "0.00";
    if (existingLoan) {
      const posted = await tx.payment.findMany({
        where: { loanId: existingLoan.id, status: "POSTED" },
        select: { amount: true, principalAmount: true, interestAmount: true },
      });
      if (existingLoan.category === "THAVANAI") {
        outstandingAfter = outstandingFrom(existingLoan.totalRepayment, sumMoney(posted.map((p) => p.amount)));
      } else {
        const remPrin = D(existingLoan.nominalAmount)
          .minus(sumMoney(posted.map((p) => p.principalAmount)))
          .clamp(0, Infinity);
        const accrued = sumMoney(
          existingLoan.interestPeriods
            .filter((p) => p.dueDate.toISOString().slice(0, 10) <= today)
            .map((p) => p.scheduledAmount),
        );
        const pendInt = accrued.minus(sumMoney(posted.map((p) => p.interestAmount))).clamp(0, Infinity);
        outstandingAfter = money(remPrin.plus(pendInt));
      }
    }
    return {
      ok: true as const,
      paymentId: existingInTx.id,
      receiptNumber: existingInTx.receiptNumber,
      duplicate: true,
      alreadyProcessed: true,
      completed: (existingLoan?.status ?? locked[0].status) === "COMPLETED",
      outstandingAfter,
      loanReference: existingLoan?.reference ?? "",
    };
  }

  if (locked[0].status !== "ACTIVE") {
    throw new ServiceError("Payments can only be recorded against an active loan.", "LOAN_NOT_ACTIVE");
  }

  if (
    input.source === "offline_sync" &&
    (!isOfflineQueueAllowedPaymentType(input.paymentType, input.principalAmount) ||
      (locked[0].category !== "THAVANAI" && !input.paymentType && safeD(input.principalAmount).gt(0)))
  ) {
    throw new ServiceError(OFFLINE_PAYMENT_TYPE_NOT_ALLOWED_MESSAGE, "OFFLINE_PAYMENT_TYPE_NOT_ALLOWED");
  }

  const loan = await tx.loan.findUnique({
    where: { id: input.loanId },
    include: {
      installments: { orderBy: { sequence: "asc" } },
      interestPeriods: { orderBy: { sequence: "asc" } },
      customer: true,
    },
  });
  if (!loan) throw new ServiceError("Loan not found.", "LOAN_NOT_FOUND");

  if (options.validateStartDate !== false && loan.startDate) {
    const paymentDateISO = getIndiaTodayISO(paidAt);
    const loanStartISO = loan.startDate.toISOString().slice(0, 10);
    if (paymentDateISO < loanStartISO) {
      throw new ServiceError(
        `Payment date (${paymentDateISO}) cannot be before the loan start date (${loanStartISO}).`,
        "PAYMENT_BEFORE_LOAN_START",
      );
    }
  }

  if (loan.category === "THAVANAI") {
    const outstanding = sumMoney(
      loan.installments.map((i) => D(i.scheduledAmount).minus(D(i.paidAmount))),
    );
    if (amount.gt(outstanding)) {
      throw new ServiceError(
        `Payment of ₹${money(amount)} exceeds the outstanding balance of ₹${money(outstanding)}. Overpayments are not accepted.`,
        "OVERPAYMENT",
      );
    }

    const allocation = allocateToInstallments(
      money(amount),
      loan.installments.map((i) => ({
        id: i.id,
        sequence: i.sequence,
        dueDate: i.dueDate.toISOString().slice(0, 10),
        scheduledAmount: money(i.scheduledAmount),
        paidAmount: money(i.paidAmount),
      })),
    );
    if (D(allocation.unallocated).gt(0)) {
      throw new ServiceError("The payment could not be fully allocated to outstanding installments.", "OVERPAYMENT");
    }

    const payment = await tx.payment.create({
      data: {
        receiptNumber: temporaryReference("RCPT"),
        loanId: loan.id,
        customerId: loan.customerId,
        amount: money(amount),
        principalAmount: money(amount),
        interestAmount: "0.00",
        previousPrincipal: money(outstanding),
        newPrincipal: money(outstanding.minus(amount)),
        previousInterest: "0.00",
        newInterest: "0.00",
        paidAt,
        mode: input.mode,
        notes: input.notes?.trim() || null,
        idempotencyKey,
        createdById: adminId,
      },
    });

    const receiptNumber = formatReceiptNumber(payment.seq, receiptYear);
    await tx.payment.update({ where: { id: payment.id }, data: { receiptNumber } });

    const allocRows: { paymentId: string; installmentId: string; amount: string }[] = [];
    const instUpdates: Promise<unknown>[] = [];
    for (const alloc of allocation.allocations) {
      const installment = loan.installments.find((i) => i.id === alloc.installmentId);
      if (!installment) continue;
      const newPaid = D(installment.paidAmount).plus(D(alloc.amount));
      allocRows.push({
        paymentId: payment.id,
        installmentId: installment.id,
        amount: alloc.amount,
      });
      instUpdates.push(
        tx.installment.update({
          where: { id: installment.id },
          data: {
            paidAmount: money(newPaid),
            status: computeInstallmentStatus({
              dueDate: installment.dueDate.toISOString().slice(0, 10),
              scheduledAmount: installment.scheduledAmount,
              paidAmount: newPaid,
              today,
            }),
          },
        }),
      );
    }
    if (allocRows.length > 0) {
      await tx.paymentAllocation.createMany({ data: allocRows });
    }
    if (instUpdates.length > 0) {
      await Promise.all(instUpdates);
    }

    const newCollected = sumMoney(loan.installments.map((i) => i.paidAmount)).plus(amount);
    const completed = newCollected.gte(D(loan.totalRepayment));
    if (completed) {
      await tx.loan.update({ where: { id: loan.id }, data: { status: "COMPLETED", closedAt: new Date() } });
    }

    if (!options.skipAudit) {
      await writeAudit(tx, {
        actorId: adminId,
        action: "PAYMENT_RECORDED",
        entityType: "Payment",
        entityId: payment.id,
        summary: `Payment ${receiptNumber} of ₹${money(amount)} recorded for loan ${loan.reference}`,
        metadata: {
          loanId: loan.id,
          receiptNumber,
          amount: money(amount),
          mode: input.mode,
          paidAt: paidAt.toISOString(),
          allocations: allocation.allocations.map((a) => ({ sequence: a.sequence, amount: a.amount })),
          completed,
          source: input.source ?? "manual",
        },
        ipAddress: options.ipAddress,
      });
    }

    return {
      ok: true as const,
      paymentId: payment.id,
      receiptNumber,
      duplicate: false,
      completed,
      outstandingAfter: outstandingFrom(loan.totalRepayment, newCollected),
      loanReference: loan.reference,
    };
  }

  // MONTHLY_VATTI or WEEKLY_RUN_VATI
  const postedPayments = await tx.payment.findMany({
    where: { loanId: loan.id, status: "POSTED" },
    select: { principalAmount: true, interestAmount: true },
  });
  const currentPrincipalPaid = sumMoney(postedPayments.map((p) => p.principalAmount));
  const currentRemainingPrincipal = D(loan.nominalAmount).minus(currentPrincipalPaid).clamp(0, Infinity);

  if (loan.interestRate && loan.interestPeriods.length === 0) {
    // Bootstrap the initial interest schedule for an active loan that has none
    // (legacy rows, or a schedule cleaned up after completion/void).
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
            perDayRate: false,
          });
    if (bootstrap.ok && bootstrap.rows.length > 0) {
      await tx.interestPeriod.createMany({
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
        await tx.loan.update({ where: { id: loan.id }, data: { installmentCount: bootstrap.rows.length } });
        loan.installmentCount = bootstrap.rows.length;
      }
      loan.interestPeriods = await tx.interestPeriod.findMany({
        where: { loanId: loan.id },
        orderBy: { sequence: "asc" },
      });
    }
  }

  if (loan.interestRate && loan.interestPeriods.length > 0) {
    const extendedRows = buildExtendedInterestPeriods({
      category: loan.category,
      frequency: loan.frequency,
      startDate: loan.startDate.toISOString().slice(0, 10),
      collectionDay: loan.collectionDay,
      maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
      interestRate: loan.interestRate.toString(),
      remainingPrincipal: currentRemainingPrincipal,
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
      await tx.interestPeriod.createMany({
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
        await tx.loan.update({ where: { id: loan.id }, data: { installmentCount: maxSeq } });
        loan.installmentCount = maxSeq;
      }
      loan.interestPeriods = await tx.interestPeriod.findMany({
        where: { loanId: loan.id },
        orderBy: { sequence: "asc" },
      });
    }
  }

  const openPeriods = loan.interestPeriods
    .filter((p) => D(p.paidAmount).lt(D(p.scheduledAmount)))
    .map((p) => ({
      id: p.id,
      sequence: p.sequence,
      dueDate: p.dueDate.toISOString().slice(0, 10),
      scheduledAmount: money(p.scheduledAmount),
      paidAmount: money(p.paidAmount),
    }));

  const accruedOpenPeriods = openPeriods.filter((p) => p.dueDate <= today);
  const accruedPendingInterest = sumMoney(
    accruedOpenPeriods.map((p) => D(p.scheduledAmount).minus(D(p.paidAmount))),
  );

  let principalPortion = D(0);
  let interestPortion = D(0);

  const explicitInterest = safeD(input.interestAmount);
  const explicitPrincipal = safeD(input.principalAmount);
  const hasExplicitBreakdown = explicitInterest.gt(0) || explicitPrincipal.gt(0);

  if (input.paymentType === "FULL_SETTLEMENT") {
    interestPortion = accruedPendingInterest;
    principalPortion = currentRemainingPrincipal;
  } else if (input.paymentType === "PRINCIPAL_ONLY") {
    principalPortion = amount;
  } else if (input.paymentType === "INTEREST_ONLY") {
    // Explicit interest-only: principal must never move.
    interestPortion = amount;
  } else if (hasExplicitBreakdown) {
    // COMBINED / legacy split form — honour the explicit breakdown.
    interestPortion = explicitInterest;
    principalPortion = explicitPrincipal;
  } else {
    // Default for MONTHLY_VATTI / WEEKLY_RUN_VATI: regular collections are
    // INTEREST_ONLY. The full amount goes to InterestPeriod rows and NEVER to principal.
    interestPortion = amount;
  }

  if (principalPortion.gt(currentRemainingPrincipal)) {
    throw new ServiceError(
      `Principal payment of ₹${money(principalPortion)} exceeds remaining principal of ₹${money(currentRemainingPrincipal)}.`,
      "OVERPAYMENT",
    );
  }

  const newRemainingPrincipal = currentRemainingPrincipal.minus(principalPortion);

  let interestAllocationResults: { interestPeriodId: string; sequence: number; amount: string }[] = [];
  let unallocatedInterest = D(0);
  if (interestPortion.gt(0)) {
    const allocation = allocateInterestToPeriods(interestPortion, openPeriods);
    interestAllocationResults = allocation.allocations;
    unallocatedInterest = D(allocation.unallocated);
  }
  if (unallocatedInterest.gt(0)) {
    throw new ServiceError(
      `Interest payment of ₹${money(interestPortion)} exceeds the total unpaid interest of ₹${money(
        interestPortion.minus(unallocatedInterest),
      )}. Choose Principal Reduction or Full Settlement to repay principal.`,
      "OVERPAYMENT",
    );
  }

  const previousInterest = money(accruedPendingInterest);
  const newInterest = money(accruedPendingInterest.minus(interestPortion).clamp(0, Infinity));

  const payment = await tx.payment.create({
    data: {
      receiptNumber: temporaryReference("RCPT"),
      loanId: loan.id,
      customerId: loan.customerId,
      amount: money(amount),
      principalAmount: money(principalPortion),
      interestAmount: money(interestPortion),
      previousPrincipal: money(currentRemainingPrincipal),
      newPrincipal: money(newRemainingPrincipal),
      previousInterest,
      newInterest,
      paidAt,
      mode: input.mode,
      notes: input.notes?.trim() || null,
      idempotencyKey,
      createdById: adminId,
    },
  });

  const receiptNumber = formatReceiptNumber(payment.seq, receiptYear);
  await tx.payment.update({ where: { id: payment.id }, data: { receiptNumber } });

  for (const alloc of interestAllocationResults) {
    const period = loan.interestPeriods.find((p) => p.id === alloc.interestPeriodId);
    if (!period) continue;
    const newPaid = D(period.paidAmount).plus(D(alloc.amount));
    await tx.interestAllocation.create({
      data: {
        paymentId: payment.id,
        interestPeriodId: period.id,
        amount: alloc.amount,
      },
    });
    await tx.interestPeriod.update({
      where: { id: period.id },
      data: {
        paidAmount: money(newPaid),
        status: computeInterestPeriodStatus({
          dueDate: period.dueDate.toISOString().slice(0, 10),
          scheduledAmount: period.scheduledAmount,
          paidAmount: newPaid,
          today,
        }),
      },
    });
  }

  if (principalPortion.gt(0)) {
    // Principal was repaid: REDUCING_BALANCE loans re-base unpaid future cycles on
    // the reduced principal; FLAT_SIMPLE Monthly Vatti keeps the original principal.
    const paymentDateISO = getIndiaTodayISO(paidAt);
    const futurePeriods = loan.interestPeriods.filter(
      (p) => p.dueDate.toISOString().slice(0, 10) > paymentDateISO && D(p.paidAmount).eq(0),
    );

    const rate = loan.interestRate?.toString() || "0";
    const runVatiContext =
      loan.category === "WEEKLY_RUN_VATI"
        ? resolveRunVatiRateContext(loan)
        : { perDayRate: false, periodDays: 7 };
    for (const fp of futurePeriods) {
      const recalculated =
        loan.category === "MONTHLY_VATTI"
          ? recalculateMonthlyPeriodForPrincipal(newRemainingPrincipal, rate, {
              method: loan.interestType ?? "FLAT_SIMPLE",
              originalPrincipal: loan.nominalAmount,
            })
          : recalculateRunVatiPeriodForPrincipal(newRemainingPrincipal, rate, runVatiContext);

      await tx.interestPeriod.update({
        where: { id: fp.id },
        data: {
          principalBase: recalculated.principalBase,
          scheduledAmount: recalculated.scheduledAmount,
        },
      });
    }
  }

  const isCompleted = newRemainingPrincipal.lte(0) && D(newInterest).lte(0);
  if (isCompleted) {
    await tx.loan.update({ where: { id: loan.id }, data: { status: "COMPLETED", closedAt: new Date() } });
    // Remove remaining unaccrued unpaid future placeholder periods so settled loans have zero pending cycles
    await tx.interestPeriod.deleteMany({
      where: {
        loanId: loan.id,
        dueDate: { gt: isoToUtcMidnight(today) },
        paidAmount: { lte: 0 },
      },
    });
  }

  if (!options.skipAudit) {
    await writeAudit(tx, {
      actorId: adminId,
      action: "PAYMENT_RECORDED",
      entityType: "Payment",
      entityId: payment.id,
      summary: `Payment ${receiptNumber} of ₹${money(amount)} (Principal: ₹${money(principalPortion)}, Interest: ₹${money(interestPortion)}) recorded for loan ${loan.reference}`,
      metadata: {
        loanId: loan.id,
        receiptNumber,
        amount: money(amount),
        principalAmount: money(principalPortion),
        interestAmount: money(interestPortion),
        newPrincipal: money(newRemainingPrincipal),
        newInterest,
        completed: isCompleted,
        source: input.source ?? "manual",
      },
      ipAddress: options.ipAddress,
    });
  }

  return {
    ok: true as const,
    paymentId: payment.id,
    receiptNumber,
    duplicate: false,
    completed: isCompleted,
    outstandingAfter: money(newRemainingPrincipal.plus(D(newInterest))),
    loanReference: loan.reference,
  };
}

async function voidPaymentInTx(
  tx: Prisma.TransactionClient,
  paymentId: string,
  reason: string,
  adminId: string,
  options: { skipAudit?: boolean; ipAddress?: string | null } = {},
) {
  const preCheck = await tx.payment.findUnique({
    where: { id: paymentId },
    select: { id: true, loanId: true },
  });
  if (!preCheck) throw new ServiceError("Payment not found.");

  // Lock Loan before Payment so lock acquisition order matches postPaymentInTx (Loan -> Payment).
  await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Loan" WHERE "id" = ${preCheck.loanId} FOR UPDATE
  `;
  const locked = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT "id", "status"::text AS "status" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE
  `;
  if (!locked[0]) throw new ServiceError("Payment not found.");
  if (locked[0].status !== "POSTED") throw new ServiceError("This payment has already been voided.");

  const payment = await tx.payment.findUnique({
    where: { id: paymentId },
    include: {
      loan: { include: { installments: true, interestPeriods: true } },
      allocations: true,
      interestAllocations: true,
      customer: { select: { fullName: true } },
    },
  });
  if (!payment) throw new ServiceError("Payment not found.");

  await Promise.all([
    tx.payment.update({
      where: { id: paymentId },
      data: { status: "VOIDED", voidedAt: new Date(), voidReason: reason.trim() },
    }),
    tx.paymentReversal.create({
      data: {
        paymentId,
        amount: payment.amount,
        reason: reason.trim(),
        reversedById: adminId,
      },
    }),
  ]);

  const today = getIndiaTodayISO();

  if (payment.loan.category === "THAVANAI") {
    const instUpdates: Promise<unknown>[] = [];
    for (const allocation of payment.allocations) {
      const installment = payment.loan.installments.find((i) => i.id === allocation.installmentId);
      if (!installment) continue;
      const subtracted = D(installment.paidAmount).minus(D(allocation.amount));
      const newPaid = subtracted.lt(0) ? D(0) : subtracted;
      instUpdates.push(
        tx.installment.update({
          where: { id: installment.id },
          data: {
            paidAmount: money(newPaid),
            status: computeInstallmentStatus({
              dueDate: installment.dueDate.toISOString().slice(0, 10),
              scheduledAmount: installment.scheduledAmount,
              paidAmount: newPaid,
              today,
            }),
          },
        }),
      );
    }
    if (instUpdates.length > 0) {
      await Promise.all(instUpdates);
    }

    if (payment.loan.status === "COMPLETED") {
      const updatedInstallments = await tx.installment.findMany({
        where: { loanId: payment.loanId },
        select: { paidAmount: true, scheduledAmount: true },
      });
      const outstanding = sumMoney(
        updatedInstallments.map((i) => D(i.scheduledAmount).minus(D(i.paidAmount))),
      );
      if (outstanding.gt(0)) {
        await tx.loan.update({ where: { id: payment.loanId }, data: { status: "ACTIVE", closedAt: null } });
      }
    }
  } else {
    for (const alloc of payment.interestAllocations) {
      const period = payment.loan.interestPeriods.find((p) => p.id === alloc.interestPeriodId);
      if (!period) continue;
      const subtracted = D(period.paidAmount).minus(D(alloc.amount));
      const newPaid = subtracted.lt(0) ? D(0) : subtracted;
      await tx.interestPeriod.update({
        where: { id: period.id },
        data: {
          paidAmount: money(newPaid),
          status: computeInterestPeriodStatus({
            dueDate: period.dueDate.toISOString().slice(0, 10),
            scheduledAmount: period.scheduledAmount,
            paidAmount: newPaid,
            today,
          }),
        },
      });
    }

    if (D(payment.principalAmount).gt(0)) {
      const remainingPayments = await tx.payment.findMany({
        where: { loanId: payment.loanId, status: "POSTED", id: { not: paymentId } },
        select: { principalAmount: true },
      });
      const restoredPaidPrincipal = sumMoney(remainingPayments.map((p) => p.principalAmount));
      const restoredRemainingPrincipal = D(payment.loan.nominalAmount).minus(restoredPaidPrincipal);
      const paymentDateISO = getIndiaTodayISO(payment.paidAt);

      // Restore the pre-repayment principal base and scheduled amount on every
      // unpaid period that was recalculated by the (now voided) principal payment.
      const futurePeriods = payment.loan.interestPeriods.filter(
        (p) => p.dueDate.toISOString().slice(0, 10) > paymentDateISO && D(p.paidAmount).eq(0),
      );
      const rate = payment.loan.interestRate?.toString() || "0";
      const runVatiContext =
        payment.loan.category === "WEEKLY_RUN_VATI"
          ? resolveRunVatiRateContext(payment.loan)
          : { perDayRate: false, periodDays: 7 };
      for (const fp of futurePeriods) {
        const restored =
          payment.loan.category === "MONTHLY_VATTI"
            ? recalculateMonthlyPeriodForPrincipal(restoredRemainingPrincipal, rate, {
                method: payment.loan.interestType ?? "FLAT_SIMPLE",
                originalPrincipal: payment.loan.nominalAmount,
              })
            : recalculateRunVatiPeriodForPrincipal(restoredRemainingPrincipal, rate, runVatiContext);

        await tx.interestPeriod.update({
          where: { id: fp.id },
          data: {
            principalBase: restored.principalBase,
            scheduledAmount: restored.scheduledAmount,
          },
        });
      }
    }

    if (payment.loan.status === "COMPLETED") {
      await tx.loan.update({ where: { id: payment.loanId }, data: { status: "ACTIVE", closedAt: null } });

      // Restore any unaccrued future placeholder periods that were removed on loan closure
      const remainingPayments = await tx.payment.findMany({
        where: { loanId: payment.loanId, status: "POSTED", id: { not: paymentId } },
        select: { principalAmount: true },
      });
      const restoredPaidPrincipal = sumMoney(remainingPayments.map((p) => p.principalAmount));
      const restoredRemainingPrincipal = D(payment.loan.nominalAmount).minus(restoredPaidPrincipal).clamp(0, Infinity);
      const rate = payment.loan.interestRate?.toString() || "0";
      // Future cycles are based on the restored remaining principal; Monthly Vatti
      // FLAT_SIMPLE always stays priced on the original principal.
      const basePrincipalForFuture =
        payment.loan.category === "MONTHLY_VATTI" && (payment.loan.interestType ?? "FLAT_SIMPLE") === "FLAT_SIMPLE"
          ? D(payment.loan.nominalAmount)
          : restoredRemainingPrincipal;
      const runVatiRestoreContext =
        payment.loan.category === "WEEKLY_RUN_VATI"
          ? resolveRunVatiRateContext(payment.loan)
          : { perDayRate: false, periodDays: 7 };

      const expectedSchedule =
        payment.loan.category === "MONTHLY_VATTI"
          ? buildMonthlyInterestSchedule({
              startDate: payment.loan.startDate.toISOString().slice(0, 10),
              principal: money(basePrincipalForFuture),
              rate,
              method: payment.loan.interestType ?? "FLAT_SIMPLE",
              collectionDay: payment.loan.collectionDay,
              maturityDate: payment.loan.maturityDate ? payment.loan.maturityDate.toISOString().slice(0, 10) : null,
              periodCount: payment.loan.installmentCount > 0 ? payment.loan.installmentCount : null,
            })
          : buildWeeklyInterestSchedule({
              startDate: payment.loan.startDate.toISOString().slice(0, 10),
              principal: money(basePrincipalForFuture),
              rate,
              method: payment.loan.interestType ?? "FLAT_SIMPLE",
              frequency: payment.loan.frequency ?? "WEEKLY",
              collectionDay: (payment.loan.frequency ?? "WEEKLY") === "DAILY" ? null : payment.loan.collectionDay,
              maturityDate: payment.loan.maturityDate ? payment.loan.maturityDate.toISOString().slice(0, 10) : null,
              periodCount: payment.loan.installmentCount > 0 ? payment.loan.installmentCount : null,
              perDayRate: runVatiRestoreContext.perDayRate,
            });

      if (expectedSchedule.ok) {
        const existingSeqs = new Set(payment.loan.interestPeriods.map((p) => p.sequence));
        const missingRows = expectedSchedule.rows.filter((r) => !existingSeqs.has(r.sequence));
        if (missingRows.length > 0) {
          await tx.interestPeriod.createMany({
            data: missingRows.map((row) => ({
              loanId: payment.loanId,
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
    }
  }

  if (!options.skipAudit) {
    await writeAudit(tx, {
      actorId: adminId,
      action: "PAYMENT_VOIDED",
      entityType: "Payment",
      entityId: paymentId,
      summary: `Payment ${payment.receiptNumber} of ₹${money(payment.amount)} voided: ${reason.trim()}`,
      metadata: {
        loanId: payment.loanId,
        receiptNumber: payment.receiptNumber,
        amount: money(payment.amount),
        reason: reason.trim(),
      },
      ipAddress: options.ipAddress,
    });
  }

  return payment;
}

async function resolveExistingPaymentResult(
  existing: { id: string; receiptNumber: string; loanId: string; amount?: Prisma.Decimal | string | number },
  input: Pick<PaymentInput, "loanId">,
  amount: ReturnType<typeof D>,
): Promise<RecordPaymentResult> {
  if (!assertIdempotentPayloadMatch(existing, input, amount)) {
    return {
      ok: false,
      code: "IDEMPOTENCY_KEY_REUSED",
      message: "This submission key was already used for a different loan or payment amount.",
    };
  }
  const detail = await getPaymentDetail(existing.id);
  return {
    ok: true,
    paymentId: existing.id,
    receiptNumber: existing.receiptNumber,
    duplicate: true,
    alreadyProcessed: true,
    completed: detail?.loan.status === "COMPLETED",
    outstandingAfter: detail?.remaining ?? "0.00",
  };
}

export async function recordPayment(
  input: PaymentInput,
  adminId: string,
  ipAddress?: string | null,
): Promise<RecordPaymentResult> {
  const idempotencyKey = resolveIdempotencyKey(input);
  if (!idempotencyKey) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Missing submission key." };
  }

  let paidAt: Date | null = null;
  if (input.collectedAt) {
    const parsedIso = new Date(input.collectedAt);
    paidAt = Number.isNaN(parsedIso.getTime()) ? null : parsedIso;
  } else {
    paidAt = indiaLocalInputToDate(input.paidAt);
  }
  if (!paidAt) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Enter a valid payment date and time." };
  }
  if (paidAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
    return { ok: false, code: "PAYMENT_IN_FUTURE", message: "Payment date cannot be in the future." };
  }

  const amount = D(input.amount).toDecimalPlaces(2);
  if (amount.lte(0)) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Payment amount must be greater than zero." };
  }
  if (!amount.eq(D(input.amount))) {
    return { ok: false, code: "VALIDATION_ERROR", message: "Payment amount can have at most two decimals." };
  }

  const existing = await prisma.payment.findUnique({
    where: { idempotencyKey },
    select: { id: true, receiptNumber: true, loanId: true, amount: true, status: true },
  });
  if (existing) {
    return resolveExistingPaymentResult(existing, input, amount);
  }

  if (
    input.source === "offline_sync" &&
    !isOfflineQueueAllowedPaymentType(input.paymentType, input.principalAmount)
  ) {
    return {
      ok: false,
      code: "OFFLINE_PAYMENT_TYPE_NOT_ALLOWED",
      message: OFFLINE_PAYMENT_TYPE_NOT_ALLOWED_MESSAGE,
    };
  }

  try {
    const result = await withDbRetry(
      () =>
        prisma.$transaction(
          (tx) => postPaymentInTx(tx, input, paidAt, amount, idempotencyKey, adminId, { ipAddress }),
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 45_000 },
        ),
      { context: "recordPayment", retryOnConflict: true, baseDelayMs: 80 },
    );

    return {
      ok: result.ok,
      paymentId: result.paymentId,
      receiptNumber: result.receiptNumber,
      duplicate: result.duplicate,
      alreadyProcessed: result.duplicate,
      completed: result.completed,
      outstandingAfter: result.outstandingAfter,
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const duplicate = await prisma.payment.findUnique({
        where: { idempotencyKey },
        select: { id: true, receiptNumber: true, loanId: true, amount: true, status: true },
      });
      if (duplicate) {
        return resolveExistingPaymentResult(duplicate, input, amount);
      }
    }
    if (error instanceof ServiceError) {
      return { ok: false, code: error.code ?? "VALIDATION_ERROR", message: error.message };
    }
    throw error;
  }
}

export async function voidPayment(
  paymentId: string,
  reason: string,
  adminId: string,
  ipAddress?: string | null,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await withDbRetry(
      () =>
        prisma.$transaction(
          async (tx) => {
            await voidPaymentInTx(tx, paymentId, reason, adminId, { ipAddress });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 45_000 },
        ),
      { context: "voidPayment", retryOnConflict: true, baseDelayMs: 80 },
    );
    return { ok: true };
  } catch (error) {
    if (error instanceof ServiceError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function correctPayment(
  input: CorrectPaymentInput,
  adminId: string,
  ipAddress?: string | null,
): Promise<CorrectPaymentResult> {
  const paidAt = indiaLocalInputToDate(input.paidAt);
  if (!paidAt) return { ok: false, message: "Enter a valid payment date and time." };
  if (paidAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
    return { ok: false, message: "Payment date cannot be in the future." };
  }

  const amount = D(input.amount).toDecimalPlaces(2);
  if (amount.lte(0)) return { ok: false, message: "Payment amount must be greater than zero." };
  if (!amount.eq(D(input.amount))) return { ok: false, message: "Payment amount can have at most two decimals." };

  const reason = input.reason.trim();

  try {
    return await withDbRetry(
      () =>
        prisma.$transaction(
          async (tx) => {
            const original = await voidPaymentInTx(
              tx,
              input.paymentId,
              `Corrected: ${reason}`,
              adminId,
              { skipAudit: true, ipAddress },
            );

            const replacementKey = `correction:${original.id}:${randomUUID()}`;
            const replacement = await postPaymentInTx(
              tx,
              {
                loanId: original.loanId,
                amount: money(amount),
                paidAt: input.paidAt,
                mode: input.mode,
                notes: input.notes ?? "",
                idempotencyKey: replacementKey,
                interestAmount: input.interestAmount ?? "0",
                principalAmount: input.principalAmount ?? "0",
              },
              paidAt,
              amount,
              replacementKey,
              adminId,
              { skipAudit: true, ipAddress, validateStartDate: false },
            );

            await writeAudit(tx, {
              actorId: adminId,
              action: "PAYMENT_CORRECTED",
              entityType: "Payment",
              entityId: replacement.paymentId,
              summary: `Payment ${original.receiptNumber} (₹${money(original.amount)}) corrected to ${replacement.receiptNumber} (₹${money(amount)}): ${reason}`,
              metadata: {
                loanId: original.loanId,
                loanReference: replacement.loanReference,
                originalPaymentId: original.id,
                originalReceiptNumber: original.receiptNumber,
                newPaymentId: replacement.paymentId,
                newReceiptNumber: replacement.receiptNumber,
                reason,
                correctedAt: new Date().toISOString(),
                before: {
                  amount: money(original.amount),
                  mode: original.mode,
                  paidAt: original.paidAt.toISOString(),
                },
                after: {
                  amount: money(amount),
                  mode: input.mode,
                  paidAt: paidAt.toISOString(),
                },
              },
              ipAddress,
            });

            return {
              ok: true as const,
              originalPaymentId: original.id,
              newPaymentId: replacement.paymentId,
              newReceiptNumber: replacement.receiptNumber,
              outstandingAfter: replacement.outstandingAfter,
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 45_000 },
        ),
      { context: "correctPayment", retryOnConflict: true, baseDelayMs: 80 },
    );
  } catch (error) {
    if (error instanceof ServiceError) return { ok: false, message: error.message };
    throw error;
  }
}

export async function getPaymentDetail(id: string) {
  const payment = await prisma.payment.findUnique({
    where: { id },
    include: {
      customer: true,
      loan: {
        include: {
          installments: { orderBy: { sequence: "asc" } },
          interestPeriods: { orderBy: { sequence: "asc" } },
        },
      },
      createdBy: { select: { name: true } },
      reversal: true,
      allocations: { include: { installment: { select: { sequence: true } } } },
      interestAllocations: { include: { interestPeriod: { select: { sequence: true } } } },
    },
  });
  if (!payment) return null;

  const postedPayments = await prisma.payment.findMany({
    where: { loanId: payment.loanId, status: "POSTED" },
    select: { amount: true, principalAmount: true, interestAmount: true },
  });
  const totalPaid = money(sumMoney(postedPayments.map((p) => p.amount)));
  const principalPaid = money(sumMoney(postedPayments.map((p) => p.principalAmount)));
  const interestPaid = money(sumMoney(postedPayments.map((p) => p.interestAmount)));

  let remaining = "0.00";
  let nextDue: { sequence: number; dueDate: string; amount: string } | null = null;

  if (payment.loan.category === "THAVANAI") {
    remaining = outstandingFrom(payment.loan.totalRepayment, totalPaid);
    const next = payment.loan.installments.find((i) => D(i.paidAmount).lt(D(i.scheduledAmount)));
    if (next) {
      nextDue = {
        sequence: next.sequence,
        dueDate: next.dueDate.toISOString().slice(0, 10),
        amount: money(D(next.scheduledAmount).minus(D(next.paidAmount))),
      };
    }
  } else {
    // Vatti or Run Vati
    const today = getIndiaTodayISO();
    const remainingPrincipal = D(payment.loan.nominalAmount).minus(D(principalPaid)).clamp(0, Infinity);
    const accrued = sumMoney(
      payment.loan.interestPeriods
        .filter((p) => p.dueDate.toISOString().slice(0, 10) <= today)
        .map((p) => p.scheduledAmount),
    );
    const pendingInterest = accrued.minus(D(interestPaid)).clamp(0, Infinity);
    remaining = money(remainingPrincipal.plus(pendingInterest));

    const nextPeriod = payment.loan.interestPeriods.find((p) => D(p.paidAmount).lt(D(p.scheduledAmount)));
    if (nextPeriod) {
      nextDue = {
        sequence: nextPeriod.sequence,
        dueDate: nextPeriod.dueDate.toISOString().slice(0, 10),
        amount: money(D(nextPeriod.scheduledAmount).minus(D(nextPeriod.paidAmount))),
      };
    }
  }

  return {
    payment,
    customer: payment.customer,
    loan: payment.loan,
    totalPaid,
    principalPaid,
    interestPaid,
    remaining,
    nextDue,
  };
}

export interface PaymentListParams {
  q?: string;
  category?: string;
  from?: string;
  to?: string;
  status?: string;
  mode?: string;
  page?: number;
  pageSize?: number;
}

export async function listPayments(params: PaymentListParams) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, params.pageSize ?? 20));
  const base: Prisma.PaymentWhereInput = {};
  const paidAtFilter: Prisma.DateTimeFilter = {};
  if (params.from && isValidISODate(params.from)) {
    paidAtFilter.gte = indiaDayRangeUTC(params.from).start;
  }
  if (params.to && isValidISODate(params.to)) {
    paidAtFilter.lt = indiaDayRangeUTC(params.to).end;
  }
  if (Object.keys(paidAtFilter).length) base.paidAt = paidAtFilter;
  if (params.mode && params.mode !== "ALL") base.mode = params.mode as PaymentMode;
  if (params.category && params.category !== "ALL") {
    base.loan = { category: params.category as LoanCategory };
  }
  if (params.q?.trim()) {
    const q = params.q.trim();
    base.OR = [
      { receiptNumber: { contains: q, mode: "insensitive" } },
      { customer: { fullName: { contains: q, mode: "insensitive" } } },
      { customer: { mobile: { contains: q } } },
      { loan: { reference: { contains: q, mode: "insensitive" } } },
    ];
  }

  const where: Prisma.PaymentWhereInput = { ...base };
  if (params.status && params.status !== "ALL") where.status = params.status as PaymentStatus;

  const [total, payments, postedSum, voidedCount] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      include: {
        customer: { select: { id: true, fullName: true, mobile: true } },
        loan: { select: { id: true, reference: true, status: true, category: true } },
        createdBy: { select: { name: true } },
        reversal: { select: { reason: true, reversedAt: true } },
      },
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.payment.aggregate({ where: { ...base, status: "POSTED" }, _sum: { amount: true, principalAmount: true, interestAmount: true } }),
    prisma.payment.count({ where: { ...base, status: "VOIDED" } }),
  ]);

  return {
    items: payments,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    summary: {
      postedAmount: money(postedSum._sum.amount ?? 0),
      principalAmount: money(postedSum._sum.principalAmount ?? 0),
      interestAmount: money(postedSum._sum.interestAmount ?? 0),
      voidedCount,
    },
  };
}
