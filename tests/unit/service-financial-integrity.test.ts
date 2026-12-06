import { beforeEach, describe, expect, it, vi } from "vitest";
import { indiaDateTimeInputNow } from "@/lib/dates";
import { validateDemoDatabaseUrl } from "@/lib/demo/demo-engine";
import { setDbContext } from "@/lib/db-context";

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
  mode: string;
  status: "POSTED" | "VOIDED";
  notes: string | null;
  idempotencyKey: string | null;
  voidedAt?: Date | null;
  voidReason?: string | null;
  allocations: { paymentId: string; installmentId: string; amount: string }[];
  interestAllocations: { paymentId: string; interestPeriodId: string; amount: string }[];
};

const state = vi.hoisted(() => ({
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
  },
  customer: { id: "cus_1", fullName: "M. Murugan", mobile: "9876543210", code: "TM-C0001" },
  installments: [] as MockInstallment[],
  payments: [] as MockPayment[],
  reversals: [] as { paymentId: string; amount: string; reason: string; reversedById: string }[],
  audits: [] as { action: string; entityId: string; summary: string; metadata?: unknown }[],
  paymentSeq: 0,
}));

function resetState() {
  state.loan.nominalAmount = "3000.00";
  state.loan.deductionAmount = "300.00";
  state.loan.netDisbursed = "2700.00";
  state.loan.totalRepayment = "3000.00";
  state.loan.installmentAmount = "1500.00";
  state.loan.installmentCount = 2;
  state.loan.frequency = "WEEKLY";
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
}

const getDemoPrismaMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/demo/demo-engine", async () => {
  const actual = await vi.importActual<typeof import("@/lib/demo/demo-engine")>("@/lib/demo/demo-engine");
  return {
    ...actual,
    getDemoPrisma: getDemoPrismaMock,
  };
});

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");

  const tx = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      if (sql.includes('FROM "Loan"')) {
        return [{ id: state.loan.id, status: state.loan.status, category: state.loan.category }];
      }
      if (sql.includes('FROM "Payment"')) {
        const lastId = state.payments[0] ? state.payments.find((p) => p.status === "POSTED") ?? state.payments[0] : null;
        return lastId ? [{ id: lastId.id, status: lastId.status }] : [];
      }
      return [];
    },
    loan: {
      findUnique: async () => ({
        ...state.loan,
        installments: [...state.installments].map((i) => ({ ...i })).sort((a, b) => a.sequence - b.sequence),
        interestPeriods: [],
        customer: { ...state.customer },
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.loan, data);
        return { ...state.loan };
      },
    },
    installment: {
      findMany: async () => [...state.installments],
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
      deleteMany: async () => ({ count: 0 }),
      createMany: async () => ({ count: 0 }),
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
      findMany: async ({ where }: { where: { loanId: string; status: string; id?: { not: string } } }) =>
        state.payments.filter(
          (p) => p.loanId === where.loanId && p.status === where.status && (!where.id?.not || p.id !== where.id.not),
        ),
      create: async ({ data }: { data: Omit<MockPayment, "id" | "seq" | "status" | "allocations" | "interestAllocations"> }) => {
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
      create: async ({ data }: { data: { paymentId: string; amount: string; reason: string; reversedById: string } }) => {
        if (state.reversals.some((r) => r.paymentId === data.paymentId)) {
          throw new Error("Duplicate reversal");
        }
        state.reversals.push(data);
        return data;
      },
    },
    auditLog: {
      create: async ({ data }: { data: { action: string; entityId: string; summary: string; metadata?: unknown } }) => {
        state.audits.push(data);
        return data;
      },
    },
  };

  // Override $queryRaw so Payment locking targets the requested paymentId cleanly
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
    payment: tx.payment,
    loan: tx.loan,
    $transaction: async (fn: (client: ReturnType<typeof makeTx>) => Promise<unknown>) => fn(makeTx()),
  };

  return {
    ...actual,
    prisma: mockPrisma,
    withDbRetry: (op: () => Promise<unknown>) => op(),
  };
});

