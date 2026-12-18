"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Download,
  Edit3,
  FileSpreadsheet,
  Info,
  Lock,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useOptionalOfflineSyncContext } from "@/components/offline/offline-provider";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input, SelectNative } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { D, formatINR, money } from "@/lib/money";
import { isOfflineQueueAllowedPaymentType } from "@/lib/offline/payment-rules";
import {
  formatCollectedAtIST,
  isRetryablePaymentErrorCode,
  mapPaymentErrorCodeToReason,
} from "@/lib/offline/sync-screen";
import type {
  OfflinePaymentMode,
  OfflinePaymentRecord,
  OfflinePaymentStatus,
} from "@/lib/offline/types";

type SyncTab = OfflinePaymentStatus;

const TABS: Array<{ key: SyncTab; label: string }> = [
  { key: "PENDING", label: "Pending" },
  { key: "SYNCING", label: "Syncing" },
  { key: "FAILED", label: "Failed" },
  { key: "SYNCED", label: "Synced" },
  { key: "DISMISSED", label: "Dismissed" },
];

export function SyncManagementClient({ tamilHelperLabels = false }: { tamilHelperLabels?: boolean }) {
  const offline = useOptionalOfflineSyncContext();
  const [activeTab, setActiveTab] = React.useState<SyncTab>("PENDING");
  const [dismissTarget, setDismissTarget] = React.useState<OfflinePaymentRecord | null>(null);
  const [dismissReason, setDismissReason] = React.useState("");
  const [editTarget, setEditTarget] = React.useState<OfflinePaymentRecord | null>(null);
  const [editAmount, setEditAmount] = React.useState("");
  const [editMode, setEditMode] = React.useState<OfflinePaymentMode>("CASH");
  const [editNotes, setEditNotes] = React.useState("");
  const [editError, setEditError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [persistTipDismissed, setPersistTipDismissed] = React.useState(false);

  const scopeDbName = offline?.scope?.dbName ?? "";
  React.useEffect(() => {
    if (!scopeDbName || typeof window === "undefined") return;
    try {
      setPersistTipDismissed(
        window.localStorage?.getItem(`gs_offline_persist_tip_dismissed:${scopeDbName}`) === "1",
      );
    } catch {
      // Ignore storage read errors
    }
  }, [scopeDbName]);

  const failedCount = offline?.failedCount ?? 0;
  const pendingCount = offline?.pendingCount ?? 0;
  const dismissedCount = offline?.dismissedCount ?? 0;

  // Auto-focus Failed tab on first visit when failed entries exist and pending is 0
  const initializedTabRef = React.useRef(false);
  React.useEffect(() => {
    if (initializedTabRef.current) return;
    if (failedCount > 0 && pendingCount === 0) {
      setActiveTab("FAILED");
      initializedTabRef.current = true;
    } else if (pendingCount > 0) {
      initializedTabRef.current = true;
    }
  }, [failedCount, pendingCount]);

  if (!offline) {
    return null;
  }

  const allEntries = offline.allEntries;
  const hasAnyFeatureOrEntries =
    offline.offlineEnabled || offline.drainOnly || allEntries.length > 0;

  if (!hasAnyFeatureOrEntries) {
    return (
      <Card className="p-6 text-center">
        <p className="text-sm font-semibold">Offline Sync is not enabled for this workspace.</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Contact your Platform Administrator to enable Offline Mode if field agents collect in zero-signal areas.
        </p>
        <Button asChild variant="outline" className="mt-4 min-h-11">
          <Link href="/settings">
            <ArrowLeft className="h-4 w-4" /> Back to Settings
          </Link>
        </Button>
      </Card>
    );
  }

  const loanMap = new Map(offline.decryptedCachedLoans.map((l) => [l.loanId, l]));
  const retryableCount = allEntries.filter(
    (e) =>
      (e.status === "FAILED" && isRetryablePaymentErrorCode(e.errorCode)) ||
      (e.status === "PENDING" && Boolean(e.nextRetryAt)),
  ).length;

  const countsByStatus: Record<SyncTab, number> = {
    PENDING: allEntries.filter((e) => e.status === "PENDING").length,
    SYNCING: allEntries.filter((e) => e.status === "SYNCING").length,
    FAILED: failedCount,
    SYNCED: allEntries.filter((e) => e.status === "SYNCED").length,
    DISMISSED: dismissedCount,
  };

  const visibleEntries = allEntries.filter((e) => e.status === activeTab);
  const loanNamesLocked = offline.hasOfflinePin && offline.decryptedCachedLoans.length === 0;

  function triggerDownload(content: string, ext: "json" | "csv", mime: string) {
    try {
      const blob = new Blob([content], { type: `${mime};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gs-offline-entries-${new Date().toISOString().slice(0, 10)}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${ext.toUpperCase()} backup (${allEntries.length} entries).`);
    } catch {
      toast.error(`Could not export ${ext.toUpperCase()} file.`);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget || !offline) return;
    setEditError(null);

    const parsedNum = Number(editAmount);
    if (!Number.isFinite(parsedNum) || parsedNum <= 0) {
      setEditError("Enter a valid positive amount.");
      return;
    }

    const formatted = money(D(editAmount));
    const isVattiInterest = editTarget.paymentType === "INTEREST_ONLY";
    const nextPrincipal = isVattiInterest ? "0" : editTarget.principalAmount;
    const nextInterest = isVattiInterest ? formatted : editTarget.interestAmount;

    if (!isOfflineQueueAllowedPaymentType(editTarget.paymentType, nextPrincipal)) {
      setEditError(
        "Full Settlement, Principal-Only, and Combined principal payments must be recorded online directly.",
      );
      return;
    }

    setBusyId(editTarget.clientMutationId);
    try {
      const res = await offline.editAndResubmitEntry(editTarget.clientMutationId, {
        amount: formatted,
        paymentMode: editMode,
        paymentType: editTarget.paymentType,
        ...(nextInterest !== undefined ? { interestAmount: nextInterest } : {}),
        ...(nextPrincipal !== undefined ? { principalAmount: nextPrincipal } : {}),
        notes: editNotes.trim(),
      });
      if (!res.ok) {
        setEditError(res.message);
        return;
      }
      setEditTarget(null);
      toast.success("Created new corrected entry and preserved original as Dismissed.");
      setActiveTab("PENDING");
    } finally {
      setBusyId(null);
    }
  }

  const showPersistTip =
    !persistTipDismissed &&
    offline.offlineEnabled &&
    !offline.isDemo &&
    (offline.storagePersisted === false || offline.isIosNonStandalone);

  function dismissPersistTip() {
    setPersistTipDismissed(true);
    if (scopeDbName && typeof window !== "undefined") {
      try {
        window.localStorage?.setItem(`gs_offline_persist_tip_dismissed:${scopeDbName}`, "1");
      } catch {
        // Ignore
      }
    }
  }

  return (
    <div className="space-y-4">
      {showPersistTip ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="flex min-w-0 items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                {offline.storagePersisted === false
                  ? "Browser storage is not persistent — cached offline data may be cleared if device storage runs low."
                  : "Safari browser mode detected — keep Offline Mode usage to installed app mode."}
              </p>
              <p className="text-[11px] opacity-90">
                Install GS Finance to your Home Screen (Add to Home Screen) so your offline queue and cached loans stay protected across OS cleanups.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={dismissPersistTip}
            aria-label="Dismiss storage warning"
            className="min-h-11 min-w-11 shrink-0"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : null}

      {/* Status & Actions Header */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              {offline.isOnline ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <CloudOff className="h-4 w-4 text-amber-700 dark:text-amber-300" />
              )}
              <span>Offline Sync &amp; Conflict Queue</span>
            </CardTitle>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.pendingSync} />
            <p aria-live="polite" className="mt-1 text-xs text-muted-foreground">
              {offline.drainOnly
                ? `Offline mode turned off — ${pendingCount} pending, ${failedCount} failed still preserved.`
                : offline.isOnline
                  ? `${pendingCount} pending · ${failedCount} failed · ${countsByStatus.SYNCED} synced · ${dismissedCount} dismissed`
                  : `Offline Mode — ${pendingCount} entries queued locally`}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {offline.offlineEnabled && offline.isOnline && !offline.isDemo ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={offline.isWarmingRoutes}
                onClick={() => void offline.warmCacheNow()}
                className="min-h-11"
              >
                <Download className="h-4 w-4" />
                <span>
                  {offline.isWarmingRoutes && offline.warmProgress
                    ? `Preparing (${offline.warmProgress.completed}/${offline.warmProgress.total})`
                    : "Prepare for offline"}
                </span>
              </Button>
            ) : null}

            <Button
              type="button"
              size="sm"
              disabled={!offline.isOnline || offline.isSyncing}
              onClick={() => void offline.syncNow()}
              className="min-h-11 bg-[#004643] text-white hover:bg-[#003634]"
            >
              <RefreshCw className={`h-4 w-4 ${offline.isSyncing ? "animate-spin" : ""}`} />
              <span>{offline.isSyncing ? "Syncing…" : "Sync Now"}</span>
            </Button>

            {retryableCount > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!offline.isOnline || offline.isSyncing}
                onClick={() => void offline.retryAllRetryable()}
                className="min-h-11"
              >
                <RotateCcw className="h-4 w-4" />
                Retry all ({retryableCount})
              </Button>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 p-4 pt-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={allEntries.length === 0}
              onClick={() => triggerDownload(offline.exportAllOutboxJson(), "json", "application/json")}
              className="min-h-11"
            >
              <Download className="h-4 w-4" /> Export JSON
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={allEntries.length === 0}
              onClick={() => triggerDownload(offline.exportAllOutboxCsv(), "csv", "text/csv")}
              className="min-h-11"
            >
              <FileSpreadsheet className="h-4 w-4" /> Export CSV
            </Button>
          </div>

          {tamilHelperLabels ? (
            <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
              <span>{TAMIL_HELPER_LABELS.prepareOffline}</span>
              <span>·</span>
              <span>{TAMIL_HELPER_LABELS.syncNow}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* PIN Privacy Notice when cached_loans cannot be decrypted without unlocked DEK */}
      {loanNamesLocked ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              Customer names from cached loans are encrypted while your PIN is locked. Showing loan IDs only.
            </span>
          </div>
          {!offline.isOnline ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => offline.lockNow("offline_reopen")}
              className="min-h-11 bg-background/80"
            >
              <Lock className="h-3.5 w-3.5" /> Unlock PIN
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Needs Reauth Alert */}
      {offline.needsReauth ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="font-semibold">
              {offline.syncBlockedMessage ||
                `Session expired — please sign in again to sync your ${pendingCount} pending entries.`}
            </span>
          </div>
          <Button asChild size="sm" variant="outline" className="min-h-11 bg-background/80">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      ) : null}

      {/* Status Tabs */}
      <div role="tablist" aria-label="Outbox status filter" className="flex flex-wrap gap-1.5">
        {TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-[#004643] bg-[#004643] text-white dark:border-[#F0EDE5] dark:bg-[#F0EDE5] dark:text-[#131314]"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label} ({countsByStatus[tab.key]})
            </button>
          );
        })}
      </div>

      {/* Entries List */}
      {visibleEntries.length === 0 ? (
        <Card className="p-6 text-center text-xs text-muted-foreground">
          No entries in <span className="font-semibold">{activeTab}</span>.
        </Card>
      ) : (
        <div className="space-y-2.5">
          {visibleEntries.map((entry) => {
            const loan = loanMap.get(entry.loanId);
            const reasonText =
              entry.errorCode || entry.errorMessage
                ? mapPaymentErrorCodeToReason(entry.errorCode, entry.errorMessage)
                : entry.dismissReason || null;
            const isBusy = busyId === entry.clientMutationId;

            return (
              <Card key={entry.clientMutationId} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-bold">
                        {loan ? loan.customerName : `Loan ID: ${entry.loanId}`}
                      </p>
                      <Badge variant="outline" className="num text-[10px]">
                        {loan ? loan.loanReference : entry.loanId.slice(0, 12)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatCollectedAtIST(entry.collectedAt)} · {entry.paymentMode} · {entry.paymentType}
                      {entry.retryCount > 0 ? ` · ${entry.retryCount} retries` : ""}
                    </p>
                    {entry.replacesMutationId ? (
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        Resubmission replacing {entry.replacesMutationId.slice(0, 8)}…
                      </p>
                    ) : null}
                    {entry.supersededByMutationId ? (
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        Superseded by {entry.supersededByMutationId.slice(0, 8)}…
                      </p>
                    ) : null}
                  </div>

                  <div className="text-right">
                    <p className="num text-base font-bold text-primary">{formatINR(entry.amount)}</p>
                    <Badge
                      variant={
                        entry.status === "FAILED"
                          ? "destructive"
                          : entry.status === "SYNCED"
                            ? "secondary"
                            : "outline"
                      }
                      className="mt-1 text-[10px]"
                    >
                      {entry.status}
                    </Badge>
                  </div>
                </div>

                {reasonText ? (
                  <p
                    className={`mt-2.5 rounded-lg px-3 py-2 text-xs ${
                      entry.status === "FAILED"
                        ? "bg-rose-500/10 text-rose-800 dark:text-rose-200"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {reasonText}
                  </p>
                ) : null}

                {entry.status === "FAILED" ? (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-border/60 pt-3">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!offline.isOnline || isBusy}
                      onClick={() => void offline.retryEntry(entry.clientMutationId)}
                      className="min-h-11"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Retry
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => {
                        setEditTarget(entry);
                        setEditAmount(entry.amount);
                        setEditMode(entry.paymentMode);
                        setEditNotes(entry.notes);
                        setEditError(null);
                      }}
                      className="min-h-11"
                    >
                      <Edit3 className="h-3.5 w-3.5" /> Edit &amp; Resubmit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => {
                        setDismissTarget(entry);
                        setDismissReason("Manually reconciled offline collection");
                      }}
                      className="min-h-11 text-rose-600 hover:text-rose-700 dark:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Dismiss
                    </Button>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      {/* Edit & Resubmit Dialog (creates a NEW clientMutationId; preserves original as DISMISSED) */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(o) => !o && !busyId && setEditTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit &amp; Resubmit Collection</DialogTitle>
            <DialogDescription>
              Creates a new submission ID linked to the original failed record. The original record is preserved in Dismissed &amp; exports.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3">
            {editError ? (
              <div role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {editError}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="edit-sync-amount" className="text-xs font-semibold">
                Amount (₹)
              </Label>
              <Input
                id="edit-sync-amount"
                inputMode="decimal"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
                className="num min-h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-sync-mode" className="text-xs font-semibold">
                Payment Mode
              </Label>
              <SelectNative
                id="edit-sync-mode"
                value={editMode}
                onChange={(e) => setEditMode(e.target.value as OfflinePaymentMode)}
                className="min-h-11"
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="OTHER">Other</option>
              </SelectNative>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-sync-notes" className="text-xs font-semibold">
                Notes
              </Label>
              <Input
                id="edit-sync-notes"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="min-h-11"
              />
            </div>
            <DialogFooter className="gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)} className="min-h-11">
                Cancel
              </Button>
              <Button type="submit" disabled={Boolean(busyId)} className="min-h-11 bg-[#004643] text-white hover:bg-[#003634]">
                Resubmit as New Entry
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Soft-Dismiss Confirmation AlertDialog */}
      <AlertDialog open={Boolean(dismissTarget)} onOpenChange={(o) => !o && setDismissTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Dismiss failed collection entry?</AlertDialogTitle>
            <AlertDialogDescription>
              Cash was collected from the customer and must be reconciled manually. Dismissing keeps this record visible under Dismissed and preserves it in all JSON/CSV exports (nothing is deleted).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5 py-1">
            <Label htmlFor="dismiss-reason" className="text-xs font-semibold">
              Reconciliation note
            </Label>
            <Input
              id="dismiss-reason"
              value={dismissReason}
              onChange={(e) => setDismissReason(e.target.value)}
              className="min-h-11"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 bg-rose-600 text-white hover:bg-rose-700"
              onClick={async (e) => {
                e.preventDefault();
                if (!dismissTarget) return;
                await offline.dismissEntry(dismissTarget.clientMutationId, dismissReason);
                setDismissTarget(null);
              }}
            >
              Confirm Manual Reconciliation
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
