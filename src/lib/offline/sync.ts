import type { PaymentActionResult } from "@/app/actions/payments";
import type { CachedLoansActionResult } from "@/app/actions/offline";
import { formatDateTimeISOIndia } from "@/lib/dates";
import type { PaymentInput } from "@/lib/validation";
import {
  getOutboxCounts,
  listOfflinePaymentsByStatus,
  markOfflinePaymentFailed,
  markOfflinePaymentSynced,
  markOfflinePaymentSyncing,
  openOfflineDb,
  pruneOldSyncedPayments,
  purgeDrainedOfflineScope,
  refreshCachedLoans,
  resetStuckSyncingPayments,
} from "@/lib/offline/db";
import { isNetworkError, notifyOfflineOutboxChanged } from "@/lib/offline/submit";
import type {
  OfflineScope,
  OfflineSessionValidationCode,
  OfflineSessionValidationResult,
  OutboxCounts,
  PaymentErrorCode,
} from "@/lib/offline/types";

export function computeBackoffMs(retryCount: number): number {
  const safeCount = Math.max(0, Math.min(8, retryCount));
  return Math.min(5 * 60_000, 2_000 * 2 ** safeCount);
}

export type FailureKind = "AUTH_OR_TENANT_BLOCK" | "RETRYABLE" | "TERMINAL";

/**
 * Error code contract between server actions and the offline sync engine:
 *
 * - STOP sync immediately (`AUTH_OR_TENANT_BLOCK`, entry left `PENDING` without retry penalty):
 *   - `SESSION_INVALID`: user session expired/missing -> sets `needsReauth = true`.
 *   - `TENANT_NOT_WRITABLE`: tenant is in maintenance mode or billing hold.
 *   - `FEATURE_DISABLED`: underlying loan category is disabled for the tenant.
 *
 * - DRAIN-ONLY allowed (never stops queued payments from syncing when `enableOfflineMode` is OFF):
 *   - `recordPaymentAction` never blocks `source: "offline_sync"` on `enableOfflineMode`.
 *   - `OFFLINE_MODE_DISABLED`: returned ONLY by `getOfflineCachedLoansAction` / cache refresh;
 *     never blocks draining queued money, and never deletes `PENDING`/`FAILED` entries.
 *   - `TRANSIENT_DB_ERROR`, `RATE_LIMITED`, `INTERNAL_ERROR` (`RETRYABLE`):
 *     re-queued with exponential backoff.
 *   - `LOAN_NOT_FOUND`, `LOAN_NOT_ACTIVE`, `OVERPAYMENT`, `VALIDATION_ERROR`, `IDEMPOTENCY_KEY_REUSED`,
 *     `OFFLINE_PAYMENT_TYPE_NOT_ALLOWED` (`TERMINAL`):
 *     marked `FAILED` with the reason preserved, without blocking later queue entries.
 */
export const STOP_SYNC_ERROR_CODES: ReadonlySet<PaymentErrorCode> = new Set([
  "SESSION_INVALID",
  "TENANT_NOT_WRITABLE",
  "FEATURE_DISABLED",
]);

export function classifyPaymentErrorCode(code?: PaymentErrorCode): FailureKind {
  if (code && STOP_SYNC_ERROR_CODES.has(code)) {
    return "AUTH_OR_TENANT_BLOCK";
  }
  if (code === "TRANSIENT_DB_ERROR" || code === "RATE_LIMITED" || code === "INTERNAL_ERROR") {
    return "RETRYABLE";
  }
  return "TERMINAL";
}

export interface BeforeSyncDecision {
  allowed: boolean;
  needsReauth?: boolean;
  blockedReason?: string | null;
  reasonCode?: OfflineSessionValidationCode;
  invalidatePin?: boolean;
}

export type BeforeSyncHook = () => Promise<boolean | BeforeSyncDecision>;

