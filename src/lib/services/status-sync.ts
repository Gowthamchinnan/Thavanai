import { prisma, withDbRetry } from "@/lib/db";
import { getDbScopeKey } from "@/lib/db-context";
import { getIndiaTodayISO, isoToUtcMidnight } from "@/lib/dates";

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