import { recordPayment, correctPayment, voidPayment } from "@/lib/services/payments";
import { updateLoan } from "@/lib/services/loans";
import { productionPrisma, resolveActivePrisma } from "@/lib/db";

describe("Financial service integrity: payments, corrections, reversals, loan edits", () => {
  beforeEach(() => {
    resetState();
    vi.clearAllMocks();
  });

  it("handles partial payment, payment correction, balance recalculation, and prevents duplicate reversal", async () => {
    const nowInput = indiaDateTimeInputNow();

    // 1. Record a partial payment of ₹500 against ₹1,500 installment #1
    const partial = await recordPayment(
      {
        loanId: "loan_1",
        amount: "500.00",
        paidAt: nowInput,
        mode: "CASH",
        notes: "Partial cash",
        idempotencyKey: "key-partial-001",
      },
      "admin_1",
      "127.0.0.1",
    );
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.outstandingAfter).toBe("2500.00");
    expect(state.installments[0].paidAmount).toBe("500.00");

    // 2. Correct that payment from ₹500 -> ₹1,500
    const corrected = await correctPayment(
      {
        paymentId: partial.paymentId,
        reason: "Customer paid full ₹1,500 installment, mistyped ₹500",
        amount: "1500.00",
        paidAt: nowInput,
        mode: "UPI",
        notes: "Corrected receipt",
      },
      "admin_1",
      "127.0.0.1",
    );
    expect(corrected.ok).toBe(true);
    if (!corrected.ok) return;

    // Original payment preserved as VOIDED, reversal created, replacement POSTED
    const original = state.payments.find((p) => p.id === partial.paymentId);
    const replacement = state.payments.find((p) => p.id === corrected.newPaymentId);
    expect(original?.status).toBe("VOIDED");
    expect(replacement?.status).toBe("POSTED");
    expect(replacement?.amount).toBe("1500.00");
    expect(state.reversals).toHaveLength(1);
    expect(state.reversals[0].paymentId).toBe(partial.paymentId);

    // Balance & installment #1 recalculated accurately
    expect(corrected.outstandingAfter).toBe("1500.00");
    expect(state.installments[0].paidAmount).toBe("1500.00");
    expect(state.installments[0].status).toBe("PAID");
    expect(state.audits.some((a) => a.action === "PAYMENT_CORRECTED")).toBe(true);

    // Duplicate reversal / re-correction of the already-voided original payment must fail
    const dupCorrect = await correctPayment(
      {
        paymentId: partial.paymentId,
        reason: "Trying duplicate correction",
        amount: "1000.00",
        paidAt: nowInput,
        mode: "CASH",
      },
      "admin_1",
    );
    expect(dupCorrect.ok).toBe(false);

    const dupVoid = await voidPayment(partial.paymentId, "Duplicate void attempt", "admin_1");
    expect(dupVoid.ok).toBe(false);
  });

  it("recalculates schedule and replays existing posted payments when editing active loan terms, while blocking reductions below collected or closed loans", async () => {
    // With 0 payments: changing nominalAmount & installmentAmount regenerates schedule
    const updatedClean = await updateLoan(
      {
        loanId: "loan_1",
        reason: "Adjusted loan amount before first collection",
        nominalAmount: "4000.00",
        deductionAmount: "0.00",
        installmentAmount: "1000.00",
        frequency: "WEEKLY",
      },
      "admin_1",
    );
    expect(updatedClean.installmentCount).toBe(4);
    expect(state.installments).toHaveLength(4);
    expect(state.audits.some((a) => a.action === "LOAN_UPDATED")).toBe(true);

    // Record a posted payment
    const pay = await recordPayment(
      {
        loanId: "loan_1",
        amount: "1000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "key-lock-001",
      },
      "admin_1",
    );
    expect(pay.ok).toBe(true);

    // Reject lowering loan amount below total already received
    await expect(
      updateLoan(
        {
          loanId: "loan_1",
          reason: "Try setting amount below collected",
          nominalAmount: "500.00",
        },
        "admin_1",
      ),
    ).rejects.toThrow(/cannot be less than/i);

    // Financial edit while payment exists -> allowed, recalculates schedule and replays ₹1,000 payment
    const resized = await updateLoan(
      {
        loanId: "loan_1",
        reason: "Adjusted loan amount to 5000 after first collection",
        nominalAmount: "5000.00",
        installmentAmount: "1000.00",
      },
      "admin_1",
    );
    expect(resized.installmentCount).toBe(5);
    expect(state.installments).toHaveLength(5);
    expect(state.installments[0]?.paidAmount).toBe("1000.00");
    expect(state.installments[0]?.status).toBe("PAID");
    expect(state.installments[1]?.paidAmount).toBe("0.00");

    // Metadata-only edit while payment exists -> allowed & audited
    const metaUpdated = await updateLoan(
      {
        loanId: "loan_1",
        reason: "Added guarantor note",
        notes: "Guarantor: S. Kumar",
      },
      "admin_1",
    );
    expect(metaUpdated.notes).toBe("Guarantor: S. Kumar");
    expect(state.audits.some((a) => a.action === "LOAN_METADATA_UPDATED")).toBe(true);

    // Date correction while payment exists -> updates dates & shifts due dates in-place without wiping paidAmount/IDs
    const idsBefore = state.installments.map((i) => i.id);
    const dateCorrected = await updateLoan(
      {
        loanId: "loan_1",
        reason: "Corrected loan start date and first due date",
        startDate: "2026-12-05",
        firstDueDate: "2026-12-10",
      },
      "admin_1",
    );
    expect(dateCorrected.startDate.toISOString().slice(0, 10)).toBe("2026-12-05");
    expect(dateCorrected.firstDueDate?.toISOString().slice(0, 10)).toBe("2026-12-10");
    expect(state.installments.map((i) => i.id)).toEqual(idsBefore);
    expect(state.installments[0]?.dueDate.toISOString().slice(0, 10)).toBe("2026-12-10");
    expect(state.installments[1]?.dueDate.toISOString().slice(0, 10)).toBe("2026-12-17");
    expect(state.installments[0]?.paidAmount).toBe("1000.00");
    expect(state.installments[0]?.status).toBe("PAID");

    // Closed loans stay financially locked
    state.loan.status = "WRITTEN_OFF";
    await expect(
      updateLoan(
        {
          loanId: "loan_1",
          reason: "Try altering closed loan",
          nominalAmount: "6000.00",
        },
        "admin_1",
      ),
    ).rejects.toThrow(/Financial terms are locked/i);
  });
});

