import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const authMock = vi.fn();
  const adminFindUniqueMock = vi.fn();
  const auditFindFirstMock = vi.fn();
  const platformAuditFindManyMock = vi.fn();
  const getActiveClientMetadataMock = vi.fn();
  const isDemoSessionActiveMock = vi.fn();

  return {
    authMock,
    adminFindUniqueMock,
    auditFindFirstMock,
    platformAuditFindManyMock,
    getActiveClientMetadataMock,
    isDemoSessionActiveMock,
    tenantPrisma: {
      admin: { findUnique: adminFindUniqueMock },
      auditLog: { findFirst: auditFindFirstMock },
    },
  };
});

vi.mock("@/auth", () => ({
  auth: mocks.authMock,
}));

vi.mock("@/lib/control-db", () => ({
  isControlDbConfigured: () => true,
  getControlPrisma: () => ({
    platformAuditLog: { findMany: mocks.platformAuditFindManyMock },
  }),
}));

vi.mock("@/lib/client-db-manager", () => ({
  getActiveClientMetadata: mocks.getActiveClientMetadataMock,
  getClientPrisma: vi.fn(() => mocks.tenantPrisma),
}));

vi.mock("@/lib/db", () => ({
  prisma: mocks.tenantPrisma,
}));

vi.mock("@/lib/demo/demo-engine", () => ({
  isDemoSessionActive: mocks.isDemoSessionActiveMock,
}));

import { TenantUnavailableError } from "@/lib/errors";
import {
  resetPlatformControlMemoryStore,
  updateClientControlConfig,
} from "@/lib/platform-control";
import { sessionFingerprint } from "@/lib/session-epoch";
import {
  validateOfflineSyncSession,
  verifyOnlinePinSetupAuth,
} from "@/lib/services/offline-session";
import {
  closeAllOfflineDbs,
  closeOfflineDb,
  deleteOfflineDb,
  enqueueOfflinePayment,
  getOfflinePayment,
  getOfflineSessionRecord,
  getOutboxCounts,
  hasExistingOfflineDb,
  listCachedLoans,
  listRawCachedLoans,
  replaceCachedLoans,
} from "@/lib/offline/db";
import {
  hashPinWithPbkdf2,
  isEncryptedCachedLoanRecord,
  PBKDF2_ITERATIONS,
  PIN_ALGORITHM,
  validatePinStrength,
  verifyPinWithPbkdf2,
} from "@/lib/offline/pin-crypto";
import { resolveOfflineScope } from "@/lib/offline/scope";
import {
  attemptOfflinePinUnlock,
  MAX_PIN_FAILED_ATTEMPTS,
  OFFLINE_MAX_AGE_MS,
  refreshOfflineSessionOnlineVerification,
  setupOfflinePinSession,
  wipeOfflineOnLogout,
} from "@/lib/offline/session";
import { createServerSessionBeforeSync, runOfflineSync } from "@/lib/offline/sync";

