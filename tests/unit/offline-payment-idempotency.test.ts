import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { addDaysISO, getIndiaTodayISO, isoToUtcMidnight } from "@/lib/dates";
import { buildMonthlyInterestSchedule } from "@/lib/vatti-engine";

type PaymentRow = {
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
  allocations: Array<{ paymentId: string; installmentId: string; amount: string }>;
  interestAllocations: Array<{ paymentId: string; interestPeriodId: string; amount: string }>;
};

const tenantStore = vi.hoisted(() => ({
  activeTenant: "A" as "A" | "B",
  failInsertOnceWithP2002: false,
  tenants: {
    A: {
      loan: {
        id: "loan_a1",
        seq: 1,
        reference: "TM-L2026-00001",
        customerId: "cus_a1",
        category: "THAVANAI" as "THAVANAI" | "MONTHLY_VATTI",
        nominalAmount: "3000.00",
        deductionAmount: "0.00",
        netDisbursed: "3000.00",
        totalRepayment: "3000.00",
        installmentAmount: "1500.00",
        installmentCount: 2,
        frequency: "WEEKLY" as "WEEKLY" | "MONTHLY",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        firstDueDate: new Date("2026-01-01T00:00:00.000Z"),
        disbursementDate: new Date("2026-01-01T00:00:00.000Z"),
        interestRate: null as string | null,
        interestType: "FLAT_SIMPLE" as const,
        collectionDay: null as number | null,
        maturityDate: null as Date | null,
        status: "ACTIVE" as "ACTIVE" | "COMPLETED",
        closedAt: null as Date | null,
      },
      customer: { id: "cus_a1", fullName: "S. Kumar", mobile: "9876543210", code: "TM-C0001" },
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
      payments: [] as PaymentRow[],
      paymentSeq: 0,
      audits: [] as Array<{ action: string }>,
    },
    B: {
      loan: {
        id: "loan_b1",
        seq: 1,
        reference: "GS-L2026-00001",
        customerId: "cus_b1",
        category: "THAVANAI" as "THAVANAI" | "MONTHLY_VATTI",
        nominalAmount: "4000.00",
        deductionAmount: "0.00",
        netDisbursed: "4000.00",
        totalRepayment: "4000.00",
        installmentAmount: "2000.00",
        installmentCount: 2,
        frequency: "WEEKLY" as "WEEKLY" | "MONTHLY",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        firstDueDate: new Date("2026-01-01T00:00:00.000Z"),
        disbursementDate: new Date("2026-01-01T00:00:00.000Z"),
        interestRate: null as string | null,
        interestType: "FLAT_SIMPLE" as const,
        collectionDay: null as number | null,
        maturityDate: null as Date | null,
        status: "ACTIVE" as "ACTIVE" | "COMPLETED",
        closedAt: null as Date | null,
      },
      customer: { id: "cus_b1", fullName: "M. Raja", mobile: "9876543211", code: "GS-C0001" },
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
      payments: [] as PaymentRow[],
      paymentSeq: 0,
      audits: [] as Array<{ action: string }>,
    },
  },
}));

function activeState() {
  return tenantStore.tenants[tenantStore.activeTenant];
}

