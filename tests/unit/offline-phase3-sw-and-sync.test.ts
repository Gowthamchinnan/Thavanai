import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, describe, expect, it } from "vitest";
import {
  closeAllOfflineDbs,
  deleteOfflineDb,
  dismissOfflinePayment,
  editAndResubmitOfflinePayment,
  enqueueOfflinePayment,
  getCachedLoan,
  getOfflineFeatureFlagMeta,
  getOfflinePayment,
  getOutboxCounts,
  hasExistingOfflineDb,
  listAllOfflinePayments,
  markOfflinePaymentFailed,
  purgeDrainedOfflineScope,
  retryAllRetryableOfflinePayments,
  retrySingleOfflinePayment,
} from "@/lib/offline/db";
import { resolveOfflineScope } from "@/lib/offline/scope";
import {
  buildScopedCacheKey,
  classifySwRequest,
  getScopedCacheName,
  isAuthOrRedirectResponse,
  listScopedCachesToPurge,
  shouldCacheNetworkResponse,
} from "@/lib/offline/sw-policy";
import { runOfflineSync } from "@/lib/offline/sync";
import {
  buildOutboxExportCsv,
  buildOutboxExportJson,
  isRetryablePaymentErrorCode,
  mapPaymentErrorCodeToReason,
} from "@/lib/offline/sync-screen";

describe("Phase 3 SW caching policy, never-cache rules, scope isolation, and auth redirects", () => {
  it("classifies never-cache routes, static assets, allowlisted scoped routes, and uncached fallback cleanly", () => {
    const origin = "https://app.example.com";

    // Never-cache endpoints and mutations
    expect(
      classifySwRequest({ method: "POST", pathname: "/collections", origin, selfOrigin: origin, isOfflineEnabled: true, scopeDbName: "s1" }),
    ).toBe("BYPASS");
    expect(
      classifySwRequest({ method: "GET", pathname: "/collections", origin, selfOrigin: origin, hasNextActionHeader: true, isOfflineEnabled: true, scopeDbName: "s1" }),
    ).toBe("BYPASS");
    for (const blockedPath of [
      "/login",
      "/api/auth/session",
      "/api/health",
      "/platform-admin/clients",
      "/api/reports/export",
      "/api/loans/l1/statement",
      "/api/payments/p1/receipt",
      "/track/abc123",
      "/_next/data/build1/dashboard.json",
    ]) {
      expect(
        classifySwRequest({
          method: "GET",
          pathname: blockedPath,
          origin,
          selfOrigin: origin,
          mode: "navigate",
          isOfflineEnabled: true,
          scopeDbName: "s1",
        }),
        blockedPath,
      ).toBe("BYPASS");
    }

    // Static assets & /offline shell
    for (const staticPath of ["/_next/static/chunks/app.js", "/icons/icon-192x192.png", "/manifest.webmanifest", "/offline"]) {
      expect(
        classifySwRequest({ method: "GET", pathname: staticPath, origin, selfOrigin: origin }),
        staticPath,
      ).toBe("STATIC_CACHE_FIRST");
    }

    // Allowlisted authenticated routes require enableOfflineMode + scopeDbName
    for (const route of ["/dashboard", "/collections", "/collections/today", "/loans", "/loans/loan_123", "/customers", "/settings/sync"]) {
      expect(
        classifySwRequest({
          method: "GET",
          pathname: route,
          origin,
          selfOrigin: origin,
          mode: "navigate",
          isOfflineEnabled: true,
          scopeDbName: "gs_offline_v1_a_b",
        }),
        route,
      ).toBe("SCOPED_NETWORK_FIRST");

      // Flag OFF -> never cached into scoped cache (only fallback to /offline on nav)
      expect(
        classifySwRequest({
          method: "GET",
          pathname: route,
          origin,
          selfOrigin: origin,
          mode: "navigate",
          isOfflineEnabled: false,
          scopeDbName: "gs_offline_v1_a_b",
        }),
      ).toBe("NAV_OFFLINE_FALLBACK");
    }

    // Uncached navigation routes fall back to /offline when offline
    expect(
      classifySwRequest({
        method: "GET",
        pathname: "/reports",
        origin,
        selfOrigin: origin,
        mode: "navigate",
        isOfflineEnabled: true,
        scopeDbName: "gs_offline_v1_a_b",
      }),
    ).toBe("NAV_OFFLINE_FALLBACK");
  });

  it("never caches redirects/401/403 and never replaces them with stale cache", () => {
    expect(shouldCacheNetworkResponse({ ok: true, status: 200, redirected: false, type: "basic" })).toBe(true);

    for (const resp of [
      { ok: false, status: 0, type: "opaqueredirect" },
      { ok: true, status: 200, redirected: true, type: "basic" },
      { ok: false, status: 307, type: "basic" },
      { ok: false, status: 401, type: "basic" },
      { ok: false, status: 403, type: "basic" },
      { ok: false, status: 500, type: "basic" },
    ]) {
      expect(shouldCacheNetworkResponse(resp)).toBe(false);
    }

    expect(isAuthOrRedirectResponse({ status: 0, type: "opaqueredirect" })).toBe(true);
    expect(isAuthOrRedirectResponse({ status: 200, redirected: true })).toBe(true);
    expect(isAuthOrRedirectResponse({ status: 401 })).toBe(true);
    expect(isAuthOrRedirectResponse({ status: 403 })).toBe(true);
    expect(isAuthOrRedirectResponse({ status: 307 })).toBe(true);
    expect(isAuthOrRedirectResponse({ status: 200, redirected: false, type: "basic" })).toBe(false);
  });

  it("keys scoped caches per user scope, separates doc vs RSC keys, and purges only target scope", () => {
    const cacheA = getScopedCacheName("gs_offline_v1_tA_u1");
    const cacheB = getScopedCacheName("gs_offline_v1_tB_u1");
    expect(cacheA).not.toBe(cacheB);

    const docKey = buildScopedCacheKey("https://app.example.com/collections?tab=today", false);
    const rscKey = buildScopedCacheKey("https://app.example.com/collections?tab=today&_rsc=abc123", true);
    expect(docKey).toBe("https://app.example.com/collections?tab=today");
    expect(rscKey).toBe("https://app.example.com/collections?tab=today&__gs_rsc=1");
    expect(docKey).not.toBe(rscKey);

    const allKeys = ["siva-thul-static-v3", cacheA, cacheB];
    expect(listScopedCachesToPurge(allKeys, "gs_offline_v1_tA_u1")).toEqual([cacheA]);
    expect(listScopedCachesToPurge(allKeys, null)).toEqual([cacheA, cacheB]);
  });
});

