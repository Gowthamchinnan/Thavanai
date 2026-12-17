import { D, money } from "@/lib/money";

export type BorrowingRepaymentType = "HAND_LOAN" | "INTEREST" | "INSTALLMENT";
export type BorrowingStatus = "ACTIVE" | "SETTLED";
export type BorrowingRepaymentKind = "PRINCIPAL" | "INTEREST" | "FULL_SETTLEMENT";
export type BorrowingPaymentMode = "CASH" | "UPI" | "BANK_TRANSFER";
export type BorrowingInstallmentFrequency = "DAILY" | "WEEKLY" | "MONTHLY";

/** Reusable lender profile - one per outside person/business. */
export interface BorrowingLender {
  id: string;
  name: string;
  phone: string;
  createdAt: string;
  updatedAt: string;
}

/** Money borrowed from an outside lender. */
export interface BorrowingRecord {
  id: string;
  /** Links to a BorrowingLender; legacy rows without it group by lenderName. */
  lenderId?: string;
  lenderName: string;
  phone: string;
  amount: string;
  borrowedDate: string;
  reason: string;
  repaymentType: BorrowingRepaymentType;
  /** INTEREST only: either a monthly % or a fixed monthly amount. */
  interestRatePercent: string;
  fixedInterestAmount: string;
  /** INSTALLMENT only. */
  installmentFrequency: BorrowingInstallmentFrequency | null;
  installmentAmount: string;
  dueDate: string;
  status: BorrowingStatus;
  createdAt: string;
  updatedAt: string;
}

/** A repayment made against one borrowing. */
export interface BorrowingRepayment {
  id: string;
  borrowingId: string;
  amount: string;
  type: BorrowingRepaymentKind;
  mode: BorrowingPaymentMode;
  paidDate: string;
  note: string;
  createdAt: string;
}

export interface BorrowingsStoreState {
  initialized: boolean;
  version?: number;
  updatedAt: string | null;
  lenders: BorrowingLender[];
  borrowings: BorrowingRecord[];
  repayments: BorrowingRepayment[];
}

export interface BorrowingComputedSummary {
  borrowing: BorrowingRecord;
  principalPaid: string;
  interestPaid: string;
  totalPaid: string;
  balanceRemaining: string;
  hasFullSettlement: boolean;
  suggestedInterestAmount: string;
  isSettled: boolean;
}

export interface BorrowingsTotals {
  totalBorrowed: string;
  totalPrincipalPaid: string;
  totalInterestPaid: string;
  balanceRemaining: string;
}

export type BorrowingStatementEntryKind = "BORROWED" | "PRINCIPAL" | "INTEREST" | "FULL_SETTLEMENT";

/** One merged line of the repayment & borrowing statement (borrowings + repayments). */
export interface BorrowingStatementEntry {
  id: string;
  /** YYYY-MM-DD - `borrowedDate` for borrowings, `paidDate` for repayments. */
  date: string;
  lenderName: string;
  repaymentType: BorrowingRepaymentType;
  kind: BorrowingStatementEntryKind;
  /** CASH / UPI / BANK_TRANSFER for repayments, null for a borrowing. */
  mode: BorrowingPaymentMode | null;
  amount: string;
  note: string;
}

/**
 * Per loan-type card. Flows (`borrowedAmount`, `*Paid`) are limited to the
 * statement period; `activeBalance` is the current outstanding balance of that
 * loan type across all borrowings (a stock, not a period flow).
 */
export interface BorrowingTypeBreakdown {
  repaymentType: BorrowingRepaymentType;
  borrowedAmount: string;
  principalPaid: string;
  interestPaid: string;
  totalPaid: string;
  activeBalance: string;
  borrowingCount: number;
  repaymentCount: number;
}

export interface BorrowingStatementPeriodTotals {
  totalBorrowedInRange: string;
  totalPrincipalPaidInRange: string;
  totalInterestPaidInRange: string;
  totalPaidInRange: string;
  netBalanceRemaining: string;
}

