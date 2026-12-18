"use client";

import Link from "next/link";
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOptionalOfflineSyncContext } from "@/components/offline/offline-provider";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { cn } from "@/lib/utils";

/**
 * Full-width status & Sync Now banner for `/collections*` routes.
 * Visible whenever the device is offline, has pending/failed entries,
 * needs re-authentication, is syncing, or just synced.
 */
export function OfflineSyncBanner() {
  const offline = useOptionalOfflineSyncContext();
  if (!offline || (!offline.offlineEnabled && !offline.drainOnly)) return null;

  const {
    drainOnly,
    tamilHelperLabels,
    isOnline,
    isSyncing,
    pendingCount,
    failedCount,
    lastSyncedAt,
    needsReauth,
    syncBlockedMessage,
    syncNow,
  } = offline;

  if (drainOnly && pendingCount === 0 && failedCount === 0 && !isSyncing) {
    return null;
  }

  const showBanner =
    drainOnly ||
    !isOnline ||
    isSyncing ||
    pendingCount > 0 ||
    failedCount > 0 ||
    needsReauth ||
    Boolean(lastSyncedAt);

  if (!showBanner) return null;

  const isWarning = !isOnline || pendingCount > 0 || failedCount > 0 || needsReauth || Boolean(syncBlockedMessage);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "mb-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs",
        needsReauth || failedCount > 0
          ? "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/35 dark:text-rose-200"
          : isWarning
            ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/35 dark:text-amber-200"
            : "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/35 dark:text-emerald-200",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {!isOnline ? (
          <CloudOff className="h-4 w-4 shrink-0" />
        ) : isSyncing ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
        ) : failedCount > 0 || needsReauth ? (
          <AlertTriangle className="h-4 w-4 shrink-0" />
        ) : pendingCount > 0 ? (
          <RefreshCw className="h-4 w-4 shrink-0" />
        ) : (
          <CheckCircle2 className="h-4 w-4 shrink-0" />
        )}

        <div className="min-w-0">
          {drainOnly ? (
            <p className="font-semibold">
              {pendingCount > 0
                ? `Offline mode was turned off — ${pendingCount} ${pendingCount === 1 ? "entry" : "entries"} still syncing`
                : `Offline mode was turned off — ${failedCount} failed ${failedCount === 1 ? "entry" : "entries"} need attention`}
            </p>
          ) : needsReauth ? (
            <p className="font-semibold">
              Session expired — {pendingCount} {pendingCount === 1 ? "entry" : "entries"} preserved offline.{" "}
              <Link href="/login" className="underline">
                Sign in to sync
              </Link>
              .
            </p>
          ) : !isOnline ? (
            <>
              <p className="font-semibold">
                Offline Mode
                {pendingCount > 0
                  ? ` · ${pendingCount} ${pendingCount === 1 ? "entry" : "entries"} pending sync`
                  : " · Collections will save locally and sync automatically."}
              </p>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.offlineMode} />
            </>
          ) : isSyncing ? (
            <p className="font-semibold">
              Syncing… ({pendingCount} {pendingCount === 1 ? "entry" : "entries"} remaining)
            </p>
          ) : failedCount > 0 ? (
            <>
              <p className="font-semibold">
                Sync failed for {failedCount} {failedCount === 1 ? "entry" : "entries"}
                {pendingCount > 0 ? ` · ${pendingCount} pending` : ""}
              </p>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.failedEntries} />
            </>
          ) : syncBlockedMessage ? (
            <p className="font-semibold">{syncBlockedMessage}</p>
          ) : pendingCount > 0 ? (
            <>
              <p className="font-semibold">
                {pendingCount} {pendingCount === 1 ? "entry" : "entries"} pending sync
              </p>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.pendingSync} />
            </>
          ) : (
            <p className="font-semibold">Synced ✓</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {pendingCount > 0 || failedCount > 0 || drainOnly ? (
          <Button asChild size="sm" variant="outline" className="min-h-11 bg-background/80 px-3 text-xs font-semibold">
            <Link href="/settings/sync">Manage queue</Link>
          </Button>
        ) : null}
        {isOnline && !needsReauth && (pendingCount > 0 || failedCount > 0) ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isSyncing}
            onClick={() => void syncNow()}
            className="min-h-11 shrink-0 bg-background/80 px-3 text-xs font-semibold"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isSyncing && "animate-spin")} />
            {isSyncing ? "Syncing…" : "Sync Now"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
