import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateTrackingToken, hashTrackingToken } from "@/lib/tracking";

type LoanRow = {
  id: string;
  seq: number;
  reference: string;
  customerId: string;
  category: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  nominalAmount: string;
  deductionAmount: string;
  netDisbursed: string;
  totalRepayment: string;
  installmentAmount: string;
  installmentCount: number;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  startDate: Date;
  firstDueDate: Date | null;
  disbursementDate: Date | null;
  interestRate: string | null;
  interestType: "FLAT_SIMPLE" | "REDUCING_BALANCE" | null;
  collectionDay: number | null;
  maturityDate: Date | null;
  notes: string | null;
  terms: string | null;
  status: "DRAFT" | "ACTIVE" | "COMPLETED" | "CANCELLED" | "WRITTEN_OFF";
  createdById: string | null;
  createdAt: Date;
  activatedAt: Date | null;
  closedAt: Date | null;
};

type InstallmentRow = {
  id: string;
  loanId: string;
  sequence: number;
  dueDate: Date;
  scheduledAmount: string;
  paidAmount: string;
  status: string;
};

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
  mode: "CASH" | "BANK_TRANSFER" | "UPI" | "OTHER";
  status: "POSTED" | "VOIDED";
  notes: string | null;
  idempotencyKey: string | null;
  createdById: string | null;
  createdAt: Date;
  voidedAt: Date | null;
  voidReason: string | null;
};

type ReversalRow = {
  id: string;
  paymentId: string;
  amount: string;
  reason: string;
  reversedById: string | null;
  reversedAt: Date;
};

type PaymentAllocationRow = {
  id: string;
  paymentId: string;
  installmentId: string;
  amount: string;
};

type TrackingLinkRow = {
  id: string;
  customerId: string;
  tokenHash: string;
  encryptedToken: string;
  status: "ACTIVE" | "REVOKED";
  revokedAt: Date | null;
  updatedAt: Date;
};

type ArchiveRow = Record<string, unknown> & { id: string };

const state = vi.hoisted(() => ({
  failLoanDelete: false,
  admin: { id: "admin_1", name: "Primary Admin" },
  customer: {
    id: "cus_1",
    code: "TM-C0001",
    fullName: "R. Selvam",
    mobile: "9876543210",
  },
  loans: [] as LoanRow[],
  installments: [] as InstallmentRow[],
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
  reversals: [] as ReversalRow[],
  paymentAllocations: [] as PaymentAllocationRow[],
  interestAllocations: [] as Array<{ id: string; paymentId: string; interestPeriodId: string; amount: string }>,
  trackingLinks: [] as TrackingLinkRow[],
  archives: [] as ArchiveRow[],
  audits: [] as Array<{ action: string; entityType: string; entityId: string; summary: string; metadata?: unknown }>,
}));

let rawTrackingToken = "";

function resetDb() {
  state.failLoanDelete = false;
  rawTrackingToken = generateTrackingToken();
  state.loans = [
    {
      id: "loan_target",
      seq: 1,
      reference: "TM-L2026-00001",
      customerId: "cus_1",
      category: "THAVANAI",
      nominalAmount: "5000.00",
      deductionAmount: "0.00",
      netDisbursed: "5000.00",
      totalRepayment: "5000.00",
      installmentAmount: "1000.00",
      installmentCount: 5,
      frequency: "WEEKLY",
      startDate: new Date("2026-12-01T00:00:00.000Z"),
      firstDueDate: new Date("2026-12-01T00:00:00.000Z"),
      disbursementDate: new Date("2026-12-01T00:00:00.000Z"),
      interestRate: null,
      interestType: "FLAT_SIMPLE",
      collectionDay: null,
      maturityDate: null,
      notes: "Target loan",
      terms: null,
      status: "ACTIVE",
      createdById: "admin_1",
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      activatedAt: new Date("2026-12-01T00:00:00.000Z"),
      closedAt: null,
    },
  ];
  state.installments = [
    {
      id: "inst_t1",
      loanId: "loan_target",
      sequence: 1,
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      scheduledAmount: "1000.00",
      paidAmount: "0.00",
      status: "DUE_TODAY",
    },
    {
      id: "inst_t2",
      loanId: "loan_target",
      sequence: 2,
      dueDate: new Date("2026-12-08T00:00:00.000Z"),
      scheduledAmount: "1000.00",
      paidAmount: "0.00",
      status: "UPCOMING",
    },
  ];
  state.interestPeriods = [];
  state.payments = [];
  state.reversals = [];
  state.paymentAllocations = [];
  state.interestAllocations = [];
  state.trackingLinks = [
    {
      id: "trk_1",
      customerId: "cus_1",
      tokenHash: hashTrackingToken(rawTrackingToken),
      encryptedToken: "enc",
      status: "ACTIVE",
      revokedAt: null,
      updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    },
  ];
  state.archives = [];
  state.audits = [];
}

