import { describe, expect, it } from "vitest";
import { loanInputSchema, paymentInputSchema } from "@/lib/validation";

describe("loanInputSchema", () => {
  it("reports empty amounts without throwing during schedule validation", () => {
    const result = loanInputSchema.safeParse({
      customerId: "",
      nominalAmount: "",
      deductionAmount: "",
      totalRepayment: "",
      installmentAmount: "",
      frequency: "MONTHLY",
      startDate: "",
      firstDueDate: "",
      disbursementDate: "",
      installmentCount: "",
      notes: "",
      terms: "",
      activate: true,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.map((issue) => issue.path[0]);
      expect(fields).toContain("nominalAmount");
      expect(fields).toContain("totalRepayment");
      expect(fields).toContain("installmentAmount");
    }
  });
});

describe("loanInputSchema optional upfront deduction", () => {
  const vattiBase = {
    customerId: "cust_123",
    category: "MONTHLY_VATTI" as const,
    nominalAmount: "50000.00",
    interestRate: "3",
    startDate: "2026-12-10",
  };

  it("defaults an omitted deduction to zero for Monthly Vatti", () => {
    const result = loanInputSchema.safeParse(vattiBase);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.deductionAmount).toBe("0");
    }
  });

  it("normalizes a blank deduction to zero for Run Vati", () => {
    const result = loanInputSchema.safeParse({
      ...vattiBase,
      category: "WEEKLY_RUN_VATI",
      interestRate: "0.3",
      deductionAmount: "   ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.deductionAmount).toBe("0");
    }
  });

  it("normalizes a blank deduction to zero for Thavanai", () => {
    const result = loanInputSchema.safeParse({
      customerId: "cust_123",
      category: "THAVANAI",
      nominalAmount: "50000.00",
      deductionAmount: "",
      totalRepayment: "50000.00",
      installmentAmount: "5000.00",
      firstDueDate: "2026-12-20",
      frequency: "MONTHLY",
      startDate: "2026-12-10",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.deductionAmount).toBe("0");
    }
  });

  it("accepts a positive upfront deduction", () => {
    const result = loanInputSchema.safeParse({ ...vattiBase, deductionAmount: "5000" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.deductionAmount).toBe("5000");
    }
  });

  it("rejects a deduction that is not less than the nominal amount", () => {
    const result = loanInputSchema.safeParse({ ...vattiBase, deductionAmount: "50000.00" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === "deductionAmount")).toBe(true);
    }
  });
});

describe("paymentInputSchema money breakdown safety", () => {
  const basePayload = {
    loanId: "loan_1",
    amount: "6000.00",
    paidAt: "2026-12-10T10:00",
    mode: "CASH" as const,
    notes: "",
    idempotencyKey: "idem-key-12345678",
  };

  it("does not throw on empty interestAmount / principalAmount for a Thavanai payment", () => {
    const result = paymentInputSchema.safeParse({
      ...basePayload,
      interestAmount: "",
      principalAmount: "",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.interestAmount).toBe("0");
      expect(result.data.principalAmount).toBe("0");
    }
  });

  it("does not throw on empty interestAmount / principalAmount for a Vatti payment", () => {
    const result = paymentInputSchema.safeParse({
      ...basePayload,
      paymentType: "INTEREST_ONLY",
      interestAmount: "",
      principalAmount: "",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.interestAmount).toBe("0");
      expect(result.data.principalAmount).toBe("0");
    }
  });

  it("normalizes whitespace-only breakdown fields to zero instead of throwing", () => {
    const result = paymentInputSchema.safeParse({
      ...basePayload,
      interestAmount: "   ",
      principalAmount: "   ",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.interestAmount).toBe("0");
      expect(result.data.principalAmount).toBe("0");
    }
  });

  it("reports a clean issue (no throw) for invalid numeric breakdown strings", () => {
    let result: ReturnType<typeof paymentInputSchema.safeParse> | undefined;
    expect(() => {
      result = paymentInputSchema.safeParse({
        ...basePayload,
        interestAmount: "abc",
        principalAmount: "0",
      });
    }).not.toThrow();

    expect(result?.success).toBe(false);
    if (result && !result.success) {
      const fields = result.error.issues.map((issue) => issue.path[0]);
      expect(fields).toContain("interestAmount");
    }
  });

  it("normalizes empty or blank paymentType to undefined instead of rejecting and accepts INSTALLMENT", () => {
    const emptyResult = paymentInputSchema.safeParse({
      ...basePayload,
      paymentType: "",
    });
    expect(emptyResult.success).toBe(true);
    if (emptyResult.success) {
      expect(emptyResult.data.paymentType).toBeUndefined();
    }

    const blankResult = paymentInputSchema.safeParse({
      ...basePayload,
      paymentType: "   ",
    });
    expect(blankResult.success).toBe(true);
    if (blankResult.success) {
      expect(blankResult.data.paymentType).toBeUndefined();
    }

    const installmentResult = paymentInputSchema.safeParse({
      ...basePayload,
      paymentType: "INSTALLMENT",
    });
    expect(installmentResult.success).toBe(true);
    if (installmentResult.success) {
      expect(installmentResult.data.paymentType).toBe("INSTALLMENT");
    }
  });

  it("still rejects a breakdown that does not add up to the payment amount", () => {
    const result = paymentInputSchema.safeParse({
      ...basePayload,
      amount: "6000.00",
      paymentType: "PRINCIPAL_ONLY",
      interestAmount: "0",
      principalAmount: "60000.00",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === "amount")).toBe(true);
    }
  });
});
