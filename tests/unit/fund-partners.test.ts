import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  getClientPrismaMock: vi.fn(),
  getActiveClientMetadataMock: vi.fn(),
  loanFindManyMock: vi.fn(),
  paymentFindManyMock: vi.fn(),
  adminFindUniqueMock: vi.fn(),
}));

vi.mock("@/auth", () => ({
  auth: mocks.authMock,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: vi.fn(), has: vi.fn(() => false), set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/client-db-manager", () => ({
  getClientPrisma: mocks.getClientPrismaMock,
  getActiveClientMetadata: mocks.getActiveClientMetadataMock,
  evictClientPrismaPool: vi.fn(),
}));

vi.mock("@/lib/demo/demo-engine", async () => {
  const actual = await vi.importActual<typeof import("@/lib/demo/demo-engine")>("@/lib/demo/demo-engine");
  return {
    ...actual,
    isDemoSessionActive: vi.fn(async () => true),
    getDemoPrisma: vi.fn(async () => ({
      loan: { findMany: mocks.loanFindManyMock },
      payment: { findMany: mocks.paymentFindManyMock },
    })),
  };
});

vi.mock("@/lib/control-db", () => ({
  isControlDbConfigured: () => false,
  getControlPrisma: vi.fn(),
}));

import { productionPrisma } from "@/lib/db";
import { runWithDbContext } from "@/lib/db-context";
import { FeatureDisabledError } from "@/lib/errors";
import {
  resetPlatformControlMemoryStore,
  updateClientControlConfig,
} from "@/lib/platform-control";
import {
  assertFundPartnersEnabled,
  isFundPartnersEnabled,
} from "@/lib/services/feature-guard";
import {
  computeFundHealthMetrics,
  computeMonthlyProfitSplit,
  computePartnerSummaries,
  computePortfolioFinanceFromRecords,
} from "@/lib/fund-partners-calc";
import {
  createFundPartner,
  deleteFundCapitalTransaction,
  getFundPartnersDashboardData,
  recordFundCapitalTransaction,
  setFundPartnerStatus,
} from "@/lib/services/fund-partners";
import {
  createFundPartnerAction,
  recordFundTransactionAction,
} from "@/app/actions/fund-partners";
import { resetSlidingWindowRateLimits } from "@/lib/security";

function setupClientMocks(clientId: string, adminId: string, email: string) {
  mocks.authMock.mockResolvedValue({
    user: { id: adminId, email, role: "CLIENT_OWNER", clientId },
  });
  mocks.getActiveClientMetadataMock.mockResolvedValue({
    id: clientId,
    status: "ACTIVE",
    enableThavanai: true,
    enableMonthlyVatti: true,
    enableWeeklyRunVati: true,
  });
  mocks.getClientPrismaMock.mockResolvedValue({
    admin: {
      findUnique: vi.fn().mockResolvedValue({
        id: adminId,
        email,
        name: "Owner",
        passwordHash: "hash",
      }),
    },
    loan: { findMany: mocks.loanFindManyMock },
    payment: { findMany: mocks.paymentFindManyMock },
  });
}