describe("Demo and production database isolation", () => {
  it("routes production context directly to productionPrisma and demo context to getDemoPrisma", async () => {
    setDbContext({ isDemo: false });
    const prodClient = await resolveActivePrisma();
    expect(prodClient).toBe(productionPrisma);
    expect(getDemoPrismaMock).not.toHaveBeenCalled();

    const fakeDemoClient = { _isDemo: true };
    getDemoPrismaMock.mockResolvedValueOnce(fakeDemoClient);
    setDbContext({ isDemo: true, demoSessionId: "demo_abcdef1234567890" });
    const demoClient = await resolveActivePrisma();
    expect(demoClient).toBe(fakeDemoClient);
    expect(getDemoPrismaMock).toHaveBeenCalledWith("demo_abcdef1234567890");
  });

  it("rejects DEMO_DATABASE_URL pointing to the same database as DATABASE_URL", () => {
    const prevDb = process.env.DATABASE_URL;
    const prevDemo = process.env.DEMO_DATABASE_URL;
    try {
      process.env.DATABASE_URL = "postgresql://user:pass@prod-host.neon.tech/neondb";
      process.env.DEMO_DATABASE_URL = "postgresql://user:pass@prod-host.neon.tech/neondb";
      expect(() => validateDemoDatabaseUrl()).toThrow(/demo-isolation/i);
    } finally {
      if (prevDb === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevDb;
      if (prevDemo === undefined) delete process.env.DEMO_DATABASE_URL;
      else process.env.DEMO_DATABASE_URL = prevDemo;
    }
  });
});
