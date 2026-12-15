import { D, money } from "@/lib/money";

export type PartnerRole = "OWNER" | "PARTNER";
export type PartnerReturnModel = "PROFIT_SHARE" | "FIXED_MONTHLY";
export type PartnerStatus = "ACTIVE" | "SETTLED";
export type CapitalEntryType = "CAPITAL_IN" | "CAPITAL_OUT" | "PROFIT_PAYOUT";
export type CapitalEntryMode = "CASH" | "UPI" | "BANK_TRANSFER";

export interface FundPartnerRecord {
  id: string;
  name: string;
  phone: string;
  role: PartnerRole;
  returnModel: PartnerReturnModel;
  ratePercent: string; // "0.1" to "100.00"
  status: PartnerStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FundCapitalTransaction {
  id: string;
  partnerId: string;
  type: CapitalEntryType;
  amount: string; // fixed 2 decimals, > 0
  mode: CapitalEntryMode;
  entryDate: string; // YYYY-MM-DD (India)
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface FundPartnersStoreState {
  initialized: boolean;
  partners: FundPartnerRecord[];
  transactions: FundCapitalTransaction[];
  updatedAt: string | null;
  version?: number;
}

export interface PartnerComputedSummary {
  partner: FundPartnerRecord;
  capitalIn: string;
  capitalOut: string;
  netInvestedCapital: string;
  totalProfitPaid: string;
}

export interface FundHealthSummary {
  totalInvestedFund: string;
  deployedInMarket: string;
  totalCollectedInterestProfit: string;
  availableCashInHand: string;
  totalProfitDistributed: string;
}

export interface ProfitSplitRow {
  partnerId: string;
  partnerName: string;
  role: PartnerRole;
  returnModel: PartnerReturnModel;
  ratePercent: string;
  netInvestedCapital: string;
  calculatedShare: string;
}

export interface ProfitSplitPreview {
  selectedMonth: string;
  collectedProfitForMonth: string;
  distributableProfit: string;
  totalFixedMonthlyCommitment: string;
  remainingSharePool: string;
  totalDistributedPreview: string;
  unallocatedBalance: string;
  rows: ProfitSplitRow[];
}

export interface PortfolioLoanRecord {
  id: string;
  category: string;
  status: string;
  nominalAmount: string | number | { toString(): string };
  netDisbursed: string | number | { toString(): string };
  deductionAmount: string | number | { toString(): string };
  totalRepayment: string | number | { toString(): string };
}

export interface PortfolioPaymentRecord {
  loanId: string;
  amount: string | number | { toString(): string };
  principalAmount: string | number | { toString(): string };
  interestAmount: string | number | { toString(): string };
  paidAt: Date;
}

export interface PortfolioWrittenOffRecord {
  category: string;
  nominalAmount: string | number | { toString(): string };
  netDisbursed: string | number | { toString(): string };
  totalCollected: string | number | { toString(): string };
  principalPaid: string | number | { toString(): string };
  interestPaid: string | number | { toString(): string };
  remainingAtWriteOff?: string | number | { toString(): string } | null;
  writtenOffAt?: Date | string | null;
  paymentsArchive?: unknown;
}

export const EMPTY_FUND_PARTNERS_STATE: FundPartnersStoreState = {
  initialized: false,
  partners: [],
  transactions: [],
  updatedAt: null,
  version: 0,
};

/**
 * Aggregates Capital In, Capital Out, Net Invested Capital, and Profit Payouts per partner.
 */
export function computePartnerSummaries(
  partners: FundPartnerRecord[],
  transactions: FundCapitalTransaction[],
): PartnerComputedSummary[] {
  const byPartner = new Map<
    string,
    { inTotal: ReturnType<typeof D>; outTotal: ReturnType<typeof D>; profitTotal: ReturnType<typeof D> }
  >();

  for (const p of partners) {
    byPartner.set(p.id, { inTotal: D(0), outTotal: D(0), profitTotal: D(0) });
  }

  for (const tx of transactions) {
    const bucket = byPartner.get(tx.partnerId);
    if (!bucket) continue;
    const amt = D(tx.amount);
    if (tx.type === "CAPITAL_IN") {
      bucket.inTotal = bucket.inTotal.plus(amt);
    } else if (tx.type === "CAPITAL_OUT") {
      bucket.outTotal = bucket.outTotal.plus(amt);
    } else if (tx.type === "PROFIT_PAYOUT") {
      bucket.profitTotal = bucket.profitTotal.plus(amt);
    }
  }

  return partners.map((partner) => {
    const bucket = byPartner.get(partner.id) ?? { inTotal: D(0), outTotal: D(0), profitTotal: D(0) };
    const net = bucket.inTotal.minus(bucket.outTotal);
    return {
      partner,
      capitalIn: money(bucket.inTotal),
      capitalOut: money(bucket.outTotal),
      netInvestedCapital: money(net),
      totalProfitPaid: money(bucket.profitTotal),
    };
  });
}

/**
 * Computes top Fund Health Summary metrics synchronized with live Loan & Payment data.
 */
export function computeFundHealthMetrics(params: {
  partnerSummaries: PartnerComputedSummary[];
  transactions: FundCapitalTransaction[];
  deployedInMarket: string | number;
  totalCollectedInterestProfit: string | number;
}): FundHealthSummary {
  const totalInvested = params.partnerSummaries
    .filter((s) => s.partner.status === "ACTIVE")
    .reduce((acc, s) => acc.plus(D(s.netInvestedCapital)), D(0));

  const totalProfitDistributed = params.transactions
    .filter((tx) => tx.type === "PROFIT_PAYOUT")
    .reduce((acc, tx) => acc.plus(D(tx.amount)), D(0));

  const deployed = D(params.deployedInMarket);
  const collectedProfit = D(params.totalCollectedInterestProfit);

  // Available Cash-in-Hand = Total Invested Fund + Total Collected Interest/Profit - Deployed in Market - Total Profit Payouts
  const cashInHand = totalInvested.plus(collectedProfit).minus(deployed).minus(totalProfitDistributed);

  return {
    totalInvestedFund: money(totalInvested),
    deployedInMarket: money(deployed),
    totalCollectedInterestProfit: money(collectedProfit),
    availableCashInHand: money(cashInHand),
    totalProfitDistributed: money(totalProfitDistributed),
  };
}

/**
 * Computes deployed principal (active loans) and collected interest/profit (lifetime + selected month)
 * from read-only tenant Loan and Payment snapshots across Thavanai, Monthly Vatti, and Run Vati.
 */
export function computePortfolioFinanceFromRecords(params: {
  loans: PortfolioLoanRecord[];
  payments: PortfolioPaymentRecord[];
  monthStart: Date;
  monthEnd: Date;
  writtenOffLoans?: PortfolioWrittenOffRecord[];
}): {
  deployedInMarket: string;
  totalCollectedInterestProfit: string;
  monthCollectedInterestProfit: string;
} {
  const loanById = new Map<string, PortfolioLoanRecord>();
  for (const loan of params.loans) {
    loanById.set(loan.id, loan);
  }

  const paidByLoan = new Map<
    string,
    { totalAmount: ReturnType<typeof D>; principalAmount: ReturnType<typeof D>; interestAmount: ReturnType<typeof D> }
  >();
  let totalInterestProfit = D(0);
  let monthInterestProfit = D(0);

  for (const p of params.payments) {
    const loan = loanById.get(p.loanId);
    if (!loan) continue;

    const amt = D(p.amount);
    const prin = D(p.principalAmount);
    const intr = D(p.interestAmount);

    const agg = paidByLoan.get(p.loanId) ?? { totalAmount: D(0), principalAmount: D(0), interestAmount: D(0) };
    agg.totalAmount = agg.totalAmount.plus(amt);
    agg.principalAmount = agg.principalAmount.plus(prin);
    agg.interestAmount = agg.interestAmount.plus(intr);
    paidByLoan.set(p.loanId, agg);

    let profitPortion = D(0);
    if (loan.category === "THAVANAI") {
      const deduction = D(loan.deductionAmount);
      const totalRepay = D(loan.totalRepayment);
      if (deduction.gt(0) && totalRepay.gt(0)) {
        profitPortion = amt.times(deduction).div(totalRepay);
      }
    } else {
      profitPortion = intr;
    }

    totalInterestProfit = totalInterestProfit.plus(profitPortion);
    if (p.paidAt >= params.monthStart && p.paidAt < params.monthEnd) {
      monthInterestProfit = monthInterestProfit.plus(profitPortion);
    }
  }

  // Fold archived written-off loans into realized net profit / cash-in-hand so
  // historical collected cash and unrecovered principal losses are never dropped.
  for (const w of params.writtenOffLoans ?? []) {
    const netDisbursed = D(w.netDisbursed);
    const totalCollected = D(w.totalCollected);
    const netWriteOffProfitOrLoss = totalCollected.minus(netDisbursed);
    totalInterestProfit = totalInterestProfit.plus(netWriteOffProfitOrLoss);

    const writtenOffDate = w.writtenOffAt ? new Date(w.writtenOffAt) : null;
    const writtenOffInMonth =
      writtenOffDate !== null &&
      !Number.isNaN(writtenOffDate.getTime()) &&
      writtenOffDate >= params.monthStart &&
      writtenOffDate < params.monthEnd;

    if (Array.isArray(w.paymentsArchive)) {
      const deduction = D(w.nominalAmount).minus(netDisbursed).clamp(0, Infinity);
      const nominal = D(w.nominalAmount);
      let archivedProfitTotal = D(0);

      for (const raw of w.paymentsArchive) {
        if (!raw || typeof raw !== "object") continue;
        const entry = raw as {
          status?: unknown;
          amount?: unknown;
          interestAmount?: unknown;
          paidAt?: unknown;
        };
        if (entry.status !== "POSTED") continue;

        let profitPart = D(0);
        if (w.category === "THAVANAI") {
          const amt = D((entry.amount as string | number) ?? 0);
          if (deduction.gt(0) && nominal.gt(0)) {
            profitPart = amt.times(deduction).div(nominal);
          }
        } else {
          profitPart = D((entry.interestAmount as string | number) ?? 0);
        }
        archivedProfitTotal = archivedProfitTotal.plus(profitPart);

        if (typeof entry.paidAt === "string") {
          const dt = new Date(entry.paidAt);
          if (!Number.isNaN(dt.getTime()) && dt >= params.monthStart && dt < params.monthEnd) {
            monthInterestProfit = monthInterestProfit.plus(profitPart);
          }
        }
      }

      if (writtenOffInMonth) {
        monthInterestProfit = monthInterestProfit.plus(netWriteOffProfitOrLoss.minus(archivedProfitTotal));
      }
    } else if (writtenOffInMonth) {
      monthInterestProfit = monthInterestProfit.plus(netWriteOffProfitOrLoss);
    }
  }

  let deployed = D(0);
  for (const loan of params.loans) {
    if (loan.status !== "ACTIVE") continue;
    const paid = paidByLoan.get(loan.id);
    if (loan.category === "THAVANAI") {
      const netDisbursed = D(loan.netDisbursed);
      const totalRepay = D(loan.totalRepayment);
      const totalPaid = paid?.totalAmount ?? D(0);
      const recoveredPrincipal =
        totalRepay.gt(0) && netDisbursed.gt(0) ? totalPaid.times(netDisbursed).div(totalRepay) : totalPaid;
      const remaining = netDisbursed.minus(recoveredPrincipal);
      if (remaining.gt(0)) deployed = deployed.plus(remaining);
    } else {
      const nominal = D(loan.nominalAmount);
      const principalPaid = paid?.principalAmount ?? D(0);
      const remaining = nominal.minus(principalPaid);
      if (remaining.gt(0)) deployed = deployed.plus(remaining);
    }
  }

  return {
    deployedInMarket: money(deployed),
    totalCollectedInterestProfit: money(totalInterestProfit),
    monthCollectedInterestProfit: money(monthInterestProfit),
  };
}

/**
 * Calculates each active partner's share for a selected month's profit or custom override amount.
 * Fixed Monthly % returns are computed on each partner's net invested capital first;
 * Profit Share % partners split the remaining distributable profit pool.
 */
export function computeMonthlyProfitSplit(params: {
  selectedMonth: string;
  collectedProfitForMonth: string;
  distributableProfitOverride?: string | null;
  partnerSummaries: PartnerComputedSummary[];
}): ProfitSplitPreview {
  const activePartners = params.partnerSummaries.filter((s) => s.partner.status === "ACTIVE");
  const distributable =
    params.distributableProfitOverride !== undefined &&
    params.distributableProfitOverride !== null &&
    params.distributableProfitOverride.trim() !== ""
      ? D(params.distributableProfitOverride)
      : D(params.collectedProfitForMonth);

  const safeDistributable = distributable.lt(0) ? D(0) : distributable;

  let totalFixed = D(0);
  const fixedShares = new Map<string, ReturnType<typeof D>>();

  for (const summary of activePartners) {
    if (summary.partner.returnModel === "FIXED_MONTHLY") {
      const netCap = D(summary.netInvestedCapital);
      const rate = D(summary.partner.ratePercent);
      const share = netCap.gt(0) && rate.gt(0) ? netCap.times(rate).div(100) : D(0);
      fixedShares.set(summary.partner.id, share);
      totalFixed = totalFixed.plus(share);
    }
  }

  const remainingPoolRaw = safeDistributable.minus(totalFixed);
  const remainingPool = remainingPoolRaw.lt(0) ? D(0) : remainingPoolRaw;

  let totalDistributed = totalFixed;
  const rows: ProfitSplitRow[] = activePartners.map((summary) => {
    let share = D(0);
    if (summary.partner.returnModel === "FIXED_MONTHLY") {
      share = fixedShares.get(summary.partner.id) ?? D(0);
    } else {
      const rate = D(summary.partner.ratePercent);
      share = remainingPool.gt(0) && rate.gt(0) ? remainingPool.times(rate).div(100) : D(0);
      totalDistributed = totalDistributed.plus(share);
    }

    return {
      partnerId: summary.partner.id,
      partnerName: summary.partner.name,
      role: summary.partner.role,
      returnModel: summary.partner.returnModel,
      ratePercent: summary.partner.ratePercent,
      netInvestedCapital: summary.netInvestedCapital,
      calculatedShare: money(share),
    };
  });

  const unallocated = safeDistributable.minus(totalDistributed);

  return {
    selectedMonth: params.selectedMonth,
    collectedProfitForMonth: money(params.collectedProfitForMonth),
    distributableProfit: money(safeDistributable),
    totalFixedMonthlyCommitment: money(totalFixed),
    remainingSharePool: money(remainingPool),
    totalDistributedPreview: money(totalDistributed),
    unallocatedBalance: money(unallocated),
    rows,
  };
}