export interface BorrowingStatementSummary {
  fromDate: string;
  toDate: string;
  byType: Record<BorrowingRepaymentType, BorrowingTypeBreakdown>;
  periodTotals: BorrowingStatementPeriodTotals;
  timeline: BorrowingStatementEntry[];
}

export const EMPTY_BORROWINGS_STATE: BorrowingsStoreState = {
  initialized: false,
  version: 0,
  updatedAt: null,
  lenders: [],
  borrowings: [],
  repayments: [],
};

/** Monthly interest suggestion for an INTEREST borrowing (rate % or fixed amount). */
export function suggestedInterestFor(borrowing: BorrowingRecord): string {
  if (borrowing.repaymentType !== "INTEREST") return "0.00";
  const rate = D(borrowing.interestRatePercent || "0");
  if (rate.gt(0)) return money(D(borrowing.amount).times(rate).div(100));
  return money(borrowing.fixedInterestAmount || "0");
}

/**
 * Per-borrowing totals. Balance is `amount − principal paid` (floored at 0);
 * a FULL_SETTLEMENT repayment always clears the balance.
 */
export function computeBorrowingSummary(
  borrowing: BorrowingRecord,
  repayments: BorrowingRepayment[],
): BorrowingComputedSummary {
  const mine = repayments.filter((repayment) => repayment.borrowingId === borrowing.id);
  const hasFullSettlement = mine.some((repayment) => repayment.type === "FULL_SETTLEMENT");
  const principalPaid = mine
    .filter((repayment) => repayment.type === "PRINCIPAL" || repayment.type === "FULL_SETTLEMENT")
    .reduce((acc, repayment) => acc.plus(D(repayment.amount)), D(0));
  const interestPaid = mine
    .filter((repayment) => repayment.type === "INTEREST")
    .reduce((acc, repayment) => acc.plus(D(repayment.amount)), D(0));

  const rawBalance = D(borrowing.amount).minus(principalPaid);
  const balanceRemaining = hasFullSettlement || rawBalance.lt(0) ? "0.00" : money(rawBalance);

  return {
    borrowing,
    principalPaid: money(principalPaid),
    interestPaid: money(interestPaid),
    totalPaid: money(principalPaid.plus(interestPaid)),
    balanceRemaining,
    hasFullSettlement,
    suggestedInterestAmount: suggestedInterestFor(borrowing),
    isSettled: borrowing.status === "SETTLED" || D(balanceRemaining).lte(0),
  };
}

export function computeBorrowingsTotals(
  borrowings: BorrowingRecord[],
  repayments: BorrowingRepayment[],
): BorrowingsTotals {
  let totalBorrowed = D(0);
  let totalPrincipalPaid = D(0);
  let totalInterestPaid = D(0);
  let balanceRemaining = D(0);

  for (const borrowing of borrowings) {
    totalBorrowed = totalBorrowed.plus(D(borrowing.amount));
    const summary = computeBorrowingSummary(borrowing, repayments);
    totalPrincipalPaid = totalPrincipalPaid.plus(D(summary.principalPaid));
    totalInterestPaid = totalInterestPaid.plus(D(summary.interestPaid));
    balanceRemaining = balanceRemaining.plus(D(summary.balanceRemaining));
  }

  return {
    totalBorrowed: money(totalBorrowed),
    totalPrincipalPaid: money(totalPrincipalPaid),
    totalInterestPaid: money(totalInterestPaid),
    balanceRemaining: money(balanceRemaining),
  };
}

type DatedRangeItem = { date?: string; borrowedDate?: string; paidDate?: string };

function defaultRangeDate(item: unknown): string {
  if (!item || typeof item !== "object") return "";
  const record = item as DatedRangeItem;
  return record.date ?? record.borrowedDate ?? record.paidDate ?? "";
}

/**
 * Inclusive `YYYY-MM-DD` date-range filter. An empty `fromDate`/`toDate` means
 * "unbounded" on that side; undated items are kept only when both sides are
 * unbounded. `getDate` defaults to reading `date`, `borrowedDate` or `paidDate`.
 */
