import { beforeEach, describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import { addDaysISO, getIndiaTodayISO, indiaDateTimeInputNow, isoToUtcMidnight } from "@/lib/dates";

type MockPeriod = {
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
  interestAllocations: { paymentId: string; interestPeriodId: string; amount: string }[];
};

const state = vi.hoisted(() => ({
  loan: {
    id: "loan_rv_1",
    seq: 10,
    reference: "TM-RV2026-00010",
    customerId: "cus_1",
    category: "WEEKLY_RUN_VATI" as "MONTHLY_VATTI" | "WEEKLY_RUN_VATI",
    nominalAmount: "10000.00",
    deductionAmount: "0.00",
    netDisbursed: "10000.00",
    totalRepayment: "10000.00",
    installmentAmount: "0.00",
    installmentCount: 4,
    frequency: "WEEKLY" as "DAILY" | "WEEKLY" | "MONTHLY",
    startDate: new Date("2026-01-01T00:00:00.000Z"),
    firstDueDate: null as Date | null,
    disbursementDate: new Date("2026-01-01T00:00:00.000Z"),
    interestRate: "2.000",
    interestType: "FLAT_SIMPLE" as "FLAT_SIMPLE" | "REDUCING_BALANCE",
    collectionDay: 0 as number | null,
    maturityDate: null as Date | null,
    status: "ACTIVE" as "DRAFT" | "ACTIVE" | "COMPLETED" | "CANCELLED" | "WRITTEN_OFF",
    notes: null as string | null,
    terms: null as string | null,
    closedAt: null as Date | null,
  },
  customer: { id: "cus_1", fullName: "R. Anitha", mobile: "9655434567", code: "TM-C0003" },
  periods: [] as MockPeriod[],
  payments: [] as MockPayment[],
  interestAllocations: [] as { id: string; paymentId: string; interestPeriodId: string; amount: string }[],
  reversals: [] as { paymentId: string; amount: string; reason: string; reversedById: string }[],
  audits: [] as { action: string; entityId: string; summary: string; metadata?: unknown }[],
  paymentSeq: 0,
  periodSeq: 0,
}));

function resetState() {
  const today = getIndiaTodayISO();
  const startIso = addDaysISO(today, -14);
  const due1 = addDaysISO(today, -7); // overdue / accrued
  const due2 = today; // due today / accrued
  const due3 = addDaysISO(today, 7); // future unaccrued
  const due4 = addDaysISO(today, 14); // future unaccrued

  state.loan.category = "WEEKLY_RUN_VATI";
  state.loan.frequency = "WEEKLY";
  state.loan.nominalAmount = "10000.00";
  state.loan.totalRepayment = "10000.00";
  state.loan.installmentCount = 4;
  state.loan.startDate = isoToUtcMidnight(startIso);
  state.loan.interestRate = "2.000";
  state.loan.interestType = "FLAT_SIMPLE";
  state.loan.collectionDay = state.loan.startDate.getUTCDay();
  state.loan.status = "ACTIVE";
  state.loan.closedAt = null;

  state.periods = [
    {
      id: "ip_1",
      loanId: state.loan.id,
      sequence: 1,
      fromDate: isoToUtcMidnight(startIso),
      dueDate: isoToUtcMidnight(due1),
      principalBase: "10000.00",
      interestRate: "2.000",
      scheduledAmount: "200.00",
      paidAmount: "0.00",
      status: "OVERDUE",
    },
    {
      id: "ip_2",
      loanId: state.loan.id,
      sequence: 2,
      fromDate: isoToUtcMidnight(due1),
      dueDate: isoToUtcMidnight(due2),
      principalBase: "10000.00",
      interestRate: "2.000",
      scheduledAmount: "200.00",
      paidAmount: "0.00",
      status: "DUE_TODAY",
    },
    {
      id: "ip_3",
      loanId: state.loan.id,
      sequence: 3,
      fromDate: isoToUtcMidnight(due2),
      dueDate: isoToUtcMidnight(due3),
      principalBase: "10000.00",
      interestRate: "2.000",
      scheduledAmount: "200.00",
      paidAmount: "0.00",
      status: "UPCOMING",
    },
    {
      id: "ip_4",
      loanId: state.loan.id,
      sequence: 4,
      fromDate: isoToUtcMidnight(due3),
      dueDate: isoToUtcMidnight(due4),
      principalBase: "10000.00",
      interestRate: "2.000",
      scheduledAmount: "200.00",
      paidAmount: "0.00",
      status: "UPCOMING",
    },
  ];
  state.payments = [];
  state.interestAllocations = [];
  state.reversals = [];
  state.audits = [];
  state.paymentSeq = 0;
  state.periodSeq = 4;
}

vi.mock("@/lib/services/status-sync", () => ({
  syncInstallmentStatuses: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");

  const makeClient = () => ({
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
    loan: {
      count: async () => 1,
      aggregate: async () => ({
        _sum: {
          totalRepayment: state.loan.totalRepayment,
          netDisbursed: state.loan.netDisbursed,
          nominalAmount: state.loan.nominalAmount,
        },
      }),
      groupBy: async () => [{ status: state.loan.status, _count: { _all: 1 } }],
      findMany: async ({ select }: { select?: { interestPeriods?: { where?: { dueDate?: { lte?: Date } } } } }) => {
        const lte = select?.interestPeriods?.where?.dueDate?.lte;
        const periods = lte
          ? state.periods.filter((p) => p.dueDate.getTime() <= lte.getTime())
          : [...state.periods];
        return [
          {
            ...state.loan,
            customer: { ...state.customer },
            installments: [],
            interestPeriods: periods.map((p) => ({ ...p })),
          },
        ];
      },
      findUnique: async () => ({
        ...state.loan,
        installments: [],
        interestPeriods: [...state.periods].sort((a, b) => a.sequence - b.sequence).map((p) => ({ ...p })),
        customer: { ...state.customer },
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.loan, data);
        return { ...state.loan };
      },
    },
    interestPeriod: {
      findMany: async () =>
        [...state.periods].sort((a, b) => a.sequence - b.sequence).map((p) => ({ ...p })),
      createMany: async ({ data }: { data: Omit<MockPeriod, "id">[] }) => {
        for (const row of data) {
          state.periodSeq += 1;
          state.periods.push({ ...row, id: `ip_${state.periodSeq}` });
        }
        return { count: data.length };
      },
      deleteMany: async ({
        where,
      }: {
        where?: { loanId?: string; dueDate?: { gt?: Date }; paidAmount?: { lte?: number } };
      }) => {
        const before = state.periods.length;
        state.periods = state.periods.filter((p) => {
          if (where?.loanId && p.loanId !== where.loanId) return true;
          const gtMatch = where?.dueDate?.gt ? p.dueDate.getTime() > where.dueDate.gt.getTime() : true;
          const paidMatch = where?.paidAmount?.lte !== undefined ? Number(p.paidAmount) <= where.paidAmount.lte : true;
          return !(gtMatch && paidMatch);
        });
        return { count: before - state.periods.length };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MockPeriod> }) => {
        const p = state.periods.find((x) => x.id === where.id);
        if (p) Object.assign(p, data);
        return p;
      },
    },
    interestAllocation: {
      create: async ({ data }: { data: { paymentId: string; interestPeriodId: string; amount: string } }) => {
        const row = { id: `ia_${state.interestAllocations.length + 1}`, ...data };
        state.interestAllocations.push(row);
        const p = state.payments.find((x) => x.id === data.paymentId);
        if (p) p.interestAllocations.push(data);
        return row;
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
            installments: [],
            interestPeriods: [...state.periods].map((ip) => ({ ...ip })),
          },
          customer: { ...state.customer },
          reversal: state.reversals.find((r) => r.paymentId === p.id) ?? null,
          allocations: [],
        };
      },
      findMany: async ({ where }: { where?: { loanId?: string; status?: string; id?: { not: string } } }) =>
        state.payments.filter(
          (p) =>
            (!where?.loanId || p.loanId === where.loanId) &&
            (!where?.status || p.status === where.status) &&
            (!where?.id?.not || p.id !== where.id.not),
        ),
      aggregate: async () => {
        const total = state.payments
          .filter((p) => p.status === "POSTED")
          .reduce((acc, p) => acc + Number(p.amount), 0);
        return { _sum: { amount: total.toFixed(2) } };
      },
      groupBy: async () => {
        const posted = state.payments.filter((p) => p.status === "POSTED");
        if (!posted.length) return [];
        const total = posted.reduce((acc, p) => acc + Number(p.amount), 0);
        const prin = posted.reduce((acc, p) => acc + Number(p.principalAmount), 0);
        const intl = posted.reduce((acc, p) => acc + Number(p.interestAmount), 0);
        return [
          {
            loanId: state.loan.id,
            _sum: { amount: total.toFixed(2), principalAmount: prin.toFixed(2), interestAmount: intl.toFixed(2) },
          },
        ];
      },
      create: async ({
        data,
      }: {
        data: Omit<MockPayment, "id" | "seq" | "status" | "interestAllocations">;
      }) => {
        state.paymentSeq += 1;
        const created: MockPayment = {
          ...data,
          id: `pay_${state.paymentSeq}`,
          seq: state.paymentSeq,
          status: "POSTED",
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
    paymentReversal: {
      create: async ({
        data,
      }: {
        data: { paymentId: string; amount: string; reason: string; reversedById: string };
      }) => {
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
  });

  const client = makeClient();
  return {
    ...actual,
    prisma: {
      ...client,
      $transaction: async (fn: (tx: ReturnType<typeof makeClient>) => Promise<unknown>) => fn(makeClient()),
    },
    withDbRetry: (op: () => Promise<unknown>) => op(),
  };
});

import { recordPayment, voidPayment } from "@/lib/services/payments";
import { listLoans, updateLoan } from "@/lib/services/loans";

describe("Vatti / Run Vati closure fix, 4-week advance allocation, and listLoans alignment", () => {
  beforeEach(() => {
    resetState();
    vi.clearAllMocks();
  });

  it("aligns listLoans item and summary outstanding with accrued interest only (dueDate <= today)", async () => {
    const res = await listLoans({ category: "WEEKLY_RUN_VATI" });
    // Principal ₹10,000 + 2 accrued periods (2 × ₹200 = ₹400) = ₹10,400.00 (ignores 2 future periods)
    expect(res.items[0]?.outstanding).toBe("10400.00");
    expect(res.summary.totalOutstanding).toBe("10400.00");
  });

  it("allocates 4-week Run Vati advance interest across sequential periods without reducing principal", async () => {
    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "800.00",
        interestAmount: "800.00",
        principalAmount: "0.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "rv-4wk-001",
      },
      "admin_1",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.completed).toBe(false);
    expect(res.outstandingAfter).toBe("10000.00");
    expect(state.loan.status).toBe("ACTIVE");
    expect(state.periods.slice(0, 4).every((p) => p.paidAmount === "200.00" && p.status === "PAID")).toBe(true);
  });

  it("closes loan as COMPLETED when principal + accrued interest (dueDate <= today) are paid, removes future placeholder periods, and restores them if voided", async () => {
    // Pay full principal (₹10,000) + accrued interest up to today (₹400), ignoring future periods #3 and #4
    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "10400.00",
        interestAmount: "400.00",
        principalAmount: "10000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "rv-close-001",
      },
      "admin_1",
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.completed).toBe(true);
    expect(res.outstandingAfter).toBe("0.00");
    expect(state.loan.status).toBe("COMPLETED");
    expect(state.loan.closedAt).not.toBeNull();
    // Future unaccrued placeholder periods (#3, #4) were removed
    expect(state.periods.map((p) => p.sequence)).toEqual([1, 2]);
    expect(state.periods.every((p) => p.status === "PAID")).toBe(true);

    // Voiding the closing payment reopens the loan and restores future placeholder periods
    const voidRes = await voidPayment(res.paymentId, "Entered on wrong loan account", "admin_1");
    expect(voidRes.ok).toBe(true);
    expect(state.loan.status).toBe("ACTIVE");
    expect(state.loan.closedAt).toBeNull();
    // The original 4 periods are restored (the rolling buffer may add more ahead).
    expect(state.periods.slice(0, 4).map((p) => p.sequence)).toEqual([1, 2, 3, 4]);
    expect(state.periods[0]?.paidAmount).toBe("0.00");
    expect(state.periods[1]?.paidAmount).toBe("0.00");
  });

  it("supports Daily Run Vati 30-day advance interest, closure, and void reopening with +1 day schedules", async () => {
    const today = getIndiaTodayISO();
    const startIso = addDaysISO(today, -1);
    state.loan.frequency = "DAILY";
    state.loan.nominalAmount = "100000.00";
    state.loan.totalRepayment = "100000.00";
    state.loan.interestRate = "0.500";
    state.loan.interestType = "FLAT_SIMPLE";
    state.loan.collectionDay = null;
    state.loan.startDate = isoToUtcMidnight(startIso);
    state.loan.installmentCount = 4;

    state.periods = [1, 2, 3, 4].map((seq) => {
      const fromIso = addDaysISO(startIso, seq - 1);
      const dueIso = fromIso;
      return {
        id: `ip_d_${seq}`,
        loanId: state.loan.id,
        sequence: seq,
        fromDate: isoToUtcMidnight(fromIso),
        dueDate: isoToUtcMidnight(dueIso),
        principalBase: "100000.00",
        interestRate: "0.500",
        scheduledAmount: "500.00",
        paidAmount: "0.00",
        status: dueIso < today ? "OVERDUE" : dueIso === today ? "DUE_TODAY" : "UPCOMING",
      };
    });

    // Advance 3-day interest (₹1,500) on 2 accrued + 1 future day
    const advRes = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "1500.00",
        interestAmount: "1500.00",
        principalAmount: "0.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "rv-daily-adv-001",
      },
      "admin_1",
    );
    expect(advRes.ok).toBe(true);
    expect(state.loan.status).toBe("ACTIVE");
    expect(state.periods.slice(0, 3).every((p) => p.paidAmount === "500.00" && p.status === "PAID")).toBe(true);
    expect(state.periods[3]?.paidAmount).toBe("0.00");

    // Pay full principal (₹1,00,000) to close loan; period #4 (tomorrow) should be deleted
    const closeRes = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "100000.00",
        interestAmount: "0.00",
        principalAmount: "100000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "rv-daily-close-001",
      },
      "admin_1",
    );
    expect(closeRes.ok).toBe(true);
    if (!closeRes.ok) return;
    expect(closeRes.completed).toBe(true);
    expect(state.loan.status).toBe("COMPLETED");
    expect(state.periods.map((p) => p.sequence)).toEqual([1, 2, 3]);

    // Void closing payment -> reopens loan and restores daily future periods (+1 day each)
    const voidRes = await voidPayment(closeRes.paymentId, "Wrong customer selected", "admin_1");
    expect(voidRes.ok).toBe(true);
    expect(state.loan.status).toBe("ACTIVE");
    expect(state.periods.slice(0, 4).map((p) => p.sequence)).toEqual([1, 2, 3, 4]);
    expect(state.periods[2]?.dueDate.toISOString().slice(0, 10)).toBe(addDaysISO(startIso, 2));
    expect(state.periods[3]?.dueDate.toISOString().slice(0, 10)).toBe(addDaysISO(startIso, 3));
  });

  it("recalculates future Daily Run Vati interest on REDUCING_BALANCE after partial principal payment", async () => {
    const today = getIndiaTodayISO();
    const startIso = addDaysISO(today, -1);
    state.loan.frequency = "DAILY";
    state.loan.nominalAmount = "100000.00";
    state.loan.totalRepayment = "100000.00";
    state.loan.interestRate = "0.500";
    state.loan.interestType = "REDUCING_BALANCE";
    state.loan.collectionDay = null;
    state.loan.startDate = isoToUtcMidnight(startIso);
    state.loan.installmentCount = 2;

    state.periods = [
      {
        id: "ip_rb_1",
        loanId: state.loan.id,
        sequence: 1,
        fromDate: isoToUtcMidnight(startIso),
        dueDate: isoToUtcMidnight(today),
        principalBase: "100000.00",
        interestRate: "0.500",
        scheduledAmount: "500.00",
        paidAmount: "0.00",
        status: "DUE_TODAY",
      },
      {
        id: "ip_rb_2",
        loanId: state.loan.id,
        sequence: 2,
        fromDate: isoToUtcMidnight(today),
        dueDate: isoToUtcMidnight(addDaysISO(today, 1)),
        principalBase: "100000.00",
        interestRate: "0.500",
        scheduledAmount: "500.00",
        paidAmount: "0.00",
        status: "UPCOMING",
      },
    ];

    // Repay ₹500 accrued interest + ₹40,000 principal -> remaining principal = ₹60,000 -> future daily interest = ₹300.00
    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "40500.00",
        interestAmount: "500.00",
        principalAmount: "40000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "rv-daily-rb-001",
      },
      "admin_1",
    );
    expect(res.ok).toBe(true);
    expect(state.periods[0]?.scheduledAmount).toBe("500.00");
    expect(state.periods[1]?.principalBase).toBe("60000.00");
    expect(state.periods[1]?.scheduledAmount).toBe("300.00");
  });
});

