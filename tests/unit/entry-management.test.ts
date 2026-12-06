import { beforeEach, describe, expect, it, vi } from "vitest";
import { getIndiaTodayISO, indiaDateTimeInputNow, isoToUtcMidnight } from "@/lib/dates";
import { customerInputSchema } from "@/lib/validation";

type MockInstallment = {
  id: string;
  loanId: string;
  sequence: number;
  dueDate: Date;
  scheduledAmount: string;
  paidAmount: string;
  status: string;
};

type MockPayment = {
  id: string;
  seq: number;
  receiptNumber: string;
  loanId: string;
  customerId: string;
  amount: string;
  principalAmount: string;
  interestAmount: string;
  paidAt: Date;
  mode: "CASH" | "BANK_TRANSFER" | "UPI" | "OTHER";
  status: "POSTED" | "VOIDED";
  notes: string | null;
  idempotencyKey: string | null;
  voidedAt?: Date | null;
  voidReason?: string | null;
  allocations: { paymentId: string; installmentId: string; amount: string }[];
  interestAllocations: { paymentId: string; interestPeriodId: string; amount: string }[];
};

const state = vi.hoisted(() => ({
  customer: {
    id: "cus_1",
    seq: 1,
    code: "TM-C0001",
    fullName: "M. Murugan",
    mobile: "9876543210",
    alternateMobile: null as string | null,
    address: "12 Temple Street",
    notes: null as string | null,
    archivedAt: null as Date | null,
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  },
  loan: {
    id: "loan_1",
    seq: 1,
    reference: "TM-L2026-00001",
    customerId: "cus_1",
    category: "THAVANAI" as const,
    nominalAmount: "3000.00",
    deductionAmount: "300.00",
    netDisbursed: "2700.00",
    totalRepayment: "3000.00",
    installmentAmount: "1500.00",
    installmentCount: 2,
    frequency: "WEEKLY" as const,
    startDate: new Date("2026-12-01T00:00:00.000Z"),
    firstDueDate: new Date("2026-12-01T00:00:00.000Z"),
    disbursementDate: new Date("2026-12-01T00:00:00.000Z"),
    interestRate: null as string | null,
    interestType: "FLAT_SIMPLE" as const,
    collectionDay: null as number | null,
    maturityDate: null as Date | null,
    status: "ACTIVE" as "DRAFT" | "ACTIVE" | "COMPLETED" | "CANCELLED" | "WRITTEN_OFF",
    notes: null as string | null,
    terms: null as string | null,
    closedAt: null as Date | null,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
  },
  installments: [] as MockInstallment[],
  payments: [] as MockPayment[],
  reversals: [] as { paymentId: string; amount: string; reason: string; reversedById: string }[],
  audits: [] as {
    id: string;
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
    metadata?: unknown;
    createdAt: Date;
  }[],
  paymentSeq: 0,
  auditSeq: 0,
}));

