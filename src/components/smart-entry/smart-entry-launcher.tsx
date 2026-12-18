"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Mic, MicOff, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { getSmartEntryContextAction } from "@/app/actions/smart-entry";
import { recordPaymentAction } from "@/app/actions/payments";
import { useOptionalOfflineSyncContext } from "@/components/offline/offline-provider";
import { isOfflineQueueAllowedPaymentType, submitPaymentWithOutbox } from "@/lib/offline/submit";
import { parseSmartEntry, scoreCustomerMatch, type SmartEntryKind } from "@/lib/smart-entry/parser";
import {
  detectSpeechEnvironment,
  formatSpeechErrorMessage,
  getSpeechRecognitionCtor,
  type SpeechRecognitionLike,
} from "@/lib/smart-entry/speech";
import { D, formatINR, money } from "@/lib/money";
import type { SmartEntryContext, SmartEntryCustomerOption } from "@/lib/services/smart-entry";

type PaymentModeOption = "CASH" | "UPI" | "BANK_TRANSFER" | "OTHER";

interface DraftEntry {
  id: string;
  included: boolean;
  kind: SmartEntryKind;
  customerId: string;
  loanId: string;
  amount: string;
  dateISO: string;
  mode: PaymentModeOption;
  note: string;
}

const KIND_LABELS: Record<SmartEntryKind, string> = {
  COLLECTION: "Collection",
  INTEREST: "Interest payment",
  PARTIAL: "Partial payment",
  SETTLEMENT: "Full settlement",
  MISSED: "Not paid / follow up",
  BALANCE_CHECK: "Balance check",
};