export interface SyncRunResult {
  status: "completed" | "offline" | "skipped_locked" | "blocked" | "paused_offline";
  syncedCount: number;
  failedCount: number;
  retryableCount: number;
  needsReauth: boolean;
  blockedReason: string | null;
  blockedReasonCode?: OfflineSessionValidationCode | null;
  pinInvalidated?: boolean;
  purgedAfterDrain: boolean;
  counts: OutboxCounts;
}

export interface RunOfflineSyncOptions {
  scope: OfflineScope;
  submitPayment: (payload: PaymentInput) => Promise<PaymentActionResult>;
  fetchCachedLoans?: () => Promise<CachedLoansActionResult>;
  /**
   * True when `enableOfflineMode` was turned OFF while queued entries still exist on device.
   * Skips `cached_loans` refresh and purges `cached_loans` + `SYNCED` rows once no
   * `PENDING`, `SYNCING`, or `FAILED` entries remain.
   */
  drainOnly?: boolean;
  /** Phase 2 hook: validate server session / offline PIN state before syncing. */
  beforeSync?: BeforeSyncHook;
  isOnline?: boolean;
  bypassBackoff?: boolean;
  nowMs?: number;
}

/**
 * Builds a Phase 2 `beforeSync` gate from a server session check, preserving all queued
 * entries and formatting clear user guidance for each server invalidation reason.
 */
export function createServerSessionBeforeSync(params: {
  validateSession: () => Promise<OfflineSessionValidationResult>;
  pendingCount: number;
  allowDrainWhenFlagDisabled?: boolean;
  onPinInvalidated?: () => Promise<void> | void;
}): BeforeSyncHook {
  return async (): Promise<BeforeSyncDecision> => {
    const check = await params.validateSession();
    if (check.invalidatePin && params.onPinInvalidated) {
      await params.onPinInvalidated();
    }
    if (check.ok) {
      return { allowed: true, reasonCode: "OK", invalidatePin: check.invalidatePin };
    }
    if (check.reasonCode === "FLAG_DISABLED" && params.allowDrainWhenFlagDisabled) {
      return { allowed: true, reasonCode: "FLAG_DISABLED", invalidatePin: check.invalidatePin };
    }
    if (check.needsReauth) {
      const countText =
        params.pendingCount > 0
          ? ` to sync your ${params.pendingCount} pending ${params.pendingCount === 1 ? "entry" : "entries"}`
          : "";
      const blockedReason =
        check.reasonCode === "PASSWORD_RESET"
          ? `Password reset detected — please sign in again${countText}.`
          : check.reasonCode === "FORCE_LOGOUT"
            ? `Session signed out by administrator — please sign in again${countText}.`
            : check.reasonCode === "CLIENT_SUSPENDED"
              ? check.message
              : `Session expired — please sign in again${countText}.`;
      return {
        allowed: false,
        needsReauth: true,
        blockedReason,
        reasonCode: check.reasonCode,
        invalidatePin: check.invalidatePin,
      };
    }
    return {
      allowed: false,
      needsReauth: false,
      blockedReason: check.message,
      reasonCode: check.reasonCode,
      invalidatePin: check.invalidatePin,
    };
  };
}

const inFlightByDb = new Map<string, Promise<SyncRunResult>>();

async function resetEntryToPendingWithoutRetryPenalty(
  scope: OfflineScope,
  clientMutationId: string,
  errorCode: PaymentErrorCode,
  errorMessage: string,
): Promise<void> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const current = await tx.store.get(clientMutationId);
  if (current) {
    await tx.store.put({
      ...current,
      status: "PENDING",
      errorCode,
      errorMessage,
      updatedAt: new Date().toISOString(),
    });
  }
  await tx.done;
}

