import { describe, expect, it } from "vitest";
import { computeLoanProfitBreakdown } from "@/lib/profit";

describe("computeLoanProfitBreakdown", () => {
  it("counts Thavanai profit only after net disbursed principal is recovered", () => {
    const partialCollection = computeLoanProfitBreakdown([
      {
        category: "THAVANAI",
        nominalAmount: "10000.00",
        deductionAmount: "1500.00",
        payments: [{ amount: "5000.00", status: "POSTED" }],
      },
    ]);

    expect(partialCollection.thavanaiProfit).toBe("0.00");
    expect(partialCollection.totalProfit).toBe("0.00");

    const fullCollection = computeLoanProfitBreakdown([
      {
        category: "THAVANAI",
        nominalAmount: "10000.00",
        deductionAmount: "1500.00",
        payments: [
          { amount: "5000.00", status: "POSTED" },
          { amount: "5000.00", status: "POSTED" },
        ],
      },
    ]);

    expect(fullCollection.thavanaiProfit).toBe("1500.00");
    expect(fullCollection.totalProfit).toBe("1500.00");
  });

  it("counts only collected interest for Monthly Vatti and ignores principal repayments", () => {
    const res = computeLoanProfitBreakdown([
      {
        category: "MONTHLY_VATTI",
        nominalAmount: "100000.00",
        deductionAmount: "0.00",
        payments: [
          { amount: "9000.00", interestAmount: "9000.00", status: "POSTED" },
          { amount: "30000.00", interestAmount: "0.00", status: "POSTED" },
          { amount: "5000.00", interestAmount: "5000.00", status: "VOIDED" },
        ],
      },
    ]);

    expect(res.monthlyVattiProfit).toBe("9000.00");
    expect(res.totalProfit).toBe("9000.00");
  });

  it("counts only collected interest for Run Vati and ignores principal repayments", () => {
    const res = computeLoanProfitBreakdown([
      {
        category: "WEEKLY_RUN_VATI",
        nominalAmount: "50000.00",
        deductionAmount: "0.00",
        payments: [
          { amount: "2100.00", interestAmount: "2100.00", status: "POSTED" },
          { amount: "10000.00", interestAmount: "0.00", status: "POSTED" },
        ],
      },
    ]);

    expect(res.runVatiProfit).toBe("2100.00");
    expect(res.totalProfit).toBe("2100.00");
  });

  it("combines Thavanai, Monthly Vatti, and Run Vati into exact totalProfit and tolerates blank fields", () => {
    const res = computeLoanProfitBreakdown([
      {
        category: "THAVANAI",
        nominalAmount: "10000",
        deductionAmount: "1500",
        payments: [{ amount: "10000" }],
      },
      {
        category: "MONTHLY_VATTI",
        nominalAmount: "100000",
        deductionAmount: "",
        payments: [
          { amount: "9000", interestAmount: "9000" },
          { amount: "30000", interestAmount: "" },
        ],
      },
      {
        category: "WEEKLY_RUN_VATI",
        nominalAmount: "50000",
        deductionAmount: null,
        payments: [
          { amount: "2100", interestAmount: "2100" },
          { amount: "10000", interestAmount: null },
        ],
      },
    ]);

    expect(res.thavanaiProfit).toBe("1500.00");
    expect(res.monthlyVattiProfit).toBe("9000.00");
    expect(res.runVatiProfit).toBe("2100.00");
    expect(res.totalProfit).toBe("12600.00");
  });
});
