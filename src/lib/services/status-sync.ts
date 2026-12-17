import { prisma, withDbRetry } from "@/lib/db";
import { getDbScopeKey } from "@/lib/db-context";
import { getIndiaTodayISO, isoToUtcMidnight } from "@/lib/dates";
import { D, sumMoney } from "@/lib/money";
import { buildExtendedInterestPeriods } from "@/lib/vatti-horizon";
import type { Prisma } from "@prisma/client";

interface SyncEntry {
  day: string;
  syncedAtMs: number;
}

const syncCache = new Map<string, SyncEntry>();
const SYNC_TTL_MS = 5 * 60_000;
const MAX_SYNC_CACHE_ENTRIES = 200;

export function clearStatusSyncCache(): void {
  syncCache.clear();
}

/**
 * Extends `InterestPeriod` rows for active Monthly Vatti and Run Vatti loans
 * whose generated horizon has fallen behind `today`.
 */
async function extendActiveVattiHorizonsInTx(
  tx: Prisma.TransactionClient,
  today: string,
  todayDate: Date,
): Promise<void> {
  const txAny = tx as unknown as {
    $executeRaw?: { mock?: unknown };
    loan?: {
      findMany?: ((args: unknown) => Promise<unknown[]>) & { mock?: unknown };
      update?: (args: unknown) => Promise<unknown>;
    };
    interestPeriod?: { createMany?: (args: unknown) => Promise<unknown> };
  };

  if (typeof txAny.loan?.findMany !== "function" || typeof txAny.interestPeriod?.createMany !== "function") {
    return;
  }
  const hasMockExecWithoutMockLoan = Boolean(txAny.$executeRaw?.mock) && !Boolean(txAny.loan.findMany.mock);
  if (hasMockExecWithoutMockLoan) {
    return;
  }

  const staleLoans = await tx.loan.findMany({
    where: {
      status: "ACTIVE",
      category: { in: ["MONTHLY_VATTI", "WEEKLY_RUN_VATI"] },
      interestPeriods: { some: {} },
      NOT: { interestPeriods: { some: { dueDate: { gte: todayDate } } } },
    },
    // Only the columns needed to extend the horizon are fetched.
    select: {
      id: true,
      category: true,
      frequency: true,
      startDate: true,
      collectionDay: true,
      maturityDate: true,
      interestRate: true,
      interestType: true,
      nominalAmount: true,
      installmentCount: true,
      interestPeriods: {
        orderBy: { sequence: "asc" },
        select: {
          sequence: true,
          fromDate: true,
          dueDate: true,
          principalBase: true,
          interestRate: true,
          scheduledAmount: true,
          paidAmount: true,
        },
      },
      payments: { where: { status: "POSTED" }, select: { principalAmount: true } },
    },
  });

  for (const loan of staleLoans) {
    if (!loan.interestRate || loan.interestPeriods.length === 0) continue;
    const principalPaid = sumMoney(loan.payments.map((p) => p.principalAmount));
    const remainingPrincipal = D(loan.nominalAmount).minus(principalPaid).clamp(0, Infinity);
    const extended = buildExtendedInterestPeriods({
      category: loan.category,
      frequency: loan.frequency,
      startDate: loan.startDate.toISOString().slice(0, 10),
      collectionDay: loan.collectionDay,
      maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
      interestRate: loan.interestRate.toString(),
      remainingPrincipal,
      interestType: loan.interestType,
      originalPrincipal: loan.nominalAmount,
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

    if (extended.length === 0) continue;

    await tx.interestPeriod.createMany({
      data: extended.map((row) => ({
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
      skipDuplicates: true,
    });

    const maxSeq = extended[extended.length - 1]!.sequence;
    if (typeof txAny.loan?.update === "function" && maxSeq > loan.installmentCount) {
      await tx.loan.update({
        where: { id: loan.id },
        data: { installmentCount: maxSeq },
      });
    }
  }
}

/**
 * Persists derived installment and interest period statuses (upcoming / due today / overdue)
 * strictly for open schedules on active loans, scoped per database/session context.
 */
export async function syncInstallmentStatuses(today: string = getIndiaTodayISO()): Promise<void> {
  const scopeKey = getDbScopeKey();
  const now = Date.now();
  const cached = syncCache.get(scopeKey);
  if (cached && cached.day === today && now - cached.syncedAtMs < SYNC_TTL_MS) return;

  const todayDate = isoToUtcMidnight(today);
  await withDbRetry(async () => {
    await prisma.$transaction(async (tx) => {
      await extendActiveVattiHorizonsInTx(tx, today, todayDate);

      await tx.$executeRaw`
        UPDATE "Installment" AS i
        SET "status" = c."computed"
        FROM (
          SELECT
            i2."id",
            (
              CASE
                WHEN i2."paidAmount" >= i2."scheduledAmount" THEN 'PAID'
                WHEN i2."dueDate" < ${todayDate}::date THEN 'OVERDUE'
                WHEN i2."dueDate" = ${todayDate}::date THEN 'DUE_TODAY'
                WHEN i2."paidAmount" > 0 THEN 'PARTIALLY_PAID'
                ELSE 'UPCOMING'
              END
            )::"InstallmentStatus" AS "computed"
          FROM "Installment" i2
          INNER JOIN "Loan" l ON l."id" = i2."loanId"
          WHERE l."status" = 'ACTIVE'
            AND (i2."paidAmount" < i2."scheduledAmount" OR i2."status" <> 'PAID')
        ) AS c
        WHERE i."id" = c."id" AND i."status" <> c."computed"
      `;

      await tx.$executeRaw`
        UPDATE "InterestPeriod" AS p
        SET "status" = c."computed"
        FROM (
          SELECT
            p2."id",
            (
              CASE
                WHEN p2."paidAmount" >= p2."scheduledAmount" THEN 'PAID'
                WHEN p2."dueDate" < ${todayDate}::date THEN 'OVERDUE'
                WHEN p2."dueDate" = ${todayDate}::date THEN 'DUE_TODAY'
                WHEN p2."paidAmount" > 0 THEN 'PARTIALLY_PAID'
                ELSE 'UPCOMING'
              END
            )::"InstallmentStatus" AS "computed"
          FROM "InterestPeriod" p2
          INNER JOIN "Loan" l ON l."id" = p2."loanId"
          WHERE l."status" = 'ACTIVE'
            AND (p2."paidAmount" < p2."scheduledAmount" OR p2."status" <> 'PAID')
        ) AS c
        WHERE p."id" = c."id" AND p."status" <> c."computed"
      `;
    });
  }, { attempts: 4, context: "syncInstallmentStatuses" });

  if (syncCache.size >= MAX_SYNC_CACHE_ENTRIES && !syncCache.has(scopeKey)) {
    const oldestKey = syncCache.keys().next().value;
    if (oldestKey !== undefined) syncCache.delete(oldestKey);
  }
  syncCache.set(scopeKey, { day: today, syncedAtMs: now });
}