async function withCrossTabLock<T>(
  lockName: string,
  fn: () => Promise<T>,
): Promise<{ acquired: true; value: T } | { acquired: false }> {
  if (typeof navigator !== "undefined" && navigator.locks && typeof navigator.locks.request === "function") {
    return navigator.locks.request(lockName, { ifAvailable: true }, async (lock) => {
      if (!lock) return { acquired: false as const };
      const value = await fn();
      return { acquired: true as const, value };
    });
  }
  const value = await fn();
  return { acquired: true, value };
}

async function executeSyncPass(options: RunOfflineSyncOptions): Promise<SyncRunResult> {
  const { scope, submitPayment, fetchCachedLoans, drainOnly = false, beforeSync, bypassBackoff = false } = options;
  const online = options.isOnline ?? (typeof navigator === "undefined" ? true : navigator.onLine);

  if (!online) {
    const counts = await getOutboxCounts(scope);
    return {
      status: "offline",
      syncedCount: 0,
      failedCount: 0,
      retryableCount: 0,
      needsReauth: false,
      blockedReason: null,
      purgedAfterDrain: false,
      counts,
    };
  }

  if (beforeSync) {
    const decision = await beforeSync();
    const allowed = typeof decision === "boolean" ? decision : decision.allowed;
    if (!allowed) {
      const counts = await getOutboxCounts(scope);
      const structured = typeof decision === "boolean" ? null : decision;
      return {
        status: "blocked",
        syncedCount: 0,
        failedCount: 0,
        retryableCount: 0,
        needsReauth: structured?.needsReauth ?? true,
        blockedReason: structured?.blockedReason ?? "Unlock your session to sync pending collections.",
        blockedReasonCode: structured?.reasonCode ?? null,
        pinInvalidated: structured?.invalidatePin ?? false,
        purgedAfterDrain: false,
        counts,
      };
    }
  }

  await resetStuckSyncingPayments(scope);

  const pending = await listOfflinePaymentsByStatus(scope, "PENDING");
  const nowMs = options.nowMs ?? Date.now();

  let syncedCount = 0;
  let failedCount = 0;
  let retryableCount = 0;
  let needsReauth = false;
  let blockedReason: string | null = null;
  let finalStatus: SyncRunResult["status"] = "completed";

  for (const entry of pending) {
    if (!bypassBackoff && entry.nextRetryAt && entry.nextRetryAt > nowMs) {
      continue;
    }

    await markOfflinePaymentSyncing(scope, entry.clientMutationId);
    notifyOfflineOutboxChanged(scope.dbName);

    const collectedDate = new Date(entry.collectedAt);
    const paidAtInput = Number.isNaN(collectedDate.getTime())
      ? formatDateTimeISOIndia(new Date())
      : formatDateTimeISOIndia(collectedDate);

    const payload: PaymentInput = {
      loanId: entry.loanId,
      amount: entry.amount,
      paidAt: paidAtInput,
      collectedAt: entry.collectedAt,
      mode: entry.paymentMode,
      notes: entry.notes,
      idempotencyKey: entry.clientMutationId,
      clientMutationId: entry.clientMutationId,
      interestAmount: entry.interestAmount ?? "0",
      principalAmount: entry.principalAmount ?? "0",
      paymentType: entry.paymentType,
      source: "offline_sync",
    };

    try {
      const res = await submitPayment(payload);
      if (res.ok) {
        await markOfflinePaymentSynced(scope, entry.clientMutationId);
        syncedCount += 1;
        notifyOfflineOutboxChanged(scope.dbName);
        continue;
      }

      const kind = classifyPaymentErrorCode(res.code);
      if (kind === "AUTH_OR_TENANT_BLOCK") {
        await resetEntryToPendingWithoutRetryPenalty(
          scope,
          entry.clientMutationId,
          res.code ?? "SESSION_INVALID",
          res.message,
        );
        needsReauth = res.code === "SESSION_INVALID";
        blockedReason = res.message;
        finalStatus = "blocked";
        notifyOfflineOutboxChanged(scope.dbName);
        break;
      }

      if (kind === "RETRYABLE") {
        await markOfflinePaymentFailed(scope, entry.clientMutationId, {
          errorCode: res.code ?? "TRANSIENT_DB_ERROR",
          errorMessage: res.message,
          retryable: true,
          nextRetryAt: (options.nowMs ?? Date.now()) + computeBackoffMs(entry.retryCount),
        });
        retryableCount += 1;
        notifyOfflineOutboxChanged(scope.dbName);
        continue;
      }

      await markOfflinePaymentFailed(scope, entry.clientMutationId, {
        errorCode: res.code ?? "VALIDATION_ERROR",
        errorMessage: res.message,
        retryable: false,
      });
      failedCount += 1;
      notifyOfflineOutboxChanged(scope.dbName);
    } catch (error) {
      if (isNetworkError(error)) {
        await markOfflinePaymentFailed(scope, entry.clientMutationId, {
          errorCode: "TRANSIENT_DB_ERROR",
          errorMessage: "Connection lost during sync. Will retry automatically.",
          retryable: true,
          nextRetryAt: (options.nowMs ?? Date.now()) + computeBackoffMs(entry.retryCount),
        });
        retryableCount += 1;
        finalStatus = "paused_offline";
        notifyOfflineOutboxChanged(scope.dbName);
        break;
      }

      await markOfflinePaymentFailed(scope, entry.clientMutationId, {
        errorCode: "INTERNAL_ERROR",
        errorMessage: error instanceof Error ? error.message : "Sync failed unexpectedly.",
        retryable: true,
        nextRetryAt: (options.nowMs ?? Date.now()) + computeBackoffMs(entry.retryCount),
      });
      retryableCount += 1;
      notifyOfflineOutboxChanged(scope.dbName);
    }
  }

  if (syncedCount > 0 && !drainOnly) {
    await pruneOldSyncedPayments(scope, 7).catch(() => {});
  }

  if (!drainOnly && fetchCachedLoans && finalStatus === "completed") {
    try {
      const refreshed = await refreshCachedLoans(scope, fetchCachedLoans);
      if (refreshed === null) {
        // Ignore non-fatal cache refresh errors (including OFFLINE_MODE_DISABLED)
      }
    } catch {
      // Non-fatal
    }
  }

  let purgedAfterDrain = false;
  let counts = await getOutboxCounts(scope);
  if (drainOnly && finalStatus === "completed") {
    const purged = await purgeDrainedOfflineScope(scope).catch(() => ({
      purged: false,
      counts,
    }));
    purgedAfterDrain = purged.purged;
    counts = purged.counts;
    if (purgedAfterDrain) {
      notifyOfflineOutboxChanged(scope.dbName);
    }
  }

  return {
    status: finalStatus,
    syncedCount,
    failedCount,
    retryableCount,
    needsReauth,
    blockedReason,
    purgedAfterDrain,
    counts,
  };
}

/**
 * Runs a sequential, single-flight sync pass over the tenant+user scoped outbox.
 * Guarded both in-tab and across tabs via Web Locks API when available.
 */
export async function runOfflineSync(options: RunOfflineSyncOptions): Promise<SyncRunResult> {
  const existing = inFlightByDb.get(options.scope.dbName);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<SyncRunResult> => {
    const locked = await withCrossTabLock(`gs_offline_sync_${options.scope.dbName}`, () =>
      executeSyncPass(options),
    );
    if (!locked.acquired) {
      const counts = await getOutboxCounts(options.scope);
      return {
        status: "skipped_locked",
        syncedCount: 0,
        failedCount: 0,
        retryableCount: 0,
        needsReauth: false,
        blockedReason: null,
        purgedAfterDrain: false,
        counts,
      };
    }
    return locked.value;
  })().finally(() => {
    inFlightByDb.delete(options.scope.dbName);
  });

  inFlightByDb.set(options.scope.dbName, promise);
  return promise;
}
