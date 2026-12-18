"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { recordPaymentAction } from "@/app/actions/payments";
import {
  getOfflineCachedLoansAction,
  validateOfflineSyncSessionAction,
  verifyOfflinePinSetupAction,
} from "@/app/actions/offline";
import { D, money } from "@/lib/money";
import {
  clearCachedLoans,
  deleteOfflineSessionRecord,
  dismissOfflinePayment,
  editAndResubmitOfflinePayment,
  getOfflineFeatureFlagMeta,
  getOfflineSessionRecord,
  getOfflineStoragePersistenceMeta,
  getOutboxCounts,
  hasExistingOfflineDb,
  listAllOfflinePayments,
  listCachedLoans,
  listOfflinePaymentsByStatus,
  purgeDrainedOfflineScope,
  refreshCachedLoans,
  resetStuckSyncingPayments,
  retryAllRetryableOfflinePayments,
  retrySingleOfflinePayment,
  setOfflineFeatureFlagMeta,
} from "@/lib/offline/db";
import {
  attemptOfflinePinUnlock,
  OFFLINE_BACKGROUND_LOCK_MS,
  OFFLINE_INACTIVITY_LOCK_MS,
  persistNonSecretScopePointer,
  refreshOfflineSessionOnlineVerification,
  setupOfflinePinSession,
  wipeOfflineOnLogout,
  type OfflinePinUnlockResult,
  type SetupOfflinePinResult,
} from "@/lib/offline/session";
import { OFFLINE_OUTBOX_EVENT, notifyOfflineOutboxChanged } from "@/lib/offline/submit";
import {
  detectIosNonStandaloneBrowser,
  ensurePersistentStorage,
  notifySwOfflineConfig,
  probeSwServedFromCacheOnMount,
  purgeSwScopedCache,
  warmOfflineRoutes,
  type WarmRoutesProgress,
} from "@/lib/offline/sw-client";
import { evaluateSwCacheFallbackMessage } from "@/lib/offline/sw-policy";
import { createServerSessionBeforeSync, runOfflineSync } from "@/lib/offline/sync";
import { buildOutboxExportCsv, buildOutboxExportJson } from "@/lib/offline/sync-screen";
import type {
  CachedLoanRecord,
  OfflinePaymentMode,
  OfflinePaymentRecord,
  OfflinePaymentType,
  OfflineScope,
  OfflineSessionRecord,
  OutboxCounts,
} from "@/lib/offline/types";

export interface PendingLoanSummary {
  count: number;
  totalAmount: string;
}

export type PinLockReason = "offline_reopen" | "inactivity" | "background" | null;

