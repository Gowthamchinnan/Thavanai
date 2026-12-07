import { beforeEach, describe, expect, it, vi } from "vitest";
import { DemoUnavailableError } from "@/lib/errors";
import { runWithDbContext, setDbContext } from "@/lib/db-context";

const mocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  signInMock: vi.fn(),
  signOutMock: vi.fn(),
  cookiesMock: vi.fn(),
  headersMock: vi.fn(),
  getDemoPrismaMock: vi.fn(),
  getCachedDemoPrismaMock: vi.fn(),
  isDemoSessionActiveMock: vi.fn(),
  createDemoSessionMock: vi.fn(),
  cleanupDemoSessionMock: vi.fn(),
  cleanupExpiredSessionsMock: vi.fn(),
  resolveActiveAdminMock: vi.fn(),
}));

vi.mock("@/auth", () => ({
  auth: mocks.authMock,
  signIn: mocks.signInMock,
  signOut: mocks.signOutMock,
}));

vi.mock("next/headers", () => ({
  cookies: mocks.cookiesMock,
  headers: mocks.headersMock,
}));

vi.mock("@/lib/demo/demo-engine", async () => {
  const actual = await vi.importActual<typeof import("@/lib/demo/demo-engine")>("@/lib/demo/demo-engine");
  return {
    ...actual,
    getDemoPrisma: mocks.getDemoPrismaMock,
    getCachedDemoPrisma: mocks.getCachedDemoPrismaMock,
    isDemoSessionActive: mocks.isDemoSessionActiveMock,
    createDemoSession: mocks.createDemoSessionMock,
    cleanupDemoSession: mocks.cleanupDemoSessionMock,
    cleanupExpiredSessions: mocks.cleanupExpiredSessionsMock,
  };
});

vi.mock("@/lib/auth-guard", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth-guard")>("@/lib/auth-guard");
  return {
    ...actual,
    getApiAdmin: mocks.resolveActiveAdminMock,
  };
});

import { checkDatabaseHealth, getActivePrisma, productionPrisma, resolveActivePrisma } from "@/lib/db";
import { exitDemoAction, startDemoAction } from "@/app/actions/demo";
import { GET as demoCleanupGet } from "@/app/api/demo/cleanup/route";
import { clearStatusSyncCache, syncInstallmentStatuses } from "@/lib/services/status-sync";
import { getPublicCustomerTracking } from "@/lib/services/tracking";
import { buildTrackingPath } from "@/lib/tracking";

function cookieStoreWith(values: Record<string, string>) {
  const deleted: string[] = [];
  return {
    deleted,
    get: (name: string) => (name in values ? { name, value: values[name] } : undefined),
    has: (name: string) => name in values,
    set: vi.fn(),
    delete: vi.fn((name: string) => {
      deleted.push(name);
      delete values[name];
    }),
  };
}

