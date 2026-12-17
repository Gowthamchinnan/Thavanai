import { describe, expect, it } from "vitest";
import {
  computeBorrowingSummary,
  computeBorrowingsTotals,
  computeLenderRollups,
  createDemoBorrowingsState,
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