function resetStores() {
  tenantStore.activeTenant = "A";
  tenantStore.failInsertOnceWithP2002 = false;
  const today = getIndiaTodayISO();

  for (const key of ["A", "B"] as const) {
    const t = tenantStore.tenants[key];
    t.loan.category = "THAVANAI";
    t.loan.frequency = "WEEKLY";
    t.loan.nominalAmount = key === "A" ? "3000.00" : "4000.00";
    t.loan.netDisbursed = t.loan.nominalAmount;
    t.loan.totalRepayment = t.loan.nominalAmount;
    t.loan.installmentAmount = key === "A" ? "1500.00" : "2000.00";
    t.loan.installmentCount = 2;
    t.loan.interestRate = null;
    t.loan.status = "ACTIVE";
    t.loan.startDate = new Date("2026-01-01T00:00:00.000Z");
    t.installments = [
      {
        id: `${key}_i1`,
        loanId: t.loan.id,
        sequence: 1,
        dueDate: isoToUtcMidnight(today),
        scheduledAmount: t.loan.installmentAmount,
        paidAmount: "0.00",
        status: "DUE_TODAY",
      },
      {
        id: `${key}_i2`,
        loanId: t.loan.id,
        sequence: 2,
        dueDate: isoToUtcMidnight(addDaysISO(today, 7)),
        scheduledAmount: t.loan.installmentAmount,
        paidAmount: "0.00",
        status: "UPCOMING",
      },
    ];
    t.interestPeriods = [];
    t.payments = [];
    t.paymentSeq = 0;
    t.audits = [];
  }
}

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");

  const makeTx = () => ({
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: async (_strings: TemplateStringsArray, id: string) => {
      const s = activeState();
      return id === s.loan.id ? [{ id: s.loan.id, status: s.loan.status, category: s.loan.category }] : [];
    },
    loan: {
      findUnique: async () => {
        const s = activeState();
        return {
          ...s.loan,
          installments: [...s.installments].map((i) => ({ ...i })),
          interestPeriods: [...s.interestPeriods].map((ip) => ({ ...ip })),
          customer: { ...s.customer },
        };
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        const s = activeState();
        Object.assign(s.loan, data);
        return { ...s.loan };
      },
    },
    installment: {
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = activeState();
        const inst = s.installments.find((i) => i.id === where.id);
        if (inst) Object.assign(inst, data);
        return inst;
      },
    },
    interestPeriod: {
      findMany: async () => [...activeState().interestPeriods],
      createMany: async () => ({ count: 0 }),
      deleteMany: async () => ({ count: 0 }),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = activeState();
        const ip = s.interestPeriods.find((p) => p.id === where.id);
        if (ip) Object.assign(ip, data);
        return ip;
      },
    },
    payment: {
      findUnique: async ({ where }: { where: { id?: string; idempotencyKey?: string } }) => {
        const s = activeState();
        const p = where.id
          ? s.payments.find((x) => x.id === where.id)
          : s.payments.find((x) => x.idempotencyKey === where.idempotencyKey);
        if (!p) return null;
        return {
          ...p,
          loan: {
            ...s.loan,
            installments: s.installments.map((i) => ({ ...i })),
            interestPeriods: s.interestPeriods.map((ip) => ({ ...ip })),
          },
          customer: { ...s.customer },
          reversal: null,
        };
      },
      findMany: async ({ where }: { where?: { status?: string } }) =>
        activeState().payments.filter((p) => !where?.status || p.status === where.status),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const s = activeState();
        if (tenantStore.failInsertOnceWithP2002) {
          tenantStore.failInsertOnceWithP2002 = false;
          // Simulate concurrent request already inserted this key right before commit
          s.paymentSeq += 1;
          s.payments.push({
            ...(data as PaymentRow),
            id: `pay_${tenantStore.activeTenant}_${s.paymentSeq}`,
            seq: s.paymentSeq,
            receiptNumber: `TM-R2026-000${s.paymentSeq}`,
            status: "POSTED",
            allocations: [],
            interestAllocations: [],
          });
          throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
            code: "P2002",
            clientVersion: "6.19.3",
          });
        }
        s.paymentSeq += 1;
        const created: PaymentRow = {
          ...(data as PaymentRow),
          id: `pay_${tenantStore.activeTenant}_${s.paymentSeq}`,
          seq: s.paymentSeq,
          status: "POSTED",
          allocations: [],
          interestAllocations: [],
        };
        s.payments.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const s = activeState();
        const p = s.payments.find((x) => x.id === where.id);
        if (p) Object.assign(p, data);
        return p;
      },
    },
    paymentAllocation: {
      createMany: async ({ data }: { data: Array<{ paymentId: string; installmentId: string; amount: string }> }) => {
        const s = activeState();
        for (const row of data) {
          const p = s.payments.find((x) => x.id === row.paymentId);
          if (p) p.allocations.push(row);
        }
        return { count: data.length };
      },
    },
    interestAllocation: {
      create: async ({ data }: { data: { paymentId: string; interestPeriodId: string; amount: string } }) => {
        const s = activeState();
        const p = s.payments.find((x) => x.id === data.paymentId);
        if (p) p.interestAllocations.push(data);
        return data;
      },
    },
    auditLog: {
      create: async ({ data }: { data: { action: string } }) => {
        activeState().audits.push(data);
        return data;
      },
    },
  });

  const baseClient = makeTx();
  return {
    ...actual,
    prisma: {
      ...baseClient,
      $transaction: async (fn: (tx: ReturnType<typeof makeTx>) => Promise<unknown>) => fn(makeTx()),
    },
    withDbRetry: (op: () => Promise<unknown>) => op(),
  };
});