function cloneSnapshot<T>(value: T): T {
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) return value.map((item) => cloneSnapshot(item)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = cloneSnapshot(v);
    }
    return out as T;
  }
  return value;
}

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");

  const makeClient = () => ({
    $queryRaw: async (_strings: TemplateStringsArray, id: string) => {
      const l = state.loans.find((x) => x.id === id);
      return l ? [{ id: l.id }] : [];
    },
    admin: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === state.admin.id ? { ...state.admin } : null,
    },
    loan: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const l = state.loans.find((x) => x.id === where.id);
        if (!l) return null;
        return {
          ...l,
          customer: { ...state.customer },
          installments: state.installments.filter((i) => i.loanId === l.id).sort((a, b) => a.sequence - b.sequence),
          interestPeriods: state.interestPeriods.filter((ip) => ip.loanId === l.id).sort((a, b) => a.sequence - b.sequence),
          payments: state.payments
            .filter((p) => p.loanId === l.id)
            .map((p) => ({
              ...p,
              reversal: state.reversals.find((r) => r.paymentId === p.id) ?? null,
              allocations: state.paymentAllocations
                .filter((a) => a.paymentId === p.id)
                .map((a) => ({
                  ...a,
                  installment: state.installments.find((i) => i.id === a.installmentId) ?? { sequence: 0 },
                })),
              interestAllocations: [],
            })),
        };
      },
      findMany: async ({
        where,
      }: {
        where?: { customerId?: string; status?: { in: string[] } };
      }) => {
        return state.loans
          .filter(
            (l) =>
              (!where?.customerId || l.customerId === where.customerId) &&
              (!where?.status?.in || where.status.in.includes(l.status)),
          )
          .map((l) => ({
            ...l,
            installments: state.installments.filter((i) => i.loanId === l.id),
            interestPeriods: state.interestPeriods.filter((ip) => ip.loanId === l.id),
            payments: state.payments.filter((p) => p.loanId === l.id && p.status === "POSTED"),
          }));
      },
      count: async ({ where }: { where: { customerId: string; status: { in: string[] } } }) =>
        state.loans.filter((l) => l.customerId === where.customerId && where.status.in.includes(l.status)).length,
      delete: async ({ where }: { where: { id: string } }) => {
        if (state.failLoanDelete) {
          throw new Error("Simulated database failure on loan.delete");
        }
        if (state.payments.some((p) => p.loanId === where.id)) {
          throw new Error("FK violation: Payment rows still reference this Loan");
        }
        state.loans = state.loans.filter((l) => l.id !== where.id);
        return { id: where.id };
      },
    },
    installment: {
      deleteMany: async ({ where }: { where: { loanId: string } }) => {
        state.installments = state.installments.filter((i) => i.loanId !== where.loanId);
        return { count: 1 };
      },
    },
    interestPeriod: {
      deleteMany: async ({ where }: { where: { loanId: string } }) => {
        state.interestPeriods = state.interestPeriods.filter((i) => i.loanId !== where.loanId);
        return { count: 0 };
      },
    },
    paymentReversal: {
      deleteMany: async ({ where }: { where: { payment: { loanId: string } } }) => {
        const payIds = new Set(state.payments.filter((p) => p.loanId === where.payment.loanId).map((p) => p.id));
        state.reversals = state.reversals.filter((r) => !payIds.has(r.paymentId));
        return { count: payIds.size };
      },
    },
    paymentAllocation: {
      deleteMany: async ({ where }: { where: { payment: { loanId: string } } }) => {
        const payIds = new Set(state.payments.filter((p) => p.loanId === where.payment.loanId).map((p) => p.id));
        state.paymentAllocations = state.paymentAllocations.filter((a) => !payIds.has(a.paymentId));
        return { count: payIds.size };
      },
    },
    interestAllocation: {
      deleteMany: async ({ where }: { where: { payment: { loanId: string } } }) => {
        const payIds = new Set(state.payments.filter((p) => p.loanId === where.payment.loanId).map((p) => p.id));
        state.interestAllocations = state.interestAllocations.filter((a) => !payIds.has(a.paymentId));
        return { count: 0 };
      },
    },
    payment: {
      deleteMany: async ({ where }: { where: { loanId: string } }) => {
        const before = state.payments.length;
        state.payments = state.payments.filter((p) => p.loanId !== where.loanId);
        return { count: before - state.payments.length };
      },
    },
    customerTrackingLink: {
      findUnique: async ({ where }: { where: { tokenHash: string } }) => {
        const link = state.trackingLinks.find((t) => t.tokenHash === where.tokenHash);
        if (!link) return null;
        return { ...link, customer: { fullName: state.customer.fullName } };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { customerId: string; status: "ACTIVE" };
        data: { status: "REVOKED"; revokedAt: Date };
      }) => {
        let count = 0;
        for (const link of state.trackingLinks) {
          if (link.customerId === where.customerId && link.status === where.status) {
            link.status = data.status;
            link.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
    },
    writtenOffLoanArchive: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: ArchiveRow = { id: `arch_${state.archives.length + 1}`, ...data };
        state.archives.push(row);
        return row;
      },
    },
    auditLog: {
      create: async ({
        data,
      }: {
        data: { action: string; entityType: string; entityId: string; summary: string; metadata?: unknown };
      }) => {
        state.audits.push(data);
        return data;
      },
    },
  });

  const mockClient = makeClient();

  return {
    ...actual,
    prisma: {
      ...mockClient,
      $transaction: async (fn: (client: ReturnType<typeof makeClient>) => Promise<unknown>) => {
        const snapshot = cloneSnapshot({
          loans: state.loans,
          installments: state.installments,
          interestPeriods: state.interestPeriods,
          payments: state.payments,
          reversals: state.reversals,
          paymentAllocations: state.paymentAllocations,
          interestAllocations: state.interestAllocations,
          trackingLinks: state.trackingLinks,
          archives: state.archives,
          audits: state.audits,
        });
        try {
          return await fn(makeClient());
        } catch (err) {
          state.loans = snapshot.loans;
          state.installments = snapshot.installments;
          state.interestPeriods = snapshot.interestPeriods;
          state.payments = snapshot.payments;
          state.reversals = snapshot.reversals;
          state.paymentAllocations = snapshot.paymentAllocations;
          state.interestAllocations = snapshot.interestAllocations;
          state.trackingLinks = snapshot.trackingLinks;
          state.archives = snapshot.archives;
          state.audits = snapshot.audits;
          throw err;
        }
      },
    },
    withDbRetry: (op: () => Promise<unknown>) => op(),
  };
});

