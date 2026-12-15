import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDaysISO, getIndiaTodayISO, indiaDateTimeInputNow, isoToUtcMidnight } from "@/lib/dates";
import { buildWeeklyInterestSchedule } from "@/lib/run-vati-engine";

const mocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  getActiveClientMetadataMock: vi.fn(),
  getClientPrismaMock: vi.fn(),
  failFirstTxWithP2034: false,
}));

const state = vi.hoisted(() => ({
  loan: {
    id: "loan_p1",
    seq: 1,
    reference: "TM-L2026-00001",
    customerId: "cus_1",
    category: "THAVANAI" as "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI",
    nominalAmount: "3000.00",
    deductionAmount: "0.00",
    netDisbursed: "3000.00",
    totalRepayment: "3000.00",
    installmentAmount: "1500.00",
    installmentCount: 2,
    frequency: "WEEKLY" as "DAILY" | "WEEKLY" | "MONTHLY",
    startDate: new Date("2026-01-01T00:00:00.000Z"),
    firstDueDate: new Date("2026-01-01T00:00:00.000Z"),
    disbursementDate: new Date("2026-01-01T00:00:00.000Z"),
    interestRate: null as string | null,
    interestType: "FLAT_SIMPLE" as const,
    collectionDay: null as number | null,
    maturityDate: null as Date | null,
    status: "ACTIVE" as "DRAFT" | "ACTIVE" | "COMPLETED",
    notes: null as string | null,
    terms: null as string | null,
    closedAt: null as Date | null,
  },
  customer: { id: "cus_1", fullName: "S. Kumar", mobile: "9876543210", code: "TM-C0001", archivedAt: null },
  installments: [] as Array<{
    id: string;
    loanId: string;
    sequence: number;
    dueDate: Date;
    scheduledAmount: string;
    paidAmount: string;
    status: string;
  }>,
  interestPeriods: [] as Array<{
    id: string;
    loanId: string;
    sequence: number;
    fromDate: Date;
    dueDate: Date;
    principalBase: string;
    interestRate: string;
    scheduledAmount: string;
    paidAmount: string;
    status: string;
  }>,
  payments: [] as Array<{
    id: string;
    seq: number;
    receiptNumber: string;
    loanId: string;
    customerId: string;
    amount: string;
    principalAmount: string;
    interestAmount: string;
    previousPrincipal: string | null;
    newPrincipal: string | null;
    previousInterest: string | null;
    newInterest: string | null;
    paidAt: Date;
    mode: string;
    status: "POSTED" | "VOIDED";
    notes: string | null;
    idempotencyKey: string | null;
    voidedAt?: Date | null;
    voidReason?: string | null;
    allocations: Array<{ paymentId: string; installmentId: string; amount: string }>;
    interestAllocations: Array<{ paymentId: string; interestPeriodId: string; amount: string }>;
  }>,
  reversals: [] as Array<{ paymentId: string; amount: string; reason: string; reversedById: string }>,
  audits: [] as Array<{ action: string; entityId: string; summary: string }>,
  paymentSeq: 0,
  periodSeq: 0,
  forUpdateCalls: 0,
}));

function resetDb() {
  mocks.failFirstTxWithP2034 = false;
  state.loan.category = "THAVANAI";
  state.loan.frequency = "WEEKLY";
  state.loan.nominalAmount = "3000.00";
  state.loan.netDisbursed = "3000.00";
  state.loan.totalRepayment = "3000.00";
  state.loan.installmentAmount = "1500.00";
  state.loan.installmentCount = 2;
  state.loan.interestRate = null;
  state.loan.status = "ACTIVE";
  state.loan.closedAt = null;
  state.installments = [
    {
      id: "i1",
      loanId: "loan_p1",
      sequence: 1,
      dueDate: isoToUtcMidnight(getIndiaTodayISO()),
      scheduledAmount: "1500.00",
      paidAmount: "0.00",
      status: "DUE_TODAY",
    },
    {
      id: "i2",
      loanId: "loan_p1",
      sequence: 2,
      dueDate: isoToUtcMidnight(addDaysISO(getIndiaTodayISO(), 7)),
      scheduledAmount: "1500.00",
      paidAmount: "0.00",
      status: "UPCOMING",
    },
  ];
  state.interestPeriods = [];
  state.payments = [];
  state.reversals = [];
  state.audits = [];
  state.paymentSeq = 0;
  state.periodSeq = 0;
  state.forUpdateCalls = 0;
}

