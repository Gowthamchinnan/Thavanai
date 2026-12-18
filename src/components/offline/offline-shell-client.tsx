"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, CloudOff, Lock, LogIn, RefreshCw, Search, Wifi } from "lucide-react";
import { toast } from "sonner";
import { recordPaymentAction } from "@/app/actions/payments";
import { PinUnlockGate } from "@/components/offline/pin-unlock-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatINR, money } from "@/lib/money";
import { indiaDateTimeInputNow } from "@/lib/dates";
import {
  getOfflineFeatureFlagMeta,
  getOfflineSessionRecord,
  getOutboxCounts,
  hasExistingOfflineDb,
  listCachedLoans,
  listOfflinePaymentsByStatus,
} from "@/lib/offline/db";
import { resolveOfflineScope } from "@/lib/offline/scope";
import {
  attemptOfflinePinUnlock,
  OFFLINE_INACTIVITY_LOCK_MS,
  readNonSecretScopePointer,
} from "@/lib/offline/session";
import { submitPaymentWithOutbox } from "@/lib/offline/submit";
import type {
  CachedLoanRecord,
  OfflinePaymentRecord,
  OfflineScope,
  OfflineSessionRecord,
} from "@/lib/offline/types";

/**
 * Minimal offline shell rendered when a navigation fails offline (`/offline`, seeded for Phase 3).
 * Uses the same scoped IDB stores and PBKDF2 PIN unlock gate without contacting the server.
 */