function rankCustomers(query: string | null, customers: SmartEntryCustomerOption[]) {
  if (!query) return [];
  return customers
    .map((customer) => ({ customer, score: scoreCustomerMatch(query, customer.fullName) }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

function buildDrafts(transcript: string, context: SmartEntryContext): DraftEntry[] {
  const parsed = parseSmartEntry(transcript, context.today);
  return parsed.entries.map((entry, index) => {
    const customer = rankCustomers(entry.customerQuery, context.customers)[0]?.customer ?? null;
    const loan = customer?.loans[0] ?? null;
    return {
      id: `${index}-${entry.kind}`,
      included: entry.kind !== "BALANCE_CHECK",
      kind: entry.kind,
      customerId: customer?.id ?? "",
      loanId: loan?.id ?? "",
      amount: entry.amount ?? "",
      dateISO: entry.dateISO || context.today,
      mode:
        entry.mode === "UPI"
          ? "UPI"
          : entry.mode === "BANK_TRANSFER"
            ? "BANK_TRANSFER"
            : entry.mode === "OTHER"
              ? "OTHER"
              : "CASH",
      note: "",
    };
  });
}

export function SmartEntryLauncher() {
  const router = useRouter();
  const offline = useOptionalOfflineSyncContext();
  const [open, setOpen] = React.useState(false);
  const [context, setContext] = React.useState<SmartEntryContext | null>(null);
  const [loadingContext, setLoadingContext] = React.useState(false);
  const [contextError, setContextError] = React.useState<string | null>(null);
  const [transcript, setTranscript] = React.useState("");
  const [language, setLanguage] = React.useState<"ta-IN" | "en-IN">("ta-IN");
  const [listening, setListening] = React.useState(false);
  const [micError, setMicError] = React.useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = React.useState(false);
  const [isSecureOrigin, setIsSecureOrigin] = React.useState(true);
  const [drafts, setDrafts] = React.useState<DraftEntry[]>([]);
  const [saving, setSaving] = React.useState(false);
  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const braveConfirmedRef = React.useRef(false);

  const focusManualInput = React.useCallback(() => {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, []);

  const cleanupRecognition = React.useCallback((abort = true) => {
    const active = recognitionRef.current;
    recognitionRef.current = null;
    if (active) {
      active.onresult = null;
      active.onerror = null;
      active.onend = null;
      try {
        if (abort && typeof active.abort === "function") {
          active.abort();
        } else {
          active.stop();
        }
      } catch {
        // Ignore InvalidStateError if recognition already stopped/aborted
      }
    }
    setListening(false);
  }, []);

  React.useEffect(() => {
    const env = detectSpeechEnvironment(braveConfirmedRef.current);
    setSpeechSupported(env.hasSpeechRecognition);
    setIsSecureOrigin(env.isSecureContext);

    const brave = (navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } }).brave;
    if (typeof brave?.isBrave === "function") {
      brave
        .isBrave()
        .then((result) => {
          braveConfirmedRef.current = Boolean(result);
        })
        .catch(() => {});
    }

    return () => {
      cleanupRecognition(true);
    };
  }, [cleanupRecognition]);

  const loadContext = React.useCallback(async () => {
    setLoadingContext(true);
    setContextError(null);
    try {
      const result = await getSmartEntryContextAction();
      if (!result.ok) {
        setContextError(result.message);
        return;
      }
      setContext(result.data);
    } catch {
      setContextError("Could not load customers. Please retry.");
    } finally {
      // Always resolve the loading state, even if the request was superseded.
      setLoadingContext(false);
    }
  }, []);

  React.useEffect(() => {
    if (!open || context) return;
    void loadContext();
  }, [open, context, loadContext]);

  React.useEffect(() => {
    if (!context) return;
    if (!transcript.trim()) {
      setDrafts([]);
      return;
    }
    setDrafts(buildDrafts(transcript, context));
  }, [transcript, context]);

  function startListening() {
    const env = detectSpeechEnvironment(braveConfirmedRef.current);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechSupported(false);
      setMicError("Voice input isn't supported in this browser. Type the entry below instead.");
      focusManualInput();
      return;
    }
    if (!env.isSecureContext) {
      setIsSecureOrigin(false);
      setMicError(formatSpeechErrorMessage("insecure-context", env));
      focusManualInput();
      return;
    }

    cleanupRecognition(true);
    setMicError(null);

    const recognition = new Ctor();
    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      let text = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const alternative = event.results[index]?.[0];
        if (alternative?.transcript) text += `${alternative.transcript} `;
      }
      const clean = text.trim();
      if (clean) setTranscript((previous) => `${previous} ${clean}`.trim());
    };
    recognition.onerror = (event) => {
      cleanupRecognition(true);
      const currentEnv = detectSpeechEnvironment(braveConfirmedRef.current);
      setMicError(formatSpeechErrorMessage(event.error, currentEnv));
      if (
        event.error === "service-not-allowed" ||
        event.error === "not-allowed" ||
        event.error === "audio-capture"
      ) {
        focusManualInput();
      }
    };
    recognition.onend = () => {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
      setListening(false);
    };

    recognitionRef.current = recognition;
    try {
      // Trigger .start() synchronously inside the click/tap handler to preserve user activation (Safari/iOS).
      recognition.start();
      setListening(true);
    } catch (error) {
      cleanupRecognition(true);
      const errName = error instanceof Error ? error.name : "";
      const code =
        errName === "NotAllowedError" || errName === "SecurityError" ? "service-not-allowed" : undefined;
      setMicError(formatSpeechErrorMessage(code, detectSpeechEnvironment(braveConfirmedRef.current)));
      focusManualInput();
    }
  }

  function stopListening() {
    cleanupRecognition(false);
  }

  function updateDraft(id: string, patch: Partial<DraftEntry>) {
    setDrafts((current) => current.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)));
  }

  async function handleConfirm() {
    const selected = drafts.filter((draft) => draft.included);
    if (selected.length === 0) {
      toast.error("Nothing to save.");
      return;
    }
    setSaving(true);
    let savedOfflineCount = 0;
    let savedOnlineCount = 0;
    try {
      for (const draft of selected) {
        if (draft.kind === "MISSED" || draft.kind === "BALANCE_CHECK") continue;
        const customer = context?.customers.find((option) => option.id === draft.customerId);
        const loan = customer?.loans.find((option) => option.id === draft.loanId);
        if (!customer || !loan) {
          toast.error("Pick a customer and loan for each entry.");
          return;
        }
        if (!draft.amount || D(draft.amount).lte(0)) {
          toast.error("Enter an amount for each entry.");
          return;
        }
        const isVatti = loan.category !== "THAVANAI";
        const paymentType =
          draft.kind === "SETTLEMENT" ? (isVatti ? "FULL_SETTLEMENT" : "INSTALLMENT") : isVatti ? "INTEREST_ONLY" : "INSTALLMENT";

        if (offline?.canEnqueueOffline && !offline.isOnline && !isOfflineQueueAllowedPaymentType(paymentType, "0")) {
          toast.error("Full Settlement payments on Vatti loans require an online connection and cannot be queued offline.");
          return;
        }

        const mutationId =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `smart-${Date.now()}-${Math.random().toString(36).slice(2)}`;

        const result = await submitPaymentWithOutbox({
          scope: offline?.scope ?? null,
          isOnline: offline?.isOnline,
          offlineEnabled: offline?.canEnqueueOffline ?? false,
          submitOnline: recordPaymentAction,
          input: {
            loanId: draft.loanId,
            amount: money(D(draft.amount)),
            interestAmount: isVatti && paymentType === "INTEREST_ONLY" ? money(D(draft.amount)) : "0",
            principalAmount: "0",
            paymentType,
            paidAt: `${draft.dateISO}T10:00`,
            collectedAt: new Date().toISOString(),
            mode: draft.mode,
            notes: draft.note.trim() ? `[Smart Entry] ${draft.note.trim()}` : "[Smart Entry]",
            idempotencyKey: mutationId,
            clientMutationId: mutationId,
            source: "smart_voice",
          },
        });
        if (!result.ok) {
          toast.error(result.message ?? "Could not save the smart entry.");
          return;
        }
        if (result.provisional) {
          savedOfflineCount += 1;
        } else {
          savedOnlineCount += 1;
        }
      }
      if (savedOfflineCount > 0) {
        void offline?.refreshCounts();
        toast.success(
          savedOnlineCount > 0
            ? `Saved ${savedOnlineCount} online and ${savedOfflineCount} offline (provisional).`
            : `Saved ${savedOfflineCount} offline — will sync automatically when online.`,
        );
      } else {
        toast.success("Smart entry saved.");
      }
      setOpen(false);
      setTranscript("");
      setDrafts([]);
      if (savedOnlineCount > 0) {
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-30 inline-flex min-h-11 items-center gap-2 rounded-full border border-[#D5CFC2] bg-[#FAF8F4]/95 px-4 text-sm font-semibold text-[#072422] shadow-lg backdrop-blur-md transition-all hover:scale-[1.02] hover:bg-[#FAF8F4] active:scale-95 dark:border-white/15 dark:bg-[#1E1F20]/95 dark:text-[#F0EDE5] md:bottom-6 md:right-6"
      >
        <Mic className="h-4 w-4 text-[#004643] dark:text-[#F0EDE5]" /> Smart Entry
      </button>

      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) cleanupRecognition(true);
          setOpen(nextOpen);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#004643] dark:text-[#F0EDE5]" /> Smart Entry
            </DialogTitle>
            <DialogDescription>
              Speak or type a collection in Tamil, Tanglish or English. Nothing is saved until you confirm.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-full border border-[#D5CFC2]/70 p-0.5 dark:border-white/15">
                {(["ta-IN", "en-IN"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setLanguage(option)}
                    aria-pressed={language === option}
                    className={`min-h-9 rounded-full px-3 text-xs font-medium transition-colors ${
                      language === option
                        ? "bg-[#004643] text-[#F0EDE5] dark:bg-[#F0EDE5] dark:text-[#131314]"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {option === "ta-IN" ? "தமிழ் (ta-IN)" : "English (en-IN)"}
                  </button>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant={listening ? "destructive" : "outline"}
                onClick={listening ? stopListening : startListening}
                disabled={!speechSupported || !isSecureOrigin}
                className="min-h-9"
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                {listening ? "Stop" : "Speak"}
              </Button>
            </div>
            {!speechSupported ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Voice input isn&apos;t supported in this browser. Type the entry below instead.
              </p>
            ) : !isSecureOrigin ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Voice input requires a secure HTTPS connection (or localhost). Type the entry below instead.
              </p>
            ) : null}
            {micError ? (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                {micError}
              </p>
            ) : null}

            <Textarea
              ref={textareaRef}
              rows={2}
              value={transcript}
              onChange={(event) => setTranscript(event.target.value)}
              placeholder="e.g. Sivaprabhu iniku thavanai 700 kuduthutan / சிவபிரபு இன்னைக்கு தவணை 700 கொடுத்துட்டான்"
            />

            {loadingContext ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading customers…
              </p>
            ) : contextError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <span className="min-w-0">{contextError}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => void loadContext()} className="min-h-8">
                  Retry
                </Button>
              </div>
            ) : null}

            {drafts.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing parsed yet - speak or type an entry above.</p>
            ) : (
              <div className="space-y-2.5">
                {drafts.map((draft) => {
                  const customer = context?.customers.find((option) => option.id === draft.customerId);
                  const loan = customer?.loans.find((option) => option.id === draft.loanId);
                  const amountValue = draft.amount ? D(draft.amount) : D(0);
                  const overpaying = loan ? amountValue.gt(D(loan.balance)) : false;
                  const duplicated =
                    Boolean(draft.loanId) &&
                    (context?.todayPayments.some(
                      (payment) => payment.loanId === draft.loanId && D(payment.amount).eq(amountValue),
                    ) ??
                      false);
                  const readOnly = draft.kind === "BALANCE_CHECK";
                  const totalBalance = customer
                    ? money(customer.loans.reduce((acc, option) => acc.plus(D(option.balance)), D(0)))
                    : "0.00";

                  return (
                    <div
                      key={draft.id}
                      className="rounded-2xl border border-[#D5CFC2]/70 bg-white/40 p-3.5 dark:border-white/10 dark:bg-white/[0.03]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-[#004643]/10 px-2 py-0.5 text-xs font-semibold text-[#004643] dark:bg-[#F0EDE5]/10 dark:text-[#F0EDE5]">
                          {KIND_LABELS[draft.kind]}
                        </span>
                        {!readOnly ? (
                          <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5"
                              checked={draft.included}
                              onChange={(event) => updateDraft(draft.id, { included: event.target.checked })}
                            />
                            Include
                          </label>
                        ) : null}
                      </div>

                      {readOnly ? (
                        <div className="mt-2 space-y-1 text-xs">
                          {customer ? (
                            <>
                              <p className="font-semibold text-foreground">
                                {customer.fullName}{" "}
                                <span className="font-normal text-muted-foreground">({customer.code})</span>
                              </p>
                              {customer.loans.map((option) => (
                                <div
                                  key={option.id}
                                  className="flex items-center justify-between gap-2 text-muted-foreground"
                                >
                                  <span>
                                    {option.category} · {option.frequency}
                                  </span>
                                  <span className="num">
                                    Paid {formatINR(option.paid)} · Due {formatINR(option.balance)}
                                  </span>
                                </div>
                              ))}
                              <div className="flex items-center justify-between border-t border-border/60 pt-1 font-semibold">
                                <span>Total remaining</span>
                                <span className="num">{formatINR(totalBalance)}</span>
                              </div>
                            </>
                          ) : (
                            <p className="text-muted-foreground">
                              No matching customer - include the customer name to see the balance.
                            </p>
                          )}
                        </div>
                      ) : draft.kind === "MISSED" ? (
                        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                          No payment will be recorded.{" "}
                          {customer ? `Follow up with ${customer.fullName}.` : "Pick the customer to follow up."}
                        </p>
                      ) : (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Customer</label>
                            <SelectNative
                              value={draft.customerId}
                              onChange={(event) => {
                                const nextCustomer = context?.customers.find(
                                  (option) => option.id === event.target.value,
                                );
                                updateDraft(draft.id, {
                                  customerId: event.target.value,
                                  loanId: nextCustomer?.loans[0]?.id ?? "",
                                });
                              }}
                            >
                              <option value="">Select customer…</option>
                              {context?.customers.map((option) => (
                                <option key={option.id} value={option.id}>
                                  {option.fullName} ({option.code})
                                </option>
                              ))}
                            </SelectNative>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Loan</label>
                            <SelectNative
                              value={draft.loanId}
                              onChange={(event) => updateDraft(draft.id, { loanId: event.target.value })}
                            >
                              <option value="">Select loan…</option>
                              {customer?.loans.map((option) => (
                                <option key={option.id} value={option.id}>
                                  {option.category} · {option.frequency} · Bal ₹{option.balance}
                                </option>
                              ))}
                            </SelectNative>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Amount</label>
                            <Input
                              inputMode="decimal"
                              value={draft.amount}
                              onChange={(event) => updateDraft(draft.id, { amount: event.target.value })}
                              placeholder="Enter amount"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Date</label>
                            <Input
                              type="date"
                              value={draft.dateISO}
                              onChange={(event) => updateDraft(draft.id, { dateISO: event.target.value })}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Mode</label>
                            <SelectNative
                              value={draft.mode}
                              onChange={(event) =>
                                updateDraft(draft.id, { mode: event.target.value as PaymentModeOption })
                              }
                            >
                              <option value="CASH">Cash</option>
                              <option value="UPI">UPI / GPay</option>
                              <option value="BANK_TRANSFER">Bank</option>
                              <option value="OTHER">Other</option>
                            </SelectNative>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-muted-foreground">Note (optional)</label>
                            <Input
                              value={draft.note}
                              onChange={(event) => updateDraft(draft.id, { note: event.target.value })}
                              placeholder="Note"
                            />
                          </div>

                          {loan ? (
                            <p className="text-xs text-muted-foreground sm:col-span-2">
                              {draft.kind === "SETTLEMENT" ? "Settlement preview: remaining balance " : "Remaining on this loan: "}
                              <span className="num font-semibold">{formatINR(loan.balance)}</span>
                            </p>
                          ) : null}
                          {overpaying ? (
                            <p className="text-xs font-medium text-amber-700 dark:text-amber-400 sm:col-span-2">
                              Warning: amount is more than the remaining loan balance ({formatINR(loan?.balance ?? "0")}).
                            </p>
                          ) : null}
                          {offline?.canEnqueueOffline &&
                          !offline.isOnline &&
                          draft.kind === "SETTLEMENT" &&
                          loan &&
                          loan.category !== "THAVANAI" ? (
                            <p className="text-xs font-medium text-amber-800 dark:text-amber-300 sm:col-span-2">
                              Full settlement on Vatti loans requires an active connection and cannot be queued offline.
                            </p>
                          ) : null}
                          {duplicated ? (
                            <p className="text-xs font-medium text-rose-600 dark:text-rose-400 sm:col-span-2">
                              Possible duplicate: a payment of {formatINR(draft.amount)} was already recorded today for this loan.
                            </p>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setTranscript("");
                  setDrafts([]);
                }}
              >
                Re-record
              </Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => void handleConfirm()} disabled={saving || drafts.length === 0}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Confirm &amp; Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