vi.mock("@/auth", () => ({
  auth: mocks.authMock,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/client-db-manager", () => ({
  getClientPrisma: mocks.getClientPrismaMock,
  getActiveClientMetadata: mocks.getActiveClientMetadataMock,
  evictClientPrismaPool: vi.fn(),
}));

vi.mock("@/lib/control-db", () => ({
  isControlDbConfigured: () => false,
  getControlPrisma: vi.fn(),
}));

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");

  const makeTx = () => ({
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("FOR UPDATE")) {
        state.forUpdateCalls += 1;
      }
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
    customer: {
      findUnique: async () => ({ ...state.customer }),
    },
    loan: {
      findFirst: vi.fn(async () => null),
      findUnique: async () => ({
        ...state.loan,
        installments: [...state.installments].sort((a, b) => a.sequence - b.sequence).map((i) => ({ ...i })),
        interestPeriods: [...state.interestPeriods].sort((a, b) => a.sequence - b.sequence).map((p) => ({ ...p })),
        customer: { ...state.customer },
      }),
      findMany: vi.fn(async () => [
        {
          ...state.loan,
          interestPeriods: [...state.interestPeriods].sort((a, b) => a.sequence - b.sequence).map((p) => ({ ...p })),
          payments: state.payments.filter((p) => p.status === "POSTED"),
        },
      ]),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.loan, data);
        return { ...state.loan };
      },
    },
    installment: {
      findMany: async () => [...state.installments],
      update: async ({ where, data }: { where: { id: string }; data: Partial<(typeof state.installments)[number]> }) => {
        const inst = state.installments.find((i) => i.id === where.id);
        if (inst) Object.assign(inst, data);
        return inst;
      },
    },
    interestPeriod: {
      findMany: async () => [...state.interestPeriods].sort((a, b) => a.sequence - b.sequence),
      createMany: async ({
        data,
      }: {
        data: Array<Omit<(typeof state.interestPeriods)[number], "id">>;
      }) => {
        for (const row of data) {
          state.periodSeq += 1;
          state.interestPeriods.push({ ...row, id: `ip_${state.periodSeq}` });
        }
        return { count: data.length };
      },
      deleteMany: async ({
        where,
      }: {
        where?: { dueDate?: { gt?: Date }; paidAmount?: { lte?: number } };
      }) => {
        const before = state.interestPeriods.length;
        state.interestPeriods = state.interestPeriods.filter((p) => {
          const gtMatch = where?.dueDate?.gt ? p.dueDate.getTime() > where.dueDate.gt.getTime() : true;
          const paidMatch = where?.paidAmount?.lte !== undefined ? Number(p.paidAmount) <= where.paidAmount.lte : true;
          return !(gtMatch && paidMatch);
        });
        return { count: before - state.interestPeriods.length };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<(typeof state.interestPeriods)[number]> }) => {
        const p = state.interestPeriods.find((x) => x.id === where.id);
        if (p) Object.assign(p, data);
        return p;
      },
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
            interestPeriods: state.interestPeriods.map((ip) => ({ ...ip })),
          },
          customer: { ...state.customer },
          reversal: state.reversals.find((r) => r.paymentId === p.id) ?? null,
        };
      },
      findMany: async ({ where }: { where?: { status?: string; id?: { not?: string } } }) =>
        state.payments.filter(
          (p) =>
            (!where?.status || p.status === where.status) &&
            (!where?.id?.not || p.id !== where.id.not),
        ),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.paymentSeq += 1;
        const created = {
          ...(data as (typeof state.payments)[number]),
          id: `pay_${state.paymentSeq}`,
          seq: state.paymentSeq,
          status: "POSTED" as const,
          allocations: [],
          interestAllocations: [],
        };
        state.payments.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<(typeof state.payments)[number]> }) => {
        const p = state.payments.find((x) => x.id === where.id);
        if (p) Object.assign(p, data);
        return p;
      },
    },
    paymentAllocation: {
      createMany: async ({ data }: { data: Array<{ paymentId: string; installmentId: string; amount: string }> }) => {
        for (const row of data) {
          const p = state.payments.find((x) => x.id === row.paymentId);
          if (p) p.allocations.push(row);
        }
        return { count: data.length };
      },
    },
    interestAllocation: {
      create: async ({ data }: { data: { paymentId: string; interestPeriodId: string; amount: string } }) => {
        const p = state.payments.find((x) => x.id === data.paymentId);
        if (p) p.interestAllocations.push(data);
        return data;
      },
    },
    paymentReversal: {
      create: async ({ data }: { data: { paymentId: string; amount: string; reason: string; reversedById: string } }) => {
        state.reversals.push(data);
        return data;
      },
    },
    auditLog: {
      create: async ({ data }: { data: { action: string; entityId: string; summary: string } }) => {
        state.audits.push(data);
        return data;
      },
    },
  });

  const base = makeTx();
  return {
    ...actual,
    prisma: {
      ...base,
      $transaction: async (fn: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) => {
        if (mocks.failFirstTxWithP2034) {
          mocks.failFirstTxWithP2034 = false;
          const conflictErr = new Error("Transaction failed due to a write conflict or a deadlock. Please retry your transaction.") as Error & {
            code: string;
          };
          conflictErr.code = "P2034";
          throw conflictErr;
        }
        return fn(makeTx());
      },
    },
  };
});