describe("Phase 2 PBKDF2 PIN crypto, strength rules, AES-GCM loan cache, and IDB v3 upgrade", () => {
  afterEach(async () => {
    await closeAllOfflineDbs();
  });

  it("rejects weak/trivial PINs and accepts strong 4-digit PINs", () => {
    for (const weak of ["0000", "1111", "9999", "1234", "4321", "9876", "1212", "1122", "2580", "123", "12a4", ""]) {
      expect(validatePinStrength(weak).valid, `Expected ${weak} to be rejected`).toBe(false);
    }
    for (const strong of ["4829", "7391", "1947", "8053"]) {
      expect(validatePinStrength(strong).valid, `Expected ${strong} to be allowed`).toBe(true);
    }
  });

  it("hashes with PBKDF2-SHA256 >= 310k iterations, constant-time verifies, and encrypts cached_loans", async () => {
    const t0 = performance.now();
    const hashed = await hashPinWithPbkdf2("4829");
    const setupElapsedMs = performance.now() - t0;

    expect(hashed.pinParams.algorithm).toBe(PIN_ALGORITHM);
    expect(hashed.pinParams.iterations).toBeGreaterThanOrEqual(PBKDF2_ITERATIONS);
    expect(Buffer.from(hashed.pinSalt, "base64").byteLength).toBe(16);

    const tVerify = performance.now();
    const okVerify = await verifyPinWithPbkdf2("4829", hashed);
    const verifyElapsedMs = performance.now() - tVerify;
    expect(okVerify.ok).toBe(true);
    expect(okVerify.dek).not.toBeNull();
    expect(setupElapsedMs).toBeGreaterThanOrEqual(0);
    expect(verifyElapsedMs).toBeLessThan(1500);

    const badVerify = await verifyPinWithPbkdf2("4820", hashed);
    expect(badVerify.ok).toBe(false);
    expect(badVerify.dek).toBeNull();

    const scope = resolveOfflineScope({ tenantId: "crypto_tenant", userId: "owner_1" });
    await deleteOfflineDb(scope).catch(() => {});

    await replaceCachedLoans(
      scope,
      [
        {
          loanId: "loan_enc_1",
          loanReference: "TM-L2026-00001",
          customerName: "S. Lakshmi",
          customerCode: "TM-C0001",
          category: "THAVANAI",
          outstandingBalance: "4500.00",
          installmentAmount: "500.00",
          frequency: "WEEKLY",
          status: "ACTIVE",
          lastSyncedAt: "2026-12-18T10:00:00.000Z",
        },
      ],
      hashed.dek,
    );

    const rawRows = await listRawCachedLoans(scope);
    expect(rawRows).toHaveLength(1);
    expect(isEncryptedCachedLoanRecord(rawRows[0]!)).toBe(true);
    expect(JSON.stringify(rawRows[0])).not.toContain("Lakshmi");

    // Unreadable without DEK
    expect(await listCachedLoans(scope, null)).toHaveLength(0);
    // Decrypted cleanly with DEK
    const decrypted = await listCachedLoans(scope, okVerify.dek);
    expect(decrypted).toHaveLength(1);
    expect(decrypted[0]?.customerName).toBe("S. Lakshmi");
    expect(decrypted[0]?.outstandingBalance).toBe("4500.00");
  });

  it("upgrades existing v1/v2 IndexedDB safely to v3 without losing Phase 1 outbox rows", async () => {
    const scope = resolveOfflineScope({ tenantId: "upgrade_v1_tenant", userId: "owner_1" });
    await deleteOfflineDb(scope).catch(() => {});

    // Create a v1 database manually with Phase 1 data
    const v1Db = await openDB(scope.dbName, 1, {
      upgrade(db) {
        db.createObjectStore("cached_loans", { keyPath: "loanId" });
        const outbox = db.createObjectStore("offline_payments", { keyPath: "clientMutationId" });
        outbox.createIndex("status", "status");
        outbox.createIndex("loanId", "loanId");
        outbox.createIndex("collectedAt", "collectedAt");
      },
    });
    await v1Db.put("offline_payments", {
      clientMutationId: "11111111-1111-4111-8111-111111111101",
      loanId: "loan_legacy",
      amount: "750.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      notes: "legacy pending",
      collectedAt: "2026-12-18T08:00:00.000Z",
      status: "PENDING",
      retryCount: 0,
      errorMessage: null,
      errorCode: null,
      createdAt: "2026-12-18T08:00:00.000Z",
      updatedAt: "2026-12-18T08:00:00.000Z",
    });
    v1Db.close();

    // Open with v3 repository and set up an offline PIN
    const setup = await setupOfflinePinSession({
      scope,
      userId: "owner_1",
      tenantId: "upgrade_v1_tenant",
      role: "CLIENT_OWNER",
      name: "Karthik",
      pin: "4829",
    });
    expect(setup.ok).toBe(true);

    // Phase 1 row is untouched and readable
    const preserved = await getOfflinePayment(scope, "11111111-1111-4111-8111-111111111101");
    expect(preserved?.amount).toBe("750.00");
    expect(preserved?.status).toBe("PENDING");
    expect((await getOfflineSessionRecord(scope))?.name).toBe("Karthik");
  });
});