describe("Phase B Security Hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearStatusSyncCache();
    mocks.authMock.mockResolvedValue(null);
    mocks.headersMock.mockResolvedValue(new Headers());
    mocks.cookiesMock.mockResolvedValue(cookieStoreWith({}));
    delete process.env.CRON_SECRET;
  });

  describe("Fail-closed Demo vs Production database isolation", () => {
    it("throws DemoUnavailableError instead of falling back to production when demo context fails", async () => {
      mocks.getDemoPrismaMock.mockRejectedValueOnce(new Error("Connection refused to demo DB"));

      await expect(
        runWithDbContext({ isDemo: true, demoSessionId: "demo_1234567890abcdef1234" }, () => resolveActivePrisma()),
      ).rejects.toBeInstanceOf(DemoUnavailableError);
    });

    it("throws DemoUnavailableError when demo context lacks a valid demoSessionId", async () => {
      await expect(
        runWithDbContext({ isDemo: true, demoSessionId: "public" }, () => resolveActivePrisma()),
      ).rejects.toBeInstanceOf(DemoUnavailableError);
    });

    it("throws DemoUnavailableError when NextAuth demo session has expired instead of routing to production", async () => {
      mocks.authMock.mockResolvedValueOnce({
        user: {
          id: "demo_admin_singleton",
          isDemo: true,
          demoSessionId: "demo_1234567890abcdef1234",
        },
      });
      mocks.isDemoSessionActiveMock.mockResolvedValueOnce(false);

      await expect(resolveActivePrisma()).rejects.toBeInstanceOf(DemoUnavailableError);
    });

    it("throws DemoUnavailableError from getActivePrisma() when demo client is not warmed in cache", () => {
      mocks.getCachedDemoPrismaMock.mockReturnValueOnce(undefined);
      setDbContext({ isDemo: true, demoSessionId: "demo_1234567890abcdef1234" });

      expect(() => getActivePrisma()).toThrow(DemoUnavailableError);
      setDbContext({ isDemo: false });
    });

    it("ignores stray siva_demo_session cookie when resolving unauthenticated DB context", async () => {
      mocks.cookiesMock.mockResolvedValue(
        cookieStoreWith({ siva_demo_session: "demo_1234567890abcdef1234" }),
      );
      mocks.isDemoSessionActiveMock.mockResolvedValue(true);

      const client = await resolveActivePrisma();
      expect(client).toBe(productionPrisma);
      expect(mocks.getDemoPrismaMock).not.toHaveBeenCalled();
    });
  });

  describe("Public tracking and health route isolation from Demo cookies/context", () => {
    it("forces non-demo production context inside getPublicCustomerTracking even if caller had demo context or demo cookie", async () => {
      mocks.cookiesMock.mockResolvedValue(
        cookieStoreWith({ siva_demo_session: "demo_1234567890abcdef1234" }),
      );
      const findUniqueSpy = vi.fn().mockResolvedValueOnce(null);
      const prodDelegate = (productionPrisma as unknown as { customerTrackingLink: { findUnique: unknown } })
        .customerTrackingLink;
      const origFindUnique = prodDelegate.findUnique;
      prodDelegate.findUnique = findUniqueSpy;

      try {
        const result = await runWithDbContext({ isDemo: true, demoSessionId: "demo_1234567890abcdef1234" }, () =>
          getPublicCustomerTracking("valid_tracking_token_1234567890_abcdef"),
        );
        expect(result).toEqual({ ok: false, reason: "UNAVAILABLE" });
        expect(findUniqueSpy).toHaveBeenCalledTimes(1);
        expect(mocks.getDemoPrismaMock).not.toHaveBeenCalled();
      } finally {
        prodDelegate.findUnique = origFindUnique;
      }
    });

    it("encodes valid demoSessionId in buildTrackingPath and ignores invalid/empty values", () => {
      const token = "valid_tracking_token_1234567890_abcdef";
      expect(buildTrackingPath(token, "demo_1234567890abcdef1234")).toBe(
        `/track/${token}?demo=demo_1234567890abcdef1234`,
      );
      expect(buildTrackingPath(token, null)).toBe(`/track/${token}`);
      expect(buildTrackingPath(token, "public")).toBe(`/track/${token}`);
    });

    it("resolves Demo tracking data only when explicit valid and active demoSessionId is provided", async () => {
      const demoId = "demo_1234567890abcdef1234";
      const token = "valid_tracking_token_1234567890_abcdef";
      const demoPrismaStub = {
        customerTrackingLink: {
          findUnique: vi.fn().mockResolvedValueOnce({
            status: "ACTIVE",
            revokedAt: null,
            customerId: "demo_cust_1",
            customer: { fullName: "Karthik Raja" },
          }),
        },
        loan: {
          findMany: vi.fn().mockResolvedValueOnce([
            {
              reference: "THV-DEMO-001",
              category: "THAVANAI",
              status: "ACTIVE",
              frequency: "WEEKLY",
              nominalAmount: { toString: () => "10000.00" },
              totalRepayment: { toString: () => "12000.00" },
              installmentAmount: { toString: () => "1200.00" },
              installmentCount: 10,
              firstDueDate: new Date("2026-01-05T00:00:00.000Z"),
              startDate: new Date("2026-01-01T00:00:00.000Z"),
              interestRate: null,
              installments: [],
              interestPeriods: [],
              payments: [],
            },
          ]),
        },
        appSettings: {
          findUnique: vi.fn().mockResolvedValueOnce({
            businessName: "THAINOVA Technologies (Demo)",
          }),
        },
      };

      mocks.isDemoSessionActiveMock.mockResolvedValueOnce(true);
      mocks.getDemoPrismaMock.mockReturnValue(demoPrismaStub);

      const okResult = await getPublicCustomerTracking(token, { demoSessionId: demoId });
      expect(okResult.ok).toBe(true);
      if (okResult.ok) {
        expect(okResult.customerName).toBe("Karthik Raja");
        expect(okResult.businessName).toBe("THAINOVA Technologies (Demo)");
        expect(okResult.loans).toHaveLength(1);
      }
      expect(mocks.isDemoSessionActiveMock).toHaveBeenCalledWith(demoId);
      expect(mocks.getDemoPrismaMock).toHaveBeenCalledWith(demoId);

      // Invalid demoSessionId fails closed without hitting productionPrisma or getDemoPrisma
      const invalidResult = await getPublicCustomerTracking(token, { demoSessionId: "public" });
      expect(invalidResult).toEqual({ ok: false, reason: "UNAVAILABLE" });

      // Expired/inactive demoSessionId fails closed
      mocks.isDemoSessionActiveMock.mockResolvedValueOnce(false);
      const expiredResult = await getPublicCustomerTracking(token, { demoSessionId: demoId });
      expect(expiredResult).toEqual({ ok: false, reason: "UNAVAILABLE" });
    });

    it("checks productionPrisma in checkDatabaseHealth under non-demo context", async () => {
      const spy = vi.spyOn(productionPrisma, "$queryRaw").mockResolvedValueOnce([{ "?column?": 1 }]);
      const health = await runWithDbContext({ isDemo: true, demoSessionId: "demo_1234567890abcdef1234" }, () =>
        checkDatabaseHealth(),
      );
      expect(health).toEqual({ ok: true });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(mocks.getDemoPrismaMock).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it("keeps concurrent Production and Demo requests isolated under Promise.all interleaving", async () => {
      const demoClient = { _tag: "demo" };
      mocks.getDemoPrismaMock.mockResolvedValue(demoClient);

      const [resA, resB, resC] = await Promise.all([
        runWithDbContext({ isDemo: false }, async () => {
          await new Promise((r) => setTimeout(r, 15));
          return resolveActivePrisma();
        }),
        runWithDbContext({ isDemo: true, demoSessionId: "demo_1234567890abcdef1234" }, async () => {
          await new Promise((r) => setTimeout(r, 5));
          return resolveActivePrisma();
        }),
        runWithDbContext({ isDemo: false }, () => resolveActivePrisma()),
      ]);

      expect(resA).toBe(productionPrisma);
      expect(resB).toBe(demoClient);
      expect(resC).toBe(productionPrisma);
    });
  });

  describe("Scoped status-sync cache isolation", () => {
    it("maintains separate TTL entries per context cleanly under concurrent and sequential execution", async () => {
      const demoExecSpy = vi.fn().mockResolvedValue(0);
      const demoClient = {
        $executeRaw: demoExecSpy,
        $transaction: async (fn: (tx: { $executeRaw: typeof demoExecSpy }) => Promise<unknown>) =>
          fn({ $executeRaw: demoExecSpy }),
      };
      mocks.getDemoPrismaMock.mockResolvedValue(demoClient);
      const prodExecSpy = vi.spyOn(productionPrisma, "$executeRaw").mockResolvedValue(0);
      const prodExecUnsafeSpy = vi.spyOn(productionPrisma, "$executeRawUnsafe").mockResolvedValue(0);
      const prodTxSpy = vi
        .spyOn(productionPrisma, "$transaction")
        .mockImplementation(async (fn: unknown) =>
          typeof fn === "function" ? (fn as (tx: unknown) => Promise<unknown>)(productionPrisma) : fn,
        );

      try {
        await Promise.all([
          runWithDbContext({ isDemo: true, demoSessionId: "demo_1234567890abcdef1234" }, async () => {
            await syncInstallmentStatuses("2026-12-05");
            await syncInstallmentStatuses("2026-12-05");
          }),
          runWithDbContext({ isDemo: false }, async () => {
            await syncInstallmentStatuses("2026-12-05");
          }),
        ]);
        expect(demoExecSpy).toHaveBeenCalledTimes(2); // 1 for Installment + 1 for InterestPeriod, cached on 2nd demo call
        expect(prodExecSpy).toHaveBeenCalledTimes(2); // Production still synced cleanly in parallel
      } finally {
        prodTxSpy.mockRestore();
        prodExecUnsafeSpy.mockRestore();
        prodExecSpy.mockRestore();
      }
    });
  });

  describe("Server-derived demo exit, error scrubbing, and cleanup authorization", () => {
    it("cleans only server-verified session/cookie in exitDemoAction and ignores spoofed client input", async () => {
      const cookieStore = cookieStoreWith({ siva_demo_session: "demo_11112222333344445555" });
      mocks.cookiesMock.mockResolvedValueOnce(cookieStore);
      mocks.authMock.mockResolvedValueOnce({
        user: { id: "demo_admin_singleton", isDemo: true, demoSessionId: "demo_aaaabbbbccccddddeeee" },
      });
      mocks.cleanupDemoSessionMock.mockResolvedValue(undefined);
      mocks.signOutMock.mockResolvedValueOnce(undefined);

      await (exitDemoAction as unknown as (spoofed?: string) => Promise<void>)("demo_99999999999999999999");

      expect(mocks.cleanupDemoSessionMock).toHaveBeenCalledWith("demo_aaaabbbbccccddddeeee");
      expect(mocks.cleanupDemoSessionMock).toHaveBeenCalledWith("demo_11112222333344445555");
      expect(mocks.cleanupDemoSessionMock).not.toHaveBeenCalledWith("demo_99999999999999999999");
      expect(cookieStore.deleted).toContain("siva_demo_session");
    });

    it("scrubs DB URLs and secrets from startDemoAction logs and returned UI errors", async () => {
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
      mocks.createDemoSessionMock.mockRejectedValueOnce(
        new Error("connect failed: postgresql://demo_user:supersecret@ep-demo.neon.tech/neondb?sslmode=require"),
      );

      const res = await startDemoAction();
      expect(res.error).toBeDefined();
      expect(res.error).not.toContain("supersecret");
      expect(res.error).not.toContain("ep-demo.neon.tech");
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining("[redacted-db-url]"));
      expect(consoleSpy).not.toHaveBeenCalledWith(expect.stringContaining("supersecret"));
      consoleSpy.mockRestore();
    });

    it("fails closed when CRON_SECRET is missing and rejects invalid CRON_SECRET, unauth, and demo guests", async () => {
      // 1. Missing CRON_SECRET must fail closed even if an admin session is present
      delete process.env.CRON_SECRET;
      mocks.resolveActiveAdminMock.mockResolvedValueOnce({
        id: "adm_1",
        email: "owner@example.com",
        name: "Owner",
        isDemo: false,
      });
      const missingSecretRes = await demoCleanupGet(new Request("http://localhost/api/demo/cleanup"));
      expect(missingSecretRes.status).toBe(503);
      expect(mocks.cleanupExpiredSessionsMock).not.toHaveBeenCalled();

      // Configure CRON_SECRET for subsequent checks
      process.env.CRON_SECRET = "cron-secret-value-1234";

      // 2. Invalid CRON_SECRET rejected immediately (does not fall through to cookies)
      mocks.resolveActiveAdminMock.mockResolvedValue({
        id: "adm_1",
        email: "owner@example.com",
        name: "Owner",
        isDemo: false,
      });
      const wrongBearer = await demoCleanupGet(
        new Request("http://localhost/api/demo/cleanup", {
          headers: { authorization: "Bearer wrong-secret" },
        }),
      );
      expect(wrongBearer.status).toBe(401);

      const wrongCustomHeader = await demoCleanupGet(
        new Request("http://localhost/api/demo/cleanup", {
          headers: { "x-cron-secret": "wrong-secret" },
        }),
      );
      expect(wrongCustomHeader.status).toBe(401);
      expect(mocks.resolveActiveAdminMock).not.toHaveBeenCalled();

      // 3. Unauthenticated rejected
      mocks.resolveActiveAdminMock.mockReset();
      mocks.resolveActiveAdminMock.mockResolvedValue(null);
      const unauth = await demoCleanupGet(new Request("http://localhost/api/demo/cleanup"));
      expect(unauth.status).toBe(401);

      // 4. Demo guest rejected (403)
      mocks.resolveActiveAdminMock.mockResolvedValueOnce({
        id: "demo_admin_singleton",
        email: "demo@thavanai.local",
        name: "Demo Admin",
        isDemo: true,
        demoSessionId: "demo_1234567890abcdef1234",
      });
      const demoForbidden = await demoCleanupGet(new Request("http://localhost/api/demo/cleanup"));
      expect(demoForbidden.status).toBe(403);

      // 5. Valid CRON_SECRET (Bearer & x-cron-secret) succeeds and ignores client-supplied sessionId query params
      mocks.cleanupExpiredSessionsMock.mockResolvedValueOnce(2);
      const validBearer = await demoCleanupGet(
        new Request("http://localhost/api/demo/cleanup?sessionId=demo_99999999999999999999", {
          headers: { authorization: "Bearer cron-secret-value-1234" },
        }),
      );
      expect(validBearer.status).toBe(200);
      await expect(validBearer.json()).resolves.toMatchObject({ ok: true, cleanedCount: 2 });
      expect(mocks.cleanupDemoSessionMock).not.toHaveBeenCalled();

      mocks.cleanupExpiredSessionsMock.mockResolvedValueOnce(0);
      const validHeader = await demoCleanupGet(
        new Request("http://localhost/api/demo/cleanup", {
          headers: { "x-cron-secret": "cron-secret-value-1234" },
        }),
      );
      expect(validHeader.status).toBe(200);

      // 6. Authenticated non-demo admin also works when CRON_SECRET is configured
      mocks.resolveActiveAdminMock.mockResolvedValueOnce({
        id: "adm_1",
        email: "owner@example.com",
        name: "Owner",
        isDemo: false,
      });
      mocks.cleanupExpiredSessionsMock.mockResolvedValueOnce(1);
      const prodAdmin = await demoCleanupGet(new Request("http://localhost/api/demo/cleanup"));
      expect(prodAdmin.status).toBe(200);
      expect(mocks.cleanupExpiredSessionsMock).toHaveBeenCalledTimes(3);
    });
  });
});