import { writeOffLoan } from "@/lib/services/loans";
import { getPublicCustomerTracking } from "@/lib/services/tracking";

describe("Automatic write-off deletion & archival safeguards", () => {
  beforeEach(() => {
    resetDb();
  });

  it("writes off a loan with no payments, removes it from operational records, archives details, and revokes tracking", async () => {
    const result = await writeOffLoan("loan_target", "Customer unreachable for 90 days", "admin_1", "127.0.0.1");

    expect(result.loanId).toBe("loan_target");
    expect(result.reference).toBe("TM-L2026-00001");
    expect(result.archivedPaymentsCount).toBe(0);
    expect(result.trackingRevoked).toBe(true);

    // Operational loan and schedule permanently removed; customer preserved
    expect(state.loans).toHaveLength(0);
    expect(state.installments).toHaveLength(0);
    expect(state.customer.id).toBe("cus_1");

    // Archive and audit log preserved cleanly
    expect(state.archives).toHaveLength(1);
    expect(state.archives[0]).toMatchObject({
      originalLoanId: "loan_target",
      loanReference: "TM-L2026-00001",
      customerId: "cus_1",
      customerCode: "TM-C0001",
      reason: "Customer unreachable for 90 days",
      writtenOffById: "admin_1",
      writtenOffByName: "Primary Admin",
      remainingAtWriteOff: "5000.00",
      archivedPaymentsCount: 0,
    });
    expect(state.audits.some((a) => a.action === "LOAN_WRITTEN_OFF")).toBe(true);
    expect(state.audits.some((a) => a.action === "TRACKING_LINK_REVOKED")).toBe(true);

    // Public tracking link becomes inaccessible
    expect(state.trackingLinks[0]?.status).toBe("REVOKED");
    const tracked = await getPublicCustomerTracking(rawTrackingToken);
    expect(tracked).toEqual({ ok: false, reason: "UNAVAILABLE" });
  });

  it("archives multiple posted/voided payments & reversals, deletes operational rows, and leaves customer's other loans intact", async () => {
    // Seed a second active loan for the same customer
    state.loans.push({
      id: "loan_other",
      seq: 2,
      reference: "TM-L2026-00002",
      customerId: "cus_1",
      category: "THAVANAI",
      nominalAmount: "8000.00",
      deductionAmount: "0.00",
      netDisbursed: "8000.00",
      totalRepayment: "8000.00",
      installmentAmount: "2000.00",
      installmentCount: 4,
      frequency: "WEEKLY",
      startDate: new Date("2026-12-01T00:00:00.000Z"),
      firstDueDate: new Date("2026-12-01T00:00:00.000Z"),
      disbursementDate: new Date("2026-12-01T00:00:00.000Z"),
      interestRate: null,
      interestType: "FLAT_SIMPLE",
      collectionDay: null,
      maturityDate: null,
      notes: "Untouched loan",
      terms: null,
      status: "ACTIVE",
      createdById: "admin_1",
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      activatedAt: new Date("2026-12-01T00:00:00.000Z"),
      closedAt: null,
    });
    state.installments.push({
      id: "inst_other_1",
      loanId: "loan_other",
      sequence: 1,
      dueDate: new Date("2026-12-01T00:00:00.000Z"),
      scheduledAmount: "2000.00",
      paidAmount: "0.00",
      status: "DUE_TODAY",
    });

    // Seed posted & voided payments + reversal on loan_target, plus a payment on loan_other
    state.installments[0]!.paidAmount = "1000.00";
    state.installments[0]!.status = "PAID";
    state.payments.push(
      {
        id: "pay_voided",
        seq: 1,
        receiptNumber: "TM-R2026-00001",
        loanId: "loan_target",
        customerId: "cus_1",
        amount: "500.00",
        principalAmount: "500.00",
        interestAmount: "0.00",
        previousPrincipal: "5000.00",
        newPrincipal: "4500.00",
        previousInterest: "0.00",
        newInterest: "0.00",
        paidAt: new Date("2026-12-01T09:00:00.000Z"),
        mode: "CASH",
        status: "VOIDED",
        notes: null,
        idempotencyKey: "k1",
        createdById: "admin_1",
        createdAt: new Date("2026-12-01T09:00:00.000Z"),
        voidedAt: new Date("2026-12-01T09:05:00.000Z"),
        voidReason: "Corrected amount",
      },
      {
        id: "pay_posted",
        seq: 2,
        receiptNumber: "TM-R2026-00002",
        loanId: "loan_target",
        customerId: "cus_1",
        amount: "1000.00",
        principalAmount: "1000.00",
        interestAmount: "0.00",
        previousPrincipal: "5000.00",
        newPrincipal: "4000.00",
        previousInterest: "0.00",
        newInterest: "0.00",
        paidAt: new Date("2026-12-01T09:10:00.000Z"),
        mode: "UPI",
        status: "POSTED",
        notes: "Paid install 1",
        idempotencyKey: "k2",
        createdById: "admin_1",
        createdAt: new Date("2026-12-01T09:10:00.000Z"),
        voidedAt: null,
        voidReason: null,
      },
      {
        id: "pay_other_loan",
        seq: 3,
        receiptNumber: "TM-R2026-00003",
        loanId: "loan_other",
        customerId: "cus_1",
        amount: "2000.00",
        principalAmount: "2000.00",
        interestAmount: "0.00",
        previousPrincipal: "8000.00",
        newPrincipal: "6000.00",
        previousInterest: "0.00",
        newInterest: "0.00",
        paidAt: new Date("2026-12-01T10:00:00.000Z"),
        mode: "CASH",
        status: "POSTED",
        notes: null,
        idempotencyKey: "k3",
        createdById: "admin_1",
        createdAt: new Date("2026-12-01T10:00:00.000Z"),
        voidedAt: null,
        voidReason: null,
      },
    );
    state.reversals.push({
      id: "rev_1",
      paymentId: "pay_voided",
      amount: "500.00",
      reason: "Corrected amount",
      reversedById: "admin_1",
      reversedAt: new Date("2026-12-01T09:05:00.000Z"),
    });
    state.paymentAllocations.push({
      id: "alloc_1",
      paymentId: "pay_posted",
      installmentId: "inst_t1",
      amount: "1000.00",
    });

    const res = await writeOffLoan("loan_target", "Settled as uncollectible bad debt", "admin_1");
    expect(res.archivedPaymentsCount).toBe(2);
    expect(res.trackingRevoked).toBe(false);

    // Written-off loan & its operational receipts/reversals/allocations/installments are gone
    expect(state.loans.map((l) => l.id)).toEqual(["loan_other"]);
    expect(state.payments.map((p) => p.id)).toEqual(["pay_other_loan"]);
    expect(state.installments.map((i) => i.id)).toEqual(["inst_other_1"]);
    expect(state.reversals).toHaveLength(0);
    expect(state.paymentAllocations).toHaveLength(0);

    // Archive preserves both posted and voided receipts plus reversal metadata
    const archive = state.archives[0];
    expect(archive?.totalCollected).toBe("1000.00");
    expect(archive?.remainingAtWriteOff).toBe("4000.00");
    const archivedPayments = archive?.paymentsArchive as Array<{
      receiptNumber: string;
      status: string;
      reversal: { reason: string } | null;
    }>;
    expect(archivedPayments).toHaveLength(2);
    expect(archivedPayments[0]?.receiptNumber).toBe("TM-R2026-00001");
    expect(archivedPayments[0]?.status).toBe("VOIDED");
    expect(archivedPayments[0]?.reversal?.reason).toBe("Corrected amount");
    expect(archivedPayments[1]?.receiptNumber).toBe("TM-R2026-00002");

    // Sibling loan remains visible in tracking while deleted written-off loan is absent
    const tracked = await getPublicCustomerTracking(rawTrackingToken);
    expect(tracked.ok).toBe(true);
    if (tracked.ok) {
      expect(tracked.loans.map((l) => l.reference)).toEqual(["TM-L2026-00002"]);
    }
  });

  it("rolls back completely if archival or deletion fails mid-transaction", async () => {
    state.payments.push({
      id: "pay_1",
      seq: 1,
      receiptNumber: "TM-R2026-00001",
      loanId: "loan_target",
      customerId: "cus_1",
      amount: "1000.00",
      principalAmount: "1000.00",
      interestAmount: "0.00",
      previousPrincipal: "5000.00",
      newPrincipal: "4000.00",
      previousInterest: "0.00",
      newInterest: "0.00",
      paidAt: new Date("2026-12-01T09:10:00.000Z"),
      mode: "CASH",
      status: "POSTED",
      notes: null,
      idempotencyKey: "k_rb",
      createdById: "admin_1",
      createdAt: new Date("2026-12-01T09:10:00.000Z"),
      voidedAt: null,
      voidReason: null,
    });
    state.failLoanDelete = true;

    await expect(writeOffLoan("loan_target", "Failure rollback test", "admin_1")).rejects.toThrow(
      /Simulated database failure/,
    );

    // Zero partial deletions and zero orphan archive/audit rows
    expect(state.loans).toHaveLength(1);
    expect(state.installments).toHaveLength(2);
    expect(state.payments).toHaveLength(1);
    expect(state.archives).toHaveLength(0);
    expect(state.audits).toHaveLength(0);
    expect(state.trackingLinks[0]?.status).toBe("ACTIVE");
  });
});