describe("Phase 2 lockout escalation, expiry, scope isolation, and logout cleanup", () => {
  afterEach(async () => {
    await closeAllOfflineDbs();
  });

  it("enforces escalating lockout, 10-fail online relogin, and never deletes pending entries", async () => {
    const scope = resolveOfflineScope({ tenantId: "lockout_tenant", userId: "owner_1" });
    await deleteOfflineDb(scope).catch(() => {});

    const baseNow = new Date("2026-12-18T10:00:00.000Z");
    const setup = await setupOfflinePinSession({
      scope,
      userId: "owner_1",
      tenantId: "lockout_tenant",
      role: "CLIENT_OWNER",
      name: "Owner",
      pin: "4829",
      now: baseNow,
    });
    expect(setup.ok).toBe(true);

    await enqueueOfflinePayment(scope, {
      clientMutationId: "22222222-2222-4222-8222-222222222201",
      loanId: "loan_1",
      amount: "900.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: baseNow.toISOString(),
    });

    let cursorMs = baseNow.getTime();
    // Attempts 1..4 -> immediate WRONG_PIN
    for (let i = 1; i <= 4; i += 1) {
      const r = await attemptOfflinePinUnlock(scope, "9999", new Date(cursorMs));
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.reason).toBe("WRONG_PIN");
        expect(r.failedAttempts).toBe(i);
      }
    }

    // Attempt 5 -> 1 min lockout
    const r5 = await attemptOfflinePinUnlock(scope, "9999", new Date(cursorMs));
    expect(r5.ok).toBe(false);
    if (!r5.ok) {
      expect(r5.reason).toBe("LOCKED_OUT");
      expect(r5.retryAfterSeconds).toBe(60);
    }

    // Blocked while inside 1-min window even with correct PIN
    const blockedDuringLock = await attemptOfflinePinUnlock(scope, "4829", new Date(cursorMs + 30_000));
    expect(blockedDuringLock.ok).toBe(false);
    if (!blockedDuringLock.ok) expect(blockedDuringLock.reason).toBe("LOCKED_OUT");

    // Escalate attempts 6..9 past each lockout window
    const expectedEscalationSec = [5 * 60, 15 * 60, 30 * 60, 60 * 60];
    for (let idx = 0; idx < expectedEscalationSec.length; idx += 1) {
      const prevWaitMs = idx === 0 ? 60_001 : expectedEscalationSec[idx - 1]! * 1000 + 1;
      cursorMs += prevWaitMs;
      const res = await attemptOfflinePinUnlock(scope, "9999", new Date(cursorMs));
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe("LOCKED_OUT");
        expect(res.retryAfterSeconds).toBe(expectedEscalationSec[idx]);
      }
    }

    // Attempt 10 -> REAUTH_REQUIRED permanently until online login refreshes session
    cursorMs += 60 * 60_000 + 1;
    const r10 = await attemptOfflinePinUnlock(scope, "9999", new Date(cursorMs));
    expect(r10.ok).toBe(false);
    if (!r10.ok) {
      expect(r10.reason).toBe("REAUTH_REQUIRED");
      expect(r10.failedAttempts).toBe(MAX_PIN_FAILED_ATTEMPTS);
    }

    // Even waiting 12 hours later with the right PIN stays REAUTH_REQUIRED
    const rAfterWait = await attemptOfflinePinUnlock(scope, "4829", new Date(cursorMs + 12 * 3600_000));
    expect(rAfterWait.ok).toBe(false);
    if (!rAfterWait.ok) expect(rAfterWait.reason).toBe("REAUTH_REQUIRED");

    // Pending entries are NEVER deleted
    expect((await getOutboxCounts(scope)).pending).toBe(1);

    // Online re-login resets failedAttempts & allows unlock again
    await refreshOfflineSessionOnlineVerification(scope, new Date(cursorMs + 12 * 3600_000));
    const unlockedAfterReauth = await attemptOfflinePinUnlock(
      scope,
      "4829",
      new Date(cursorMs + 12 * 3600_000 + 1000),
    );
    expect(unlockedAfterReauth.ok).toBe(true);
  });

  it("refuses offline unlock past offlineExpiresAt (7 days) and enforces scope isolation", async () => {
    const scopeA = resolveOfflineScope({ tenantId: "iso_tenant_a", userId: "owner_a" });
    const scopeB = resolveOfflineScope({ tenantId: "iso_tenant_b", userId: "owner_b" });
    await deleteOfflineDb(scopeA).catch(() => {});
    await deleteOfflineDb(scopeB).catch(() => {});

    const start = new Date("2026-12-01T09:00:00.000Z");
    await setupOfflinePinSession({
      scope: scopeA,
      userId: "owner_a",
      tenantId: "iso_tenant_a",
      role: "CLIENT_OWNER",
      name: "User A",
      pin: "4829",
      now: start,
    });

    // User B cannot unlock or see User A's offline session
    const userBAttempt = await attemptOfflinePinUnlock(scopeB, "4829", start);
    expect(userBAttempt.ok).toBe(false);
    if (!userBAttempt.ok) expect(userBAttempt.reason).toBe("NO_SESSION");
    expect(await getOfflineSessionRecord(scopeB)).toBeUndefined();

    // User A past 7-day expiry is refused
    const expiredAt = new Date(start.getTime() + OFFLINE_MAX_AGE_MS + 1);
    const expiredAttempt = await attemptOfflinePinUnlock(scopeA, "4829", expiredAt);
    expect(expiredAttempt.ok).toBe(false);
    if (!expiredAttempt.ok) {
      expect(expiredAttempt.reason).toBe("OFFLINE_EXPIRED");
      expect(expiredAttempt.message).toMatch(/sign in online/i);
    }
  });

  it("logout wipes PIN + cached_loans while keeping unsynced outbox if pending exist, and wipes all if none exist", async () => {
    const scopeWithPending = resolveOfflineScope({ tenantId: "logout_keep", userId: "owner_1" });
    const scopeClean = resolveOfflineScope({ tenantId: "logout_wipe", userId: "owner_1" });
    await deleteOfflineDb(scopeWithPending).catch(() => {});
    await deleteOfflineDb(scopeClean).catch(() => {});

    const s1 = await setupOfflinePinSession({
      scope: scopeWithPending,
      userId: "owner_1",
      tenantId: "logout_keep",
      role: "CLIENT_OWNER",
      name: "Owner",
      pin: "4829",
    });
    expect(s1.ok).toBe(true);
    if (s1.ok) {
      await replaceCachedLoans(
        scopeWithPending,
        [
          {
            loanId: "loan_1",
            loanReference: "L-1",
            customerName: "Anand",
            customerCode: "C-1",
            category: "THAVANAI",
            outstandingBalance: "500.00",
            installmentAmount: "100.00",
            frequency: "WEEKLY",
            status: "ACTIVE",
            lastSyncedAt: "2026-12-18T10:00:00.000Z",
          },
        ],
        s1.dek,
      );
    }
    await enqueueOfflinePayment(scopeWithPending, {
      clientMutationId: "33333333-3333-4333-8333-333333333301",
      loanId: "loan_1",
      amount: "100.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T10:05:00.000Z",
    });

    const resKeep = await wipeOfflineOnLogout(scopeWithPending);
    expect(resKeep).toEqual({ keptUnsyncedOutbox: true, preservedCount: 1 });
    expect(await getOfflineSessionRecord(scopeWithPending)).toBeUndefined();
    expect(await listRawCachedLoans(scopeWithPending)).toHaveLength(0);
    expect((await getOutboxCounts(scopeWithPending)).pending).toBe(1);

    // Clean scope without pending items -> whole DB wiped
    await setupOfflinePinSession({
      scope: scopeClean,
      userId: "owner_1",
      tenantId: "logout_wipe",
      role: "CLIENT_OWNER",
      name: "Owner",
      pin: "4829",
    });
    await closeOfflineDb(scopeClean);
    const resWipe = await wipeOfflineOnLogout(scopeClean);
    expect(resWipe).toEqual({ keptUnsyncedOutbox: false, preservedCount: 0 });
    expect(await hasExistingOfflineDb(scopeClean)).toBe(false);
  });
});

