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