describe("Phase 2 — Fund & Partners Module", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
    mocks.loanFindManyMock.mockResolvedValue([]);
    mocks.paymentFindManyMock.mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(productionPrisma.loan, "findMany").mockImplementation(mocks.loanFindManyMock);
    vi.spyOn(productionPrisma.payment, "findMany").mockImplementation(mocks.paymentFindManyMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
  });

  describe("1. Feature-Flag Gating & Demo Default", () => {
    it("blocks Fund & Partners when disabled for a client and allows when enabled or in Demo", async () => {
      await updateClientControlConfig("client_a", { enableCapitalLedger: false });
      await runWithDbContext({ isDemo: false, clientId: "client_a" }, async () => {
        await expect(isFundPartnersEnabled()).resolves.toBe(false);
        await expect(assertFundPartnersEnabled()).rejects.toBeInstanceOf(FeatureDisabledError);
      });

      setupClientMocks("client_a", "adm_a", "owner@clienta.com");
      const blockedAction = await createFundPartnerAction({
        name: "Siva Owner",
        phone: "9876543210",
        role: "OWNER",
        returnModel: "PROFIT_SHARE",
        ratePercent: "60",
        initialCapital: "100000",
        initialMode: "BANK_TRANSFER",
      });
      expect(blockedAction.ok).toBe(false);
      if (!blockedAction.ok) {
        expect(blockedAction.message).toMatch(/disabled/i);
      }

      // Enabling Fund & Partners unlocks access and server actions
      await updateClientControlConfig("client_a", { enableCapitalLedger: true });
      await runWithDbContext({ isDemo: false, clientId: "client_a" }, async () => {
        await expect(isFundPartnersEnabled()).resolves.toBe(true);
        await expect(assertFundPartnersEnabled()).resolves.toBeUndefined();
      });

      const allowedAction = await createFundPartnerAction({
        name: "Siva Owner",
        phone: "9876543210",
        role: "OWNER",
        returnModel: "PROFIT_SHARE",
        ratePercent: "60",
        initialCapital: "100000",
        initialMode: "BANK_TRANSFER",
      });
      expect(allowedAction.ok).toBe(true);

      // Demo mode always enables Fund & Partners by default with realistic seeded sample data
      await runWithDbContext({ isDemo: true, demoSessionId: "demo_sess_1" }, async () => {
        await expect(isFundPartnersEnabled()).resolves.toBe(true);
        const demoData = await getFundPartnersDashboardData();
        expect(demoData.isDemo).toBe(true);
        expect(demoData.partners.length).toBeGreaterThanOrEqual(2);
        expect(Number(demoData.health.totalInvestedFund)).toBeGreaterThan(0);
      });
    });

    it("enforces Billing Hold Read-Only mode on Fund & Partners mutations", async () => {
      await updateClientControlConfig("client_hold", {
        enableCapitalLedger: true,
        billingHold: true,
      });
      setupClientMocks("client_hold", "adm_hold", "owner@hold.com");

      const res = await recordFundTransactionAction({
        partnerId: "ptr_1",
        type: "CAPITAL_IN",
        amount: "50000",
        mode: "CASH",
        entryDate: "2026-12-08",
        note: "Blocked by billing hold",
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.message).toMatch(/Billing Hold/i);
      }
    });
  });

  describe("2. Net Capital, Cash-in-Hand & Monthly Profit Split Calculations", () => {
    it("computes Net Invested Fund, Deployed in Market, Cash-in-Hand & Monthly Profit Split accurately", () => {
      const partnerA = {
        id: "p1",
        name: "Owner A",
        phone: "",
        role: "OWNER" as const,
        returnModel: "PROFIT_SHARE" as const,
        ratePercent: "60",
        status: "ACTIVE" as const,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      };
      const partnerB = {
        id: "p2",
        name: "Partner B",
        phone: "",
        role: "PARTNER" as const,
        returnModel: "PROFIT_SHARE" as const,
        ratePercent: "40",
        status: "ACTIVE" as const,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      };
      const partnerC = {
        id: "p3",
        name: "Fixed Lender C",
        phone: "",
        role: "PARTNER" as const,
        returnModel: "FIXED_MONTHLY" as const,
        ratePercent: "2",
        status: "ACTIVE" as const,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      };

      const transactions = [
        {
          id: "t1",
          partnerId: "p1",
          type: "CAPITAL_IN" as const,
          amount: "500000.00",
          mode: "BANK_TRANSFER" as const,
          entryDate: "2026-12-01",
          note: "",
          createdAt: "2026-12-01T00:00:00.000Z",
          createdBy: "admin",
        },
        {
          id: "t2",
          partnerId: "p2",
          type: "CAPITAL_IN" as const,
          amount: "300000.00",
          mode: "BANK_TRANSFER" as const,
          entryDate: "2026-12-01",
          note: "",
          createdAt: "2026-12-01T00:00:00.000Z",
          createdBy: "admin",
        },
        {
          id: "t3",
          partnerId: "p2",
          type: "CAPITAL_OUT" as const,
          amount: "50000.00",
          mode: "CASH" as const,
          entryDate: "2026-12-03",
          note: "",
          createdAt: "2026-12-03T00:00:00.000Z",
          createdBy: "admin",
        },
        {
          id: "t4",
          partnerId: "p3",
          type: "CAPITAL_IN" as const,
          amount: "200000.00",
          mode: "UPI" as const,
          entryDate: "2026-12-01",
          note: "",
          createdAt: "2026-12-01T00:00:00.000Z",
          createdBy: "admin",
        },
        {
          id: "t5",
          partnerId: "p1",
          type: "PROFIT_PAYOUT" as const,
          amount: "10000.00",
          mode: "UPI" as const,
          entryDate: "2026-12-05",
          note: "",
          createdAt: "2026-12-05T00:00:00.000Z",
          createdBy: "admin",
        },
      ];

      const summaries = computePartnerSummaries([partnerA, partnerB, partnerC], transactions);
      expect(summaries.find((s) => s.partner.id === "p1")?.netInvestedCapital).toBe("500000.00");
      expect(summaries.find((s) => s.partner.id === "p2")?.netInvestedCapital).toBe("250000.00");
      expect(summaries.find((s) => s.partner.id === "p3")?.netInvestedCapital).toBe("200000.00");

      const portfolio = computePortfolioFinanceFromRecords({
        loans: [
          {
            id: "l_vatti",
            category: "MONTHLY_VATTI",
            status: "ACTIVE",
            nominalAmount: "400000.00",
            netDisbursed: "400000.00",
            deductionAmount: "0.00",
            totalRepayment: "0.00",
          },
          {
            id: "l_thavanai",
            category: "THAVANAI",
            status: "ACTIVE",
            nominalAmount: "100000.00",
            netDisbursed: "90000.00",
            deductionAmount: "10000.00",
            totalRepayment: "100000.00",
          },
        ],
        payments: [
          {
            loanId: "l_vatti",
            amount: "66000.00",
            principalAmount: "50000.00",
            interestAmount: "16000.00",
            paidAt: new Date("2026-12-04T10:00:00.000Z"),
          },
          {
            loanId: "l_thavanai",
            amount: "40000.00",
            principalAmount: "40000.00",
            interestAmount: "0.00",
            paidAt: new Date("2026-12-06T10:00:00.000Z"),
          },
        ],
        monthStart: new Date("2026-11-30T18:30:00.000Z"),
        monthEnd: new Date("2026-12-31T18:30:00.000Z"),
      });

      // Vatti deployed: 400k - 50k = 350k; Thavanai deployed: 90k - 36k = 54k => total deployed = 404,000.00
      expect(portfolio.deployedInMarket).toBe("404000.00");
      // Profit: Vatti 16k + Thavanai (40k * 10k / 100k = 4k) = 20,000.00
      expect(portfolio.totalCollectedInterestProfit).toBe("20000.00");
      expect(portfolio.monthCollectedInterestProfit).toBe("20000.00");

      const health = computeFundHealthMetrics({
        partnerSummaries: summaries,
        transactions,
        deployedInMarket: portfolio.deployedInMarket,
        totalCollectedInterestProfit: portfolio.totalCollectedInterestProfit,
      });

      // Total Invested = 500k + 250k + 200k = 950,000.00
      expect(health.totalInvestedFund).toBe("950000.00");
      // Cash-in-Hand = 950,000 + 20,000 - 404,000 - 10,000 = 556,000.00
      expect(health.availableCashInHand).toBe("556000.00");
      expect(health.totalProfitDistributed).toBe("10000.00");

      // Monthly split: Fixed partner C gets 2% of 200k = 4,000.00; remaining 16,000.00 split 60/40 => 9,600 / 6,400
      const split = computeMonthlyProfitSplit({
        selectedMonth: "2026-12",
        collectedProfitForMonth: portfolio.monthCollectedInterestProfit,
        partnerSummaries: summaries,
      });
      expect(split.totalFixedMonthlyCommitment).toBe("4000.00");
      expect(split.remainingSharePool).toBe("16000.00");
      expect(split.rows.find((r) => r.partnerId === "p1")?.calculatedShare).toBe("9600.00");
      expect(split.rows.find((r) => r.partnerId === "p2")?.calculatedShare).toBe("6400.00");
      expect(split.rows.find((r) => r.partnerId === "p3")?.calculatedShare).toBe("4000.00");
    });
  });

  describe("3. Capital Out Guardrails & Cross-Tenant IDOR Isolation", () => {
    it("rejects Capital Out exceeding partner net invested capital and isolates tenants strictly", async () => {
      await updateClientControlConfig("tenant_1", { enableCapitalLedger: true });
      await updateClientControlConfig("tenant_2", { enableCapitalLedger: true });

      let tenant1PartnerId = "";
      let tenant1TxId = "";

      await runWithDbContext({ isDemo: false, clientId: "tenant_1" }, async () => {
        const created = await createFundPartner(
          {
            name: "Tenant 1 Owner <script>alert(1)</script>",
            phone: "9876543210",
            role: "OWNER",
            returnModel: "PROFIT_SHARE",
            ratePercent: "70",
            initialCapital: "100000",
            initialMode: "BANK_TRANSFER",
          },
          "t1@example.com",
        );
        expect(created.partner.name).toBe("Tenant 1 Owner");
        tenant1PartnerId = created.partner.id;
        tenant1TxId = created.openingTransaction!.id;

        // Excessive withdrawal (> 100,000) must be rejected
        await expect(
          recordFundCapitalTransaction(
            {
              partnerId: tenant1PartnerId,
              type: "CAPITAL_OUT",
              amount: "125000",
              mode: "CASH",
              entryDate: "2026-12-08",
              note: "Over-withdrawal",
            },
            "t1@example.com",
          ),
        ).rejects.toThrow(/exceeds/i);

        // Partial valid withdrawal succeeds, leaving 40,000 net invested
        await recordFundCapitalTransaction(
          {
            partnerId: tenant1PartnerId,
            type: "CAPITAL_OUT",
            amount: "60000",
            mode: "BANK_TRANSFER",
            entryDate: "2026-12-08",
            note: "Partial principal return",
          },
          "t1@example.com",
        );

        // Deleting opening Capital In that supports the 60k withdrawal must be rejected
        await expect(deleteFundCapitalTransaction(tenant1TxId)).rejects.toThrow(/Cannot delete this Capital In/i);

        // Adding another Profit Share > 30% (70 + 40 = 110 > 100) must be rejected
        await expect(
          createFundPartner(
            {
              name: "Excess Share Partner",
              role: "PARTNER",
              returnModel: "PROFIT_SHARE",
              ratePercent: "40",
            },
            "t1@example.com",
          ),
        ).rejects.toThrow(/100%/i);
      });

      // Tenant 2 must NEVER see or mutate Tenant 1's partners or transactions (zero IDOR)
      setupClientMocks("tenant_2", "adm_2", "t2@example.com");
      await runWithDbContext({ isDemo: false, clientId: "tenant_2" }, async () => {
        const tenant2Data = await getFundPartnersDashboardData();
        expect(tenant2Data.partners).toHaveLength(0);
        expect(tenant2Data.transactions).toHaveLength(0);

        await expect(setFundPartnerStatus(tenant1PartnerId, "SETTLED")).rejects.toThrow(/not found/i);
        await expect(deleteFundCapitalTransaction(tenant1TxId)).rejects.toThrow(/not found/i);
        await expect(
          recordFundCapitalTransaction(
            {
              partnerId: tenant1PartnerId,
              type: "PROFIT_PAYOUT",
              amount: "5000",
              mode: "CASH",
              entryDate: "2026-12-08",
            },
            "t2@example.com",
          ),
        ).rejects.toThrow(/not found/i);
      });
    });
  });
});
