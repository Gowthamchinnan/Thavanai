import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  closeAllOfflineDbs,
  closeOfflineDb,
  countPendingOfflinePayments,
  enqueueOfflinePayment,
  getOfflinePayment,
  listCachedLoans,
  listOfflinePaymentsByStatus,
  markOfflinePaymentSyncing,
  pruneOldSyncedPayments,
  refreshCachedLoans,
  resetStuckSyncingPayments,
} from "@/lib/offline/db";
import { resolveOfflineScope } from "@/lib/offline/scope";
import { isNetworkError, submitPaymentWithOutbox } from "@/lib/offline/submit";
import { computeBackoffMs, runOfflineSync } from "@/lib/offline/sync";

describe("Offline scope isolation", () => {
  it("produces distinct non-colliding database names for different tenants, users, and demo sessions", () => {
    const s1 = resolveOfflineScope({ tenantId: "client_a", userId: "user_1" });
    const s2 = resolveOfflineScope({ tenantId: "client_b", userId: "user_1" });
    const s3 = resolveOfflineScope({ tenantId: "client_a", userId: "user_2" });
    const d1 = resolveOfflineScope({ userId: "demo_admin", isDemo: true, demoSessionId: "demo_111" });
    const d2 = resolveOfflineScope({ userId: "demo_admin", isDemo: true, demoSessionId: "demo_222" });

    const names = new Set([s1.dbName, s2.dbName, s3.dbName, d1.dbName, d2.dbName]);
    expect(names.size).toBe(5);

    // Separator characters cannot cause cross-scope collision
    const c1 = resolveOfflineScope({ tenantId: "a_b", userId: "c" });
    const c2 = resolveOfflineScope({ tenantId: "a", userId: "b_c" });
    expect(c1.dbName).not.toBe(c2.dbName);
  });

  it("isolates IndexedDB records completely across different scopes on the same device", async () => {
    const scopeA = resolveOfflineScope({ tenantId: "tenant_alpha", userId: "owner_1" });
    const scopeB = resolveOfflineScope({ tenantId: "tenant_beta", userId: "owner_1" });

    await enqueueOfflinePayment(scopeA, {
      clientMutationId: "11111111-1111-4111-8111-111111111111",
      loanId: "loan_a",
      amount: "700.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:00:00.000Z",
    });

    expect(await countPendingOfflinePayments(scopeA)).toBe(1);
    expect(await countPendingOfflinePayments(scopeB)).toBe(0);
    expect(await getOfflinePayment(scopeB, "11111111-1111-4111-8111-111111111111")).toBeUndefined();
  });
});

describe("IndexedDB outbox persistence, ordering, pruning, and loan cache", () => {
  afterEach(async () => {
    await closeAllOfflineDbs();
  });

  it("persists queued entries across DB close/reopen, preserves collectedAt order, and prunes old synced rows", async () => {
    const scope = resolveOfflineScope({ tenantId: "tenant_persist", userId: "user_1" });

    await enqueueOfflinePayment(scope, {
      clientMutationId: "22222222-2222-4222-8222-222222222222",
      loanId: "loan_1",
      amount: "500.00",
      paymentMode: "UPI",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T10:30:00.000Z",
    });
    await enqueueOfflinePayment(scope, {
      clientMutationId: "11111111-1111-4111-8111-111111111112",
      loanId: "loan_1",
      amount: "300.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:30:00.000Z",
    });

    // Simulate page reload by closing DB connection and reopening
    await closeOfflineDb(scope);

    const pending = await listOfflinePaymentsByStatus(scope, "PENDING");
    expect(pending.map((p) => p.clientMutationId)).toEqual([
      "11111111-1111-4111-8111-111111111112",
      "22222222-2222-4222-8222-222222222222",
    ]);

    // Refresh cached_loans
    await refreshCachedLoans(scope, async () => ({
      ok: true,
      loans: [
        {
          loanId: "loan_1",
          loanReference: "TM-L2026-00001",
          customerName: "R. Selvam",
          customerCode: "TM-C0001",
          category: "THAVANAI",
          outstandingBalance: "2500.00",
          installmentAmount: "500.00",
          frequency: "WEEKLY",
          status: "ACTIVE",
          lastSyncedAt: "2026-12-18T10:00:00.000Z",
        },
      ],
    }));
    const cached = await listCachedLoans(scope);
    expect(cached).toHaveLength(1);
    expect(cached[0]?.outstandingBalance).toBe("2500.00");

    // Sync and prune entries older than 7 days
    await runOfflineSync({
      scope,
      isOnline: true,
      submitPayment: async (payload) => ({
        ok: true,
        paymentId: `pay_${payload.clientMutationId}`,
        receiptNumber: "TM-R2026-00010",
        duplicate: false,
        completed: false,
        outstandingAfter: "2000.00",
        message: "Recorded",
      }),
    });

    expect(await countPendingOfflinePayments(scope)).toBe(0);
    const futureNow = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    const pruned = await pruneOldSyncedPayments(scope, 7, futureNow);
    expect(pruned).toBe(2);
    expect(await listOfflinePaymentsByStatus(scope, "SYNCED")).toHaveLength(0);
  });
});