import { recordPayment } from "@/lib/services/payments";

describe("Service-level offline payment idempotency & date validation", () => {
  beforeEach(() => {
    resetStores();
  });

  it("handles Thavanai idempotent retries (including VOIDED rows) without re-allocating", async () => {
    const key = "11111111-1111-4111-8111-111111111111";
    const payload = {
      loanId: "loan_a1",
      amount: "1500.00",
      paidAt: "2026-12-18T10:00",
      collectedAt: new Date(Date.now() - 60_000).toISOString(),
      mode: "CASH" as const,
      notes: "",
      clientMutationId: key,
      interestAmount: "0",
      principalAmount: "0",
      paymentType: "INSTALLMENT" as const,
    };

    const first = await recordPayment(payload, "admin_1");
    expect(first).toMatchObject({ ok: true, duplicate: false, alreadyProcessed: false });

    const second = await recordPayment(payload, "admin_1");
    expect(second).toMatchObject({ ok: true, duplicate: true, alreadyProcessed: true });
    if (first.ok && second.ok) {
      expect(second.paymentId).toBe(first.paymentId);
      expect(second.receiptNumber).toBe(first.receiptNumber);
    }
    expect(tenantStore.tenants.A.payments).toHaveLength(1);
    expect(tenantStore.tenants.A.installments[0]?.paidAmount).toBe("1500.00");

    // If admin later voids that payment on server, re-syncing the same key must NOT create a new payment
    tenantStore.tenants.A.payments[0]!.status = "VOIDED";
    const afterVoid = await recordPayment(payload, "admin_1");
    expect(afterVoid).toMatchObject({ ok: true, duplicate: true, alreadyProcessed: true });
    expect(tenantStore.tenants.A.payments).toHaveLength(1);
  });

  it("persists backdated paidAt when collectedAt is not provided", async () => {
    const backdatedKey = "11111111-1111-4111-8111-111111111199";
    const backdated = await recordPayment(
      {
        loanId: "loan_a1",
        amount: "500.00",
        paidAt: "2026-11-15T14:00",
        mode: "CASH" as const,
        notes: "backdated",
        clientMutationId: backdatedKey,
        interestAmount: "0",
        principalAmount: "0",
        paymentType: "INSTALLMENT" as const,
      },
      "admin_1",
    );
    expect(backdated).toMatchObject({ ok: true, duplicate: false });
    const savedBackdated = tenantStore.tenants.A.payments.find((p) => p.idempotencyKey === backdatedKey);
    expect(savedBackdated?.paidAt.toISOString()).toBe("2026-11-15T08:30:00.000Z");
  });

  it("returns IDEMPOTENCY_KEY_REUSED when same key is reused with a different amount or loanId", async () => {
    const key = "22222222-2222-4222-8222-222222222222";
    const first = await recordPayment(
      {
        loanId: "loan_a1",
        amount: "1000.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        clientMutationId: key,
        interestAmount: "0",
        principalAmount: "0",
        paymentType: "INSTALLMENT",
      },
      "admin_1",
    );
    expect(first.ok).toBe(true);

    const diffAmount = await recordPayment(
      {
        loanId: "loan_a1",
        amount: "1200.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        clientMutationId: key,
        interestAmount: "0",
        principalAmount: "0",
        paymentType: "INSTALLMENT",
      },
      "admin_1",
    );
    expect(diffAmount).toMatchObject({ ok: false, code: "IDEMPOTENCY_KEY_REUSED" });

    const diffLoan = await recordPayment(
      {
        loanId: "loan_other",
        amount: "1000.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        clientMutationId: key,
        interestAmount: "0",
        principalAmount: "0",
        paymentType: "INSTALLMENT",
      },
      "admin_1",
    );
    expect(diffLoan).toMatchObject({ ok: false, code: "IDEMPOTENCY_KEY_REUSED" });
    expect(tenantStore.tenants.A.payments).toHaveLength(1);
  });

  it("handles P2002 unique violation cleanly on concurrent double-submit", async () => {
    tenantStore.failInsertOnceWithP2002 = true;
    const key = "33333333-3333-4333-8333-333333333333";

    const res = await recordPayment(
      {
        loanId: "loan_a1",
        amount: "1500.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        clientMutationId: key,
        interestAmount: "0",
        principalAmount: "0",
        paymentType: "INSTALLMENT",
      },
      "admin_1",
    );

    expect(res).toMatchObject({ ok: true, duplicate: true, alreadyProcessed: true });
    expect(tenantStore.tenants.A.payments).toHaveLength(1);
  });

  it("supports idempotent Monthly Vatti payments and validates collectedAt against loan startDate & future", async () => {
    const tA = tenantStore.tenants.A;
    tA.loan.category = "MONTHLY_VATTI";
    tA.loan.frequency = "MONTHLY";
    tA.loan.nominalAmount = "10000.00";
    tA.loan.interestRate = "3";
    const startISO = "2026-11-01";
    tA.loan.startDate = isoToUtcMidnight(startISO);
    const sched = buildMonthlyInterestSchedule({
      startDate: startISO,
      principal: "10000.00",
      rate: "3",
      method: "FLAT_SIMPLE",
      collectionDay: 1,
      periodCount: 3,
    });
    expect(sched.ok).toBe(true);
    if (sched.ok) {
      tA.interestPeriods = sched.rows.map((r, idx) => ({
        id: `ip_${idx + 1}`,
        loanId: tA.loan.id,
        sequence: r.sequence,
        fromDate: isoToUtcMidnight(r.fromDate),
        dueDate: isoToUtcMidnight(r.dueDate),
        principalBase: r.principalBase,
        interestRate: r.interestRate,
        scheduledAmount: r.scheduledAmount,
        paidAmount: "0.00",
        status: "DUE_TODAY",
      }));
    }

    // Reject before loan startDate
    const tooEarly = await recordPayment(
      {
        loanId: tA.loan.id,
        amount: "300.00",
        paidAt: "2026-10-15T10:00",
        collectedAt: "2026-10-15T04:30:00.000Z",
        mode: "CASH",
        notes: "",
        clientMutationId: "44444444-4444-4444-8444-444444444441",
        interestAmount: "300.00",
        principalAmount: "0",
        paymentType: "INTEREST_ONLY",
      },
      "admin_1",
    );
    expect(tooEarly).toMatchObject({ ok: false, code: "PAYMENT_BEFORE_LOAN_START" });

    // Reject future date beyond tolerance
    const futureRes = await recordPayment(
      {
        loanId: tA.loan.id,
        amount: "300.00",
        paidAt: "2026-12-18T10:00",
        collectedAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        mode: "CASH",
        notes: "",
        clientMutationId: "44444444-4444-4444-8444-444444444442",
        interestAmount: "300.00",
        principalAmount: "0",
        paymentType: "INTEREST_ONLY",
      },
      "admin_1",
    );
    expect(futureRes).toMatchObject({ ok: false, code: "PAYMENT_IN_FUTURE" });

    // Valid Vatti payment + idempotent retry
    const vattiKey = "44444444-4444-4444-8444-444444444443";
    const vattiPayload = {
      loanId: tA.loan.id,
      amount: "300.00",
      paidAt: "2026-12-10T10:00",
      collectedAt: "2026-12-10T04:30:00.000Z",
      mode: "UPI" as const,
      notes: "",
      clientMutationId: vattiKey,
      interestAmount: "300.00",
      principalAmount: "0",
      paymentType: "INTEREST_ONLY" as const,
    };
    const v1 = await recordPayment(vattiPayload, "admin_1");
    const v2 = await recordPayment(vattiPayload, "admin_1");
    expect(v1).toMatchObject({ ok: true, duplicate: false });
    expect(v2).toMatchObject({ ok: true, duplicate: true, alreadyProcessed: true });
    expect(tA.payments).toHaveLength(1);
    expect(tA.interestPeriods[0]?.paidAmount).toBe("300.00");
  });

  it("never crosses tenant DB boundaries when looking up idempotency keys", async () => {
    const sharedKey = "55555555-5555-4555-8555-555555555555";

    tenantStore.activeTenant = "A";
    const resA = await recordPayment(
      {
        loanId: "loan_a1",
        amount: "1500.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        clientMutationId: sharedKey,
        interestAmount: "0",
        principalAmount: "0",
        paymentType: "INSTALLMENT",
      },
      "admin_a",
    );
    expect(resA).toMatchObject({ ok: true, duplicate: false });

    // Switch to Tenant B's isolated DB -> same key is independent and creates Tenant B's payment
    tenantStore.activeTenant = "B";
    const resB = await recordPayment(
      {
        loanId: "loan_b1",
        amount: "2000.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        clientMutationId: sharedKey,
        interestAmount: "0",
        principalAmount: "0",
        paymentType: "INSTALLMENT",
      },
      "admin_b",
    );
    expect(resB).toMatchObject({ ok: true, duplicate: false });
    expect(tenantStore.tenants.A.payments).toHaveLength(1);
    expect(tenantStore.tenants.B.payments).toHaveLength(1);
  });

  it("blocks disallowed payment types on offline_sync before any write, while still honoring idempotent replays first", async () => {
    const tA = tenantStore.tenants.A;
    tA.loan.category = "MONTHLY_VATTI";
    tA.loan.frequency = "MONTHLY";
    tA.loan.nominalAmount = "10000.00";
    tA.loan.interestRate = "3";
    const startISO = "2026-11-01";
    tA.loan.startDate = isoToUtcMidnight(startISO);
    const sched = buildMonthlyInterestSchedule({
      startDate: startISO,
      principal: "10000.00",
      rate: "3",
      method: "FLAT_SIMPLE",
      collectionDay: 1,
      periodCount: 3,
    });
    expect(sched.ok).toBe(true);
    if (sched.ok) {
      tA.interestPeriods = sched.rows.map((r, idx) => ({
        id: `ip_${idx + 1}`,
        loanId: tA.loan.id,
        sequence: r.sequence,
        fromDate: isoToUtcMidnight(r.fromDate),
        dueDate: isoToUtcMidnight(r.dueDate),
        principalBase: r.principalBase,
        interestRate: r.interestRate,
        scheduledAmount: r.scheduledAmount,
        paidAmount: "0.00",
        status: "DUE_TODAY",
      }));
    }

    // 1. Disallowed fresh offline_sync submissions must fail with OFFLINE_PAYMENT_TYPE_NOT_ALLOWED and zero writes
    const disallowedCases = [
      {
        label: "FULL_SETTLEMENT",
        key: "66666666-6666-4666-8666-666666666601",
        amount: "10300.00",
        interestAmount: "300.00",
        principalAmount: "10000.00",
        paymentType: "FULL_SETTLEMENT" as const,
      },
      {
        label: "PRINCIPAL_ONLY",
        key: "66666666-6666-4666-8666-666666666602",
        amount: "2000.00",
        interestAmount: "0",
        principalAmount: "2000.00",
        paymentType: "PRINCIPAL_ONLY" as const,
      },
      {
        label: "COMBINED with principal > 0",
        key: "66666666-6666-4666-8666-666666666603",
        amount: "500.00",
        interestAmount: "300.00",
        principalAmount: "200.00",
        paymentType: "COMBINED" as const,
      },
      {
        label: "legacy omitted paymentType on Vatti with principal > 0",
        key: "66666666-6666-4666-8666-666666666604",
        amount: "500.00",
        interestAmount: "300.00",
        principalAmount: "200.00",
        paymentType: undefined,
      },
    ];

    for (const c of disallowedCases) {
      const res = await recordPayment(
        {
          loanId: tA.loan.id,
          amount: c.amount,
          paidAt: "2026-12-10T10:00",
          collectedAt: "2026-12-10T04:30:00.000Z",
          mode: "CASH",
          notes: c.label,
          clientMutationId: c.key,
          interestAmount: c.interestAmount,
          principalAmount: c.principalAmount,
          paymentType: c.paymentType,
          source: "offline_sync",
        },
        "admin_1",
      );
      expect(res, c.label).toMatchObject({
        ok: false,
        code: "OFFLINE_PAYMENT_TYPE_NOT_ALLOWED",
      });
    }
    expect(tA.payments).toHaveLength(0);

    // 2. Allowed offline_sync submissions succeed: INTEREST_ONLY, default Vatti (undefined), COMBINED with principal = 0
    const allowedInterest = await recordPayment(
      {
        loanId: tA.loan.id,
        amount: "100.00",
        paidAt: "2026-12-10T10:00",
        collectedAt: "2026-12-10T04:30:00.000Z",
        mode: "CASH",
        notes: "",
        clientMutationId: "66666666-6666-4666-8666-666666666611",
        interestAmount: "100.00",
        principalAmount: "0",
        paymentType: "INTEREST_ONLY",
        source: "offline_sync",
      },
      "admin_1",
    );
    expect(allowedInterest).toMatchObject({ ok: true, duplicate: false });

    const allowedDefaultVatti = await recordPayment(
      {
        loanId: tA.loan.id,
        amount: "100.00",
        paidAt: "2026-12-10T10:05",
        collectedAt: "2026-12-10T04:35:00.000Z",
        mode: "CASH",
        notes: "",
        clientMutationId: "66666666-6666-4666-8666-666666666612",
        interestAmount: "100.00",
        principalAmount: "0",
        source: "offline_sync",
      },
      "admin_1",
    );
    expect(allowedDefaultVatti).toMatchObject({ ok: true, duplicate: false });

    const allowedCombinedZeroPrincipal = await recordPayment(
      {
        loanId: tA.loan.id,
        amount: "100.00",
        paidAt: "2026-12-10T10:10",
        collectedAt: "2026-12-10T04:40:00.000Z",
        mode: "CASH",
        notes: "",
        clientMutationId: "66666666-6666-4666-8666-666666666613",
        interestAmount: "100.00",
        principalAmount: "0.00",
        paymentType: "COMBINED",
        source: "offline_sync",
      },
      "admin_1",
    );
    expect(allowedCombinedZeroPrincipal).toMatchObject({ ok: true, duplicate: false });

    // 3. Idempotent-replay-before-rejection ordering: an already-processed key (even for PRINCIPAL_ONLY or COMBINED principal > 0)
    //    must return the existing payment when replayed with source: "offline_sync" instead of failing.
    const existingPrincipalKey = "66666666-6666-4666-8666-666666666699";
    const onlineInitial = await recordPayment(
      {
        loanId: tA.loan.id,
        amount: "1000.00",
        paidAt: "2026-12-10T10:15",
        collectedAt: "2026-12-10T04:45:00.000Z",
        mode: "CASH",
        notes: "initial online principal payment",
        clientMutationId: existingPrincipalKey,
        interestAmount: "0",
        principalAmount: "1000.00",
        paymentType: "PRINCIPAL_ONLY",
        source: "manual",
      },
      "admin_1",
    );
    expect(onlineInitial).toMatchObject({ ok: true, duplicate: false });

    const offlineReplayOfExisting = await recordPayment(
      {
        loanId: tA.loan.id,
        amount: "1000.00",
        paidAt: "2026-12-10T10:15",
        collectedAt: "2026-12-10T04:45:00.000Z",
        mode: "CASH",
        notes: "replayed via offline_sync",
        clientMutationId: existingPrincipalKey,
        interestAmount: "0",
        principalAmount: "1000.00",
        paymentType: "PRINCIPAL_ONLY",
        source: "offline_sync",
      },
      "admin_1",
    );
    expect(offlineReplayOfExisting).toMatchObject({
      ok: true,
      duplicate: true,
      alreadyProcessed: true,
      paymentId: (onlineInitial as { ok: true; paymentId: string }).paymentId,
    });
  });
});
