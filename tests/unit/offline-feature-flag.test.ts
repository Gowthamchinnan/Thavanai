import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const authMock = vi.fn();
  const redirectMock = vi.fn((url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`) as Error & { digest?: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  });
  const controlPlatformAdminFindUniqueMock = vi.fn();
  const controlClientUpdateMock = vi.fn();
  const controlClientFindUniqueMock = vi.fn();
  const controlAuditCreateMock = vi.fn();
  const controlTxMock = vi.fn();
  const cookieGetMock = vi.fn();
  const tenantLoanFindManyMock = vi.fn();
  const tenantPaymentGroupByMock = vi.fn();
  const tenantAppSettingsFindFirstMock = vi.fn();
  const tenantAppSettingsUpsertMock = vi.fn();
  const tenantAdminFindUniqueMock = vi.fn();
  const tenantAuditCreateMock = vi.fn();
  const recordPaymentServiceMock = vi.fn();

  const tenantPrismaCore = {
    admin: { findUnique: tenantAdminFindUniqueMock },
    loan: { findMany: tenantLoanFindManyMock },
    payment: { groupBy: tenantPaymentGroupByMock },
    appSettings: {
      findFirst: tenantAppSettingsFindFirstMock,
      upsert: tenantAppSettingsUpsertMock,
    },
    auditLog: { create: tenantAuditCreateMock },
  };

  const tenantPrisma = {
    ...tenantPrismaCore,
    $transaction: async <T>(fn: (tx: typeof tenantPrismaCore) => Promise<T>) => fn(tenantPrismaCore),
  };

  return {
    authMock,
    redirectMock,
    controlPlatformAdminFindUniqueMock,
    controlClientUpdateMock,
    controlClientFindUniqueMock,
    controlAuditCreateMock,
    controlTxMock,
    cookieGetMock,
    tenantLoanFindManyMock,
    tenantPaymentGroupByMock,
    tenantAppSettingsFindFirstMock,
    tenantAppSettingsUpsertMock,
    tenantAdminFindUniqueMock,
    tenantAuditCreateMock,
    recordPaymentServiceMock,
    tenantPrisma,
  };
});

vi.mock("next/navigation", () => ({
  redirect: mocks.redirectMock,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: mocks.cookieGetMock,
    has: vi.fn(() => false),
    set: vi.fn(),
    delete: vi.fn(),
  })),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/auth", () => ({
  auth: mocks.authMock,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/control-db", () => ({
  isControlDbConfigured: () => true,
  getControlPrisma: () => ({
    platformAdmin: { findUnique: mocks.controlPlatformAdminFindUniqueMock },
    client: {
      findUnique: mocks.controlClientFindUniqueMock,
      update: mocks.controlClientUpdateMock,
    },
    platformAuditLog: { create: mocks.controlAuditCreateMock },
    $transaction: mocks.controlTxMock,
  }),
}));

vi.mock("@/lib/client-db-manager", () => ({
  evictClientPrismaPool: vi.fn(),
  getActiveClientMetadata: vi.fn(async (clientId: string) => ({
    id: clientId,
    slug: clientId,
    legalName: "Maha Finance",
    status: "ACTIVE",
  })),
  getClientPrisma: vi.fn(() => mocks.tenantPrisma),
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return {
    ...actual,
    prisma: mocks.tenantPrisma,
  };
});

vi.mock("@/lib/services/payments", () => ({
  recordPayment: mocks.recordPaymentServiceMock,
  voidPayment: vi.fn(),
  correctPayment: vi.fn(),
}));

import {
  DEFAULT_CLIENT_CONTROL,
  getClientControlConfig,
  getPlatformAdminActivityTrail,
  PRIMARY_VIRTUAL_CLIENT_ID,
  resetPlatformControlMemoryStore,
  updateClientControlConfig,
} from "@/lib/platform-control";
import { runWithDbContext } from "@/lib/db-context";
import { isOfflineModeEnabled } from "@/lib/services/feature-guard";
import { resetSlidingWindowRateLimits } from "@/lib/security";
import { updateClientFeaturesAction } from "@/app/actions/platform-clients";
import { updateClientModulePresetsAction } from "@/app/actions/platform-super-control";
import { updateSettingsAction } from "@/app/actions/settings";
import { getOfflineCachedLoansAction } from "@/app/actions/offline";
import { recordPaymentAction } from "@/app/actions/payments";
import {
  closeAllOfflineDbs,
  deleteOfflineDb,
  enqueueOfflinePayment,
  getOfflineFeatureFlagMeta,
  getOfflinePayment,
  getOutboxCounts,
  hasExistingOfflineDb,
  listCachedLoans,
  replaceCachedLoans,
  setOfflineFeatureFlagMeta,
} from "@/lib/offline/db";
import { resolveOfflineScope } from "@/lib/offline/scope";
import { isOfflineQueueAllowedPaymentType, submitPaymentWithOutbox } from "@/lib/offline/submit";
import { classifyPaymentErrorCode, runOfflineSync } from "@/lib/offline/sync";

describe("Offline Mode per-client feature flag config & authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
    mocks.controlClientFindUniqueMock.mockResolvedValue({
      id: "client_1",
      businessName: "Maha Finance",
      legalName: "Maha Finance",
      branding: { businessDisplayName: "Maha Finance" },
    });
    mocks.controlClientUpdateMock.mockResolvedValue({});
    mocks.controlAuditCreateMock.mockResolvedValue({});
    mocks.controlTxMock.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
    mocks.tenantLoanFindManyMock.mockResolvedValue([]);
    mocks.tenantPaymentGroupByMock.mockResolvedValue([]);
    mocks.tenantAppSettingsFindFirstMock.mockResolvedValue({
      id: "settings_1",
      businessName: "Maha Finance",
      receiptHeader: "H",
      receiptFooter: "F",
    });
    mocks.tenantAppSettingsUpsertMock.mockResolvedValue({
      id: "singleton",
      businessName: "Maha Finance",
      receiptHeader: "Welcome",
      receiptFooter: "Thank you",
    });
    mocks.tenantAdminFindUniqueMock.mockResolvedValue({
      id: "owner_1",
      email: "owner@c1.test",
      name: "Owner",
      passwordHash: "hash",
    });
    mocks.tenantAuditCreateMock.mockResolvedValue({});
  });

  afterEach(async () => {
    await closeAllOfflineDbs();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
  });

  it("defaults enableOfflineMode to false (missing key & legacy), true in Demo, and round-trips", async () => {
    expect(DEFAULT_CLIENT_CONTROL.enableOfflineMode).toBe(false);

    const parsed = await getClientControlConfig("client_missing_key");
    expect(parsed.enableOfflineMode).toBe(false);

    await updateClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID, {
      enableCapitalLedger: true,
    });
    const primaryParsed = await getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID);
    expect(primaryParsed.enableOfflineMode).toBe(false);

    const tenantFlagOff = await runWithDbContext({ clientId: "client_1", isDemo: false }, () =>
      isOfflineModeEnabled(),
    );
    expect(tenantFlagOff).toBe(false);

    const demoFlagOn = await runWithDbContext(
      { isDemo: true, demoSessionId: "demo_1" },
      () => isOfflineModeEnabled(),
    );
    expect(demoFlagOn).toBe(true);

    const saved = await updateClientControlConfig("client_1", { enableOfflineMode: true });
    expect(saved.enableOfflineMode).toBe(true);

    const tenantFlagOn = await runWithDbContext({ clientId: "client_1", isDemo: false }, () =>
      isOfflineModeEnabled(),
    );
    expect(tenantFlagOn).toBe(true);
  });

  it("rejects CLIENT_OWNER attempts to toggle enableOfflineMode without writing audit logs", async () => {
    mocks.authMock.mockResolvedValue({
      user: {
        id: "owner_1",
        email: "owner@client1.test",
        name: "Client Owner",
        role: "CLIENT_OWNER",
        userType: "CLIENT_USER",
        clientId: "client_1",
        isDemo: false,
      },
    });

    await expect(
      updateClientFeaturesAction("client_1", {
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
        enableOfflineMode: true,
      }),
    ).rejects.toThrow(/NEXT_REDIRECT/);

    await expect(
      updateClientModulePresetsAction("client_1", {
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
        enableCapitalLedger: false,
        runVatiFlexibleDays: false,
        enableOfflineMode: true,
        allowedRunVatiFrequencies: ["WEEKLY"],
        defaultInterestRate: "10",
        quickFillAmounts: [10000],
      }),
    ).rejects.toThrow(/NEXT_REDIRECT/);

    const cfg = await getClientControlConfig("client_1");
    expect(cfg.enableOfflineMode).toBe(false);
    expect(mocks.controlAuditCreateMock).not.toHaveBeenCalled();
    expect(await getPlatformAdminActivityTrail()).toHaveLength(0);
  });

  it("allows PLATFORM_ADMIN to toggle enableOfflineMode and writes audit logs with old -> new", async () => {
    mocks.authMock.mockResolvedValue({
      user: {
        id: "padmin_1",
        email: "super@gs.test",
        name: "Super Admin",
        role: "PLATFORM_ADMIN",
        userType: "PLATFORM_ADMIN",
        isDemo: false,
      },
    });
    mocks.controlPlatformAdminFindUniqueMock.mockResolvedValue({
      id: "padmin_1",
      emailNormalized: "super@gs.test",
      name: "Super Admin",
      passwordHash: "hash",
      isActive: true,
    });

    const onRes = await updateClientFeaturesAction("client_1", {
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      enableOfflineMode: true,
    });
    expect(onRes.ok).toBe(true);
    expect((await getClientControlConfig("client_1")).enableOfflineMode).toBe(true);

    expect(mocks.controlAuditCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          platformAdminId: "padmin_1",
          targetClientId: "client_1",
          action: "CLIENT_FEATURES_UPDATED",
          metadata: expect.objectContaining({
            event: "OFFLINE_MODE_UPDATED",
            previousValue: false,
            nextValue: true,
          }),
        }),
      }),
    );

    const activityAfterOn = await getPlatformAdminActivityTrail();
    expect(
      activityAfterOn.some((a) => a.action === "CLIENT_OFFLINE_MODE_UPDATED" && a.summary.includes("OFF -> ON")),
    ).toBe(true);

    const offRes = await updateClientModulePresetsAction("client_1", {
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      enableCapitalLedger: false,
      runVatiFlexibleDays: false,
      enableOfflineMode: false,
      allowedRunVatiFrequencies: ["WEEKLY"],
      defaultInterestRate: "10",
      quickFillAmounts: [10000],
    });
    expect(offRes.ok).toBe(true);
    expect((await getClientControlConfig("client_1")).enableOfflineMode).toBe(false);

    const activityAfterOff = await getPlatformAdminActivityTrail();
    expect(
      activityAfterOff.some((a) => a.action === "CLIENT_OFFLINE_MODE_UPDATED" && a.summary.includes("ON -> OFF")),
    ).toBe(true);
  });

  it("ignores forged enableOfflineMode in updateSettingsAction even for an authorized settings request", async () => {
    mocks.authMock.mockResolvedValue({
      user: {
        id: "owner_1",
        email: "owner@gs.test",
        name: "Primary Admin",
        role: "OWNER",
        isDemo: false,
      },
    });

    const forgedPayload = {
      businessName: "Maha Finance",
      receiptHeader: "Welcome",
      receiptFooter: "Thank you",
      enableOfflineMode: true,
    } as unknown as Parameters<typeof updateSettingsAction>[0];

    const settingsRes = await updateSettingsAction(forgedPayload);
    expect(settingsRes.ok).toBe(true);

    const primaryCfg = await getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID);
    expect(primaryCfg.enableOfflineMode).toBe(false);
    expect(mocks.tenantAppSettingsUpsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          businessName: "Maha Finance",
          receiptHeader: "Welcome",
          receiptFooter: "Thank you",
        }),
      }),
    );

    // Client owner is rejected outright from updateSettingsAction and never affects enableOfflineMode
    mocks.authMock.mockResolvedValue({
      user: {
        id: "owner_1",
        email: "owner@c1.test",
        name: "Client Owner",
        role: "CLIENT_OWNER",
        clientId: "client_target",
        isDemo: false,
      },
    });
    const clientOwnerRes = await updateSettingsAction(forgedPayload);
    expect(clientOwnerRes.ok).toBe(false);
    expect((await getClientControlConfig("client_target")).enableOfflineMode).toBe(false);
  });
});

describe("Offline Mode server guard, IDB isolation, drain-only mode, and disallowed payment types", () => {
  afterEach(async () => {
    await closeAllOfflineDbs();
  });

  it("returns OFFLINE_MODE_DISABLED from getOfflineCachedLoansAction when disabled, and loans when enabled", async () => {
    resetPlatformControlMemoryStore();
    mocks.authMock.mockResolvedValue({
      user: {
        id: "owner_1",
        email: "owner@c1.test",
        name: "Owner",
        role: "CLIENT_OWNER",
        userType: "CLIENT_USER",
        clientId: "client_cache_test",
        isDemo: false,
      },
    });

    const disabledRes = await runWithDbContext({ clientId: "client_cache_test", isDemo: false }, () =>
      getOfflineCachedLoansAction(),
    );
    expect(disabledRes).toMatchObject({
      ok: false,
      code: "OFFLINE_MODE_DISABLED",
    });

    await updateClientControlConfig("client_cache_test", { enableOfflineMode: true });
    const enabledRes = await runWithDbContext({ clientId: "client_cache_test", isDemo: false }, () =>
      getOfflineCachedLoansAction(),
    );
    expect(enabledRes).toEqual({ ok: true, loans: [] });
  });

  it("allows recordPaymentAction and clientMutationId idempotency even when enableOfflineMode is false", async () => {
    resetPlatformControlMemoryStore();
    mocks.authMock.mockResolvedValue({
      user: {
        id: "owner_1",
        email: "owner@c1.test",
        name: "Owner",
        role: "CLIENT_OWNER",
        userType: "CLIENT_USER",
        clientId: "client_drain_payment",
        isDemo: false,
      },
    });
    const mutationId = "77777777-7777-4777-8777-777777777777";
    mocks.recordPaymentServiceMock
      .mockResolvedValueOnce({
        ok: true,
        paymentId: "pay_1",
        receiptNumber: "REC-001",
        duplicate: false,
        alreadyProcessed: false,
        completed: false,
        outstandingAfter: "500.00",
      })
      .mockResolvedValueOnce({
        ok: true,
        paymentId: "pay_1",
        receiptNumber: "REC-001",
        duplicate: true,
        alreadyProcessed: true,
        completed: false,
        outstandingAfter: "500.00",
      });

    const first = await runWithDbContext({ clientId: "client_drain_payment", isDemo: false }, () =>
      recordPaymentAction({
        loanId: "loan_1",
        amount: "500.00",
        paidAt: "2026-12-18T10:00",
        collectedAt: "2026-12-18T04:30:00.000Z",
        mode: "CASH",
        notes: "",
        idempotencyKey: mutationId,
        clientMutationId: mutationId,
        paymentType: "INSTALLMENT",
        interestAmount: "0",
        principalAmount: "0",
        source: "offline_sync",
      }),
    );
    expect(first).toMatchObject({
      ok: true,
      paymentId: "pay_1",
      receiptNumber: "REC-001",
      alreadyProcessed: false,
    });

    const replay = await runWithDbContext({ clientId: "client_drain_payment", isDemo: false }, () =>
      recordPaymentAction({
        loanId: "loan_1",
        amount: "500.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        idempotencyKey: mutationId,
        clientMutationId: mutationId,
        paymentType: "INSTALLMENT",
        interestAmount: "0",
        principalAmount: "0",
      }),
    );
    expect(replay).toMatchObject({
      ok: true,
      paymentId: "pay_1",
      receiptNumber: "REC-001",
      duplicate: true,
      alreadyProcessed: true,
    });
    expect(mocks.recordPaymentServiceMock).toHaveBeenCalledTimes(2);
    expect(mocks.recordPaymentServiceMock.mock.calls[0]?.[0]).toMatchObject({
      clientMutationId: mutationId,
      idempotencyKey: mutationId,
      source: "offline_sync",
    });
  });

  it("never creates/opens IndexedDB or enqueues when offlineEnabled is false", async () => {
    const scope = resolveOfflineScope({ tenantId: "never_enabled_tenant", userId: "user_1" });
    await deleteOfflineDb(scope).catch(() => {});

    expect(await hasExistingOfflineDb(scope)).toBe(false);

    const offlineRes = await submitPaymentWithOutbox({
      scope,
      offlineEnabled: false,
      isOnline: false,
      submitOnline: vi.fn(),
      input: {
        loanId: "loan_1",
        amount: "500.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        idempotencyKey: "11111111-1111-4111-8111-111111111191",
      },
    });
    expect(offlineRes.ok).toBe(false);
    expect(await hasExistingOfflineDb(scope)).toBe(false);

    const networkErrRes = await submitPaymentWithOutbox({
      scope,
      offlineEnabled: false,
      isOnline: true,
      submitOnline: async () => {
        throw new TypeError("Failed to fetch");
      },
      input: {
        loanId: "loan_1",
        amount: "500.00",
        paidAt: "2026-12-18T10:00",
        mode: "CASH",
        notes: "",
        idempotencyKey: "11111111-1111-4111-8111-111111111192",
      },
    });
    expect(networkErrRes.ok).toBe(false);
    expect(await hasExistingOfflineDb(scope)).toBe(false);
  });

  it("keeps syncing existing PENDING entries in drainOnly mode and purges cache only when zero FAILED rows remain", async () => {
    const scope = resolveOfflineScope({ tenantId: "drain_tenant", userId: "user_1" });
    await deleteOfflineDb(scope).catch(() => {});

    await setOfflineFeatureFlagMeta(scope, true, "2026-12-18T08:00:00.000Z");
    expect((await getOfflineFeatureFlagMeta(scope))?.offlineEnabled).toBe(true);

    await replaceCachedLoans(scope, [
      {
        loanId: "loan_1",
        loanReference: "L-1",
        customerName: "Ravi",
        customerCode: "C-1",
        category: "THAVANAI",
        outstandingBalance: "1000.00",
        installmentAmount: "500.00",
        frequency: "WEEKLY",
        status: "ACTIVE",
        lastSyncedAt: "2026-12-18T08:00:00.000Z",
      },
    ]);

    const idPendingOk = "22222222-2222-4222-8222-222222222201";
    const idPendingTerminal = "22222222-2222-4222-8222-222222222202";

    await enqueueOfflinePayment(scope, {
      clientMutationId: idPendingOk,
      loanId: "loan_1",
      amount: "500.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:00:00.000Z",
    });
    await enqueueOfflinePayment(scope, {
      clientMutationId: idPendingTerminal,
      loanId: "loan_2",
      amount: "500.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:05:00.000Z",
    });

    const fetchCachedLoans = vi.fn().mockResolvedValue({
      ok: false,
      code: "OFFLINE_MODE_DISABLED" as const,
      message: "disabled",
    });

    // Pass 1: one drains to SYNCED, one fails terminally -> FAILED remains, MUST NOT purge cache
    const firstDrain = await runOfflineSync({
      scope,
      drainOnly: true,
      isOnline: true,
      fetchCachedLoans,
      submitPayment: async (payload) => {
        if (payload.clientMutationId === idPendingOk) {
          return {
            ok: true,
            paymentId: "pay_1",
            receiptNumber: "R-1",
            duplicate: false,
            completed: false,
            outstandingAfter: "500.00",
            message: "Recorded",
          };
        }
        return {
          ok: false,
          code: "LOAN_NOT_ACTIVE",
          message: "Loan is already closed",
        };
      },
    });

    expect(fetchCachedLoans).not.toHaveBeenCalled();
    expect(firstDrain.syncedCount).toBe(1);
    expect(firstDrain.failedCount).toBe(1);
    expect(firstDrain.purgedAfterDrain).toBe(false);
    expect((await listCachedLoans(scope)).length).toBe(1);
    expect((await getOfflinePayment(scope, idPendingTerminal))?.status).toBe("FAILED");

    // Pass 2: clean scenario with only PENDING -> drains and purges cache + DB completely
    const cleanScope = resolveOfflineScope({ tenantId: "drain_clean_tenant", userId: "user_1" });
    await deleteOfflineDb(cleanScope).catch(() => {});
    await replaceCachedLoans(cleanScope, [
      {
        loanId: "loan_clean",
        loanReference: "L-C",
        customerName: "Anand",
        customerCode: "C-2",
        category: "THAVANAI",
        outstandingBalance: "1000.00",
        installmentAmount: "500.00",
        frequency: "WEEKLY",
        status: "ACTIVE",
        lastSyncedAt: "2026-12-18T08:00:00.000Z",
      },
    ]);
    await enqueueOfflinePayment(cleanScope, {
      clientMutationId: "33333333-3333-4333-8333-333333333301",
      loanId: "loan_clean",
      amount: "500.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:00:00.000Z",
    });

    const cleanDrain = await runOfflineSync({
      scope: cleanScope,
      drainOnly: true,
      isOnline: true,
      submitPayment: async () => ({
        ok: true,
        paymentId: "pay_clean",
        receiptNumber: "R-2",
        duplicate: false,
        completed: false,
        outstandingAfter: "500.00",
        message: "Recorded",
      }),
    });
    expect(cleanDrain.syncedCount).toBe(1);
    expect(cleanDrain.purgedAfterDrain).toBe(true);
    expect(await hasExistingOfflineDb(cleanScope)).toBe(false);
  });

  it("classifies STOP error codes vs drain-allowed / retryable / terminal error codes and handles OFFLINE_PAYMENT_TYPE_NOT_ALLOWED in queue", async () => {
    expect(classifyPaymentErrorCode("SESSION_INVALID")).toBe("AUTH_OR_TENANT_BLOCK");
    expect(classifyPaymentErrorCode("TENANT_NOT_WRITABLE")).toBe("AUTH_OR_TENANT_BLOCK");
    expect(classifyPaymentErrorCode("FEATURE_DISABLED")).toBe("AUTH_OR_TENANT_BLOCK");
    expect(classifyPaymentErrorCode("TRANSIENT_DB_ERROR")).toBe("RETRYABLE");
    expect(classifyPaymentErrorCode("RATE_LIMITED")).toBe("RETRYABLE");
    expect(classifyPaymentErrorCode("OFFLINE_MODE_DISABLED")).toBe("TERMINAL");
    expect(classifyPaymentErrorCode("OFFLINE_PAYMENT_TYPE_NOT_ALLOWED")).toBe("TERMINAL");

    const scope = resolveOfflineScope({ tenantId: "sync_disallowed_type_tenant", userId: "user_1" });
    await deleteOfflineDb(scope).catch(() => {});

    const badId = "88888888-8888-4888-8888-888888888801";
    const goodId = "88888888-8888-4888-8888-888888888802";

    await enqueueOfflinePayment(scope, {
      clientMutationId: badId,
      loanId: "loan_vatti",
      amount: "1000.00",
      paymentMode: "CASH",
      paymentType: "COMBINED",
      interestAmount: "500.00",
      principalAmount: "500.00",
      collectedAt: "2026-12-18T09:00:00.000Z",
    });
    await enqueueOfflinePayment(scope, {
      clientMutationId: goodId,
      loanId: "loan_installment",
      amount: "500.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:05:00.000Z",
    });

    const syncRes = await runOfflineSync({
      scope,
      isOnline: true,
      submitPayment: async (payload) => {
        if (payload.clientMutationId === badId) {
          return {
            ok: false,
            code: "OFFLINE_PAYMENT_TYPE_NOT_ALLOWED",
            message: "Combined principal payment not allowed offline",
          };
        }
        return {
          ok: true,
          paymentId: "pay_after_bad",
          receiptNumber: "R-AFTER",
          duplicate: false,
          completed: false,
          outstandingAfter: "0.00",
          message: "Recorded",
        };
      },
    });

    expect(syncRes.status).toBe("completed");
    expect(syncRes.failedCount).toBe(1);
    expect(syncRes.syncedCount).toBe(1);

    const badRecord = await getOfflinePayment(scope, badId);
    expect(badRecord?.status).toBe("FAILED");
    expect(badRecord?.errorCode).toBe("OFFLINE_PAYMENT_TYPE_NOT_ALLOWED");
    expect(badRecord?.errorMessage).toContain("not allowed offline");

    const goodRecord = await getOfflinePayment(scope, goodId);
    expect(goodRecord?.status).toBe("SYNCED");
  });

  it("disallows FULL_SETTLEMENT, PRINCIPAL_ONLY, and COMBINED (principal > 0) offline while allowing INSTALLMENT, INTEREST_ONLY, default, and COMBINED (principal = 0)", async () => {
    // Unit-level helper assertions across all types
    expect(isOfflineQueueAllowedPaymentType("INSTALLMENT")).toBe(true);
    expect(isOfflineQueueAllowedPaymentType("INTEREST_ONLY")).toBe(true);
    expect(isOfflineQueueAllowedPaymentType(undefined)).toBe(true);
    expect(isOfflineQueueAllowedPaymentType("COMBINED", "0")).toBe(true);
    expect(isOfflineQueueAllowedPaymentType("COMBINED", "0.00")).toBe(true);
    expect(isOfflineQueueAllowedPaymentType("COMBINED", 0)).toBe(true);
    expect(isOfflineQueueAllowedPaymentType("COMBINED", "")).toBe(true);
    expect(isOfflineQueueAllowedPaymentType("COMBINED", undefined)).toBe(true);
    expect(isOfflineQueueAllowedPaymentType("COMBINED", "0.01")).toBe(false);
    expect(isOfflineQueueAllowedPaymentType("COMBINED", "500.00")).toBe(false);
    expect(isOfflineQueueAllowedPaymentType("COMBINED", 250)).toBe(false);
    expect(isOfflineQueueAllowedPaymentType("FULL_SETTLEMENT")).toBe(false);
    expect(isOfflineQueueAllowedPaymentType("PRINCIPAL_ONLY")).toBe(false);

    const scope = resolveOfflineScope({ tenantId: "types_tenant", userId: "user_1" });
    await deleteOfflineDb(scope).catch(() => {});

    const disallowedInputs = [
      {
        paymentType: "FULL_SETTLEMENT" as const,
        amount: "5000.00",
        interestAmount: "500.00",
        principalAmount: "4500.00",
        idempotencyKey: "44444444-4444-4444-8444-000000000001",
      },
      {
        paymentType: "PRINCIPAL_ONLY" as const,
        amount: "2000.00",
        interestAmount: "0",
        principalAmount: "2000.00",
        idempotencyKey: "44444444-4444-4444-8444-000000000002",
      },
      {
        paymentType: "COMBINED" as const,
        amount: "800.00",
        interestAmount: "300.00",
        principalAmount: "500.00",
        idempotencyKey: "44444444-4444-4444-8444-000000000003",
      },
    ];

    for (const item of disallowedInputs) {
      const res = await submitPaymentWithOutbox({
        scope,
        offlineEnabled: true,
        isOnline: false,
        submitOnline: vi.fn(),
        input: {
          loanId: "loan_vatti",
          amount: item.amount,
          paidAt: "2026-12-18T10:00",
          mode: "CASH",
          notes: "",
          paymentType: item.paymentType,
          interestAmount: item.interestAmount,
          principalAmount: item.principalAmount,
          idempotencyKey: item.idempotencyKey,
        },
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("OFFLINE_PAYMENT_TYPE_NOT_ALLOWED");
        expect(res.message).toMatch(/Combined payments with a principal portion/i);
      }
    }

    expect(await hasExistingOfflineDb(scope)).toBe(false);

    const allowedInputs = [
      {
        paymentType: "INSTALLMENT" as const,
        amount: "500.00",
        interestAmount: "0",
        principalAmount: "0",
        idempotencyKey: "55555555-5555-4555-8555-000000000001",
      },
      {
        paymentType: "INTEREST_ONLY" as const,
        amount: "500.00",
        interestAmount: "500.00",
        principalAmount: "0",
        idempotencyKey: "55555555-5555-4555-8555-000000000002",
      },
      {
        paymentType: undefined,
        amount: "500.00",
        interestAmount: "500.00",
        principalAmount: "0",
        idempotencyKey: "55555555-5555-4555-8555-000000000003",
      },
      {
        paymentType: "COMBINED" as const,
        amount: "500.00",
        interestAmount: "500.00",
        principalAmount: "0.00",
        idempotencyKey: "55555555-5555-4555-8555-000000000004",
      },
    ];

    for (const item of allowedInputs) {
      const res = await submitPaymentWithOutbox({
        scope,
        offlineEnabled: true,
        isOnline: false,
        submitOnline: vi.fn(),
        input: {
          loanId: "loan_vatti",
          amount: item.amount,
          paidAt: "2026-12-18T10:00",
          mode: "CASH",
          notes: "",
          paymentType: item.paymentType,
          interestAmount: item.interestAmount,
          principalAmount: item.principalAmount,
          idempotencyKey: item.idempotencyKey,
        },
      });
      expect(res.ok).toBe(true);
    }

    const counts = await getOutboxCounts(scope);
    expect(counts.pending).toBe(4);
  });

  it("hasExistingOfflineDb safely probes missing databases without creating orphans when indexedDB.databases() and localStorage are unavailable", async () => {
    const missingScope = resolveOfflineScope({ tenantId: "probe_never_created", userId: "user_1" });
    const existingScope = resolveOfflineScope({ tenantId: "probe_preexisting", userId: "user_1" });
    await deleteOfflineDb(missingScope).catch(() => {});
    await deleteOfflineDb(existingScope).catch(() => {});

    // Pre-create only `existingScope` and then close its cached handle so map lookup isn't hit
    await setOfflineFeatureFlagMeta(existingScope, true);
    await closeAllOfflineDbs();

    const originalDatabases = globalThis.indexedDB.databases;
    // Simulate a browser without indexedDB.databases()
    Object.defineProperty(globalThis.indexedDB, "databases", {
      value: undefined,
      configurable: true,
    });

    try {
      // Missing DB with no localStorage hint -> returns false
      expect(await hasExistingOfflineDb(missingScope)).toBe(false);
      // Pre-existing DB with no localStorage hint -> returns true cleanly
      expect(await hasExistingOfflineDb(existingScope)).toBe(true);
    } finally {
      Object.defineProperty(globalThis.indexedDB, "databases", {
        value: originalDatabases,
        configurable: true,
      });
    }

    // Verify with real indexedDB.databases() that probing `missingScope` did NOT leave an orphan empty DB
    const dbsAfterProbe = await globalThis.indexedDB.databases();
    expect(dbsAfterProbe.some((d) => d.name === missingScope.dbName)).toBe(false);
    expect(dbsAfterProbe.some((d) => d.name === existingScope.dbName)).toBe(true);
  });
});
