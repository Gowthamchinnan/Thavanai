"use client";

import Link from "next/link";
import { AlertTriangle, Check, CloudOff, Loader2, RefreshCw } from "lucide-react";
import { useOptionalOfflineSyncContext } from "@/components/offline/offline-provider";
import { cn } from "@/lib/utils";

/**
 * Compact header status indicator fitting 360px mobile viewports.
 */
export function OfflineStatusBadge() {
  const offline = useOptionalOfflineSyncContext();
  if (!offline || (!offline.offlineEnabled && !offline.drainOnly)) return null;

  const { drainOnly, isOnline, isSyncing, pendingCount, failedCount, lastSyncedAt, needsReauth, syncNow } =
    offline;

  if (drainOnly) {
    if (pendingCount === 0 && failedCount === 0 && !isSyncing) return null;
    if (failedCount > 0 && pendingCount === 0) {
      return (
        <span
          role="status"
          aria-live="polite"
          className="inline-flex min-h-9 items-center gap-1 rounded-full border border-rose-400/60 bg-rose-500/15 px-2.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{failedCount} failed</span>
        </span>
      );
    }
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex min-h-9 items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200"
      >
        <Loader2 className={cn("h-3.5 w-3.5 shrink-0", isSyncing && "animate-spin")} />
        <span>Draining · {pendingCount}</span>
      </span>
    );
  }

  if (needsReauth) {
    return (
      <Link
        href="/login"
        aria-live="polite"
        className="inline-flex min-h-9 items-center gap-1 rounded-full border border-amber-400/60 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">Sign in to sync</span>
      </Link>
    );
  }

  if (!isOnline) {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex min-h-9 items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200"
      >
        <CloudOff className="h-3.5 w-3.5 shrink-0" />
        <span>Offline{pendingCount > 0 ? ` · ${pendingCount}` : ""}</span>
      </span>
    );
  }

  if (isSyncing) {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[#004643]/30 bg-[#D6E4E1]/70 px-2.5 text-[11px] font-semibold text-[#003634] dark:border-white/15 dark:bg-[#282A2C] dark:text-[#F0EDE5]"
      >
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        <span>Syncing…</span>
      </span>
    );
  }

  if (failedCount > 0) {
    return (
      <Link
        href="/settings/sync"
        aria-live="polite"
        title="Some offline entries failed. Tap to inspect and resolve."
        className="inline-flex min-h-9 items-center gap-1 rounded-full border border-rose-400/60 bg-rose-500/15 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-500/25 dark:text-rose-300"
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>{failedCount} failed</span>
      </Link>
    );
  }

  if (pendingCount > 0) {
    return (
      <button
        type="button"
        onClick={() => void syncNow()}
        aria-live="polite"
        title="Pending offline collections. Tap to sync now."
        className="inline-flex min-h-9 items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-500/25 dark:text-amber-200"
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
        <span>{pendingCount} pending</span>
      </button>
    );
  }

  if (lastSyncedAt) {
    return (
      <span
        role="status"
        aria-live="polite"
        className={cn(
          "inline-flex min-h-9 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300",
        )}
      >
        <Check className="h-3.5 w-3.5 shrink-0" />
        <span>Synced ✓</span>
      </span>
    );
  }

  return null;
}
