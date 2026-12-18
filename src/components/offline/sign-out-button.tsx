"use client";

import * as React from "react";
import { Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { logoutAction } from "@/app/actions/auth";
import { useOptionalOfflineSyncContext } from "@/components/offline/offline-provider";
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
import { Button } from "@/components/ui/button";

export function useSignOutWithOfflineGuard() {
  const offline = useOptionalOfflineSyncContext();
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);

  const pendingCount = offline?.pendingCount ?? 0;
  const failedCount = offline?.failedCount ?? 0;
  const unsyncedCount = pendingCount + failedCount;

  const performSignOut = React.useCallback(async () => {
    setSigningOut(true);
    try {
      await offline?.prepareSignOutCleanup();
      await logoutAction();
    } catch {
      setSigningOut(false);
    }
  }, [offline]);

  const requestSignOut = React.useCallback(() => {
    if (unsyncedCount > 0) {
      setConfirmOpen(true);
      return;
    }
    void performSignOut();
  }, [unsyncedCount, performSignOut]);

  const handleSyncBeforeSignOut = React.useCallback(async () => {
    if (!offline) return;
    setSyncing(true);
    try {
      await offline.syncNow();
    } finally {
      setSyncing(false);
    }
  }, [offline]);

  const handleExportJsonBackup = React.useCallback(() => {
    if (!offline) return;
    try {
      const json = offline.exportOutboxBackupJson();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gs-offline-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Offline entries JSON backup downloaded.");
    } catch {
      toast.error("Could not export backup file.");
    }
  }, [offline]);

  return {
    requestSignOut,
    signingOut,
    dialogProps: {
      open: confirmOpen,
      onOpenChange: setConfirmOpen,
      pendingCount,
      failedCount,
      isOnline: offline?.isOnline ?? false,
      signingOut,
      syncing,
      onSyncNow: handleSyncBeforeSignOut,
      onExportJson: handleExportJsonBackup,
      onConfirmSignOut: performSignOut,
    },
  };
}

export function SignOutConfirmDialog({
  open,
  onOpenChange,
  pendingCount,
  failedCount,
  isOnline,
  signingOut,
  syncing,
  onSyncNow,
  onExportJson,
  onConfirmSignOut,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pendingCount: number;
  failedCount: number;
  isOnline: boolean;
  signingOut: boolean;
  syncing: boolean;
  onSyncNow: () => Promise<void>;
  onExportJson: () => void;
  onConfirmSignOut: () => Promise<void>;
}) {
  const total = pendingCount + failedCount;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Unsynced offline collections remain</AlertDialogTitle>
          <AlertDialogDescription>
            You have {pendingCount} pending and {failedCount} failed offline{" "}
            {total === 1 ? "entry" : "entries"} on this device. Signing out clears your offline PIN and cached loan list, while safely keeping these unsynced entries in your account scope until you sign back in.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="flex flex-col gap-2 py-1 sm:flex-row">
          {isOnline ? (
            <Button
              type="button"
              variant="outline"
              disabled={syncing || signingOut}
              onClick={() => void onSyncNow()}
              className="min-h-11 flex-1"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing…" : "Sync now"}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={signingOut}
            onClick={onExportJson}
            className="min-h-11 flex-1"
          >
            <Download className="h-4 w-4" />
            Export JSON backup
          </Button>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11" disabled={signingOut || syncing}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            className="min-h-11 bg-rose-600 text-white hover:bg-rose-700"
            disabled={signingOut || syncing}
            onClick={(e) => {
              e.preventDefault();
              void onConfirmSignOut();
            }}
          >
            {signingOut ? "Signing out…" : "Sign out anyway"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
