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

  it("keeps per-loan principal isolated and exposes clean Vatti / Run Vati cycle data", async () => {
    findManyLoansMock.mockResolvedValue([
      {
        reference: "TM-L2026-00020",
        category: "THAVANAI",
        status: "ACTIVE",
        frequency: "WEEKLY",
        nominalAmount: "10000.00",
        totalRepayment: "10000.00",
        installmentAmount: "1000.00",
        installmentCount: 10,
        firstDueDate: new Date("2099-01-05T00:00:00.000Z"),
        startDate: new Date("2098-12-05T00:00:00.000Z"),
        interestRate: null,
        installments: [
          { sequence: 1, dueDate: new Date("2099-01-05T00:00:00.000Z"), scheduledAmount: "1000.00", paidAmount: "0.00" },
        ],
        interestPeriods: [],
        payments: [],
      },
      {
        reference: "TM-V2026-00021",
        category: "MONTHLY_VATTI",
        status: "ACTIVE",
        frequency: "MONTHLY",
        nominalAmount: "100000.00",
        totalRepayment: "100000.00",
        installmentAmount: "0.00",
        installmentCount: 2,
        firstDueDate: null,
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        interestRate: "3.000",
        installments: [],
        interestPeriods: [
          // First cycle fully paid (₹3,000 interest + ₹30,000 principal reduction).
          { dueDate: new Date("2000-01-01T00:00:00.000Z"), scheduledAmount: "3000.00", paidAmount: "3000.00" },
          // Future cycle re-based on the reduced ₹70,000 principal.
          { dueDate: new Date("2099-01-01T00:00:00.000Z"), scheduledAmount: "2100.00", paidAmount: "0.00" },
        ],
        payments: [
          {
            amount: "33000.00",
            principalAmount: "30000.00",
            interestAmount: "3000.00",
            paidAt: new Date("2026-02-01T10:00:00.000Z"),
          },
        ],
      },
      {
        reference: "TM-RV2026-00022",
        category: "WEEKLY_RUN_VATI",
        status: "ACTIVE",
        frequency: "WEEKLY",
        nominalAmount: "50000.00",
        totalRepayment: "50000.00",
        installmentAmount: "0.00",
        installmentCount: 2,
        firstDueDate: null,
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        interestRate: "1.000",
        installments: [],
        interestPeriods: [
          { dueDate: new Date("2000-01-01T00:00:00.000Z"), scheduledAmount: "500.00", paidAmount: "0.00" },
          { dueDate: new Date("2099-01-01T00:00:00.000Z"), scheduledAmount: "500.00", paidAmount: "0.00" },
        ],
        payments: [],
      },
    ]);

    const res = await getPublicCustomerTracking(token);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.loans).toHaveLength(3);

    // Each loan reports its own original / remaining amounts — never a merged total.
    const thavanai = res.loans.find((loan) => loan.category === "THAVANAI");
    if (thavanai?.category !== "THAVANAI") throw new Error("missing thavanai loan");
    expect(thavanai.originalLoanAmount).toBe("10000.00");
    expect(thavanai.remainingAmount).toBe("10000.00");

    const vatti = res.loans.find((loan) => loan.category === "MONTHLY_VATTI");
    if (vatti?.category !== "MONTHLY_VATTI") throw new Error("missing monthly vatti loan");
    expect(vatti.originalPrincipal).toBe("100000.00");
    expect(vatti.principalRepaid).toBe("30000.00");
    expect(vatti.remainingPrincipal).toBe("70000.00");
    expect(vatti.currentCycleInterest).toBe("2100.00");
    expect(vatti.cycleUnit).toBe("month");
    expect(vatti.paidCycles).toBe(1);
    expect(vatti.totalCycles).toBe(2);
    expect(vatti.overdueInterest).toBe("0.00");
    expect(vatti.overdueCycles).toBe(0);
    expect(vatti.payments[0]?.principalAmount).toBe("30000.00");
    expect(vatti.payments[0]?.interestAmount).toBe("3000.00");

    const runVati = res.loans.find((loan) => loan.category === "WEEKLY_RUN_VATI");
    if (runVati?.category !== "WEEKLY_RUN_VATI") throw new Error("missing weekly run vati loan");
    expect(runVati.originalPrincipal).toBe("50000.00");
    expect(runVati.remainingPrincipal).toBe("50000.00");
    expect(runVati.currentCycleInterest).toBe("500.00");
    expect(runVati.cycleUnit).toBe("week");
    expect(runVati.overdueInterest).toBe("500.00");
    expect(runVati.overdueCycles).toBe(1);
    expect(runVati.paidCycles).toBe(0);
  });
});
