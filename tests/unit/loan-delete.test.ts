import { beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { generateTrackingToken, hashTrackingToken } from "@/lib/tracking";

const authMocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`) as Error & { digest?: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  }),
  revalidatePathMock: vi.fn(),
  clearStatusSyncCacheMock: vi.fn(),
  invalidateClientHealthCachesMock: vi.fn(),
}));

const state = vi.hoisted(() => ({
  failLoanDelete: false,
  admin: { id: "admin_1", email: "owner@siva.test", name: "Primary Admin", passwordHash: "hash" },
  customer: {
    id: "cus_1",
    code: "TM-C0001",
    fullName: "R. Selvam",
    mobile: "9876543210",
  },
  loans: [] as Array<{
    id: string;
    reference: string;
    customerId: string;
    category: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
    nominalAmount: string;
    netDisbursed: string;
    status: "DRAFT" | "ACTIVE" | "COMPLETED" | "CANCELLED" | "WRITTEN_OFF";
  }>,
  installments: [] as Array<{ id: string; loanId: string; sequence: number }>,
  interestPeriods: [] as Array<{ id: string; loanId: string; sequence: number }>,
  payments: [] as Array<{
    id: string;
    receiptNumber: string;
    loanId: string;
    customerId: string;
    amount: string;
    principalAmount: string;
    interestAmount: string;
    status: "POSTED" | "VOIDED";
  }>,
  reversals: [] as Array<{ id: string; paymentId: string }>,
  paymentAllocations: [] as Array<{ id: string; paymentId: string; installmentId: string }>,
  interestAllocations: [] as Array<{ id: string; paymentId: string; interestPeriodId: string }>,
  trackingLinks: [] as Array<{
    id: string;
    customerId: string;
    tokenHash: string;
    status: "ACTIVE" | "REVOKED";
    revokedAt: Date | null;
  }>,
  archives: [] as Array<{ id: string; originalLoanId: string }>,
  audits: [] as Array<{ action: string; entityType: string; entityId: string; summary: string; metadata?: unknown }>,
}));

let rawTrackingToken = "";

function resetDb() {
  state.failLoanDelete = false;
  rawTrackingToken = generateTrackingToken();
  state.loans = [
    {
      id: "loan_target",
      reference: "TM-L2026-00001",
      customerId: "cus_1",
      category: "THAVANAI",
      nominalAmount: "5000.00",
      netDisbursed: "5000.00",
      status: "ACTIVE",
    },
  ];
  state.installments = [
    { id: "inst_1", loanId: "loan_target", sequence: 1 },
    { id: "inst_2", loanId: "loan_target", sequence: 2 },
  ];
  state.interestPeriods = [];
  state.payments = [
    {
      id: "pay_1",
      receiptNumber: "TM-R2026-00001",
      loanId: "loan_target",
      customerId: "cus_1",
      amount: "1000.00",
      principalAmount: "1000.00",
      interestAmount: "0.00",
      status: "POSTED",
    },
    {
      id: "pay_2",
      receiptNumber: "TM-R2026-00002",
      loanId: "loan_target",
      customerId: "cus_1",
      amount: "500.00",
      principalAmount: "500.00",
      interestAmount: "0.00",
      status: "VOIDED",
    },
  ];
  state.reversals = [{ id: "rev_1", paymentId: "pay_2" }];
  state.paymentAllocations = [{ id: "alloc_1", paymentId: "pay_1", installmentId: "inst_1" }];
  state.interestAllocations = [];
  state.trackingLinks = [
    {
      id: "trk_1",
      customerId: "cus_1",
      tokenHash: hashTrackingToken(rawTrackingToken),
      status: "ACTIVE",
      revokedAt: null,
    },
  ];
  state.archives = [];
  state.audits = [];
}

function clone<T>(v: T): T {
  return structuredClone(v);
}

vi.mock("next/navigation", () => ({
  redirect: authMocks.redirectMock,
  useRouter: () => ({ refresh: vi.fn(), replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: authMocks.revalidatePathMock,
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: vi.fn(), has: vi.fn(() => false), set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/auth", () => ({
  auth: authMocks.authMock,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/services/status-sync", () => ({
  syncInstallmentStatuses: vi.fn(),
  clearStatusSyncCache: authMocks.clearStatusSyncCacheMock,
}));

vi.mock("@/lib/platform-control", async () => {
  const actual = await vi.importActual<typeof import("@/lib/platform-control")>("@/lib/platform-control");
  return {
    ...actual,
    invalidateClientHealthCaches: authMocks.invalidateClientHealthCachesMock,
  };
});

vi.mock("@/lib/client-db-manager", () => ({
  evictClientPrismaPool: vi.fn(),
  getActiveClientMetadata: vi.fn().mockResolvedValue({
    id: "client_1",
    slug: "siva",
    legalName: "Siva Finance",
    status: "ACTIVE",
    enableThavanai: true,
    enableMonthlyVatti: true,
    enableWeeklyRunVati: true,
    smartVoiceEnabled: false,
    branding: null,
  }),
  getClientPrisma: vi.fn(),
}));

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
          installments: state.installments.filter((i) => i.loanId === l.id),
          interestPeriods: state.interestPeriods.filter((ip) => ip.loanId === l.id),
          payments: state.payments.filter((p) => p.loanId === l.id),
        };
      },
      count: async ({ where }: { where: { customerId: string; status: { in: string[] } } }) =>
        state.loans.filter((l) => l.customerId === where.customerId && where.status.in.includes(l.status)).length,
      delete: async ({ where }: { where: { id: string } }) => {
        if (state.failLoanDelete) {
          throw new Error("Simulated failure on loan.delete");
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
        state.interestPeriods = state.interestPeriods.filter((ip) => ip.loanId !== where.loanId);
        return { count: 1 };
      },
    },
    paymentReversal: {
      deleteMany: async ({ where }: { where: { payment: { loanId: string } } }) => {
        const ids = new Set(state.payments.filter((p) => p.loanId === where.payment.loanId).map((p) => p.id));
        state.reversals = state.reversals.filter((r) => !ids.has(r.paymentId));
        return { count: ids.size };
      },
    },
    paymentAllocation: {
      deleteMany: async ({ where }: { where: { payment: { loanId: string } } }) => {
        const ids = new Set(state.payments.filter((p) => p.loanId === where.payment.loanId).map((p) => p.id));
        state.paymentAllocations = state.paymentAllocations.filter((a) => !ids.has(a.paymentId));
        return { count: ids.size };
      },
    },
    interestAllocation: {
      deleteMany: async ({ where }: { where: { payment: { loanId: string } } }) => {
        const ids = new Set(state.payments.filter((p) => p.loanId === where.payment.loanId).map((p) => p.id));
        state.interestAllocations = state.interestAllocations.filter((a) => !ids.has(a.paymentId));
        return { count: ids.size };
      },
    },
    payment: {
      deleteMany: async ({ where }: { where: { loanId: string } }) => {
        if (state.reversals.some((r) => state.payments.some((p) => p.id === r.paymentId && p.loanId === where.loanId))) {
          throw new Error("FK violation: PaymentReversal rows still reference Payment");
        }
        state.payments = state.payments.filter((p) => p.loanId !== where.loanId);
        return { count: 1 };
      },
    },
    writtenOffLoanArchive: {
      deleteMany: async ({ where }: { where: { originalLoanId: string } }) => {
        const before = state.archives.length;
        state.archives = state.archives.filter((a) => a.originalLoanId !== where.originalLoanId);
        return { count: before - state.archives.length };
      },
    },
    customerTrackingLink: {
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
        const snapshot = clone({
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

import { resetPlatformControlMemoryStore, updateClientControlConfig } from "@/lib/platform-control";
import { resetSlidingWindowRateLimits } from "@/lib/security";
import { deleteLoan } from "@/lib/services/loans";
import { deleteLoanAction } from "@/app/actions/loans";
import { LoanActionButtons } from "@/components/shared/loan-action-buttons";

describe("Delete Loan (service, auth, transaction, UI)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDb();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
  });

  it("permanently deletes loan and all dependent records in FK-safe order, writes audit log, and revokes tracking", async () => {
    const res = await deleteLoan("loan_target", "Duplicate loan created by mistake", "admin_1", "127.0.0.1", {
      confirmReference: "tm-l2026-00001",
    });

    expect(res).toMatchObject({
      loanId: "loan_target",
      reference: "TM-L2026-00001",
      customerId: "cus_1",
      statusAtDelete: "ACTIVE",
      deletedPaymentsCount: 2,
      deletedInstallmentsCount: 2,
      trackingRevoked: true,
    });
    expect(state.loans).toHaveLength(0);
    expect(state.installments).toHaveLength(0);
    expect(state.payments).toHaveLength(0);
    expect(state.reversals).toHaveLength(0);
    expect(state.paymentAllocations).toHaveLength(0);
    expect(state.archives).toHaveLength(0);
    expect(state.trackingLinks[0]?.status).toBe("REVOKED");
    expect(state.audits.some((a) => a.action === "LOAN_DELETED")).toBe(true);
    expect(state.audits.some((a) => a.action === "TRACKING_LINK_REVOKED")).toBe(true);
  });

  it("deletes WRITTEN_OFF loans, their interest periods/allocations, and any matching archive without affecting sibling loans", async () => {
    state.loans = [
      {
        id: "loan_wo",
        reference: "TM-L2026-00009",
        customerId: "cus_1",
        category: "MONTHLY_VATTI",
        nominalAmount: "10000.00",
        netDisbursed: "10000.00",
        status: "WRITTEN_OFF",
      },
      {
        id: "loan_keep",
        reference: "TM-L2026-00010",
        customerId: "cus_1",
        category: "THAVANAI",
        nominalAmount: "3000.00",
        netDisbursed: "3000.00",
        status: "ACTIVE",
      },
    ];
    state.installments = [{ id: "inst_keep", loanId: "loan_keep", sequence: 1 }];
    state.interestPeriods = [{ id: "ip_wo", loanId: "loan_wo", sequence: 1 }];
    state.payments = [
      {
        id: "pay_wo",
        receiptNumber: "TM-R2026-00019",
        loanId: "loan_wo",
        customerId: "cus_1",
        amount: "200.00",
        principalAmount: "0.00",
        interestAmount: "200.00",
        status: "POSTED",
      },
    ];
    state.interestAllocations = [{ id: "ia_wo", paymentId: "pay_wo", interestPeriodId: "ip_wo" }];
    state.archives = [{ id: "arch_wo", originalLoanId: "loan_wo" }];

    const res = await deleteLoan("loan_wo", "Mistaken written-off loan", "admin_1");
    expect(res.statusAtDelete).toBe("WRITTEN_OFF");
    expect(res.trackingRevoked).toBe(false);
    expect(state.loans.map((l) => l.id)).toEqual(["loan_keep"]);
    expect(state.interestPeriods).toHaveLength(0);
    expect(state.interestAllocations).toHaveLength(0);
    expect(state.payments).toHaveLength(0);
    expect(state.archives).toHaveLength(0);
    expect(state.trackingLinks[0]?.status).toBe("ACTIVE");
  });

  it("rejects mismatched confirmation reference and rolls back cleanly on DB failure", async () => {
    await expect(
      deleteLoan("loan_target", "Duplicate entry", "admin_1", null, { confirmReference: "WRONG-REF" }),
    ).rejects.toThrow(/does not match/i);
    expect(state.loans).toHaveLength(1);
    expect(state.audits).toHaveLength(0);

    state.failLoanDelete = true;
    await expect(
      deleteLoan("loan_target", "Duplicate entry", "admin_1", null, { confirmReference: "TM-L2026-00001" }),
    ).rejects.toThrow(/Simulated failure/);
    expect(state.loans).toHaveLength(1);
    expect(state.installments).toHaveLength(2);
    expect(state.payments).toHaveLength(2);
    expect(state.reversals).toHaveLength(1);
    expect(state.paymentAllocations).toHaveLength(1);
    expect(state.audits).toHaveLength(0);
    expect(state.trackingLinks[0]?.status).toBe("ACTIVE");
  });

  it("enforces owner/admin auth, tenant writable guard, and cache/revalidation in deleteLoanAction", async () => {
    // Platform admin cannot call tenant deleteLoanAction
    authMocks.authMock.mockResolvedValueOnce({
      user: { id: "pa_1", email: "super@platform.local", role: "PLATFORM_ADMIN" },
    });
    await expect(
      deleteLoanAction({ loanId: "loan_target", confirmReference: "TM-L2026-00001", reason: "Duplicate loan" }),
    ).rejects.toThrow(/NEXT_REDIRECT:\/platform-admin/);

    // Authenticated tenant owner on billing hold is blocked
    authMocks.authMock.mockResolvedValue({
      user: { id: "admin_1", email: "owner@siva.test", role: "CLIENT_OWNER", clientId: "client_1" },
    });
    await updateClientControlConfig("client_1", { billingHold: true });
    const holdRes = await deleteLoanAction({
      loanId: "loan_target",
      confirmReference: "TM-L2026-00001",
      reason: "Duplicate loan",
    });
    expect(holdRes.ok).toBe(false);
    if (!holdRes.ok) {
      expect(holdRes.message).toMatch(/Billing Hold/i);
    }

    // Clear billing hold and delete cleanly
    await updateClientControlConfig("client_1", { billingHold: false });
    const okRes = await deleteLoanAction({
      loanId: "loan_target",
      confirmReference: "TM-L2026-00001",
      reason: "Duplicate loan entry",
    });
    expect(okRes).toMatchObject({ ok: true, id: "loan_target", customerId: "cus_1" });
    expect(authMocks.clearStatusSyncCacheMock).toHaveBeenCalledTimes(1);
    expect(authMocks.invalidateClientHealthCachesMock).toHaveBeenCalledTimes(1);
    expect(authMocks.revalidatePathMock).toHaveBeenCalledWith("/dashboard");
    expect(authMocks.revalidatePathMock).toHaveBeenCalledWith("/loans");
    expect(authMocks.revalidatePathMock).toHaveBeenCalledWith("/customers/cus_1");
  });

  it("renders Delete Loan button for WRITTEN_OFF and COMPLETED loans", () => {
    const htmlWrittenOff = renderToString(
      React.createElement(LoanActionButtons, {
        loanId: "loan_wo",
        reference: "TM-L2026-00009",
        status: "WRITTEN_OFF",
        customerId: "cus_1",
        paymentsCount: 3,
      }),
    );
    expect(htmlWrittenOff).toContain("Delete Loan");
    expect(htmlWrittenOff).not.toContain("Close Loan");
    expect(htmlWrittenOff).not.toContain("Activate loan");

    const htmlCompleted = renderToString(
      React.createElement(LoanActionButtons, {
        loanId: "loan_done",
        reference: "TM-L2026-00011",
        status: "COMPLETED",
        customerId: "cus_1",
      }),
    );
    expect(htmlCompleted).toContain("Delete Loan");
  });
});