import { recordPayment, voidPayment, getPaymentDetail } from "@/lib/services/payments";
import { createLoan } from "@/lib/services/loans";
import { clearStatusSyncCache, syncInstallmentStatuses } from "@/lib/services/status-sync";
import { runWithDbContext } from "@/lib/db-context";
import { FeatureDisabledError } from "@/lib/errors";

describe("Phase 1 Service-Level Payment Concurrency, Horizon & Category Flags", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    clearStatusSyncCache();
  });

  it("restores full installment & loan state on payment + void round-trip", async () => {
    const pay = await recordPayment(
      {
        loanId: "loan_p1",
        amount: "3000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "UPI",
        idempotencyKey: "roundtrip-001",
      },
      "admin_1",
    );
    expect(pay.ok).toBe(true);
    if (!pay.ok) return;
    expect(pay.completed).toBe(true);
    expect(pay.outstandingAfter).toBe("0.00");
    expect(state.loan.status).toBe("COMPLETED");
    expect(state.installments.every((i) => i.status === "PAID" && i.paidAmount === "1500.00")).toBe(true);
    expect(state.forUpdateCalls).toBeGreaterThanOrEqual(1);

    const voidRes = await voidPayment(pay.paymentId, "Entered by mistake", "admin_1");
    expect(voidRes.ok).toBe(true);
    expect(state.loan.status).toBe("ACTIVE");
    expect(state.loan.closedAt).toBeNull();
    expect(state.installments[0]?.paidAmount).toBe("0.00");
    expect(state.installments[0]?.status).toBe("DUE_TODAY");
    expect(state.installments[1]?.paidAmount).toBe("0.00");
    expect(state.installments[1]?.status).toBe("UPCOMING");
  });

  it("retries P2034 serialization conflict and deduplicates idempotent submissions cleanly", async () => {
    mocks.failFirstTxWithP2034 = true;

    const first = await recordPayment(
      {
        loanId: "loan_p1",
        amount: "1500.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "idem-concurrent-001",
      },
      "admin_1",
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.duplicate).toBe(false);
    expect(first.outstandingAfter).toBe("1500.00");

    // Second submission with same idempotencyKey returns duplicate=true without double-charging
    const second = await recordPayment(
      {
        loanId: "loan_p1",
        amount: "1500.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "idem-concurrent-001",
      },
      "admin_1",
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.duplicate).toBe(true);
    expect(second.paymentId).toBe(first.paymentId);
    expect(state.payments).toHaveLength(1);
    expect(state.installments[0]?.paidAmount).toBe("1500.00");
  });

  it("auto-extends an active 105-day Daily Run Vatti loan during status-sync and accepts day 105 interest payment", async () => {
    const today = getIndiaTodayISO();
    const startDate = addDaysISO(today, -104); // Day 105 today
    state.loan.category = "WEEKLY_RUN_VATI";
    state.loan.frequency = "DAILY";
    state.loan.nominalAmount = "50000.00";
    state.loan.totalRepayment = "50000.00";
    state.loan.interestRate = "0.500";
    state.loan.startDate = isoToUtcMidnight(startDate);
    state.loan.installmentCount = 90;

    const initial = buildWeeklyInterestSchedule({
      startDate,
      principal: "50000",
      rate: "0.5",
      frequency: "DAILY",
    });
    state.interestPeriods = initial.rows.map((r, idx) => ({
      id: `ip_${idx + 1}`,
      loanId: state.loan.id,
      sequence: r.sequence,
      fromDate: isoToUtcMidnight(r.fromDate),
      dueDate: isoToUtcMidnight(r.dueDate),
      principalBase: r.principalBase,
      interestRate: r.interestRate,
      scheduledAmount: r.scheduledAmount,
      paidAmount: "0.00",
      status: "OVERDUE",
    }));
    state.periodSeq = 90;

    await syncInstallmentStatuses(today);
    // 90 initial + 15 elapsed (days 91..105) + 30 buffer = 135 periods
    expect(state.interestPeriods.length).toBe(135);
    expect(state.loan.installmentCount).toBe(135);

    // Collect full 105 days of interest (105 * ₹250 = ₹26,250)
    const pay = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "26250.00",
        interestAmount: "26250.00",
        principalAmount: "0.00",
        paymentType: "INTEREST_ONLY",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "rv-day105-001",
      },
      "admin_1",
    );
    expect(pay.ok).toBe(true);
    if (!pay.ok) return;
    expect(pay.outstandingAfter).toBe("50000.00");
    expect(state.interestPeriods[104]?.paidAmount).toBe("250.00");
    expect(state.interestPeriods[104]?.status).toBe("PAID");
    expect(state.interestPeriods[105]?.paidAmount).toBe("0.00");
  });

  it("blocks new loan creation when category is disabled while allowing collect, void & receipt on active loans", async () => {
    mocks.getActiveClientMetadataMock.mockResolvedValue({
      id: "client_disabled_thav",
      status: "ACTIVE",
      enableThavanai: false,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
    });

    await runWithDbContext({ isDemo: false, clientId: "client_disabled_thav" }, async () => {
      // Creating a new THAVANAI loan must be blocked
      await expect(
        createLoan(
          {
            customerId: "cus_1",
            category: "THAVANAI",
            nominalAmount: "3000",
            deductionAmount: "0",
            totalRepayment: "3000",
            installmentAmount: "1500",
            frequency: "WEEKLY",
            startDate: getIndiaTodayISO(),
            firstDueDate: getIndiaTodayISO(),
            activate: true,
          },
          "admin_1",
        ),
      ).rejects.toBeInstanceOf(FeatureDisabledError);

      // Collecting, reading receipt detail, and voiding on an already-active THAVANAI loan must still work
      const pay = await recordPayment(
        {
          loanId: "loan_p1",
          amount: "1500.00",
          paidAt: indiaDateTimeInputNow(),
          mode: "CASH",
          idempotencyKey: "disabled-cat-collect-001",
        },
        "admin_1",
      );
      expect(pay.ok).toBe(true);
      if (!pay.ok) return;

      const receipt = await getPaymentDetail(pay.paymentId);
      expect(receipt?.payment.receiptNumber).toBe(pay.receiptNumber);

      const voided = await voidPayment(pay.paymentId, "Entered by mistake", "admin_1");
      expect(voided.ok).toBe(true);
    });
  });
});