export interface OfflineSyncState {
  scope: OfflineScope | null;
  offlineEnabled: boolean;
  canEnqueueOffline: boolean;
  drainOnly: boolean;
  isDemo: boolean;
  tamilHelperLabels: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  failedCount: number;
  dismissedCount: number;
  lastSyncedAt: string | null;
  needsReauth: boolean;
  syncBlockedMessage: string | null;
  lastSyncError: string | null;
  pendingByLoan: Map<string, PendingLoanSummary>;
  pendingEntries: OfflinePaymentRecord[];
  failedEntries: OfflinePaymentRecord[];
  dismissedEntries: OfflinePaymentRecord[];
  allEntries: OfflinePaymentRecord[];
  // Phase 2 PIN & offline session state
  hasOfflinePin: boolean;
  offlineSession: OfflineSessionRecord | null;
  isPinLocked: boolean;
  checkingOfflinePinLock: boolean;
  pinLockReason: PinLockReason;
  pinSetupPromptOpen: boolean;
  pinInvalidatedReason: string | null;
  decryptedCachedLoans: CachedLoanRecord[];
  // Phase 3 SW cache warming, fallback banner, storage persistence & sync management
  servedFromCacheAt: number | null;
  storagePersisted: boolean | null;
  isIosNonStandalone: boolean;
  isWarmingRoutes: boolean;
  warmProgress: WarmRoutesProgress | null;
  syncNow: () => Promise<void>;
  refreshCounts: () => Promise<void>;
  warmCacheNow: () => Promise<WarmRoutesProgress | null>;
  retryEntry: (clientMutationId: string) => Promise<void>;
  retryAllRetryable: () => Promise<number>;
  dismissEntry: (clientMutationId: string, reason: string) => Promise<void>;
  editAndResubmitEntry: (
    originalMutationId: string,
    patch: {
      amount: string;
      paymentMode: OfflinePaymentMode;
      paymentType?: OfflinePaymentType;
      interestAmount?: string;
      principalAmount?: string;
      notes?: string;
    },
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  setupPin: (pin: string, currentPassword?: string) => Promise<SetupOfflinePinResult>;
  unlockWithPin: (pin: string) => Promise<OfflinePinUnlockResult>;
  lockNow: (reason?: PinLockReason) => void;
  openPinSetupPrompt: () => void;
  dismissPinSetupPrompt: () => void;
  exportOutboxBackupJson: () => string;
  exportAllOutboxJson: () => string;
  exportAllOutboxCsv: () => string;
  prepareSignOutCleanup: () => Promise<{ keptUnsyncedOutbox: boolean; preservedCount: number }>;
}

const EMPTY_COUNTS: OutboxCounts = {
  pending: 0,
  syncing: 0,
  failed: 0,
  synced: 0,
  dismissed: 0,
  totalUnsynced: 0,
};

type SyncMode = "disabled" | "enabled" | "drain_only";

export interface UseOfflineSyncOptions {
  offlineEnabled?: boolean;
  tamilHelperLabels?: boolean;
  userRole?: "CLIENT_OWNER" | "LEGACY_ADMIN" | "DEMO_GUEST";
  userName?: string;
  tenantId?: string | null;
  isDemo?: boolean;
}

function pinDismissStorageKey(dbName: string): string {
  return `gs_offline_pin_prompt_dismissed:${dbName}`;
}

export function buildSafeOutboxExportPayload(entries: OfflinePaymentRecord[]): string {
  const safeRows = entries.map((entry) => ({
    clientMutationId: entry.clientMutationId,
    loanId: entry.loanId,
    amount: entry.amount,
    paymentMode: entry.paymentMode,
    paymentType: entry.paymentType,
    ...(entry.interestAmount !== undefined ? { interestAmount: entry.interestAmount } : {}),
    ...(entry.principalAmount !== undefined ? { principalAmount: entry.principalAmount } : {}),
    notes: entry.notes,
    collectedAt: entry.collectedAt,
    status: entry.status,
    errorCode: entry.errorCode,
    errorMessage: entry.errorMessage,
    createdAt: entry.createdAt,
  }));
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      count: safeRows.length,
      entries: safeRows,
    },
    null,
    2,
  );
}

