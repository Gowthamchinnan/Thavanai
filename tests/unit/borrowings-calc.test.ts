import { describe, expect, it } from "vitest";
import {
  computeBorrowingStatementSummary,
  computeBorrowingSummary,
  computeBorrowingsTotals,
  computeLenderRollups,
  createDemoBorrowingsState,
  filterByDateRange,
  normalizeLenderName,
  shouldPromptSettlement,
  suggestedInterestFor,
  type BorrowingRecord,
  type BorrowingRepayment,
} from "@/lib/borrowings-calc";

function borrowing(overrides: Partial<BorrowingRecord> = {}): BorrowingRecord {
  return {
    id: "b1",
    lenderName: "Senthil",
    phone: "",
    amount: "20000.00",
    borrowedDate: "2026-11-01",
    reason: "",
    repaymentType: "HAND_LOAN",
    interestRatePercent: "",
    fixedInterestAmount: "",
    installmentFrequency: null,
    installmentAmount: "",
    dueDate: "",
    status: "ACTIVE",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

function repayment(overrides: Partial<BorrowingRepayment> = {}): BorrowingRepayment {
  return {
    id: "r1",
    borrowingId: "b1",
    amount: "10000.00",
    type: "PRINCIPAL",
    mode: "CASH",
    paidDate: "2026-11-10",
    note: "",
    createdAt: "2026-11-10T00:00:00.000Z",
    ...overrides,
  };
}

describe("borrowings calculations", () => {
  it("tracks principal and interest separately", () => {
    const summary = computeBorrowingSummary(borrowing(), [
      repayment({ id: "r1", amount: "10000.00", type: "PRINCIPAL" }),
      repayment({ id: "r2", amount: "500.00", type: "INTEREST" }),
    ]);
    expect(summary.principalPaid).toBe("10000.00");
    expect(summary.interestPaid).toBe("500.00");
    expect(summary.totalPaid).toBe("10500.00");
    expect(summary.balanceRemaining).toBe("10000.00");
    expect(summary.isSettled).toBe(false);
  });

  it("floors the balance at zero and clears it on full settlement", () => {
    const summary = computeBorrowingSummary(borrowing(), [
      repayment({ id: "r1", amount: "25000.00", type: "FULL_SETTLEMENT" }),
    ]);
    expect(summary.hasFullSettlement).toBe(true);
    expect(summary.balanceRemaining).toBe("0.00");
    expect(summary.isSettled).toBe(true);
  });

  it("prompts settlement only for active borrowings with a cleared balance", () => {
    const cleared = computeBorrowingSummary(borrowing(), [repayment({ amount: "20000.00" })]);
    expect(shouldPromptSettlement(cleared)).toBe(true);
    expect(shouldPromptSettlement(computeBorrowingSummary(borrowing({ status: "SETTLED" }), []))).toBe(false);
    expect(shouldPromptSettlement(computeBorrowingSummary(borrowing(), []))).toBe(false);
  });

  it("suggests monthly interest from the rate or the fixed amount", () => {
    expect(suggestedInterestFor(borrowing({ repaymentType: "INTEREST", interestRatePercent: "2" }))).toBe("400.00");
    expect(suggestedInterestFor(borrowing({ repaymentType: "INTEREST", fixedInterestAmount: "1000" }))).toBe("1000.00");
    expect(suggestedInterestFor(borrowing({ repaymentType: "HAND_LOAN" }))).toBe("0.00");
  });

  it("aggregates totals across borrowings", () => {
    const records = [borrowing({ id: "b1", amount: "20000.00" }), borrowing({ id: "b2", amount: "50000.00" })];
    const repayments = [
      repayment({ id: "r1", borrowingId: "b1", amount: "10000.00" }),
      repayment({ id: "r2", borrowingId: "b2", amount: "1000.00", type: "INTEREST" }),
    ];
    const totals = computeBorrowingsTotals(records, repayments);
    expect(totals.totalBorrowed).toBe("70000.00");
    expect(totals.totalPrincipalPaid).toBe("10000.00");
    expect(totals.totalInterestPaid).toBe("1000.00");
    expect(totals.balanceRemaining).toBe("60000.00");
  });
});

describe("demo borrowing seed", () => {
  it("seeds three realistic records with coherent repayments", () => {
    const state = createDemoBorrowingsState("2026-12-17");
    expect(state.initialized).toBe(true);
    expect(state.lenders).toHaveLength(3);
    expect(state.borrowings).toHaveLength(3);
    expect(state.repayments).toHaveLength(3);

    const senthil = computeBorrowingSummary(state.borrowings[0]!, state.repayments);
    expect(senthil.borrowing.lenderName).toBe("Senthil");
    expect(senthil.balanceRemaining).toBe("10000.00");

    const murugan = computeBorrowingSummary(state.borrowings[1]!, state.repayments);
    expect(murugan.interestPaid).toBe("1000.00");
    expect(murugan.suggestedInterestAmount).toBe("1000.00");

    const ravi = computeBorrowingSummary(state.borrowings[2]!, state.repayments);
    expect(ravi.balanceRemaining).toBe("24000.00");
  });
});

describe("lender rollups", () => {
  it("groups legacy borrowings without a lenderId by normalized name", () => {
    const records = [
      borrowing({ id: "b1", lenderName: "Ajay Pandian", createdAt: "2026-01-01T00:00:00.000Z" }),
      borrowing({ id: "b2", lenderName: "  ajay   pandian ", createdAt: "2026-02-01T00:00:00.000Z" }),
      borrowing({ id: "b3", lenderName: "Senthil" }),
    ];

    const rollups = computeLenderRollups(records, [], []);

    expect(rollups).toHaveLength(2);
    const ajay = rollups.find((rollup) => normalizeLenderName(rollup.lender.name) === "ajay pandian")!;
    expect(ajay.borrowings).toHaveLength(2);
    expect(ajay.totalBorrowed).toBe("40000.00");
    expect(ajay.lender.id.startsWith("legacy:")).toBe(true);
  });

  it("rolls up one settled and one active borrowing under the same lender", () => {
    const lender = {
      id: "l1",
      name: "Ajay Pandian",
      phone: "9842112345",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const records = [
      borrowing({ id: "b1", lenderId: "l1", lenderName: "Ajay Pandian", amount: "10000.00" }),
      borrowing({ id: "b2", lenderId: "l1", lenderName: "Ajay Pandian", amount: "20000.00", status: "SETTLED" }),
    ];
    const repayments = [
      repayment({ id: "r1", borrowingId: "b1", amount: "4000.00", type: "PRINCIPAL" }),
      repayment({ id: "r2", borrowingId: "b1", amount: "200.00", type: "INTEREST" }),
      repayment({ id: "r3", borrowingId: "b2", amount: "20000.00", type: "FULL_SETTLEMENT" }),
    ];

    const [rollup] = computeLenderRollups(records, repayments, [lender]);

    expect(rollup!.lender).toEqual(lender);
    expect(rollup!.activeCount).toBe(1);
    expect(rollup!.settledCount).toBe(1);
    expect(rollup!.totalBorrowed).toBe("30000.00");
    expect(rollup!.totalPrincipalPaid).toBe("24000.00");
    expect(rollup!.totalInterestPaid).toBe("200.00");
    expect(rollup!.balanceRemaining).toBe("6000.00");
  });
});

describe("statement date filtering", () => {
  it("filters inclusively by YYYY-MM-DD and treats empty bounds as unbounded", () => {
    const items = ["2026-12-12", "2026-12-13", "2026-12-17", "2026-12-18"].map((date) => ({ date }));

    expect(filterByDateRange(items, "2026-12-13", "2026-12-17").map((item) => item.date)).toEqual([
      "2026-12-13",
      "2026-12-17",
    ]);
    expect(filterByDateRange(items, "2026-12-17", "")).toHaveLength(2);
    expect(filterByDateRange(items, "", "2026-12-13")).toHaveLength(2);
    expect(filterByDateRange(items, "", "")).toHaveLength(4);
  });

  it("reads borrowedDate and paidDate by default", () => {
    const records = [
      borrowing({ id: "b1", borrowedDate: "2026-12-13" }),
      borrowing({ id: "b2", borrowedDate: "2026-12-01" }),
    ];
    expect(filterByDateRange(records, "2026-12-13", "2026-12-17").map((record) => record.id)).toEqual(["b1"]);

    const payments = [
      repayment({ id: "r1", paidDate: "2026-12-13" }),
      repayment({ id: "r2", paidDate: "2026-12-01" }),
    ];
    expect(filterByDateRange(payments, "2026-12-13", "2026-12-17").map((payment) => payment.id)).toEqual(["r1"]);
  });

  it("keeps exactly the last 5 days of a 5-day window", () => {
    const today = "2026-12-17";
    const days = ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"];
    const items = days.map((date) => ({ date }));
    const from = "2026-12-13"; // today - 4 days

    expect(filterByDateRange(items, from, today).map((item) => item.date)).toEqual([
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
    ]);
  });
});

describe("borrowing statement summary", () => {
  const borrowings: BorrowingRecord[] = [
    borrowing({ id: "b1", lenderName: "Senthil", amount: "20000.00", borrowedDate: "2026-12-13", repaymentType: "HAND_LOAN" }),
    borrowing({ id: "b2", lenderName: "Murugan", amount: "50000.00", borrowedDate: "2026-12-14", repaymentType: "INTEREST" }),
    borrowing({ id: "b3", lenderName: "Ravi", amount: "30000.00", borrowedDate: "2026-12-15", repaymentType: "INSTALLMENT" }),
    // Borrowed before the window: its outstanding balance still counts.
    borrowing({ id: "b4", lenderName: "Senthil", amount: "10000.00", borrowedDate: "2026-12-01", repaymentType: "HAND_LOAN" }),
  ];

  const repayments: BorrowingRepayment[] = [
    repayment({ id: "r1", borrowingId: "b1", amount: "5000.00", type: "PRINCIPAL", paidDate: "2026-12-14" }),
    repayment({ id: "r2", borrowingId: "b2", amount: "1000.00", type: "INTEREST", mode: "UPI", paidDate: "2026-12-15" }),
    repayment({ id: "r3", borrowingId: "b2", amount: "2000.00", type: "PRINCIPAL", paidDate: "2026-12-16" }),
    repayment({ id: "r4", borrowingId: "b3", amount: "3000.00", type: "PRINCIPAL", paidDate: "2026-12-17" }),
    repayment({ id: "r5", borrowingId: "b4", amount: "4000.00", type: "PRINCIPAL", paidDate: "2026-12-16" }),
    // Outside the window: must not appear in the period flows.
    repayment({ id: "r6", borrowingId: "b1", amount: "1000.00", type: "PRINCIPAL", paidDate: "2026-12-05" }),
  ];

  const summary = computeBorrowingStatementSummary(borrowings, repayments, "2026-12-13", "2026-12-17");

  it("breaks the period down per loan type (Hand Loan, Interest, Installment)", () => {
    const handLoan = summary.byType.HAND_LOAN;
    expect(handLoan.borrowedAmount).toBe("20000.00");
    expect(handLoan.principalPaid).toBe("9000.00"); // 5000 in-window + 4000 on the older loan
    expect(handLoan.interestPaid).toBe("0.00");
    expect(handLoan.totalPaid).toBe("9000.00");
    expect(handLoan.activeBalance).toBe("20000.00"); // 14000 + 6000 (stock, all time)
    expect(handLoan.borrowingCount).toBe(1);
    expect(handLoan.repaymentCount).toBe(2);

    const interest = summary.byType.INTEREST;
    expect(interest.borrowedAmount).toBe("50000.00");
    expect(interest.principalPaid).toBe("2000.00");
    expect(interest.interestPaid).toBe("1000.00");
    expect(interest.totalPaid).toBe("3000.00");
    expect(interest.activeBalance).toBe("48000.00");
    expect(interest.borrowingCount).toBe(1);
    expect(interest.repaymentCount).toBe(2);

    const installment = summary.byType.INSTALLMENT;
    expect(installment.borrowedAmount).toBe("30000.00");
    expect(installment.principalPaid).toBe("3000.00");
    expect(installment.interestPaid).toBe("0.00");
    expect(installment.totalPaid).toBe("3000.00");
    expect(installment.activeBalance).toBe("27000.00");
    expect(installment.borrowingCount).toBe(1);
    expect(installment.repaymentCount).toBe(1);
  });

  it("computes the period totals", () => {
    expect(summary.periodTotals.totalBorrowedInRange).toBe("100000.00");
    expect(summary.periodTotals.totalPrincipalPaidInRange).toBe("14000.00");
    expect(summary.periodTotals.totalInterestPaidInRange).toBe("1000.00");
    expect(summary.periodTotals.totalPaidInRange).toBe("15000.00");
    expect(summary.periodTotals.netBalanceRemaining).toBe("95000.00");
  });

  it("merges borrowings and repayments into one chronological timeline", () => {
    expect(summary.timeline.map((entry) => entry.date)).toEqual([
      "2026-12-13",
      "2026-12-14",
      "2026-12-14",
      "2026-12-15",
      "2026-12-15",
      "2026-12-16",
      "2026-12-16",
      "2026-12-17",
    ]);
    // A borrowing on the same day sorts before its repayment.
    expect(summary.timeline.map((entry) => entry.kind)).toEqual([
      "BORROWED",
      "BORROWED",
      "PRINCIPAL",
      "BORROWED",
      "INTEREST",
      "PRINCIPAL",
      "PRINCIPAL",
      "PRINCIPAL",
    ]);

    const interestEntry = summary.timeline.find((entry) => entry.id === "repayment:r2")!;
    expect(interestEntry.lenderName).toBe("Murugan");
    expect(interestEntry.repaymentType).toBe("INTEREST");
    expect(interestEntry.mode).toBe("UPI");
    expect(interestEntry.amount).toBe("1000.00");

    const borrowedEntry = summary.timeline.find((entry) => entry.id === "borrowed:b1")!;
    expect(borrowedEntry.kind).toBe("BORROWED");
    expect(borrowedEntry.mode).toBeNull();
    expect(borrowedEntry.amount).toBe("20000.00");
  });

  it("treats a full settlement as principal and tags the timeline entry", () => {
    const record = borrowing({ id: "b1", amount: "20000.00", borrowedDate: "2026-12-01" });
    const settlement = repayment({
      id: "r1",
      borrowingId: "b1",
      amount: "20000.00",
      type: "FULL_SETTLEMENT",
      mode: "BANK_TRANSFER",
      paidDate: "2026-12-02",
    });

    const result = computeBorrowingStatementSummary([record], [settlement], "2026-12-02", "2026-12-02");
    expect(result.byType.HAND_LOAN.principalPaid).toBe("20000.00");
    expect(result.byType.HAND_LOAN.activeBalance).toBe("0.00");
    expect(result.timeline).toHaveLength(1);
    expect(result.timeline[0]!.kind).toBe("FULL_SETTLEMENT");
    expect(result.timeline[0]!.mode).toBe("BANK_TRANSFER");
  });
});