describe("isNetworkError & submitPaymentWithOutbox", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await closeAllOfflineDbs();
  });

  it("classifies transport/fetch failures as network errors and rejects application objects", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(new Error("An unexpected response was received from the server."))).toBe(true);
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    expect(isNetworkError(abortErr)).toBe(true);
    expect(isNetworkError(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }))).toBe(true);

    vi.stubGlobal("navigator", { onLine: false });
    expect(isNetworkError(new Error("Unknown connection reset"))).toBe(true);

    expect(isNetworkError(null)).toBe(false);
    expect(isNetworkError({ ok: false, code: "OVERPAYMENT", message: "Exceeds balance" })).toBe(false);
  });

  it("enqueues offline with stable clientMutationId when offline or on network error, and never enqueues app errors", async () => {
    const scope = resolveOfflineScope({ tenantId: "tenant_wrap", userId: "user_1" });

    // 1. Offline -> enqueues directly
    const offRes = await submitPaymentWithOutbox({
      scope,
      isOnline: false,
      submitOnline: vi.fn(),
      input: {
        loanId: "loan_off",
        amount: "500.00",
        paidAt: "2026-12-18T11:00",
        mode: "CASH",
        notes: "",
        interestAmount: "0",
        principalAmount: "0",
      },
    });
    expect(offRes).toMatchObject({ ok: true, mode: "offline", provisional: true });
    if (offRes.ok && offRes.provisional) {
      const stored = await getOfflinePayment(scope, offRes.clientMutationId);
      expect(stored?.status).toBe("PENDING");
      expect(stored?.amount).toBe("500.00");
    }

    // 2. Network error during online attempt -> enqueues with the SAME clientMutationId sent online
    let sentKey = "";
    const netRes = await submitPaymentWithOutbox({
      scope,
      isOnline: true,
      submitOnline: async (payload) => {
        sentKey = payload.clientMutationId ?? "";
        throw new TypeError("Failed to fetch");
      },
      input: {
        loanId: "loan_net",
        amount: "650.00",
        paidAt: "2026-12-18T11:05",
        mode: "UPI",
        notes: "",
        interestAmount: "0",
        principalAmount: "0",
      },
    });
    expect(netRes).toMatchObject({ ok: true, mode: "offline", provisional: true });
    if (netRes.ok && netRes.provisional) {
      expect(netRes.clientMutationId).toBe(sentKey);
      const stored = await getOfflinePayment(scope, sentKey);
      expect(stored?.status).toBe("PENDING");
    }

    // 3. Application error -> never enqueues
    const beforeCount = await countPendingOfflinePayments(scope);
    const appRes = await submitPaymentWithOutbox({
      scope,
      isOnline: true,
      submitOnline: async () => ({
        ok: false,
        code: "OVERPAYMENT",
        message: "Payment exceeds balance.",
      }),
      input: {
        loanId: "loan_err",
        amount: "99999.00",
        paidAt: "2026-12-18T11:10",
        mode: "CASH",
        notes: "",
        interestAmount: "0",
        principalAmount: "0",
      },
    });
    expect(appRes).toEqual({ ok: false, code: "OVERPAYMENT", message: "Payment exceeds balance.", fieldErrors: undefined });
    expect(await countPendingOfflinePayments(scope)).toBe(beforeCount);

    // 4. Backdated paidAt is preserved both online (no synthetic collectedAt) and offline (derived from paidAt)
    let capturedOnlinePayload: Record<string, unknown> | undefined;
    const backdatedOnline = await submitPaymentWithOutbox({
      scope,
      isOnline: true,
      submitOnline: async (payload) => {
        capturedOnlinePayload = payload as unknown as Record<string, unknown>;
        return {
          ok: true,
          paymentId: "pay_backdated",
          receiptNumber: "TM-R2026-00099",
          duplicate: false,
          completed: false,
          outstandingAfter: "1500.00",
          message: "Recorded",
        };
      },
      input: {
        loanId: "loan_backdated",
        amount: "500.00",
        paidAt: "2026-12-01T14:30",
        mode: "CASH",
        notes: "",
        interestAmount: "0",
        principalAmount: "0",
      },
    });
    expect(backdatedOnline.ok).toBe(true);
    expect(capturedOnlinePayload?.paidAt).toBe("2026-12-01T14:30");
    expect(capturedOnlinePayload?.collectedAt).toBeUndefined();

    const backdatedOffline = await submitPaymentWithOutbox({
      scope,
      isOnline: false,
      submitOnline: vi.fn(),
      input: {
        loanId: "loan_backdated_off",
        amount: "500.00",
        paidAt: "2026-12-01T14:30",
        mode: "CASH",
        notes: "",
        interestAmount: "0",
        principalAmount: "0",
      },
    });
    expect(backdatedOffline).toMatchObject({ ok: true, mode: "offline", provisional: true });
    if (backdatedOffline.ok && backdatedOffline.provisional) {
      const stored = await getOfflinePayment(scope, backdatedOffline.clientMutationId);
      expect(stored?.collectedAt).toBe("2026-12-01T09:00:00.000Z");
    }
  });
});