describe("Phase 3 sync screen reason mapping, CSV/JSON export, IDB v4 conflicts, and upgrade", () => {
  afterEach(async () => {
    await closeAllOfflineDbs();
  });

  it("maps error codes to human-readable reasons and classifies retryable vs terminal failures", () => {
    expect(mapPaymentErrorCodeToReason("LOAN_NOT_FOUND")).toBe("Loan no longer exists");
    expect(mapPaymentErrorCodeToReason("LOAN_DELETED")).toBe("Loan no longer exists");
    expect(mapPaymentErrorCodeToReason("LOAN_NOT_ACTIVE")).toBe("Loan was completed/closed/written off");
    expect(mapPaymentErrorCodeToReason("LOAN_WRITTEN_OFF")).toBe("Loan was completed/closed/written off");
    expect(mapPaymentErrorCodeToReason("IDEMPOTENCY_KEY_REUSED")).toContain("conflicted");
    expect(mapPaymentErrorCodeToReason("SESSION_INVALID")).toContain("Session expired");
    expect(mapPaymentErrorCodeToReason("OFFLINE_PAYMENT_TYPE_NOT_ALLOWED")).toContain("online");

    expect(isRetryablePaymentErrorCode("TRANSIENT_DB_ERROR")).toBe(true);
    expect(isRetryablePaymentErrorCode("RATE_LIMITED")).toBe(true);
    expect(isRetryablePaymentErrorCode("SESSION_INVALID")).toBe(true);
    expect(isRetryablePaymentErrorCode("LOAN_NOT_FOUND")).toBe(false);
    expect(isRetryablePaymentErrorCode("OVERPAYMENT")).toBe(false);
    expect(isRetryablePaymentErrorCode("OFFLINE_PAYMENT_TYPE_NOT_ALLOWED")).toBe(false);
  });

  it("supports edit-and-resubmit with new clientMutationId, soft DISMISSED status, exports, and blocks flag-off purge while DISMISSED exists", async () => {
    const scope = resolveOfflineScope({ tenantId: "phase3_conflict", userId: "owner_1" });
    await deleteOfflineDb(scope).catch(() => {});

    const origId = "99999999-9999-4999-8999-999999999901";
    const dismissOnlyId = "99999999-9999-4999-8999-999999999902";

    await enqueueOfflinePayment(scope, {
      clientMutationId: origId,
      loanId: "loan_1",
      amount: "1500.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      notes: "initial",
      collectedAt: "2026-12-18T09:00:00.000Z",
    });
    await enqueueOfflinePayment(scope, {
      clientMutationId: dismissOnlyId,
      loanId: "loan_2",
      amount: "600.00",
      paymentMode: "UPI",
      paymentType: "INSTALLMENT",
      notes: "closed loan",
      collectedAt: "2026-12-18T09:10:00.000Z",
    });

    await markOfflinePaymentFailed(scope, origId, {
      errorCode: "OVERPAYMENT",
      errorMessage: "Exceeds remaining balance",
      retryable: false,
    });
    await markOfflinePaymentFailed(scope, dismissOnlyId, {
      errorCode: "LOAN_NOT_ACTIVE",
      errorMessage: "Loan was closed",
      retryable: false,
    });

    // Edit-and-resubmit creates a NEW clientMutationId and marks original as DISMISSED
    const editRes = await editAndResubmitOfflinePayment(
      scope,
      origId,
      {
        amount: "1000.00",
        paymentMode: "UPI",
        notes: "corrected amount",
      },
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
    expect(editRes.ok).toBe(true);
    if (editRes.ok) {
      expect(editRes.replacement.clientMutationId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
      expect(editRes.replacement.amount).toBe("1000.00");
      expect(editRes.replacement.replacesMutationId).toBe(origId);
      expect(editRes.original.status).toBe("DISMISSED");
      expect(editRes.original.amount).toBe("1500.00"); // Never mutated under old key!
      expect(editRes.original.supersededByMutationId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    }

    // Soft-dismiss second failed entry
    const dismissed = await dismissOfflinePayment(scope, dismissOnlyId, "Cash settled manually with owner");
    expect(dismissed?.status).toBe("DISMISSED");
    expect(dismissed?.dismissedAt).toBeTruthy();

    // Sync the replacement pending entry
    const syncRes = await runOfflineSync({
      scope,
      isOnline: true,
      submitPayment: async (payload) => ({
        ok: true,
        paymentId: `pay_${payload.clientMutationId}`,
        receiptNumber: "REC-99",
        duplicate: false,
        completed: false,
        outstandingAfter: "0.00",
        message: "Recorded",
      }),
    });
    expect(syncRes.syncedCount).toBe(1);

    const counts = await getOutboxCounts(scope);
    expect(counts.synced).toBe(1);
    expect(counts.dismissed).toBe(2);
    expect(counts.pending).toBe(0);

    // Flag-off purge must NOT silently delete DISMISSED rows!
    const purgeResult = await purgeDrainedOfflineScope(scope);
    expect(purgeResult.purged).toBe(false);
    expect(await hasExistingOfflineDb(scope)).toBe(true);

    // Exports include DISMISSED entries, IST timestamps, and string amounts
    const all = await listAllOfflinePayments(scope);
    expect(all).toHaveLength(3);

    const jsonText = buildOutboxExportJson(all);
    const parsedJson = JSON.parse(jsonText) as { count: number; entries: Array<Record<string, unknown>> };
    expect(parsedJson.count).toBe(3);
    expect(parsedJson.entries.some((e) => e.status === "DISMISSED" && e.amount === "1500.00")).toBe(true);
    expect(parsedJson.entries.some((e) => e.supersededByMutationId === "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")).toBe(true);

    const csvText = buildOutboxExportCsv(all);
    expect(csvText).toContain("DISMISSED");
    expect(csvText).toContain("1500.00");
    expect(csvText).toContain("1000.00");
    expect(csvText).toContain("Cash settled manually with owner");
  });

  it("retries single and retryable failed entries safely", async () => {
    const scope = resolveOfflineScope({ tenantId: "phase3_retry", userId: "owner_1" });
    await deleteOfflineDb(scope).catch(() => {});

    const retryableId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
    const terminalId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";

    await enqueueOfflinePayment(scope, {
      clientMutationId: retryableId,
      loanId: "loan_1",
      amount: "200.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T10:00:00.000Z",
    });
    await enqueueOfflinePayment(scope, {
      clientMutationId: terminalId,
      loanId: "loan_2",
      amount: "200.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      collectedAt: "2026-12-18T10:05:00.000Z",
    });

    await markOfflinePaymentFailed(scope, retryableId, {
      errorCode: "TRANSIENT_DB_ERROR",
      errorMessage: "Timeout",
      retryable: false,
    });
    await markOfflinePaymentFailed(scope, terminalId, {
      errorCode: "LOAN_NOT_FOUND",
      errorMessage: "Missing loan",
      retryable: false,
    });

    // Retry-all-retryable moves ONLY retryable failure back to PENDING
    const retried = await retryAllRetryableOfflinePayments(scope);
    expect(retried).toBe(1);
    expect((await getOfflinePayment(scope, retryableId))?.status).toBe("PENDING");
    expect((await getOfflinePayment(scope, terminalId))?.status).toBe("FAILED");

    // Manual single retry works on any FAILED row
    await retrySingleOfflinePayment(scope, terminalId);
    expect((await getOfflinePayment(scope, terminalId))?.status).toBe("PENDING");
  });

  it("upgrades IDB from v2 to v4 non-destructively, preserving Phase 1 and Phase 2 records", async () => {
    const scope = resolveOfflineScope({ tenantId: "phase3_v2_to_v4", userId: "owner_1" });
    await deleteOfflineDb(scope).catch(() => {});

    const v2Db = await openDB(scope.dbName, 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          db.createObjectStore("cached_loans", { keyPath: "loanId" });
          const outbox = db.createObjectStore("offline_payments", { keyPath: "clientMutationId" });
          outbox.createIndex("status", "status");
          outbox.createIndex("loanId", "loanId");
          outbox.createIndex("collectedAt", "collectedAt");
        }
        if (oldVersion < 2) {
          db.createObjectStore("meta", { keyPath: "key" });
        }
      },
    });
    await v2Db.put("meta", { key: "feature_flag", offlineEnabled: true, updatedAt: "2026-12-18T00:00:00.000Z" });
    await v2Db.put("cached_loans", {
      loanId: "loan_v2",
      loanReference: "L-V2",
      customerName: "V2 Customer",
      customerCode: "C-V2",
      category: "THAVANAI",
      outstandingBalance: "1000.00",
      installmentAmount: "200.00",
      frequency: "WEEKLY",
      status: "ACTIVE",
      lastSyncedAt: "2026-12-18T00:00:00.000Z",
    });
    await v2Db.put("offline_payments", {
      clientMutationId: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
      loanId: "loan_v2",
      amount: "200.00",
      paymentMode: "CASH",
      paymentType: "INSTALLMENT",
      notes: "v2 row",
      collectedAt: "2026-12-18T01:00:00.000Z",
      status: "PENDING",
      retryCount: 0,
      errorMessage: null,
      errorCode: null,
      createdAt: "2026-12-18T01:00:00.000Z",
      updatedAt: "2026-12-18T01:00:00.000Z",
    });
    v2Db.close();

    // Opening with v4 code preserves meta, cached_loans, and offline_payments cleanly
    expect((await getOfflineFeatureFlagMeta(scope))?.offlineEnabled).toBe(true);
    expect((await getCachedLoan(scope, "loan_v2"))?.customerName).toBe("V2 Customer");
    expect((await getOfflinePayment(scope, "cccccccc-cccc-4ccc-8ccc-ccccccccccc1"))?.notes).toBe("v2 row");
  });
});