function resetState() {
  state.customer.fullName = "M. Murugan";
  state.customer.mobile = "9876543210";
  state.customer.alternateMobile = null;
  state.customer.address = "12 Temple Street";
  state.customer.notes = null;

  const todayIso = getIndiaTodayISO();
  state.loan.nominalAmount = "3000.00";
  state.loan.deductionAmount = "300.00";
  state.loan.netDisbursed = "2700.00";
  state.loan.totalRepayment = "3000.00";
  state.loan.installmentAmount = "1500.00";
  state.loan.installmentCount = 2;
  state.loan.frequency = "WEEKLY";
  state.loan.startDate = isoToUtcMidnight(todayIso);
  state.loan.firstDueDate = isoToUtcMidnight(todayIso);
  state.loan.disbursementDate = isoToUtcMidnight(todayIso);
  state.loan.status = "ACTIVE";
  state.loan.notes = null;
  state.loan.terms = null;
  state.loan.closedAt = null;

  state.installments = [
    {
      id: "inst_1",
      loanId: "loan_1",
      sequence: 1,
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      scheduledAmount: "1500.00",
      paidAmount: "0.00",
      status: "DUE_TODAY",
    },
    {
      id: "inst_2",
      loanId: "loan_1",
      sequence: 2,
      dueDate: new Date("2026-12-08T00:00:00.000Z"),
      scheduledAmount: "1500.00",
      paidAmount: "0.00",
      status: "UPCOMING",
    },
  ];
  state.payments = [];
  state.reversals = [];
  state.audits = [];
  state.paymentSeq = 0;
  state.auditSeq = 0;
}

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");

  const tx = {
    customer: {
      findUnique: async () => ({ ...state.customer }),
      findMany: async () => [{ ...state.customer }],
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.customer, data);
        return { ...state.customer };
      },
    },
    loan: {
      findUnique: async () => ({
        ...state.loan,
        installments: [...state.installments].map((i) => ({ ...i })).sort((a, b) => a.sequence - b.sequence),
        interestPeriods: [],
        customer: { ...state.customer },
      }),
      findMany: async () => [
        {
          ...state.loan,
          customer: { ...state.customer },
          payments: state.payments.filter((p) => p.status === "POSTED").map((p) => ({ id: p.id })),
          installments: [...state.installments].sort((a, b) => a.sequence - b.sequence),
          interestPeriods: [],
        },
      ],
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.loan, data);
        return { ...state.loan };
      },
    },
    installment: {
      findMany: async () => [...state.installments].sort((a, b) => a.sequence - b.sequence),
      deleteMany: async () => {
        state.installments = [];
        for (const p of state.payments) p.allocations = [];
        return { count: 0 };
      },
      createMany: async ({ data }: { data: Omit<MockInstallment, "id">[] }) => {
        state.installments = data.map((row, idx) => ({ ...row, id: `inst_new_${idx + 1}` }));
        return { count: data.length };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MockInstallment> }) => {
        const inst = state.installments.find((i) => i.id === where.id);
        if (inst) Object.assign(inst, data);
        return inst;
      },
    },
    interestPeriod: {
      findMany: async () => [],
      deleteMany: async () => ({ count: 0 }),
      createMany: async () => ({ count: 0 }),
      update: async () => null,
    },
    payment: {
      findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) => {
        const p = where.id
          ? state.payments.find((x) => x.id === where.id)
          : state.payments.find((x) => x.idempotencyKey === where.idempotencyKey);
        if (!p) return null;
        return {
          ...p,
          loan: {
            ...state.loan,
            installments: state.installments.map((i) => ({ ...i })),
            interestPeriods: [],
          },
          customer: { ...state.customer },
          reversal: state.reversals.find((r) => r.paymentId === p.id) ?? null,
        };
      },
      count: async ({ where }: { where: { loanId: string; status: string } }) =>
        state.payments.filter((p) => p.loanId === where.loanId && p.status === where.status).length,
      findMany: async ({ where }: { where?: { loanId?: string; status?: string; id?: { not: string } } }) =>
        state.payments
          .filter(
            (p) =>
              (!where?.loanId || p.loanId === where.loanId) &&
              (!where?.status || p.status === where.status) &&
              (!where?.id?.not || p.id !== where.id.not),
          )
          .map((p) => ({
            ...p,
            customer: { id: state.customer.id, code: state.customer.code, fullName: state.customer.fullName },
            loan: { id: state.loan.id, reference: state.loan.reference, category: state.loan.category },
            reversal: state.reversals.find((r) => r.paymentId === p.id) ?? null,
          })),
      groupBy: async () => {
        const posted = state.payments.filter((p) => p.status === "POSTED");
        const total = posted.reduce((acc, p) => acc + Number(p.amount), 0);
        const prin = posted.reduce((acc, p) => acc + Number(p.principalAmount), 0);
        const intl = posted.reduce((acc, p) => acc + Number(p.interestAmount), 0);
        return posted.length
          ? [
              {
                loanId: state.loan.id,
                _sum: { amount: total.toFixed(2), principalAmount: prin.toFixed(2), interestAmount: intl.toFixed(2) },
              },
            ]
          : [];
      },
      create: async ({
        data,
      }: {
        data: Omit<MockPayment, "id" | "seq" | "status" | "allocations" | "interestAllocations">;
      }) => {
        state.paymentSeq += 1;
        const created: MockPayment = {
          ...data,
          id: `pay_${state.paymentSeq}`,
          seq: state.paymentSeq,
          status: "POSTED",
          allocations: [],
          interestAllocations: [],
        };
        state.payments.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MockPayment> }) => {
        const p = state.payments.find((x) => x.id === where.id);
        if (p) Object.assign(p, data);
        return p;
      },
    },
    paymentAllocation: {
      create: async ({ data }: { data: { paymentId: string; installmentId: string; amount: string } }) => {
        const p = state.payments.find((x) => x.id === data.paymentId);
        if (p) p.allocations.push(data);
        return data;
      },
      createMany: async ({ data }: { data: { paymentId: string; installmentId: string; amount: string }[] }) => {
        for (const row of data) {
          const p = state.payments.find((x) => x.id === row.paymentId);
          if (p) p.allocations.push(row);
        }
        return { count: data.length };
      },
    },
    paymentReversal: {
      create: async ({
        data,
      }: {
        data: { paymentId: string; amount: string; reason: string; reversedById: string };
      }) => {
        if (state.reversals.some((r) => r.paymentId === data.paymentId)) {
          throw new Error("Duplicate reversal");
        }
        state.reversals.push(data);
        return data;
      },
    },
    auditLog: {
      create: async ({
        data,
      }: {
        data: {
          actorId: string | null;
          action: string;
          entityType: string;
          entityId: string;
          summary: string;
          metadata?: unknown;
        };
      }) => {
        state.auditSeq += 1;
        const created = {
          ...data,
          id: `audit_${state.auditSeq}`,
          createdAt: new Date("2026-12-02T10:00:00.000Z"),
        };
        state.audits.unshift(created);
        return created;
      },
      findMany: async () =>
        state.audits.map((a) => ({
          ...a,
          actor: { name: "Admin User" },
        })),
    },
  };

  const makeTx = () => ({
    ...tx,
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes('FROM "Loan"')) {
        return values[0] === state.loan.id
          ? [{ id: state.loan.id, status: state.loan.status, category: state.loan.category }]
          : [];
      }
      if (sql.includes('FROM "Payment"')) {
        const found = state.payments.find((p) => p.id === values[0]);
        return found ? [{ id: found.id, status: found.status }] : [];
      }
      return [];
    },
  });

  const mockPrisma = {
    customer: tx.customer,
    loan: tx.loan,
    payment: tx.payment,
    auditLog: tx.auditLog,
    $transaction: async (fn: (client: ReturnType<typeof makeTx>) => Promise<unknown>) => fn(makeTx()),
  };

  return {
    ...actual,
    prisma: mockPrisma,
    withDbRetry: (op: () => Promise<unknown>) => op(),
  };
});

