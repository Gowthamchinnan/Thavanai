"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Delete, Lock, LogIn, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { OfflinePinUnlockResult } from "@/lib/offline/session";
import type { PinLockReason } from "@/lib/offline/use-offline-sync";

export interface PinUnlockGateProps {
  sessionName?: string | null;
  reason?: PinLockReason;
  onUnlock: (pin: string) => Promise<OfflinePinUnlockResult>;
  pendingCount?: number;
}

const KEYPAD_ROWS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  ["", "0", "BACK"],
] as const;

export function PinUnlockGate({
  sessionName,
  reason = "offline_reopen",
  onUnlock,
  pendingCount = 0,
}: PinUnlockGateProps) {
  const [pin, setPin] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [feedback, setFeedback] = React.useState<OfflinePinUnlockResult | null>(null);
  const [countdownSec, setCountdownSec] = React.useState(0);
  const submittingRef = React.useRef(false);

  const lockedUntilMs = !feedback?.ok ? feedback?.lockedUntil ?? null : null;
  const requiresOnlineRelogin =
    !feedback?.ok &&
    (feedback?.reason === "REAUTH_REQUIRED" ||
      feedback?.reason === "OFFLINE_EXPIRED" ||
      feedback?.reason === "SCOPE_MISMATCH" ||
      feedback?.reason === "NO_SESSION");

  React.useEffect(() => {
    if (!lockedUntilMs) {
      setCountdownSec(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((lockedUntilMs - Date.now()) / 1000));
      setCountdownSec(rem);
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [lockedUntilMs]);

  const submitPin = React.useCallback(
    async (candidate: string) => {
      if (candidate.length !== 4 || submittingRef.current || requiresOnlineRelogin || countdownSec > 0) {
        return;
      }
      submittingRef.current = true;
      setSubmitting(true);
      try {
        const res = await onUnlock(candidate);
        setFeedback(res);
        if (!res.ok) {
          setPin("");
        }
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [onUnlock, requiresOnlineRelogin, countdownSec],
  );

  const appendDigit = React.useCallback(
    (digit: string) => {
      if (submitting || requiresOnlineRelogin || countdownSec > 0) return;
      setPin((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + digit;
        if (next.length === 4) {
          void submitPin(next);
        }
        return next;
      });
    },
    [submitting, requiresOnlineRelogin, countdownSec, submitPin],
  );

  const backspace = React.useCallback(() => {
    if (submitting) return;
    setPin((prev) => prev.slice(0, -1));
  }, [submitting]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        backspace();
      } else if (e.key === "Enter" && pin.length === 4) {
        e.preventDefault();
        void submitPin(pin);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appendDigit, backspace, pin, submitPin]);

  const subtitle =
    reason === "inactivity"
      ? "Locked after 5 minutes of inactivity"
      : reason === "background"
        ? "Locked after returning from background"
        : "Offline Mode — enter your 4-digit PIN";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Unlock offline workspace"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#F0EDE5] px-4 py-6 text-[#072422] dark:bg-[#131314] dark:text-[#F0EDE5]"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#D5CFC2] bg-[#FAF8F4] p-6 shadow-xl dark:border-[#333537] dark:bg-[#1E1F20]">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#004643]/10 text-[#004643] dark:bg-white/10 dark:text-[#F0EDE5]">
          <Lock className="h-6 w-6" />
        </div>

        <h1 className="text-center text-lg font-bold">
          {sessionName ? `Unlock · ${sessionName}` : "Unlock Offline Session"}
        </h1>
        <p className="mt-1 text-center text-xs text-muted-foreground">{subtitle}</p>

        {pendingCount > 0 ? (
          <p className="mt-2 flex items-center justify-center gap-1.5 rounded-lg bg-amber-500/15 px-3 py-1.5 text-center text-[11px] font-semibold text-amber-900 dark:text-amber-200">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>
              {pendingCount} pending {pendingCount === 1 ? "entry" : "entries"} safely preserved
            </span>
          </p>
        ) : null}

        {!feedback?.ok && feedback?.message ? (
          <div
            role="alert"
            className={cn(
              "mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs",
              requiresOnlineRelogin
                ? "border-rose-400/60 bg-rose-500/10 text-rose-800 dark:text-rose-200"
                : "border-amber-400/60 bg-amber-500/10 text-amber-900 dark:text-amber-200",
            )}
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">{feedback.message}</p>
              {countdownSec > 0 ? (
                <p className="mt-0.5 font-mono text-[11px]">Unlock available in {countdownSec}s</p>
              ) : null}
            </div>
          </div>
        ) : null}

        {requiresOnlineRelogin ? (
          <div className="mt-5 space-y-3">
            <Button asChild className="min-h-11 w-full bg-[#004643] text-white hover:bg-[#003634]">
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign in online
              </Link>
            </Button>
          </div>
        ) : (
          <>
            {/* 4-dot PIN display */}
            <div className="my-5 flex justify-center gap-4" aria-label={`${pin.length} of 4 digits entered`}>
              {[0, 1, 2, 3].map((idx) => {
                const filled = idx < pin.length;
                return (
                  <span
                    key={idx}
                    className={cn(
                      "h-4 w-4 rounded-full border-2 transition-all",
                      filled
                        ? "border-[#004643] bg-[#004643] dark:border-[#F0EDE5] dark:bg-[#F0EDE5]"
                        : "border-[#B8B2A5] bg-transparent dark:border-[#555759]",
                    )}
                  />
                );
              })}
            </div>

            {/* Mobile-friendly 48px keypad */}
            <div className="grid grid-cols-3 gap-2.5">
              {KEYPAD_ROWS.flat().map((key, idx) => {
                if (key === "") {
                  return <div key={`empty-${idx}`} />;
                }
                if (key === "BACK") {
                  return (
                    <Button
                      key="back"
                      type="button"
                      variant="outline"
                      disabled={submitting || pin.length === 0}
                      onClick={backspace}
                      aria-label="Backspace"
                      className="min-h-12 rounded-xl text-base font-semibold"
                    >
                      <Delete className="h-5 w-5" />
                    </Button>
                  );
                }
                return (
                  <Button
                    key={key}
                    type="button"
                    variant="outline"
                    disabled={submitting || countdownSec > 0}
                    onClick={() => appendDigit(key)}
                    className="num min-h-12 rounded-xl text-lg font-bold"
                  >
                    {key}
                  </Button>
                );
              })}
            </div>

            <div className="mt-4 text-center">
              <Link
                href="/login"
                className="inline-flex min-h-11 items-center justify-center px-3 text-xs font-medium text-muted-foreground underline hover:text-foreground"
              >
                Use online account sign-in instead
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
