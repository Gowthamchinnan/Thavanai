"use client";

import * as React from "react";
import Link from "next/link";
import { Clock, KeyRound, Lock, LogIn } from "lucide-react";
import { PinSetupDialog } from "@/components/offline/pin-setup-dialog";
import { PinUnlockGate } from "@/components/offline/pin-unlock-gate";
import { SwUpdatePrompt } from "@/components/pwa/service-worker-register";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { Button } from "@/components/ui/button";
import { formatDateTimeIndia } from "@/lib/dates";
import { TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { resolveOfflineScope } from "@/lib/offline/scope";
import { useOfflineSync, type OfflineSyncState } from "@/lib/offline/use-offline-sync";
import type { OfflineScopeInput } from "@/lib/offline/types";

const OfflineSyncContext = React.createContext<OfflineSyncState | null>(null);

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export function OfflineProvider({
  scopeInput,
  offlineEnabled = false,
  tamilHelperLabels = false,
  userRole = "CLIENT_OWNER",
  userName = "Administrator",
  children,
}: {
  scopeInput: OfflineScopeInput | null;
  offlineEnabled?: boolean;
  tamilHelperLabels?: boolean;
  userRole?: "CLIENT_OWNER" | "LEGACY_ADMIN" | "DEMO_GUEST";
  userName?: string;
  children?: React.ReactNode;
}) {
  const scope = React.useMemo(() => {
    if (!scopeInput?.userId) return null;
    try {
      return resolveOfflineScope(scopeInput);
    } catch {
      return null;
    }
  }, [scopeInput]);

  const state = useOfflineSync(scope, {
    offlineEnabled,
    tamilHelperLabels,
    userRole,
    userName,
    tenantId: scopeInput?.tenantId ?? null,
    isDemo: Boolean(scopeInput?.isDemo || userRole === "DEMO_GUEST"),
  });

  // Synchronously hold first paint before checking offline / SW cache-fallback status
  // so cached authenticated HTML never flashes before the PIN gate renders.
  const [coldOfflineHold, setColdOfflineHold] = React.useState(false);
  const initialProbeDoneRef = React.useRef(false);

  useIsomorphicLayoutEffect(() => {
    if (initialProbeDoneRef.current) return;
    if (offlineEnabled && !state.isDemo && typeof navigator !== "undefined") {
      const hasSwController = "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);
      if (!navigator.onLine || hasSwController) {
        setColdOfflineHold(true);
        return;
      }
    }
    initialProbeDoneRef.current = true;
    setColdOfflineHold(false);
  }, [offlineEnabled, state.isDemo]);

  React.useEffect(() => {
    if (!state.checkingOfflinePinLock && coldOfflineHold) {
      initialProbeDoneRef.current = true;
      setColdOfflineHold(false);
    }
  }, [state.checkingOfflinePinLock, coldOfflineHold]);

  const showPinSetup = state.offlineEnabled && !state.isDemo && state.pinSetupPromptOpen;
  const showPinLock = state.offlineEnabled && !state.isDemo && state.isPinLocked;
  const blockContentBehindGate =
    state.offlineEnabled &&
    !state.isDemo &&
    (coldOfflineHold || state.checkingOfflinePinLock || showPinLock);

  const staleDataTimestampLabel = React.useMemo(() => {
    if (!state.servedFromCacheAt) return null;
    return formatDateTimeIndia(new Date(state.servedFromCacheAt));
  }, [state.servedFromCacheAt]);

  return (
    <OfflineSyncContext.Provider value={state}>
      {/* Never render cached authenticated workspace UI while PIN lock or SW fallback check is active */}
      {blockContentBehindGate ? (
        showPinLock ? (
          state.offlineSession ? (
            <PinUnlockGate
              sessionName={state.offlineSession.name ?? userName}
              reason={state.pinLockReason}
              pendingCount={state.pendingCount}
              onUnlock={state.unlockWithPin}
            />
          ) : (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Offline PIN required"
              className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#F0EDE5] px-4 py-6 text-[#072422] dark:bg-[#131314] dark:text-[#F0EDE5]"
            >
              <div className="w-full max-w-sm space-y-4 rounded-2xl border border-[#D5CFC2] bg-[#FAF8F4] p-6 text-center shadow-xl dark:border-[#333537] dark:bg-[#1E1F20]">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300">
                  <Lock className="h-6 w-6" />
                </div>
                <h1 className="text-lg font-bold">Offline PIN Not Configured</h1>
                <p className="text-xs text-muted-foreground">
                  This page was loaded from the offline cache, and no 4-digit offline PIN has been set on this device. Set a PIN while online or sign in again to continue.
                </p>
                <div className="flex flex-col gap-2">
                  {state.isOnline ? (
                    <Button
                      type="button"
                      onClick={() => state.openPinSetupPrompt()}
                      className="min-h-11 w-full bg-[#004643] text-white hover:bg-[#003634]"
                    >
                      <KeyRound className="h-4 w-4" />
                      Set Offline PIN
                    </Button>
                  ) : null}
                  <Button asChild variant="outline" className="min-h-11 w-full">
                    <Link href="/login">
                      <LogIn className="h-4 w-4" />
                      Sign in online
                    </Link>
                  </Button>
                </div>
              </div>
            </div>
          )
        ) : (
          <div className="flex min-h-dvh items-center justify-center bg-[#F0EDE5] p-6 text-xs text-muted-foreground dark:bg-[#131314]">
            Verifying offline session…
          </div>
        )
      ) : (
        <>
          {staleDataTimestampLabel && state.offlineEnabled && !state.isDemo ? (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 border-b border-amber-300/80 bg-amber-50 px-3 py-1.5 text-center text-xs font-medium text-amber-950 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>Showing saved data from {staleDataTimestampLabel}</span>
              <TamilSubLabel show={state.tamilHelperLabels} text={TAMIL_HELPER_LABELS.savedDataNotice} />
            </div>
          ) : null}
          {children}
        </>
      )}
      {showPinSetup ? (
        <PinSetupDialog
          open={state.pinSetupPromptOpen}
          reasonNotice={state.pinInvalidatedReason}
          onOpenChange={(open) => {
            if (!open) state.dismissPinSetupPrompt();
          }}
          onDismiss={state.dismissPinSetupPrompt}
          onSetupPin={state.setupPin}
        />
      ) : null}
      <SwUpdatePrompt isSyncing={state.isSyncing} />
    </OfflineSyncContext.Provider>
  );
}

export function useOptionalOfflineSyncContext(): OfflineSyncState | null {
  return React.useContext(OfflineSyncContext);
}