import { updateCustomer } from "@/lib/services/customers";
import { updateLoan } from "@/lib/services/loans";
import { recordPayment, correctPayment } from "@/lib/services/payments";
import { getEntryManagementData } from "@/lib/services/entries";

describe("Entry Management end-to-end record editing & financial safety", () => {
  beforeEach(() => {
    resetState();
  });

  it("edits customer name and phone number with full before/after audit log and optional reason", async () => {
    const parsed = customerInputSchema.safeParse({
      fullName: "M. Muruganandam",
      mobile: "9988776655",
      address: "45 Main Road",
      reason: "Customer changed mobile number",
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const updated = await updateCustomer("cus_1", parsed.data, "admin_1");
    expect(updated.fullName).toBe("M. Muruganandam");
    expect(updated.mobile).toBe("9988776655");

    const data = await getEntryManagementData({});
    const custLog = data.auditLogs.find((l) => l.action === "CUSTOMER_UPDATED");
    expect(custLog).toBeDefined();
    expect(custLog?.reason).toBe("Customer changed mobile number");
    expect(custLog?.diffs).toEqual(
      expect.arrayContaining([
        { label: "Customer name", before: "M. Murugan", after: "M. Muruganandam" },
        { label: "Phone number", before: "9876543210", after: "9988776655" },
      ]),
    );
  });

  it("recalculates schedule when editing loan amount and start date before any payment exists", async () => {
    const updated = await updateLoan(
      {
        loanId: "loan_1",
        reason: "Increased principal and adjusted start date",
        nominalAmount: "5000.00",
        deductionAmount: "500.00",
        installmentAmount: "1000.00",
        frequency: "WEEKLY",
        startDate: "2026-12-03",
        firstDueDate: "2026-12-10",
      },
      "admin_1",
    );

    expect(updated.installmentCount).toBe(5);
    expect(updated.startDate.toISOString().slice(0, 10)).toBe("2026-12-03");
    expect(state.installments).toHaveLength(5);
    expect(state.installments[0]?.dueDate.toISOString().slice(0, 10)).toBe("2026-12-10");
    expect(state.installments[4]?.dueDate.toISOString().slice(0, 10)).toBe("2027-01-07");

    const data = await getEntryManagementData({});
    const loanLog = data.auditLogs.find((l) => l.action === "LOAN_UPDATED");
    expect(loanLog?.reason).toBe("Increased principal and adjusted start date");
    expect(loanLog?.diffs.some((d) => d.label === "Loan amount" && d.after === "5000.00")).toBe(true);
  });

  it("allows editing active loan terms after payments exist with safe payment replay, and preserves payment lineage across payment corrections", async () => {
    const pay = await recordPayment(
      {
        loanId: "loan_1",
        amount: "1000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "entry-mgmt-pay-1",
      },
      "admin_1",
    );
    expect(pay.ok).toBe(true);
    if (!pay.ok) return;

    // 1. Attempt lowering loan amount below ₹1,000 already received -> must reject
    await expect(
      updateLoan(
        {
          loanId: "loan_1",
          reason: "Try setting amount lower than collected",
          nominalAmount: "900.00",
        },
        "admin_1",
      ),
    ).rejects.toThrow(/cannot be less than/i);

    // 2. Edit loan amount and installment amount while payment exists -> recalculates schedule & replays ₹1,000 receipt
    const resizedLoan = await updateLoan(
      {
        loanId: "loan_1",
        reason: "Updated loan amount to ₹4,500 after first receipt",
        nominalAmount: "4500.00",
        installmentAmount: "1500.00",
      },
      "admin_1",
    );
    expect(resizedLoan.installmentCount).toBe(3);
    expect(state.installments[0]?.paidAmount).toBe("1000.00");
    expect(state.installments[0]?.status).toBe("DUE_TODAY");

    // 3. Correct existing payment amount and date with mandatory reason (back to original ₹3,000 or ₹1,500 on 4,500)
    await updateLoan(
      {
        loanId: "loan_1",
        reason: "Restored loan amount to ₹3,000",
        nominalAmount: "3000.00",
        installmentAmount: "1500.00",
      },
      "admin_1",
    );

    const newDate = "2026-12-02T11:30";
    const corrected = await correctPayment(
      {
        paymentId: pay.paymentId,
        reason: "Entered ₹1,000 instead of ₹1,500",
        amount: "1500.00",
        paidAt: newDate,
        mode: "UPI",
      },
      "admin_1",
    );
    expect(corrected.ok).toBe(true);
    if (!corrected.ok) return;
    expect(corrected.outstandingAfter).toBe("1500.00");

    // 3. Duplicate correction on the voided original payment must be prevented
    const duplicateCorrection = await correctPayment(
      {
        paymentId: pay.paymentId,
        reason: "Duplicate attempt on voided payment",
        amount: "1200.00",
        paidAt: newDate,
        mode: "CASH",
      },
      "admin_1",
    );
    expect(duplicateCorrection.ok).toBe(false);
    if (!duplicateCorrection.ok) {
      expect(duplicateCorrection.message).toMatch(/already been voided/i);
    }

    // 4. Verify Entry Management data loader maps received/remaining balances & original vs replacement receipts
    const data = await getEntryManagementData({});
    expect(data.loans[0]?.receivedAmount).toBe("1500.00");
    expect(data.loans[0]?.remainingAmount).toBe("1500.00");
    expect(state.installments[0]?.paidAmount).toBe("1500.00");
    expect(state.installments[0]?.status).toBe("PAID");

    const origPayment = data.payments.find((p) => p.id === pay.paymentId);
    const newPayment = data.payments.find((p) => p.id === corrected.newPaymentId);
    expect(origPayment?.status).toBe("VOIDED");
    expect(origPayment?.replacedByReceiptNumber).toBe(corrected.newReceiptNumber);
    expect(newPayment?.status).toBe("POSTED");
    expect(newPayment?.replacesReceiptNumber).toBe(pay.receiptNumber);

    const correctionLog = data.auditLogs.find((l) => l.action === "PAYMENT_CORRECTED");
    expect(correctionLog).toBeDefined();
    expect(correctionLog?.originalPaymentId).toBe(pay.paymentId);
    expect(correctionLog?.newPaymentId).toBe(corrected.newPaymentId);
    expect(correctionLog?.diffs.some((d) => d.label === "Payment amount" && d.before === "1000.00" && d.after === "1500.00")).toBe(true);
  });
});