function configureMonthlyVatti() {
  const today = getIndiaTodayISO();
  state.loan.category = "MONTHLY_VATTI";
  state.loan.frequency = "MONTHLY";
  state.loan.nominalAmount = "100000.00";
  state.loan.totalRepayment = "100000.00";
  state.loan.installmentCount = 3;
  state.loan.startDate = isoToUtcMidnight(addDaysISO(today, -60));
  state.loan.interestRate = "3.000";
  state.loan.interestType = "FLAT_SIMPLE";
  state.loan.collectionDay = null;
  state.loan.status = "ACTIVE";
  state.loan.closedAt = null;
  state.periods = [
    {
      id: "ip_m1",
      loanId: state.loan.id,
      sequence: 1,
      fromDate: isoToUtcMidnight(addDaysISO(today, -60)),
      dueDate: isoToUtcMidnight(addDaysISO(today, -30)),
      principalBase: "100000.00",
      interestRate: "3.000",
      scheduledAmount: "3000.00",
      paidAmount: "0.00",
      status: "OVERDUE",
    },
    {
      id: "ip_m2",
      loanId: state.loan.id,
      sequence: 2,
      fromDate: isoToUtcMidnight(addDaysISO(today, -30)),
      dueDate: isoToUtcMidnight(today),
      principalBase: "100000.00",
      interestRate: "3.000",
      scheduledAmount: "3000.00",
      paidAmount: "0.00",
      status: "DUE_TODAY",
    },
    {
      id: "ip_m3",
      loanId: state.loan.id,
      sequence: 3,
      fromDate: isoToUtcMidnight(today),
      dueDate: isoToUtcMidnight(addDaysISO(today, 30)),
      principalBase: "100000.00",
      interestRate: "3.000",
      scheduledAmount: "3000.00",
      paidAmount: "0.00",
      status: "UPCOMING",
    },
  ];
  state.periodSeq = 3;
}