export function filterByDateRange<T>(
  items: readonly T[],
  fromDate: string,
  toDate: string,
  getDate: (item: T) => string = (item) => defaultRangeDate(item),
): T[] {
  const from = fromDate.trim();
  const to = toDate.trim();
  if (!from && !to) return [...items];
  return items.filter((item) => {
    const date = getDate(item);
    if (!date) return false;
    if (from && date < from) return false;
    if (to && date > to) return false;
    return true;
  });
}

const STATEMENT_TYPES: BorrowingRepaymentType[] = ["HAND_LOAN", "INTEREST", "INSTALLMENT"];

const STATEMENT_KIND_ORDER: Record<BorrowingStatementEntryKind, number> = {
  BORROWED: 0,
  PRINCIPAL: 1,
  INTEREST: 2,
  FULL_SETTLEMENT: 3,
};

function compareStatementEntries(a: BorrowingStatementEntry, b: BorrowingStatementEntry): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const rank = STATEMENT_KIND_ORDER[a.kind] - STATEMENT_KIND_ORDER[b.kind];
  if (rank !== 0) return rank;
  return a.id.localeCompare(b.id);
}

function emptyTypeAccumulator() {
  return {
    borrowed: D(0),
    principalPaid: D(0),
    interestPaid: D(0),
    activeBalance: D(0),
    borrowingCount: 0,
    repaymentCount: 0,
  };
}

/**
 * Repayment & borrowing statement for one inclusive period:
 * - per loan-type flows (borrowed / principal / interest) plus the current
 *   outstanding balance of that type,
 * - period totals,
 * - one merged chronological timeline of borrowings taken and repayments made.
 * Repayments linked to a missing borrowing are ignored (they cannot be
 * attributed to a lender or loan type).
 */
export function computeBorrowingStatementSummary(
  borrowings: BorrowingRecord[],
  repayments: BorrowingRepayment[],
  fromDate: string,
  toDate: string,
): BorrowingStatementSummary {
  const borrowingById = new Map(borrowings.map((borrowing) => [borrowing.id, borrowing]));
  const borrowingsInRange = filterByDateRange(borrowings, fromDate, toDate);
  const repaymentsInRange = filterByDateRange(repayments, fromDate, toDate).filter((repayment) =>
    borrowingById.has(repayment.borrowingId),
  );

  const acc: Record<BorrowingRepaymentType, ReturnType<typeof emptyTypeAccumulator>> = {
    HAND_LOAN: emptyTypeAccumulator(),
    INTEREST: emptyTypeAccumulator(),
    INSTALLMENT: emptyTypeAccumulator(),
  };

  // Current outstanding balance is a stock: all borrowings, not just this period.
  for (const borrowing of borrowings) {
    const summary = computeBorrowingSummary(borrowing, repayments);
    acc[borrowing.repaymentType].activeBalance = acc[borrowing.repaymentType].activeBalance.plus(
      D(summary.balanceRemaining),
    );
  }

  let totalBorrowedInRange = D(0);
  for (const borrowing of borrowingsInRange) {
    acc[borrowing.repaymentType].borrowed = acc[borrowing.repaymentType].borrowed.plus(D(borrowing.amount));
    acc[borrowing.repaymentType].borrowingCount += 1;
    totalBorrowedInRange = totalBorrowedInRange.plus(D(borrowing.amount));
  }

  let totalPrincipalPaidInRange = D(0);
  let totalInterestPaidInRange = D(0);
  for (const repayment of repaymentsInRange) {
    const borrowing = borrowingById.get(repayment.borrowingId)!;
    const typeAcc = acc[borrowing.repaymentType];
    if (repayment.type === "INTEREST") {
      typeAcc.interestPaid = typeAcc.interestPaid.plus(D(repayment.amount));
      totalInterestPaidInRange = totalInterestPaidInRange.plus(D(repayment.amount));
    } else {
      typeAcc.principalPaid = typeAcc.principalPaid.plus(D(repayment.amount));
      totalPrincipalPaidInRange = totalPrincipalPaidInRange.plus(D(repayment.amount));
    }
    typeAcc.repaymentCount += 1;
  }

  const byType = {} as Record<BorrowingRepaymentType, BorrowingTypeBreakdown>;
  let netBalanceRemaining = D(0);
  for (const type of STATEMENT_TYPES) {
    const typeAcc = acc[type];
    byType[type] = {
      repaymentType: type,
      borrowedAmount: money(typeAcc.borrowed),
      principalPaid: money(typeAcc.principalPaid),
      interestPaid: money(typeAcc.interestPaid),
      totalPaid: money(typeAcc.principalPaid.plus(typeAcc.interestPaid)),
      activeBalance: money(typeAcc.activeBalance),
      borrowingCount: typeAcc.borrowingCount,
      repaymentCount: typeAcc.repaymentCount,
    };
    netBalanceRemaining = netBalanceRemaining.plus(typeAcc.activeBalance);
  }

  const timeline: BorrowingStatementEntry[] = [
    ...borrowingsInRange.map((borrowing) => ({
      id: `borrowed:${borrowing.id}`,
      date: borrowing.borrowedDate,
      lenderName: borrowing.lenderName,
      repaymentType: borrowing.repaymentType,
      kind: "BORROWED" as const,
      mode: null,
      amount: borrowing.amount,
      note: borrowing.reason,
    })),
    ...repaymentsInRange.map((repayment) => {
      const borrowing = borrowingById.get(repayment.borrowingId)!;
      return {
        id: `repayment:${repayment.id}`,
        date: repayment.paidDate,
        lenderName: borrowing.lenderName,
        repaymentType: borrowing.repaymentType,
        kind: repayment.type,
        mode: repayment.mode,
        amount: repayment.amount,
        note: repayment.note,
      };
    }),
  ].sort(compareStatementEntries);

  return {
    fromDate,
    toDate,
    byType,
    periodTotals: {
      totalBorrowedInRange: money(totalBorrowedInRange),
      totalPrincipalPaidInRange: money(totalPrincipalPaidInRange),
      totalInterestPaidInRange: money(totalInterestPaidInRange),
      totalPaidInRange: money(totalPrincipalPaidInRange.plus(totalInterestPaidInRange)),
      netBalanceRemaining: money(netBalanceRemaining),
    },
    timeline,
  };
}

