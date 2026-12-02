import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatINR } from "@/lib/money";
import { generateTrackingToken } from "@/lib/tracking";

const { findUniqueLinkMock, findManyLoansMock } = vi.hoisted(() => ({
  findUniqueLinkMock: vi.fn(),
  findManyLoansMock: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    customerTrackingLink: {
      findUnique: findUniqueLinkMock,
    },
    loan: {
      findMany: findManyLoansMock,
    },
  },
}));

import { getPublicCustomerTracking } from "@/lib/services/tracking";

describe("Public Tracking View loan amount summary and schedule calculations", () => {
  const token = generateTrackingToken();

  beforeEach(() => {
    vi.clearAllMocks();
    findUniqueLinkMock.mockResolvedValue({
      status: "ACTIVE",
      revokedAt: null,
      customerId: "cust_public_1",
      customer: { fullName: "M. Murugan" },
    });
  });

  it("displays original loan amount and equal remaining balance for a newly created loan with Indian formatting", async () => {
    findManyLoansMock.mockResolvedValue([
      {
        reference: "TM-L2026-00010",
        category: "THAVANAI",
        status: "ACTIVE",
        frequency: "MONTHLY",
        nominalAmount: "100000.00",
        totalRepayment: "100000.00",
        installmentAmount: "10000.00",
        installmentCount: 2,
        firstDueDate: new Date("2099-01-05T00:00:00.000Z"),
        startDate: new Date("2098-12-05T00:00:00.000Z"),
        interestRate: null,
        installments: [
          { sequence: 1, dueDate: new Date("2099-01-05T00:00:00.000Z"), scheduledAmount: "50000.00", paidAmount: "0.00" },
          { sequence: 2, dueDate: new Date("2099-02-05T00:00:00.000Z"), scheduledAmount: "50000.00", paidAmount: "0.00" },
        ],
        interestPeriods: [],
        payments: [],
      },
    ]);

    const res = await getPublicCustomerTracking(token);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.customerName).toBe("M. Murugan");
    expect(res.summary.totalOriginalLoan).toBe("100000.00");
    expect(res.summary.totalRemaining).toBe("100000.00");
    expect(formatINR(res.summary.totalOriginalLoan)).toBe("₹1,00,000.00");
    expect(formatINR("1000000.00")).toBe("₹10,00,000.00");

    const loan = res.loans[0];
    expect(loan.category).toBe("THAVANAI");
    if (loan.category === "THAVANAI") {
      expect(loan.originalLoanAmount).toBe("100000.00");
      expect(loan.remainingAmount).toBe("100000.00");
      expect(loan.schedule.map((r) => [r.sequence, r.dueDate, r.scheduledAmount, r.paidAmount, r.remainingAmount, r.status])).toEqual([
        [1, "2099-01-05", "50000.00", "0.00", "50000.00", "PENDING"],
        [2, "2099-02-05", "50000.00", "0.00", "50000.00", "PENDING"],
      ]);
    }
  });

  it("reduces remaining amount accurately after partial payments while keeping installment dates and original loan intact", async () => {
    findManyLoansMock.mockResolvedValue([
      {
        reference: "TM-L2026-00011",
        category: "THAVANAI",
        status: "ACTIVE",
        frequency: "MONTHLY",
        nominalAmount: "100000.00",
        totalRepayment: "100000.00",
        installmentAmount: "10000.00",
        installmentCount: 2,
        firstDueDate: new Date("2099-01-05T00:00:00.000Z"),
        startDate: new Date("2098-12-05T00:00:00.000Z"),
        interestRate: null,
        installments: [
          { sequence: 1, dueDate: new Date("2099-01-05T00:00:00.000Z"), scheduledAmount: "10000.00", paidAmount: "4000.00" },
          { sequence: 2, dueDate: new Date("2099-02-05T00:00:00.000Z"), scheduledAmount: "10000.00", paidAmount: "0.00" },
        ],
        interestPeriods: [],
        payments: [{ amount: "4000.00", principalAmount: "4000.00", interestAmount: "0.00", paidAt: new Date("2026-12-02T10:00:00.000Z") }],
      },
    ]);

    const res = await getPublicCustomerTracking(token);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.summary.totalOriginalLoan).toBe("100000.00");
    expect(res.summary.totalRemaining).toBe("96000.00");

    const loan = res.loans[0];
    if (loan.category === "THAVANAI") {
      expect(loan.originalLoanAmount).toBe("100000.00");
      expect(loan.remainingAmount).toBe("96000.00");
      expect(loan.schedule[0]).toEqual({
        sequence: 1,
        dueDate: "2099-01-05",
        scheduledAmount: "10000.00",
        paidAmount: "4000.00",
        remainingAmount: "6000.00",
        status: "PARTIALLY_PAID",
      });
    }

    // Verify Prisma only queries sanitized public fields and POSTED payments (excluding VOIDED reversals/corrections)
    const callArgs = findManyLoansMock.mock.calls[0]?.[0];
    expect(callArgs.select.payments.where).toEqual({ status: "POSTED" });
    expect(callArgs.select.notes).toBeUndefined();
    expect(callArgs.select.terms).toBeUndefined();
    expect(callArgs.select.deductionAmount).toBeUndefined();
  });

  it("retains original loan amount and displays zero remaining on full repayment", async () => {
    findManyLoansMock.mockResolvedValue([
      {
        reference: "TM-L2026-00012",
        category: "THAVANAI",
        status: "COMPLETED",
        frequency: "MONTHLY",
        nominalAmount: "100000.00",
        totalRepayment: "100000.00",
        installmentAmount: "50000.00",
        installmentCount: 2,
        firstDueDate: new Date("2099-01-05T00:00:00.000Z"),
        startDate: new Date("2098-12-05T00:00:00.000Z"),
        interestRate: null,
        installments: [
          { sequence: 1, dueDate: new Date("2099-01-05T00:00:00.000Z"), scheduledAmount: "50000.00", paidAmount: "50000.00" },
          { sequence: 2, dueDate: new Date("2099-02-05T00:00:00.000Z"), scheduledAmount: "50000.00", paidAmount: "50000.00" },
        ],
        interestPeriods: [],
        payments: [{ amount: "100000.00", principalAmount: "100000.00", interestAmount: "0.00", paidAt: new Date("2026-12-02T10:00:00.000Z") }],
      },
    ]);

    const res = await getPublicCustomerTracking(token);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.summary.totalOriginalLoan).toBe("100000.00");
    expect(res.summary.totalRemaining).toBe("0.00");
    expect(formatINR(res.summary.totalRemaining, { decimals: false })).toBe("₹0");

    const loan = res.loans[0];
    if (loan.category === "THAVANAI") {
      expect(loan.originalLoanAmount).toBe("100000.00");
      expect(loan.remainingAmount).toBe("0.00");
      expect(loan.schedule.every((r) => r.status === "PAID" && r.remainingAmount === "0.00")).toBe(true);
    }
  });
});