function configureWeeklyRunVati() {
  const today = getIndiaTodayISO();
  state.loan.category = "WEEKLY_RUN_VATI";
  state.loan.frequency = "WEEKLY";
  state.loan.nominalAmount = "100000.00";
  state.loan.totalRepayment = "100000.00";
  state.loan.installmentCount = 4;
  state.loan.startDate = isoToUtcMidnight(addDaysISO(today, -14));
  state.loan.interestRate = "1.000";
  state.loan.interestType = "FLAT_SIMPLE";
  state.loan.collectionDay = null;
  state.loan.status = "ACTIVE";
  state.loan.closedAt = null;
  state.periods = [1, 2, 3, 4].map((seq) => {
    const dueOffset = (seq - 2) * 7;
    return {
      id: `ip_w${seq}`,
      loanId: state.loan.id,
      sequence: seq,
      fromDate: isoToUtcMidnight(addDaysISO(today, dueOffset - 7)),
      dueDate: isoToUtcMidnight(addDaysISO(today, dueOffset)),
      principalBase: "100000.00",
      interestRate: "1.000",
      scheduledAmount: "1000.00",
      paidAmount: "0.00",
      status: dueOffset < 0 ? "OVERDUE" : dueOffset === 0 ? "DUE_TODAY" : "UPCOMING",
    };
  });
  state.periodSeq = 4;
}

