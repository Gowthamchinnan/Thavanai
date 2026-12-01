import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeDefaultFirstDueDate } from "@/lib/dates";
import { formatInstallmentPlaceholder } from "@/lib/money";
import { correctPaymentSchema, loanInputSchema, loanUpdateSchema } from "@/lib/validation";
import { buildSchedule } from "@/lib/schedule";

const {
  requireAdminMock,
  updateLoanMock,
  correctPaymentMock,
  revalidatePathMock,
  getActionIpMock,
} = vi.hoisted(() => ({
  requireAdminMock: vi.fn(),
  updateLoanMock: vi.fn(),
  correctPaymentMock: vi.fn(),
  revalidatePathMock: vi.fn(),
  getActionIpMock: vi.fn(),
}));

vi.mock("@/lib/auth-guard", () => ({ requireAdmin: requireAdminMock }));
vi.mock("@/lib/services/loans", () => ({
  createLoan: vi.fn(),
  activateLoan: vi.fn(),
  cancelDraftLoan: vi.fn(),
  writeOffLoan: vi.fn(),
  updateLoan: updateLoanMock,
}));
vi.mock("@/lib/services/payments", () => ({
  recordPayment: vi.fn(),
  voidPayment: vi.fn(),
  correctPayment: correctPaymentMock,
}));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("@/lib/request-ip", () => ({ getActionIp: getActionIpMock }));

import { updateLoanAction } from "@/app/actions/loans";
import { correctPaymentAction } from "@/app/actions/payments";

describe("Installment amount placeholder formatting", () => {
  it("formats whole rupee installment amounts cleanly without trailing .00", () => {
    expect(formatInstallmentPlaceholder("1500.00")).toBe("1500");
    expect(formatInstallmentPlaceholder(1500)).toBe("1500");
    expect(formatInstallmentPlaceholder("750.00")).toBe("750");
  });

  it("preserves non-zero paise decimals", () => {
    expect(formatInstallmentPlaceholder("1250.50")).toBe("1250.50");
    expect(formatInstallmentPlaceholder("1250.25")).toBe("1250.25");
  });

  it("returns empty string for zero, negative, or missing values", () => {
    expect(formatInstallmentPlaceholder("0.00")).toBe("");
    expect(formatInstallmentPlaceholder(0)).toBe("");
    expect(formatInstallmentPlaceholder(null)).toBe("");
    expect(formatInstallmentPlaceholder(undefined)).toBe("");
    expect(formatInstallmentPlaceholder("invalid")).toBe("");
  });
});

describe("Entry management validation schemas", () => {
  it("requires a clear reason for loan corrections", () => {
    const missingReason = loanUpdateSchema.safeParse({
      loanId: "loan_1",
      reason: "fix",
      notes: "Updated note",
    });
    expect(missingReason.success).toBe(false);

    const valid = loanUpdateSchema.safeParse({
      loanId: "loan_1",
      reason: "Corrected weekly installment amount",
      nominalAmount: "15000.00",
      deductionAmount: "0.00",
      installmentAmount: "1500.00",
      frequency: "WEEKLY",
    });
    expect(valid.success).toBe(true);
  });

  it("validates payment correction reason and Vatti breakdown sum", () => {
    const mismatch = correctPaymentSchema.safeParse({
      paymentId: "pay_1",
      reason: "Fixed wrong amount",
      amount: "1500.00",
      paidAt: "2026-12-01T10:30",
      mode: "CASH",
      interestAmount: "500.00",
      principalAmount: "500.00",
    });
    expect(mismatch.success).toBe(false);

    const valid = correctPaymentSchema.safeParse({
      paymentId: "pay_1",
      reason: "Entered 1000 instead of 1500",
      amount: "1500.00",
      paidAt: "2026-12-01T10:30",
      mode: "CASH",
      interestAmount: "500.00",
      principalAmount: "1000.00",
    });
    expect(valid.success).toBe(true);
  });
});

describe("Entry management server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminMock.mockResolvedValue({ id: "admin_1", email: "admin@example.com", name: "Admin" });
    getActionIpMock.mockResolvedValue("127.0.0.1");
  });

  it("calls updateLoan and revalidates entry management paths", async () => {
    updateLoanMock.mockResolvedValue({ id: "loan_1", reference: "TM-L2026-00001" });
    const result = await updateLoanAction({
      loanId: "loan_1",
      reason: "Corrected installment amount",
      notes: "Adjusted",
    });
    expect(result).toEqual({
      ok: true,
      id: "loan_1",
      message: "Loan TM-L2026-00001 updated.",
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/settings/entries");
    expect(revalidatePathMock).toHaveBeenCalledWith("/loans/loan_1");
  });

  it("calls correctPayment and revalidates receipt and ledger paths", async () => {
    correctPaymentMock.mockResolvedValue({
      ok: true,
      originalPaymentId: "pay_1",
      newPaymentId: "pay_2",
      newReceiptNumber: "TM-R2026-00002",
      outstandingAfter: "1500.00",
    });
    const result = await correctPaymentAction({
      paymentId: "pay_1",
      reason: "Entered 1000 instead of 1500",
      amount: "1500.00",
      paidAt: "2026-12-01T10:30",
      mode: "CASH",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.paymentId).toBe("pay_2");
      expect(result.receiptNumber).toBe("TM-R2026-00002");
    }
    expect(revalidatePathMock).toHaveBeenCalledWith("/settings/entries");
    expect(revalidatePathMock).toHaveBeenCalledWith("/payments/pay_1");
    expect(revalidatePathMock).toHaveBeenCalledWith("/payments/pay_2");
  });
});

describe("Backdated loan first due date support", () => {
  it("computes default first due date +1 period after start date for monthly, weekly, and daily", () => {
    expect(computeDefaultFirstDueDate("2026-11-07", "MONTHLY")).toBe("2026-12-07");
    expect(computeDefaultFirstDueDate("2026-11-07", "WEEKLY")).toBe("2026-11-14");
    expect(computeDefaultFirstDueDate("2026-11-07", "DAILY")).toBe("2026-11-08");
    expect(computeDefaultFirstDueDate("2026-01-31", "MONTHLY")).toBe("2026-02-28");
  });

  it("allows firstDueDate earlier than startDate and builds schedule from client date", () => {
    const parsed = loanInputSchema.safeParse({
      customerId: "cust_1",
      category: "THAVANAI",
      nominalAmount: "3000.00",
      deductionAmount: "0",
      totalRepayment: "3000.00",
      installmentAmount: "1000.00",
      frequency: "WEEKLY",
      startDate: "2026-12-01",
      firstDueDate: "2026-11-01",
      activate: true,
    });
    expect(parsed.success).toBe(true);

    const schedule = buildSchedule({
      firstDueDate: "2026-11-01",
      frequency: "WEEKLY",
      installmentAmount: "1000.00",
      totalRepayment: "3000.00",
    });
    expect(schedule.ok).toBe(true);
    expect(schedule.rows.map((r) => r.dueDate)).toEqual([
      "2026-11-01",
      "2026-11-08",
      "2026-11-15",
    ]);
  });
});