/** Normalized lender key used to merge legacy rows that have no lenderId. */
export function normalizeLenderName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-IN");
}

export interface LenderRollup {
  lender: BorrowingLender;
  totalBorrowed: string;
  totalPrincipalPaid: string;
  totalInterestPaid: string;
  balanceRemaining: string;
  activeCount: number;
  settledCount: number;
  borrowings: BorrowingRecord[];
}

/**
 * One rollup per lender profile. Legacy borrowings without a (valid) lenderId
 * are grouped by normalized name so existing data never disappears.
 */
export function computeLenderRollups(
  borrowings: BorrowingRecord[],
  repayments: BorrowingRepayment[],
  lenders: BorrowingLender[],
): LenderRollup[] {
  const lenderById = new Map(lenders.map((lender) => [lender.id, lender]));
  const groups = new Map<string, { lender: BorrowingLender; borrowings: BorrowingRecord[] }>();

  for (const borrowing of borrowings) {
    const validLenderId = borrowing.lenderId && lenderById.has(borrowing.lenderId) ? borrowing.lenderId : null;
    const key = validLenderId ?? `legacy:${normalizeLenderName(borrowing.lenderName) || borrowing.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.borrowings.push(borrowing);
      if (!existing.lender.phone && borrowing.phone) existing.lender.phone = borrowing.phone;
    } else {
      groups.set(key, {
        lender:
          (validLenderId ? lenderById.get(validLenderId) : undefined) ?? {
            id: key,
            name: borrowing.lenderName.trim() || "Unknown lender",
            phone: borrowing.phone,
            createdAt: borrowing.createdAt,
            updatedAt: borrowing.updatedAt,
          },
        borrowings: [borrowing],
      });
    }
  }

  return [...groups.values()]
    .map(({ lender, borrowings: list }) => {
      let borrowed = D(0);
      let principal = D(0);
      let interest = D(0);
      let balance = D(0);
      let activeCount = 0;
      let settledCount = 0;

      for (const borrowing of list) {
        const summary = computeBorrowingSummary(borrowing, repayments);
        borrowed = borrowed.plus(D(borrowing.amount));
        principal = principal.plus(D(summary.principalPaid));
        interest = interest.plus(D(summary.interestPaid));
        balance = balance.plus(D(summary.balanceRemaining));
        if (summary.isSettled) settledCount += 1;
        else activeCount += 1;
      }

      return {
        lender,
        totalBorrowed: money(borrowed),
        totalPrincipalPaid: money(principal),
        totalInterestPaid: money(interest),
        balanceRemaining: money(balance),
        activeCount,
        settledCount,
        borrowings: list,
      };
    })
    .sort((a, b) => a.lender.name.localeCompare(b.lender.name, "en-IN"));
}

/** Runs `balanceRemaining` for a borrowing and tells the UI to prompt settlement. */
export function shouldPromptSettlement(summary: BorrowingComputedSummary): boolean {
  return summary.borrowing.status === "ACTIVE" && D(summary.balanceRemaining).lte(0);
}

/** Three realistic sample records so the Demo workspace looks alive immediately. */
export function createDemoBorrowingsState(todayISO: string): BorrowingsStoreState {
  const nowIso = new Date().toISOString();
  const day = (offset: number) => {
    const date = new Date(`${todayISO}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  };

  const borrowings: BorrowingRecord[] = [
    {
      id: "brw_demo_1",
      lenderId: "lnd_demo_1",
      lenderName: "Senthil",
      phone: "9842112345",
      amount: "20000.00",
      borrowedDate: day(-30),
      reason: "Market rotation",
      repaymentType: "HAND_LOAN",
      interestRatePercent: "",
      fixedInterestAmount: "",
      installmentFrequency: null,
      installmentAmount: "",
      dueDate: "",
      status: "ACTIVE",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "brw_demo_2",
      lenderId: "lnd_demo_2",
      lenderName: "Murugan",
      phone: "9789023456",
      amount: "50000.00",
      borrowedDate: day(-45),
      reason: "New loan issue",
      repaymentType: "INTEREST",
      interestRatePercent: "2",
      fixedInterestAmount: "",
      installmentFrequency: null,
      installmentAmount: "",
      dueDate: "",
      status: "ACTIVE",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "brw_demo_3",
      lenderId: "lnd_demo_3",
      lenderName: "Ravi",
      phone: "",
      amount: "30000.00",
      borrowedDate: day(-20),
      reason: "Working capital",
      repaymentType: "INSTALLMENT",
      interestRatePercent: "",
      fixedInterestAmount: "",
      installmentFrequency: "WEEKLY",
      installmentAmount: "3000",
      dueDate: day(30),
      status: "ACTIVE",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const repayments: BorrowingRepayment[] = [
    {
      id: "rpy_demo_1",
      borrowingId: "brw_demo_1",
      amount: "10000.00",
      type: "PRINCIPAL",
      mode: "CASH",
      paidDate: day(-10),
      note: "Part return",
      createdAt: nowIso,
    },
    {
      id: "rpy_demo_2",
      borrowingId: "brw_demo_2",
      amount: "1000.00",
      type: "INTEREST",
      mode: "UPI",
      paidDate: day(-5),
      note: "Monthly interest",
      createdAt: nowIso,
    },
    {
      id: "rpy_demo_3",
      borrowingId: "brw_demo_3",
      amount: "6000.00",
      type: "PRINCIPAL",
      mode: "BANK_TRANSFER",
      paidDate: day(-6),
      note: "Two weekly installments",
      createdAt: nowIso,
    },
  ];

  return {
    initialized: true,
    version: 0,
    updatedAt: nowIso,
    lenders: [
      { id: "lnd_demo_1", name: "Senthil", phone: "9842112345", createdAt: nowIso, updatedAt: nowIso },
      { id: "lnd_demo_2", name: "Murugan", phone: "9789023456", createdAt: nowIso, updatedAt: nowIso },
      { id: "lnd_demo_3", name: "Ravi", phone: "", createdAt: nowIso, updatedAt: nowIso },
    ],
    borrowings,
    repayments,
  };
}