describe("Vatti / Run Vati interest-only default and principal reduction", () => {
  beforeEach(() => {
    resetState();
    vi.clearAllMocks();
  });

  it("allocates a multi-month lump-sum purely to interest and never reduces principal", async () => {
    configureMonthlyVatti();

    // Skip 2 months, then pay ₹9,000 in month 3 with no explicit breakdown.
    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "9000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "mv-lump-001",
      },
      "admin_1",
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.completed).toBe(false);
    expect(res.outstandingAfter).toBe("100000.00");
    expect(state.payments[0]?.principalAmount).toBe("0.00");
    expect(state.payments[0]?.interestAmount).toBe("9000.00");
    expect(state.payments[0]?.newPrincipal).toBe("100000.00");
    expect(state.periods.slice(0, 3).map((p) => p.paidAmount)).toEqual(["3000.00", "3000.00", "3000.00"]);
    expect(state.periods.slice(0, 3).every((p) => p.status === "PAID")).toBe(true);
    expect(state.loan.status).toBe("ACTIVE");
  });

  it("reduces principal and re-bases future monthly interest to ₹2,100 on PRINCIPAL_ONLY (REDUCING_BALANCE)", async () => {
    configureMonthlyVatti();
    state.loan.interestType = "REDUCING_BALANCE";

    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "30000.00",
        paymentType: "PRINCIPAL_ONLY",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "mv-principal-001",
      },
      "admin_1",
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.completed).toBe(false);
    expect(state.payments[0]?.principalAmount).toBe("30000.00");
    expect(state.payments[0]?.interestAmount).toBe("0.00");
    expect(state.payments[0]?.newPrincipal).toBe("70000.00");

    const future = state.periods.find((p) => p.sequence === 3);
    expect(future?.principalBase).toBe("70000.00");
    expect(future?.scheduledAmount).toBe("2100.00");
    // Accrued cycles keep their original amount.
    expect(state.periods.find((p) => p.sequence === 1)?.scheduledAmount).toBe("3000.00");
  });

  it("keeps the original monthly interest on FLAT_SIMPLE after a principal reduction", async () => {
    configureMonthlyVatti();
    state.loan.interestType = "FLAT_SIMPLE";

    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "30000.00",
        paymentType: "PRINCIPAL_ONLY",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "mv-principal-flat-001",
      },
      "admin_1",
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.completed).toBe(false);
    expect(state.payments[0]?.principalAmount).toBe("30000.00");
    expect(state.payments[0]?.newPrincipal).toBe("70000.00");

    // FLAT_SIMPLE is priced on the original principal, so future cycles are unchanged.
    const future = state.periods.find((p) => p.sequence === 3);
    expect(future?.principalBase).toBe("100000.00");
    expect(future?.scheduledAmount).toBe("3000.00");
  });

  it("restores principal and future interest when the PRINCIPAL_ONLY payment is voided", async () => {
    configureMonthlyVatti();
    state.loan.interestType = "REDUCING_BALANCE";

    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "30000.00",
        paymentType: "PRINCIPAL_ONLY",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "mv-principal-void-001",
      },
      "admin_1",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(state.periods.find((p) => p.sequence === 3)?.scheduledAmount).toBe("2100.00");

    const voidRes = await voidPayment(res.paymentId, "Principal entered on wrong loan", "admin_1");
    expect(voidRes.ok).toBe(true);
    expect(state.payments[0]?.status).toBe("VOIDED");

    const future = state.periods.find((p) => p.sequence === 3);
    expect(future?.principalBase).toBe("100000.00");
    expect(future?.scheduledAmount).toBe("3000.00");

    // A subsequent interest-only payment sees the fully restored principal.
    const next = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "3000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "mv-after-void-001",
      },
      "admin_1",
    );
    expect(next.ok).toBe(true);
    expect(state.payments[1]?.previousPrincipal).toBe("100000.00");
    expect(state.payments[1]?.principalAmount).toBe("0.00");
    expect(state.payments[1]?.interestAmount).toBe("3000.00");
  });

  it("re-bases future weekly Run Vati interest to ₹700 after a ₹30,000 principal reduction", async () => {
    configureWeeklyRunVati();

    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "30000.00",
        paymentType: "PRINCIPAL_ONLY",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "rv-principal-001",
      },
      "admin_1",
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(state.payments[0]?.newPrincipal).toBe("70000.00");

    const future = state.periods.filter((p) => p.sequence >= 3);
    expect(future.length).toBeGreaterThanOrEqual(2);
    expect(future.every((p) => p.principalBase === "70000.00" && p.scheduledAmount === "700.00")).toBe(true);
  });

  it("keeps Monthly Vatti open-ended when every initial period is prepaid (13th payment)", async () => {
    configureMonthlyVatti();
    // The whole initial horizon is paid while `today` has not moved forward.
    state.periods.forEach((p) => {
      p.paidAmount = p.scheduledAmount;
      p.status = "PAID";
    });

    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "3000.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "mv-prepaid-001",
      },
      "admin_1",
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // The rolling buffer generated new unpaid periods that absorbed the payment.
    expect(state.periods.length).toBeGreaterThan(3);
    expect(state.periods.some((p) => p.sequence > 3 && p.paidAmount === "3000.00")).toBe(true);
  });

  it("keeps Run Vati open-ended when every initial period is prepaid", async () => {
    configureWeeklyRunVati();
    state.periods.forEach((p) => {
      p.paidAmount = p.scheduledAmount;
      p.status = "PAID";
    });

    const res = await recordPayment(
      {
        loanId: state.loan.id,
        amount: "200.00",
        paidAt: indiaDateTimeInputNow(),
        mode: "CASH",
        idempotencyKey: "rv-prepaid-001",
      },
      "admin_1",
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(state.periods.length).toBeGreaterThan(4);
    expect(state.periods.some((p) => p.sequence > 4 && Number(p.paidAmount) > 0)).toBe(true);
  });

  it("pays Monthly Vatti interest through 17 months and rolls into the 18th without Loan not found", async () => {
    configureMonthlyVatti();

    for (let month = 1; month <= 18; month += 1) {
      const res = await recordPayment(
        {
          loanId: state.loan.id,
          amount: "3000.00",
          paidAt: indiaDateTimeInputNow(),
          mode: "CASH",
          idempotencyKey: `mv-month-${month}`,
        },
        "admin_1",
      );
      expect(res.ok).toBe(true);
      if (!res.ok) return;

      if (month === 18) {
        expect(res.completed).toBe(false);
        expect(state.loan.status).toBe("ACTIVE");
        expect(state.payments[17]?.newPrincipal).toBe("100000.00");
      }
    }

    expect(state.periods.find((p) => p.sequence === 18)?.paidAmount).toBe("3000.00");
  });

  it("keeps every period when editing a Monthly Vatti loan after 17 paid months", async () => {
    configureMonthlyVatti();
    const startIso = addDaysISO(getIndiaTodayISO(), -60);

    state.loan.installmentCount = 17;
    // Prisma returns Decimals; the mock stores plain strings, so give this field
    // the Decimal methods updateLoan relies on.
    state.loan.interestRate = new Decimal("3.000") as unknown as string;
    state.periods = Array.from({ length: 17 }, (_, index) => {
      const seq = index + 1;
      return {
        id: `ip_edit_${seq}`,
        loanId: state.loan.id,
        sequence: seq,
        fromDate: isoToUtcMidnight(addDaysISO(startIso, (seq - 1) * 30)),
        dueDate: isoToUtcMidnight(addDaysISO(startIso, seq * 30)),
        principalBase: "100000.00",
        interestRate: "3.000",
        scheduledAmount: "3000.00",
        paidAmount: "3000.00",
        status: "PAID",
      };
    });
    state.payments = Array.from({ length: 17 }, (_, index) => ({
      id: `pay_edit_${index + 1}`,
      seq: index + 1,
      receiptNumber: `TM-R2026-9${String(index + 1).padStart(4, "0")}`,
      loanId: state.loan.id,
      customerId: state.customer.id,
      amount: "3000.00",
      principalAmount: "0.00",
      interestAmount: "3000.00",
      previousPrincipal: "100000.00",
      newPrincipal: "100000.00",
      previousInterest: "3000.00",
      newInterest: "0.00",
      paidAt: new Date(),
      mode: "CASH",
      status: "POSTED",
      notes: null,
      idempotencyKey: `edit-key-${index + 1}`,
      interestAllocations: [],
    }));

    const updated = await updateLoan(
      { loanId: state.loan.id, reason: "Corrected collection day", collectionDay: "7" },
      "admin_1",
    );

    expect(updated.id).toBe(state.loan.id);
    // The rebuilt schedule must keep the full history, not truncate to 12 periods.
    expect(state.periods.length).toBe(17);
    expect(state.periods.every((p) => p.paidAmount === "3000.00")).toBe(true);
    expect(state.loan.status).toBe("ACTIVE");
  });
});
