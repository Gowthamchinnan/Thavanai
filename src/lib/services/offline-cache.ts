import { prisma } from "@/lib/db";
import { getIndiaTodayISO } from "@/lib/dates";
import { D, money, sumMoney } from "@/lib/money";
import { outstandingFrom, paymentBreakdownByLoan } from "@/lib/services/balances";
import { assertOfflineModeEnabled } from "@/lib/services/feature-guard";
import type { CachedLoanRecord } from "@/lib/offline/types";

/**
 * Authenticated, tenant-isolated read of ACTIVE loans with strictly minimal
 * fields needed for offline collection caching (never returns AuditLogs,
 * tracking tokens, or sensitive hashes).
 */
export async function getActiveLoansForOfflineCache(): Promise<CachedLoanRecord[]> {
  await assertOfflineModeEnabled();
  const today = getIndiaTodayISO();
  const syncedAt = new Date().toISOString();

  const activeLoans = await prisma.loan.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      reference: true,
      category: true,
      frequency: true,
      status: true,
      nominalAmount: true,
      totalRepayment: true,
      installmentAmount: true,
      customer: { select: { fullName: true, code: true } },
      installments: {
        where: { status: { not: "PAID" } },
        orderBy: { sequence: "asc" },
        select: { scheduledAmount: true, paidAmount: true },
      },
      interestPeriods: {
        orderBy: { sequence: "asc" },
        select: { dueDate: true, scheduledAmount: true, paidAmount: true },
      },
    },
  });

  if (activeLoans.length === 0) return [];
  const breakdowns = await paymentBreakdownByLoan(activeLoans.map((l) => l.id));

  return activeLoans.map((loan) => {
    const b = breakdowns.get(loan.id) ?? {
      totalAmount: "0.00",
      principalAmount: "0.00",
      interestAmount: "0.00",
    };

    let outstandingBalance = "0.00";
    let installmentAmount = money(loan.installmentAmount);

    if (loan.category === "THAVANAI") {
      outstandingBalance = outstandingFrom(loan.totalRepayment, b.totalAmount);
      const nextInst = loan.installments[0];
      if (nextInst) {
        installmentAmount = money(D(nextInst.scheduledAmount).minus(D(nextInst.paidAmount)).clamp(0, Infinity));
      }
    } else {
      const principalRemaining = D(loan.nominalAmount).minus(D(b.principalAmount)).clamp(0, Infinity);
      const accrued = sumMoney(
        loan.interestPeriods
          .filter((p) => p.dueDate.toISOString().slice(0, 10) <= today)
          .map((p) => p.scheduledAmount),
      );
      const pendingInterest = accrued.minus(D(b.interestAmount)).clamp(0, Infinity);
      outstandingBalance = money(principalRemaining.plus(pendingInterest));

      const nextOpenPeriod = loan.interestPeriods.find((p) => D(p.paidAmount).lt(D(p.scheduledAmount)));
      if (nextOpenPeriod) {
        installmentAmount = money(
          D(nextOpenPeriod.scheduledAmount).minus(D(nextOpenPeriod.paidAmount)).clamp(0, Infinity),
        );
      } else {
        installmentAmount = "0.00";
      }
    }

    return {
      loanId: loan.id,
      loanReference: loan.reference,
      customerName: loan.customer.fullName,
      customerCode: loan.customer.code,
      category: loan.category,
      outstandingBalance,
      installmentAmount,
      frequency: loan.frequency,
      status: loan.status,
      lastSyncedAt: syncedAt,
    };
  });
}