describe("Phase 2 online session validation before sync, password-reset PIN invalidation, DEMO_GUEST, and flag gating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlatformControlMemoryStore();
    mocks.auditFindFirstMock.mockResolvedValue(null);
    mocks.platformAuditFindManyMock.mockResolvedValue([]);
    mocks.getActiveClientMetadataMock.mockResolvedValue({
      id: "client_sync_1",
      slug: "client_sync_1",
      legalName: "Maha Finance",
      status: "ACTIVE",
    });
    mocks.isDemoSessionActiveMock.mockResolvedValue(true);
  });

  afterEach(async () => {
    await closeAllOfflineDbs();
    resetPlatformControlMemoryStore();
  });

  it("distinguishes every server-invalidation code, blocks sync while preserving entries, and invalidates PIN on password reset", async () => {
    const scope = resolveOfflineScope({ tenantId: "client_sync_1", userId: "owner_1" });
    await deleteOfflineDb(scope).catch(() => {});

    await setupOfflinePinSession({
      scope,
      userId: "owner_1",
      tenantId: "client_sync_1",
      role: "CLIENT_OWNER",
      name: "Owner",
      pin: "4829",
      now: new Date("2026-12-18T09:00:00.000Z"),
    });
    await enqueueOfflinePayment(scope, {
      clientMutationId: "44444444-4444-4444-8444-444444444401",
      loanId: "loan_1",
      amount: "400.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:05:00.000Z",
    });

    const submitPayment = vi.fn();
    const runWithServerSession = async () =>
      runOfflineSync({
        scope,
        isOnline: true,
        submitPayment,
        beforeSync: createServerSessionBeforeSync({
          validateSession: () =>
            validateOfflineSyncSession({ lastPinCachedAt: "2026-12-18T09:00:00.000Z" }),
          pendingCount: 1,
          allowDrainWhenFlagDisabled: false,
          onPinInvalidated: async () => {
            const { deleteOfflineSessionRecord } = await import("@/lib/offline/db");
            await deleteOfflineSessionRecord(scope);
          },
        }),
      });

    // 1. Expired JWT
    mocks.authMock.mockResolvedValue(null);
    const expiredRes = await runWithServerSession();
    expect(expiredRes.status).toBe("blocked");
    expect(expiredRes.needsReauth).toBe(true);
    expect(expiredRes.blockedReasonCode).toBe("EXPIRED_JWT");
    expect(expiredRes.blockedReason).toContain("Session expired");

    // 2. Active session setup for remaining checks
    const validHash = "argon2_hash_v1";
    const epochV1 = sessionFingerprint(validHash);
    await updateClientControlConfig("client_sync_1", { enableOfflineMode: true });

    mocks.authMock.mockResolvedValue({
      user: {
        id: "owner_1",
        email: "owner@c1.test",
        name: "Owner",
        role: "CLIENT_OWNER",
        clientId: "client_sync_1",
        sessionEpoch: epochV1,
        sessionIssuedAt: 1_700_000_000_000,
        isDemo: false,
      },
    });

    // 2a. Flag disabled
    await updateClientControlConfig("client_sync_1", { enableOfflineMode: false });
    mocks.adminFindUniqueMock.mockResolvedValue({ id: "owner_1", passwordHash: validHash });
    const flagOffRes = await runWithServerSession();
    expect(flagOffRes.status).toBe("blocked");
    expect(flagOffRes.blockedReasonCode).toBe("FLAG_DISABLED");

    // Re-enable flag for subsequent checks
    await updateClientControlConfig("client_sync_1", { enableOfflineMode: true });

    // 2b. Billing hold
    await updateClientControlConfig("client_sync_1", { billingHold: true, maintenanceMode: false });
    const billingRes = await runWithServerSession();
    expect(billingRes.status).toBe("blocked");
    expect(billingRes.blockedReasonCode).toBe("BILLING_HOLD");

    // 2c. Maintenance mode
    await updateClientControlConfig("client_sync_1", { billingHold: false, maintenanceMode: true });
    const maintRes = await runWithServerSession();
    expect(maintRes.status).toBe("blocked");
    expect(maintRes.blockedReasonCode).toBe("MAINTENANCE_MODE");

    // 2d. Force logout
    await updateClientControlConfig("client_sync_1", {
      maintenanceMode: false,
      forceLogoutBefore: 1_700_000_500_000,
    });
    const forceLogoutRes = await runWithServerSession();
    expect(forceLogoutRes.status).toBe("blocked");
    expect(forceLogoutRes.needsReauth).toBe(true);
    expect(forceLogoutRes.blockedReasonCode).toBe("FORCE_LOGOUT");
    await updateClientControlConfig("client_sync_1", { forceLogoutBefore: null });

    // 2e. Client suspended
    mocks.getActiveClientMetadataMock.mockRejectedValueOnce(
      new TenantUnavailableError("Workspace is suspended."),
    );
    const suspendedRes = await runWithServerSession();
    expect(suspendedRes.status).toBe("blocked");
    expect(suspendedRes.needsReauth).toBe(true);
    expect(suspendedRes.blockedReasonCode).toBe("CLIENT_SUSPENDED");

    // 2f. Password reset (sessionEpoch mismatch) -> blocks sync AND invalidates stored PIN!
    expect(await getOfflineSessionRecord(scope)).toBeDefined();
    mocks.adminFindUniqueMock.mockResolvedValue({ id: "owner_1", passwordHash: "argon2_hash_v2_reset" });
    const pwResetRes = await runWithServerSession();
    expect(pwResetRes.status).toBe("blocked");
    expect(pwResetRes.needsReauth).toBe(true);
    expect(pwResetRes.blockedReasonCode).toBe("PASSWORD_RESET");
    expect(pwResetRes.pinInvalidated).toBe(true);
    expect(await getOfflineSessionRecord(scope)).toBeUndefined();

    // Pending outbox entry was preserved through every single block and submitPayment never fired
    expect(submitPayment).not.toHaveBeenCalled();
    expect((await getOutboxCounts(scope)).pending).toBe(1);

    // 3. Even after user signs back in online with new password, audit trail after PIN cachedAt signals invalidatePin
    mocks.authMock.mockResolvedValue({
      user: {
        id: "owner_1",
        email: "owner@c1.test",
        name: "Owner",
        role: "CLIENT_OWNER",
        clientId: "client_sync_1",
        sessionEpoch: sessionFingerprint("argon2_hash_v2_reset"),
        sessionIssuedAt: 1_700_000_900_000,
        isDemo: false,
      },
    });
    mocks.auditFindFirstMock.mockResolvedValueOnce({ createdAt: new Date("2026-12-18T09:30:00.000Z") });
    const postLoginCheck = await validateOfflineSyncSession({
      lastPinCachedAt: "2026-12-18T09:00:00.000Z",
    });
    expect(postLoginCheck.ok).toBe(true);
    expect(postLoginCheck.invalidatePin).toBe(true);
  });

  it("skips PIN for DEMO_GUEST and blocks PIN setup when enableOfflineMode is false", async () => {
    mocks.authMock.mockResolvedValue({
      user: {
        id: "demo_admin",
        email: "demo@thavanai.local",
        name: "Demo Guest",
        role: "DEMO_GUEST",
        isDemo: true,
        demoSessionId: "demo_1234",
      },
    });

    const demoValidation = await validateOfflineSyncSession();
    expect(demoValidation.ok).toBe(true);
    expect(demoValidation.offlineEnabled).toBe(true);

    const demoPinSetup = await verifyOnlinePinSetupAuth();
    expect(demoPinSetup.ok).toBe(false);
    if (!demoPinSetup.ok) {
      expect(demoPinSetup.message).toMatch(/Demo sessions do not use an offline PIN/i);
    }

    // Tenant with enableOfflineMode OFF cannot set up offline PIN
    await updateClientControlConfig("client_no_pin", { enableOfflineMode: false });
    mocks.authMock.mockResolvedValue({
      user: {
        id: "owner_1",
        email: "owner@nop.test",
        name: "Owner",
        role: "CLIENT_OWNER",
        clientId: "client_no_pin",
        isDemo: false,
      },
    });
    mocks.adminFindUniqueMock.mockResolvedValue({ id: "owner_1", passwordHash: "h" });

    const disabledPinSetup = await verifyOnlinePinSetupAuth();
    expect(disabledPinSetup.ok).toBe(false);
    if (!disabledPinSetup.ok) {
      expect(disabledPinSetup.message).toMatch(/Offline Mode is disabled/i);
    }
  });
});