export function OfflineShellClient() {
  const [ready, setReady] = React.useState(false);
  const [isOnline, setIsOnline] = React.useState(false);
  const [scope, setScope] = React.useState<OfflineScope | null>(null);
  const [offlineEnabledMeta, setOfflineEnabledMeta] = React.useState(false);
  const [session, setSession] = React.useState<OfflineSessionRecord | null>(null);
  const [dek, setDek] = React.useState<CryptoKey | null>(null);
  const [loans, setLoans] = React.useState<CachedLoanRecord[]>([]);
  const [pendingEntries, setPendingEntries] = React.useState<OfflinePaymentRecord[]>([]);
  const [query, setQuery] = React.useState("");

  const [selectedLoan, setSelectedLoan] = React.useState<CachedLoanRecord | null>(null);
  const [amountInput, setAmountInput] = React.useState("");
  const [mode, setMode] = React.useState<"CASH" | "UPI">("CASH");
  const [saving, setSaving] = React.useState(false);

  const reloadLocalState = React.useCallback(async (activeScope: OfflineScope, activeDek: CryptoKey | null) => {
    const [, pendingRows, decryptedLoans] = await Promise.all([
      getOutboxCounts(activeScope),
      listOfflinePaymentsByStatus(activeScope, ["PENDING", "SYNCING"]),
      activeDek ? listCachedLoans(activeScope, activeDek) : Promise.resolve([]),
    ]);
    setPendingEntries(pendingRows);
    if (activeDek) {
      setLoans(decryptedLoans);
    }
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    void (async () => {
      try {
        const ptr = readNonSecretScopePointer();
        if (!ptr) {
          setReady(true);
          return;
        }
        const resolved = resolveOfflineScope(ptr);
        const exists = await hasExistingOfflineDb(resolved);
        if (!exists) {
          setReady(true);
          return;
        }
        const [meta, offlineSessionRow, pendingRows] = await Promise.all([
          getOfflineFeatureFlagMeta(resolved),
          getOfflineSessionRecord(resolved),
          listOfflinePaymentsByStatus(resolved, ["PENDING", "SYNCING"]),
        ]);
        setScope(resolved);
        setOfflineEnabledMeta(Boolean(meta?.offlineEnabled));
        setSession(offlineSessionRow ?? null);
        setPendingEntries(pendingRows);
      } finally {
        setReady(true);
      }
    })();

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  React.useEffect(() => {
    if (!dek || typeof window === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reset = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setDek(null);
        setLoans([]);
      }, OFFLINE_INACTIVITY_LOCK_MS);
    };
    reset();
    const events: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "touchstart"];
    for (const ev of events) window.addEventListener(ev, reset, { passive: true });
    return () => {
      if (timer) clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, [dek]);

  const filteredLoans = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return loans;
    return loans.filter(
      (l) =>
        l.customerName.toLowerCase().includes(q) ||
        l.customerCode.toLowerCase().includes(q) ||
        l.loanReference.toLowerCase().includes(q),
    );
  }, [loans, query]);

  const pendingByLoan = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of pendingEntries) {
      map.set(entry.loanId, (map.get(entry.loanId) ?? 0) + 1);
    }
    return map;
  }, [pendingEntries]);

  async function handleCollectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLoan || !scope || saving) return;
    const num = Number(amountInput);
    if (!Number.isFinite(num) || num <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }

    setSaving(true);
    try {
      const formatted = money(num);
      const isVatti = selectedLoan.category !== "THAVANAI";
      const res = await submitPaymentWithOutbox({
        scope,
        offlineEnabled: true,
        isOnline: false,
        submitOnline: recordPaymentAction,
        input: {
          loanId: selectedLoan.loanId,
          amount: formatted,
          paidAt: indiaDateTimeInputNow(),
          collectedAt: new Date().toISOString(),
          mode,
          notes: "Recorded via offline shell",
          idempotencyKey: crypto.randomUUID(),
          interestAmount: isVatti ? formatted : "0",
          principalAmount: "0",
          paymentType: isVatti ? "INTEREST_ONLY" : "INSTALLMENT",
        },
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message);
      setSelectedLoan(null);
      setAmountInput("");
      await reloadLocalState(scope, dek);
    } finally {
      setSaving(false);
    }
  }

  if (!ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F0EDE5] p-6 text-sm text-muted-foreground dark:bg-[#131314]">
        Checking offline workspace…
      </div>
    );
  }

  if (!scope || !offlineEnabledMeta || !session) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center bg-[#F0EDE5] px-4 py-8 dark:bg-[#131314]">
        <Card className="w-full max-w-md space-y-4 p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300">
            <CloudOff className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold">You are offline</h1>
          <p className="text-xs text-muted-foreground">
            {pendingEntries.length > 0
              ? `You have ${pendingEntries.length} pending offline entries preserved on this device. Connect to the internet and sign in to sync.`
              : "No active offline PIN session is configured on this device. Connect to the internet to sign in."}
          </p>
          <div className="flex flex-col gap-2">
            <Button asChild className="min-h-11 bg-[#004643] text-white hover:bg-[#003634]">
              <Link href={isOnline ? "/dashboard" : "/login"}>
                <LogIn className="h-4 w-4" />
                {isOnline ? "Open workspace" : "Sign in online"}
              </Link>
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  if (!dek) {
    return (
      <PinUnlockGate
        sessionName={session.name}
        reason="offline_reopen"
        pendingCount={pendingEntries.length}
        onUnlock={async (pin) => {
          const res = await attemptOfflinePinUnlock(scope, pin);
          if (res.ok) {
            setDek(res.dek);
            await reloadLocalState(scope, res.dek);
          }
          return res;
        }}
      />
    );
  }

  return (
    <main className="mx-auto min-h-dvh max-w-3xl bg-[#F0EDE5] px-4 py-5 dark:bg-[#131314]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D5CFC2] bg-[#FAF8F4] p-4 dark:border-[#333537] dark:bg-[#1E1F20]">
        <div>
          <div className="flex items-center gap-2">
            {isOnline ? (
              <Wifi className="h-4 w-4 text-emerald-600" />
            ) : (
              <CloudOff className="h-4 w-4 text-amber-700 dark:text-amber-300" />
            )}
            <h1 className="text-base font-bold">{isOnline ? "Back online" : "Offline Collection Shell"}</h1>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {session.name} · {pendingEntries.length} pending sync
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDek(null);
              setLoans([]);
            }}
            className="min-h-11"
          >
            <Lock className="h-4 w-4" /> Lock
          </Button>
          {isOnline ? (
            <Button asChild size="sm" className="min-h-11 bg-[#004643] text-white hover:bg-[#003634]">
              <Link href="/collections">
                <RefreshCw className="h-4 w-4" /> Sync in Workspace <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {[
          { href: "/collections", label: "Collections" },
          { href: "/collections/today", label: "Today Due" },
          { href: "/dashboard", label: "Dashboard" },
          { href: "/loans", label: "Loans" },
          { href: "/customers", label: "Customers" },
          { href: "/settings/sync", label: "Sync Queue" },
        ].map((item) => (
          <Button key={item.href} asChild variant="outline" size="sm" className="min-h-11 text-xs">
            <Link href={item.href}>{item.label}</Link>
          </Button>
        ))}
      </div>

      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search customer, code, or loan reference…"
          className="min-h-11 pl-9"
        />
      </div>

      {filteredLoans.length === 0 ? (
        <Card className="p-6 text-center text-xs text-muted-foreground">
          No cached loans found. Visit Collections while online once so your active loan list caches locally.
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {filteredLoans.map((loan) => {
            const pendingCountForLoan = pendingByLoan.get(loan.loanId) ?? 0;
            return (
              <Card key={loan.loanId} className="flex flex-col justify-between gap-3 p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{loan.customerName}</p>
                      <p className="num text-xs text-muted-foreground">
                        {loan.loanReference} · {loan.customerCode}
                      </p>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      {loan.category === "THAVANAI" ? "Thavanai" : "Vatti"}
                    </Badge>
                  </div>
                  <p className="num mt-2 text-xs text-muted-foreground">
                    Cached balance:{" "}
                    <span className="font-semibold text-foreground">{formatINR(loan.outstandingBalance)}</span>
                  </p>
                  {pendingCountForLoan > 0 ? (
                    <p className="mt-1.5 rounded-md bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                      {pendingCountForLoan} offline {pendingCountForLoan === 1 ? "entry" : "entries"} pending sync
                    </p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    setSelectedLoan(loan);
                    setAmountInput(
                      Number(loan.installmentAmount) > 0 ? String(Number(loan.installmentAmount)) : "",
                    );
                    setMode("CASH");
                  }}
                  className="min-h-11 w-full"
                >
                  Collect Offline
                </Button>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(selectedLoan)} onOpenChange={(o) => !o && !saving && setSelectedLoan(null)}>
        <DialogContent className="max-w-md">
          {selectedLoan ? (
            <>
              <DialogHeader>
                <DialogTitle>{selectedLoan.customerName}</DialogTitle>
                <DialogDescription>
                  {selectedLoan.loanReference} ·{" "}
                  {selectedLoan.category === "THAVANAI"
                    ? "Installment collection"
                    : "Interest-only collection (Full Settlement & principal payments require online connection)"}
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCollectSubmit} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label htmlFor="offline-shell-amount" className="text-xs font-semibold">
                    Amount collected (₹)
                  </label>
                  <Input
                    id="offline-shell-amount"
                    inputMode="decimal"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="Enter amount"
                    disabled={saving}
                    className="num min-h-11 text-base font-bold"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(["CASH", "UPI"] as const).map((m) => (
                    <Button
                      key={m}
                      type="button"
                      variant={mode === m ? "default" : "outline"}
                      disabled={saving}
                      onClick={() => setMode(m)}
                      className="min-h-11"
                    >
                      {m}
                    </Button>
                  ))}
                </div>
                <Button type="submit" disabled={saving} className="min-h-11 w-full">
                  <CheckCircle2 className="h-4 w-4" />
                  {saving ? "Saving…" : "Save Offline"}
                </Button>
              </form>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </main>
  );
}