export function useOfflineSync(
  scope: OfflineScope | null,
  options: UseOfflineSyncOptions = {},
): OfflineSyncState {
  const serverOfflineEnabled = options.offlineEnabled ?? false;
  const isDemo = Boolean(options.isDemo || options.userRole === "DEMO_GUEST");
  const sessionRole: "CLIENT_OWNER" | "LEGACY_ADMIN" =
    options.userRole === "LEGACY_ADMIN" ? "LEGACY_ADMIN" : "CLIENT_OWNER";
  const userName = options.userName ?? "Administrator";
  const tenantId = options.tenantId ?? null;

  const router = useRouter();
  const routerRef = React.useRef(router);
  routerRef.current = router;
  const [isOnline, setIsOnline] = React.useState(true);
  const [mode, setMode] = React.useState<SyncMode>(serverOfflineEnabled ? "enabled" : "disabled");
  const [isSyncing, setIsSyncing] = React.useState(false);
  const [counts, setCounts] = React.useState<OutboxCounts>(EMPTY_COUNTS);
  const [pendingEntries, setPendingEntries] = React.useState<OfflinePaymentRecord[]>([]);
  const [failedEntries, setFailedEntries] = React.useState<OfflinePaymentRecord[]>([]);
  const [dismissedEntries, setDismissedEntries] = React.useState<OfflinePaymentRecord[]>([]);
  const [allEntries, setAllEntries] = React.useState<OfflinePaymentRecord[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = React.useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = React.useState(false);
  const [syncBlockedMessage, setSyncBlockedMessage] = React.useState<string | null>(null);
  const [lastSyncError, setLastSyncError] = React.useState<string | null>(null);

  const [offlineSession, setOfflineSession] = React.useState<OfflineSessionRecord | null>(null);
  const [isPinLocked, setIsPinLocked] = React.useState(false);
  const [checkingOfflinePinLock, setCheckingOfflinePinLock] = React.useState(false);
  const [pinLockReason, setPinLockReason] = React.useState<PinLockReason>(null);
  const [pinSetupPromptOpen, setPinSetupPromptOpen] = React.useState(false);
  const [pinInvalidatedReason, setPinInvalidatedReason] = React.useState<string | null>(null);
  const [decryptedCachedLoans, setDecryptedCachedLoans] = React.useState<CachedLoanRecord[]>([]);
  const [servedFromCacheAt, setServedFromCacheAt] = React.useState<number | null>(null);
  const [storagePersisted, setStoragePersisted] = React.useState<boolean | null>(null);
  const [isIosNonStandalone, setIsIosNonStandalone] = React.useState(false);
  const [isWarmingRoutes, setIsWarmingRoutes] = React.useState(false);
  const [warmProgress, setWarmProgress] = React.useState<WarmRoutesProgress | null>(null);

  const servedFromCacheRef = React.useRef<number | null>(null);

  const debounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncingRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  const modeRef = React.useRef<SyncMode>(serverOfflineEnabled ? "enabled" : "disabled");
  const dekRef = React.useRef<CryptoKey | null>(null);
  const offlineSessionRef = React.useRef<OfflineSessionRecord | null>(null);
  const countsRef = React.useRef<OutboxCounts>(EMPTY_COUNTS);
  const hiddenAtRef = React.useRef<number | null>(null);

  const updateMode = React.useCallback((nextMode: SyncMode) => {
    modeRef.current = nextMode;
    if (mountedRef.current) {
      setMode(nextMode);
    }
  }, []);

  const refreshCounts = React.useCallback(async () => {
    if (!scope || modeRef.current === "disabled") {
      return;
    }
    if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
      return;
    }
    if (!(await hasExistingOfflineDb(scope))) {
      if (mountedRef.current) {
        countsRef.current = EMPTY_COUNTS;
        setCounts(EMPTY_COUNTS);
        setPendingEntries([]);
        setFailedEntries([]);
        setDismissedEntries([]);
        setAllEntries([]);
        offlineSessionRef.current = null;
        setOfflineSession(null);
      }
      return;
    }
    try {
      const [nextCounts, pendingRows, failedRows, dismissedRows, allRows, sessionRow] = await Promise.all([
        getOutboxCounts(scope),
        listOfflinePaymentsByStatus(scope, ["PENDING", "SYNCING"]),
        listOfflinePaymentsByStatus(scope, "FAILED"),
        listOfflinePaymentsByStatus(scope, "DISMISSED"),
        listAllOfflinePayments(scope),
        isDemo ? Promise.resolve(undefined) : getOfflineSessionRecord(scope),
      ]);
      if (!mountedRef.current) return;
      countsRef.current = nextCounts;
      setCounts(nextCounts);
      setPendingEntries(pendingRows);
      setFailedEntries(failedRows);
      setDismissedEntries(dismissedRows);
      setAllEntries(allRows);
      offlineSessionRef.current = sessionRow ?? null;
      setOfflineSession(sessionRow ?? null);
    } catch {
      // Ignore IDB read issues in restricted browser modes
    }
  }, [scope, isDemo]);

  const executeSync = React.useCallback(
    async (opts: { bypassBackoff?: boolean; notifyToast?: boolean } = {}) => {
      const currentMode = modeRef.current;
      if (!scope || currentMode === "disabled" || syncingRef.current) return;
      if (typeof window === "undefined" || typeof window.indexedDB === "undefined") return;
      if (!navigator.onLine) {
        setIsOnline(false);
        return;
      }

      const drainOnly = currentMode === "drain_only";
      syncingRef.current = true;
      if (mountedRef.current) setIsSyncing(true);

      try {
        const beforeSync = isDemo
          ? undefined
          : createServerSessionBeforeSync({
              validateSession: () =>
                validateOfflineSyncSessionAction({
                  lastPinCachedAt: offlineSessionRef.current?.cachedAt,
                }),
              pendingCount: countsRef.current.totalUnsynced,
              allowDrainWhenFlagDisabled: drainOnly,
              onPinInvalidated: async () => {
                dekRef.current = null;
                offlineSessionRef.current = null;
                await deleteOfflineSessionRecord(scope).catch(() => {});
                await clearCachedLoans(scope).catch(() => {});
                if (mountedRef.current) {
                  setOfflineSession(null);
                  setIsPinLocked(false);
                  setPinInvalidatedReason(
                    "Your password was changed or reset. Please set a new offline PIN after signing in.",
                  );
                }
              },
            });

        const res = await runOfflineSync({
          scope,
          submitPayment: recordPaymentAction,
          fetchCachedLoans: drainOnly ? undefined : getOfflineCachedLoansAction,
          drainOnly,
          beforeSync,
          bypassBackoff: opts.bypassBackoff,
        });

        if (!mountedRef.current) return;
        countsRef.current = res.counts;
        setCounts(res.counts);
        setNeedsReauth(res.needsReauth);
        setSyncBlockedMessage(res.blockedReason);

        if (res.blockedReasonCode === "FLAG_DISABLED" && !drainOnly) {
          await setOfflineFeatureFlagMeta(scope, false).catch(() => {});
          if (res.counts.totalUnsynced > 0 || res.counts.failed > 0) {
            updateMode("drain_only");
          } else {
            await purgeDrainedOfflineScope(scope).catch(() => {});
            updateMode("disabled");
          }
        }

        if (res.failedCount > 0) {
          setLastSyncError(`${res.failedCount} collection${res.failedCount === 1 ? "" : "s"} failed to sync.`);
        } else if (res.blockedReason) {
          setLastSyncError(res.blockedReason);
        } else {
          setLastSyncError(null);
        }

        if (res.purgedAfterDrain) {
          updateMode("disabled");
          setPendingEntries([]);
          setFailedEntries([]);
          setDismissedEntries([]);
          setAllEntries([]);
          offlineSessionRef.current = null;
          setOfflineSession(null);
          notifySwOfflineConfig(false, null);
          void purgeSwScopedCache(scope.dbName);
        }

        if (res.syncedCount > 0) {
          setLastSyncedAt(new Date().toISOString());
          if (opts.notifyToast) {
            toast.success(
              `Synced ${res.syncedCount} offline collection${res.syncedCount === 1 ? "" : "s"}.`,
            );
          }
          routerRef.current.refresh();
        } else if (opts.notifyToast && res.status === "completed" && res.counts.totalUnsynced === 0) {
          if (res.failedCount > 0) {
            toast.error(`${res.failedCount} entry could not sync. Check the collection details.`);
          } else {
            toast.success("All collections are up to date.");
          }
        } else if (opts.notifyToast && res.blockedReason) {
          toast.error(res.blockedReason);
        }

        if (!res.purgedAfterDrain) {
          await refreshCounts();
        }
      } finally {
        syncingRef.current = false;
        if (mountedRef.current) setIsSyncing(false);
      }
    },
    [scope, isDemo, refreshCounts, updateMode],
  );

  const scheduleSync = React.useCallback(
    (bypassBackoff = false) => {
      if (modeRef.current === "disabled") return;
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        void executeSync({ bypassBackoff });
      }, 400);
    },
    [executeSync],
  );

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    if (!scope || typeof window.indexedDB === "undefined") {
      updateMode("disabled");
      return;
    }

    let cancelled = false;
    let listenersAttached = false;

    const onOnline = () => {
      setIsOnline(true);
      if (dekRef.current !== null || servedFromCacheRef.current === null) {
        setIsPinLocked(false);
        setPinLockReason(null);
      }
      if (modeRef.current === "enabled" && !serverOfflineEnabled) {
        routerRef.current.refresh();
      }
      scheduleSync(true);
    };
    const onOffline = () => {
      setIsOnline(false);
      if (!isDemo && modeRef.current === "enabled" && offlineSessionRef.current && !dekRef.current) {
        setIsPinLocked(true);
        setPinLockReason("offline_reopen");
      }
    };
    const onSwMessage = (event: MessageEvent) => {
      const evaluation = evaluateSwCacheFallbackMessage({
        payload: event.data,
        activeScopeDbName: scope.dbName,
        offlineEnabled: modeRef.current === "enabled",
        isDemo,
      });
      if (!evaluation.shouldLockOrFlagStale) return;
      servedFromCacheRef.current = evaluation.cachedAt;
      if (mountedRef.current) {
        setServedFromCacheAt(evaluation.cachedAt);
        if (!dekRef.current) {
          setIsPinLocked(true);
          setPinLockReason("offline_reopen");
        }
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        return;
      }
      if (document.visibilityState === "visible") {
        const hiddenDuration = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
        hiddenAtRef.current = null;
        if (
          !navigator.onLine &&
          !isDemo &&
          modeRef.current === "enabled" &&
          offlineSessionRef.current &&
          hiddenDuration > OFFLINE_BACKGROUND_LOCK_MS
        ) {
          dekRef.current = null;
          setDecryptedCachedLoans([]);
          setIsPinLocked(true);
          setPinLockReason("background");
          return;
        }
        if (navigator.onLine) {
          scheduleSync(false);
        }
      }
    };
    const onFocus = () => {
      if (navigator.onLine) {
        scheduleSync(false);
      }
    };
    const onOutboxChanged = () => {
      void refreshCounts();
    };

    const attachListeners = () => {
      if (listenersAttached || cancelled) return;
      listenersAttached = true;
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("focus", onFocus);
      window.addEventListener(OFFLINE_OUTBOX_EVENT, onOutboxChanged);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.addEventListener("message", onSwMessage);
      }
    };

    void (async () => {
      if (mountedRef.current) {
        setIsIosNonStandalone(detectIosNonStandaloneBrowser());
      }
      if (serverOfflineEnabled) {
        updateMode("enabled");
        if (!isDemo && mountedRef.current) {
          const hasSwController = "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);
          if (!navigator.onLine || hasSwController) {
            setCheckingOfflinePinLock(true);
          }
        }
        notifySwOfflineConfig(!isDemo, isDemo ? null : scope.dbName);
        attachListeners();

        // Probe SW fallback & local offline session first so cold-offline / SW fallback lock resolves in ~2ms
        const [existingSession, swNotice, storedPersistMeta] = await Promise.all([
          isDemo ? Promise.resolve(null) : getOfflineSessionRecord(scope).catch(() => null),
          isDemo ? Promise.resolve(null) : probeSwServedFromCacheOnMount().catch(() => null),
          isDemo ? Promise.resolve(undefined) : getOfflineStoragePersistenceMeta(scope).catch(() => undefined),
        ]);
        if (cancelled) return;

        if (existingSession) {
          offlineSessionRef.current = existingSession;
          setOfflineSession(existingSession);
        }
        if (storedPersistMeta !== undefined && mountedRef.current) {
          setStoragePersisted(storedPersistMeta.persisted);
        }

        const swFallbackEval = evaluateSwCacheFallbackMessage({
          payload: swNotice,
          activeScopeDbName: scope.dbName,
          offlineEnabled: true,
          isDemo,
        });
        if (swFallbackEval.shouldLockOrFlagStale) {
          servedFromCacheRef.current = swFallbackEval.cachedAt;
          if (mountedRef.current) {
            setServedFromCacheAt(swFallbackEval.cachedAt);
          }
        }

        if (!isDemo && existingSession && ((swFallbackEval.shouldLockOrFlagStale && !dekRef.current) || (!navigator.onLine && !dekRef.current))) {
          setIsPinLocked(true);
          setPinLockReason("offline_reopen");
        } else if (!isDemo && swFallbackEval.shouldLockOrFlagStale) {
          // Cached authenticated page was served without a PIN ever being set -> block rendering behind setup/re-login prompt
          setIsPinLocked(true);
          setPinLockReason("offline_reopen");
        }

        if (mountedRef.current) {
          setCheckingOfflinePinLock(false);
        }

        try {
          await setOfflineFeatureFlagMeta(scope, true);
          await resetStuckSyncingPayments(scope);
        } catch {
          // Ignore IDB unavailable
        }
        if (cancelled) return;
        await refreshCounts();

        if (!isDemo && existingSession) {
          persistNonSecretScopePointer({ userId: scope.userId, tenantId, isDemo: false });
          void ensurePersistentStorage(scope).then((res) => {
            if (mountedRef.current) setStoragePersisted(res.persisted);
          });
          if (navigator.onLine && !swFallbackEval.shouldLockOrFlagStale) {
            const serverCheck = await validateOfflineSyncSessionAction({
              lastPinCachedAt: existingSession.cachedAt,
            }).catch(() => null);
            if (cancelled) return;
            if (serverCheck?.invalidatePin) {
              dekRef.current = null;
              await deleteOfflineSessionRecord(scope).catch(() => {});
              await clearCachedLoans(scope).catch(() => {});
              offlineSessionRef.current = null;
              setOfflineSession(null);
              setPinInvalidatedReason(
                "Password changed since your offline PIN was created. Please set a new offline PIN.",
              );
              setPinSetupPromptOpen(true);
            } else if (serverCheck?.ok) {
              const refreshed = await refreshOfflineSessionOnlineVerification(scope).catch(() => null);
              if (refreshed && !cancelled) {
                offlineSessionRef.current = refreshed;
                setOfflineSession(refreshed);
              }
            }
          }
        } else if (!isDemo && navigator.onLine && !swFallbackEval.shouldLockOrFlagStale) {
          const dismissed =
            typeof window !== "undefined" &&
            window.sessionStorage?.getItem(pinDismissStorageKey(scope.dbName)) === "1";
          if (!dismissed) {
            setPinSetupPromptOpen(true);
          }
        }

        if (navigator.onLine && !swFallbackEval.shouldLockOrFlagStale) {
          void executeSync({ bypassBackoff: false });
          void refreshCachedLoans(scope, getOfflineCachedLoansAction, dekRef.current).catch(() => {});
          if (!isDemo && existingSession) {
            const warmKey = `gs_offline_warmed:${scope.dbName}`;
            const alreadyWarmed =
              typeof window !== "undefined" && window.sessionStorage?.getItem(warmKey) === "1";
            if (!alreadyWarmed) {
              try {
                window.sessionStorage?.setItem(warmKey, "1");
              } catch {}
              void warmOfflineRoutes().catch(() => {});
            }
          }
        }
        return;
      }

      // Server flag is OFF. Never create or open IDB if no database exists for this scope.
      const exists = await hasExistingOfflineDb(scope);
      if (cancelled) return;
      if (!exists) {
        updateMode("disabled");
        notifySwOfflineConfig(false, null);
        void purgeSwScopedCache(scope.dbName);
        countsRef.current = EMPTY_COUNTS;
        setCounts(EMPTY_COUNTS);
        setPendingEntries([]);
        setFailedEntries([]);
        setDismissedEntries([]);
        setAllEntries([]);
        return;
      }

      // Existing DB found: check offline continuity vs drain-only vs purge.
      try {
        const meta = await getOfflineFeatureFlagMeta(scope);
        if (!navigator.onLine && meta?.offlineEnabled === true) {
          updateMode("enabled");
          notifySwOfflineConfig(!isDemo, isDemo ? null : scope.dbName);
          if (!isDemo && mountedRef.current) {
            setCheckingOfflinePinLock(true);
          }
          await resetStuckSyncingPayments(scope);
          if (cancelled) return;
          await refreshCounts();
          const localSession = isDemo ? null : await getOfflineSessionRecord(scope).catch(() => null);
          if (!isDemo && localSession && !dekRef.current) {
            setIsPinLocked(true);
            setPinLockReason("offline_reopen");
          }
          if (mountedRef.current) setCheckingOfflinePinLock(false);
          attachListeners();
          return;
        }

        await setOfflineFeatureFlagMeta(scope, false);
        notifySwOfflineConfig(false, null);
        await resetStuckSyncingPayments(scope);
        const currentCounts = await getOutboxCounts(scope);
        if (cancelled) return;

        if (
          currentCounts.pending === 0 &&
          currentCounts.syncing === 0 &&
          currentCounts.failed === 0 &&
          currentCounts.dismissed === 0
        ) {
          await purgeDrainedOfflineScope(scope);
          void purgeSwScopedCache(scope.dbName);
          if (cancelled) return;
          updateMode("disabled");
          countsRef.current = EMPTY_COUNTS;
          setCounts(EMPTY_COUNTS);
          setPendingEntries([]);
          setFailedEntries([]);
          setDismissedEntries([]);
          setAllEntries([]);
          offlineSessionRef.current = null;
          setOfflineSession(null);
          return;
        }

        // Drain-only mode: keep syncing existing entries, never allow new enqueues, never prompt PIN.
        updateMode("drain_only");
        void purgeSwScopedCache(scope.dbName);
        setIsPinLocked(false);
        setPinSetupPromptOpen(false);
        await refreshCounts();
        attachListeners();
        if (navigator.onLine && currentCounts.pending > 0) {
          void executeSync({ bypassBackoff: false });
        }
      } catch {
        updateMode("disabled");
      }
    })();

    return () => {
      cancelled = true;
      if (listenersAttached) {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("focus", onFocus);
        window.removeEventListener(OFFLINE_OUTBOX_EVENT, onOutboxChanged);
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.removeEventListener("message", onSwMessage);
        }
      }
    };
  }, [
    scope,
    serverOfflineEnabled,
    isDemo,
    tenantId,
    refreshCounts,
    executeSync,
    scheduleSync,
    updateMode,
  ]);

  // Auto-relock after 5 minutes of inactivity while offline & unlocked
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (isDemo || isOnline || isPinLocked || !offlineSession || mode !== "enabled") {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        dekRef.current = null;
        setDecryptedCachedLoans([]);
        setIsPinLocked(true);
        setPinLockReason("inactivity");
      }, OFFLINE_INACTIVITY_LOCK_MS);
    };

    resetTimer();
    const events: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "touchstart", "scroll"];
    for (const ev of events) {
      window.addEventListener(ev, resetTimer, { passive: true });
    }
    return () => {
      if (timer) clearTimeout(timer);
      for (const ev of events) {
        window.removeEventListener(ev, resetTimer);
      }
    };
  }, [isDemo, isOnline, isPinLocked, offlineSession, mode]);

  const setupPin = React.useCallback(
    async (pin: string, currentPassword?: string): Promise<SetupOfflinePinResult> => {
      if (!scope || isDemo || !serverOfflineEnabled) {
        return { ok: false, message: "Offline PIN setup requires an active online workspace with Offline Mode enabled." };
      }
      const authCheck = await verifyOfflinePinSetupAction({ currentPassword });
      if (!authCheck.ok) {
        return { ok: false, message: authCheck.message };
      }
      const res = await setupOfflinePinSession({
        scope,
        userId: scope.userId,
        tenantId,
        role: sessionRole,
        name: userName,
        pin,
      });
      if (!res.ok) return res;

      dekRef.current = res.dek;
      offlineSessionRef.current = res.session;
      setOfflineSession(res.session);
      setIsPinLocked(false);
      setPinLockReason(null);
      setPinInvalidatedReason(null);
      setPinSetupPromptOpen(false);
      const loans = await listCachedLoans(scope, res.dek).catch(() => []);
      setDecryptedCachedLoans(loans);
      void ensurePersistentStorage(scope).then((pRes) => {
        if (mountedRef.current) setStoragePersisted(pRes.persisted);
      });
      toast.success("Offline 4-digit PIN is set for this device.");
      return res;
    },
    [scope, isDemo, serverOfflineEnabled, tenantId, sessionRole, userName],
  );

  const unlockWithPin = React.useCallback(
    async (pin: string): Promise<OfflinePinUnlockResult> => {
      if (!scope) {
        return {
          ok: false,
          reason: "NO_SESSION",
          message: "No offline session is available.",
          failedAttempts: 0,
          remainingAttempts: 0,
          lockedUntil: null,
          retryAfterSeconds: 0,
        };
      }
      const res = await attemptOfflinePinUnlock(scope, pin);
      await refreshCounts();
      if (res.ok) {
        dekRef.current = res.dek;
        offlineSessionRef.current = res.session;
        setOfflineSession(res.session);
        setIsPinLocked(false);
        setPinLockReason(null);
        const loans = await listCachedLoans(scope, res.dek).catch(() => []);
        setDecryptedCachedLoans(loans);
      }
      return res;
    },
    [scope, refreshCounts],
  );

  const lockNow = React.useCallback((reason: PinLockReason = "offline_reopen") => {
    dekRef.current = null;
    setDecryptedCachedLoans([]);
    if (!isDemo && offlineSessionRef.current) {
      setIsPinLocked(true);
      setPinLockReason(reason);
    }
  }, [isDemo]);

  const openPinSetupPrompt = React.useCallback(() => {
    if (!isDemo && modeRef.current === "enabled") {
      setPinSetupPromptOpen(true);
    }
  }, [isDemo]);

  const dismissPinSetupPrompt = React.useCallback(() => {
    setPinSetupPromptOpen(false);
    if (scope && typeof window !== "undefined") {
      try {
        window.sessionStorage?.setItem(pinDismissStorageKey(scope.dbName), "1");
      } catch {
        // Ignore
      }
    }
  }, [scope]);

  const exportOutboxBackupJson = React.useCallback(() => {
    return buildSafeOutboxExportPayload([...pendingEntries, ...failedEntries]);
  }, [pendingEntries, failedEntries]);

  const exportAllOutboxJson = React.useCallback(() => {
    const loanMap = new Map(decryptedCachedLoans.map((l) => [l.loanId, l]));
    return buildOutboxExportJson(allEntries, loanMap);
  }, [allEntries, decryptedCachedLoans]);

  const exportAllOutboxCsv = React.useCallback(() => {
    const loanMap = new Map(decryptedCachedLoans.map((l) => [l.loanId, l]));
    return buildOutboxExportCsv(allEntries, loanMap);
  }, [allEntries, decryptedCachedLoans]);

  const warmCacheNow = React.useCallback(async () => {
    if (!scope || !serverOfflineEnabled || isDemo || !navigator.onLine || isWarmingRoutes) {
      return null;
    }
    setIsWarmingRoutes(true);
    try {
      notifySwOfflineConfig(true, scope.dbName);
      await refreshCachedLoans(scope, getOfflineCachedLoansAction, dekRef.current).catch(() => null);
      const progress = await warmOfflineRoutes((p) => {
        if (mountedRef.current) setWarmProgress(p);
      });
      if (mountedRef.current) {
        setWarmProgress(progress);
        toast.success(`Offline cache prepared (${progress.succeeded}/${progress.total} routes cached).`);
      }
      return progress;
    } finally {
      if (mountedRef.current) setIsWarmingRoutes(false);
    }
  }, [scope, serverOfflineEnabled, isDemo, isWarmingRoutes]);

  const retryEntry = React.useCallback(
    async (clientMutationId: string) => {
      if (!scope) return;
      await retrySingleOfflinePayment(scope, clientMutationId);
      notifyOfflineOutboxChanged(scope.dbName);
      await refreshCounts();
      if (navigator.onLine) {
        await executeSync({ bypassBackoff: true, notifyToast: true });
      }
    },
    [scope, refreshCounts, executeSync],
  );

  const retryAllRetryable = React.useCallback(async () => {
    if (!scope) return 0;
    const count = await retryAllRetryableOfflinePayments(scope);
    notifyOfflineOutboxChanged(scope.dbName);
    await refreshCounts();
    if (count > 0 && navigator.onLine) {
      await executeSync({ bypassBackoff: true, notifyToast: true });
    }
    return count;
  }, [scope, refreshCounts, executeSync]);

  const dismissEntry = React.useCallback(
    async (clientMutationId: string, reason: string) => {
      if (!scope) return;
      await dismissOfflinePayment(scope, clientMutationId, reason);
      notifyOfflineOutboxChanged(scope.dbName);
      await refreshCounts();
      toast.success("Entry marked as manually reconciled (retained in exports).");
    },
    [scope, refreshCounts],
  );

  const editAndResubmitEntry = React.useCallback(
    async (
      originalMutationId: string,
      patch: {
        amount: string;
        paymentMode: OfflinePaymentMode;
        paymentType?: OfflinePaymentType;
        interestAmount?: string;
        principalAmount?: string;
        notes?: string;
      },
    ) => {
      if (!scope) {
        return { ok: false as const, message: "Offline workspace scope unavailable." };
      }
      const res = await editAndResubmitOfflinePayment(scope, originalMutationId, patch);
      if (!res.ok) return res;
      notifyOfflineOutboxChanged(scope.dbName);
      await refreshCounts();
      if (navigator.onLine) {
        await executeSync({ bypassBackoff: true, notifyToast: true });
      }
      return { ok: true as const };
    },
    [scope, refreshCounts, executeSync],
  );

  const prepareSignOutCleanup = React.useCallback(async () => {
    dekRef.current = null;
    offlineSessionRef.current = null;
    setDecryptedCachedLoans([]);
    setOfflineSession(null);
    setIsPinLocked(false);
    setPinSetupPromptOpen(false);
    notifySwOfflineConfig(false, null);
    if (!scope) {
      await purgeSwScopedCache(null);
      return { keptUnsyncedOutbox: false, preservedCount: 0 };
    }
    await purgeSwScopedCache(scope.dbName);
    return wipeOfflineOnLogout(scope);
  }, [scope]);

  const pendingByLoan = React.useMemo(() => {
    const map = new Map<string, PendingLoanSummary>();
    for (const entry of pendingEntries) {
      const current = map.get(entry.loanId);
      if (!current) {
        map.set(entry.loanId, { count: 1, totalAmount: money(entry.amount) });
      } else {
        map.set(entry.loanId, {
          count: current.count + 1,
          totalAmount: money(D(current.totalAmount).plus(D(entry.amount))),
        });
      }
    }
    return map;
  }, [pendingEntries]);

  const syncNow = React.useCallback(async () => {
    await executeSync({ bypassBackoff: true, notifyToast: true });
  }, [executeSync]);

  return {
    scope,
    offlineEnabled: mode === "enabled",
    canEnqueueOffline: mode === "enabled" && !isPinLocked,
    drainOnly: mode === "drain_only",
    isDemo,
    tamilHelperLabels: Boolean(options.tamilHelperLabels),
    isOnline,
    isSyncing,
    pendingCount: counts.totalUnsynced,
    failedCount: counts.failed,
    dismissedCount: counts.dismissed,
    lastSyncedAt,
    needsReauth,
    syncBlockedMessage,
    lastSyncError,
    pendingByLoan,
    pendingEntries,
    failedEntries,
    dismissedEntries,
    allEntries,
    hasOfflinePin: Boolean(offlineSession),
    offlineSession,
    isPinLocked,
    checkingOfflinePinLock,
    pinLockReason,
    pinSetupPromptOpen,
    pinInvalidatedReason,
    decryptedCachedLoans,
    servedFromCacheAt,
    storagePersisted,
    isIosNonStandalone,
    isWarmingRoutes,
    warmProgress,
    syncNow,
    refreshCounts,
    warmCacheNow,
    retryEntry,
    retryAllRetryable,
    dismissEntry,
    editAndResubmitEntry,
    setupPin,
    unlockWithPin,
    lockNow,
    openPinSetupPrompt,
    dismissPinSetupPrompt,
    exportOutboxBackupJson,
    exportAllOutboxJson,
    exportAllOutboxCsv,
    prepareSignOutCleanup,
  };
}