describe("Sync engine retry, recovery, isolation of failed items, and session halt", () => {
  afterEach(async () => {
    await closeAllOfflineDbs();
  });

  it("recovers stuck SYNCING rows, isolates terminal FAILED entries without blocking later items, and applies backoff", async () => {
    expect(computeBackoffMs(0)).toBe(2000);
    expect(computeBackoffMs(1)).toBe(4000);
    expect(computeBackoffMs(10)).toBe(300_000);

    const scope = resolveOfflineScope({ tenantId: "tenant_sync", userId: "user_1" });

    // Entry 1: will be stuck in SYNCING -> recovered -> succeeds
    await enqueueOfflinePayment(scope, {
      clientMutationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      loanId: "loan_1",
      amount: "400.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T08:00:00.000Z",
    });
    await markOfflinePaymentSyncing(scope, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1");

    // Entry 2: terminal failure (LOAN_NOT_ACTIVE) -> marked FAILED, must NOT block entry 3
    await enqueueOfflinePayment(scope, {
      clientMutationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      loanId: "loan_closed",
      amount: "500.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T08:05:00.000Z",
    });

    // Entry 3: retryable failure on first pass, succeeds on manual bypassBackoff sync
    await enqueueOfflinePayment(scope, {
      clientMutationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
      loanId: "loan_2",
      amount: "600.00",
      paymentMode: "UPI",
      paymentType: "INTEREST_ONLY",
      interestAmount: "600.00",
      principalAmount: "0",
      collectedAt: "2026-12-18T08:10:00.000Z",
    });

    // Verify resetStuckSyncingPayments works independently too
    expect(await resetStuckSyncingPayments(scope)).toBe(1);
    await markOfflinePaymentSyncing(scope, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1");

    const now = 1_766_000_000_000;
    const callOrder: string[] = [];

    const pass1 = await runOfflineSync({
      scope,
      isOnline: true,
      nowMs: now,
      submitPayment: async (payload) => {
        callOrder.push(payload.clientMutationId ?? "");
        if (payload.loanId === "loan_closed") {
          return { ok: false, code: "LOAN_NOT_ACTIVE", message: "Loan is closed." };
        }
        if (payload.loanId === "loan_2") {
          return { ok: false, code: "TRANSIENT_DB_ERROR", message: "DB busy." };
        }
        return {
          ok: true,
          paymentId: "pay_1",
          receiptNumber: "TM-R2026-00001",
          duplicate: false,
          completed: false,
          outstandingAfter: "1000.00",
          message: "OK",
        };
      },
    });

    expect(callOrder).toEqual([
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
    ]);
    expect(pass1.syncedCount).toBe(1);
    expect(pass1.failedCount).toBe(1);
    expect(pass1.retryableCount).toBe(1);

    const e2 = await getOfflinePayment(scope, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2");
    expect(e2?.status).toBe("FAILED");
    expect(e2?.errorCode).toBe("LOAN_NOT_ACTIVE");

    const e3 = await getOfflinePayment(scope, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3");
    expect(e3?.status).toBe("PENDING");
    expect(e3?.retryCount).toBe(1);
    expect(e3?.nextRetryAt).toBe(now + 2000);

    // Within backoff window (bypassBackoff: false) -> e3 is skipped
    const skippedRun = await runOfflineSync({
      scope,
      isOnline: true,
      nowMs: now + 500,
      submitPayment: vi.fn(),
    });
    expect(skippedRun.syncedCount).toBe(0);

    // Manual Sync Now (bypassBackoff: true) -> e3 succeeds
    const pass2 = await runOfflineSync({
      scope,
      isOnline: true,
      bypassBackoff: true,
      submitPayment: async () => ({
        ok: true,
        paymentId: "pay_3",
        receiptNumber: "TM-R2026-00002",
        duplicate: false,
        completed: false,
        outstandingAfter: "2400.00",
        message: "OK",
      }),
    });
    expect(pass2.syncedCount).toBe(1);
    expect(await countPendingOfflinePayments(scope)).toBe(0);
  });

  it("stops entire sync run and preserves PENDING entries when session expires", async () => {
    const scope = resolveOfflineScope({ tenantId: "tenant_auth", userId: "user_1" });
    await enqueueOfflinePayment(scope, {
      clientMutationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
      loanId: "loan_1",
      amount: "500.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:00:00.000Z",
    });
    await enqueueOfflinePayment(scope, {
      clientMutationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
      loanId: "loan_2",
      amount: "600.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T09:05:00.000Z",
    });

    const submitMock = vi.fn().mockResolvedValue({
      ok: false,
      code: "SESSION_INVALID",
      message: "Session expired.",
    });

    const res = await runOfflineSync({ scope, isOnline: true, submitPayment: submitMock });
    expect(res.status).toBe("blocked");
    expect(res.needsReauth).toBe(true);
    expect(submitMock).toHaveBeenCalledTimes(1);
    expect(await countPendingOfflinePayments(scope)).toBe(2);
    const e1 = await getOfflinePayment(scope, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1");
    expect(e1?.status).toBe("PENDING");
    expect(e1?.retryCount).toBe(0);
  });
});
