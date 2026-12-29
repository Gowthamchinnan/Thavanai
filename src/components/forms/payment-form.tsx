"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, CheckCircle2, ChevronDown, ReceiptText, Wallet } from "lucide-react";
import { toast } from "sonner";
import type Decimal from "decimal.js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { RoyalInlineSpinner } from "@/components/shared/royal-loader";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { getTamilHelperLabel, TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { D, formatINR, formatInstallmentPlaceholder, money } from "@/lib/money";
import { paymentInputSchema, type PaymentInput } from "@/lib/validation";
import { recordPaymentAction } from "@/app/actions/payments";
import { showPostPaymentActionToast } from "@/components/collections/payment-action-toast";
import { useOptionalOfflineSyncContext } from "@/components/offline/offline-provider";
import { isOfflineQueueAllowedPaymentType, submitPaymentWithOutbox } from "@/lib/offline/submit";

function safeMoney(value: string): Decimal | null {
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(value.trim())) return null;
  try {
    return D(value);
  } catch {
    return null;
  }
}

// Never send a raw empty string for the optional money breakdown fields — the
// validator calls D() on them, and new Decimal("") throws. Blank → "0".
function normalizeMoneyString(value: string | null | undefined): string {
  if (value === null || value === undefined) return "0";
  const trimmed = value.trim();
  return /^\d{1,11}(\.\d{1,2})?$/.test(trimmed) ? trimmed : "0";
}

/** Fields tucked inside the Advanced Options group; they auto-open it on error. */
const ADVANCED_FIELD_KEYS: (keyof PaymentInput)[] = ["paidAt", "notes"];

const MODE_OPTIONS = ["CASH", "BANK_TRANSFER", "UPI", "OTHER"] as const;
const MODE_CHIP_LABELS: Record<(typeof MODE_OPTIONS)[number], string> = {
  CASH: "Cash",
  BANK_TRANSFER: "Bank",
  UPI: "UPI",
  OTHER: "Other",
};

const PAYMENT_TYPE_CHIPS = [
  { value: "INTEREST_ONLY", label: "Interest" },
  { value: "PRINCIPAL_ONLY", label: "Principal" },
  { value: "FULL_SETTLEMENT", label: "Full Settlement" },
] as const;

export function PaymentForm({
  loanId,
  loanReference,
  customerName,
  customerMobile = "",
  businessName = "GS Portal",
  trackingUrl = null,
  category = "THAVANAI",
  frequency = "WEEKLY",
  outstanding,
  installmentAmount,
  principalOutstanding = "0.00",
  interestPending = "0.00",
  openInterest = null,
  nextDueDate,
  nextDueAmount = null,
  nextDueSequence = null,
  weeklyScheduledInterest = null,
  interestRate = null,
  runVatiPerDayRate = false,
  tamilHelperLabels = false,
  nowInput,
  loanStatus,
  onCancel,
  onSuccess,
}: {
  loanId: string;
  loanReference: string;
  customerName: string;
  customerMobile?: string;
  businessName?: string;
  trackingUrl?: string | null;
  category?: string;
  frequency?: string;
  outstanding: string;
  installmentAmount: string;
  principalOutstanding?: string;
  interestPending?: string;
  openInterest?: string | null;
  nextDueDate: string | null;
  nextDueAmount?: string | null;
  nextDueSequence?: number | null;
  weeklyScheduledInterest?: string | null;
  interestRate?: string | null;
  runVatiPerDayRate?: boolean;
  tamilHelperLabels?: boolean;
  nowInput: string;
  loanStatus: string;
  onCancel?: () => void;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const offline = useOptionalOfflineSyncContext();
  const isVatti = category === "MONTHLY_VATTI" || category === "WEEKLY_RUN_VATI";
  const isRunVati = category === "WEEKLY_RUN_VATI";
  const submittingRef = React.useRef(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);

  const form = useForm<PaymentInput>({
    resolver: zodResolver(paymentInputSchema) as Resolver<PaymentInput>,
    defaultValues: {
      loanId,
      amount: "",
      interestAmount: "0",
      principalAmount: "0",
      paymentType: isVatti ? "INTEREST_ONLY" : "INSTALLMENT",
      paidAt: nowInput,
      mode: "CASH",
      notes: "",
      idempotencyKey: "",
    },
  });

  const { register, handleSubmit, setError, watch, setValue, reset, formState } = form;
  const { errors, isSubmitting } = formState;

  const amountStr = watch("amount") || "";
  const paymentType = watch("paymentType");
  const mode = watch("mode");

  const hasAdvancedError = ADVANCED_FIELD_KEYS.some((key) => Boolean(errors[key]));
  React.useEffect(() => {
    if (hasAdvancedError) setAdvancedOpen(true);
  }, [hasAdvancedError]);

  const amount = safeMoney(amountStr);
  const balance = safeMoney(outstanding) ?? D(0);
  const pBalance = safeMoney(principalOutstanding) ?? D(0);
  const iBalance = safeMoney(interestPending) ?? D(0);
  // Interest across all open periods (due or not) is what a regular interest
  // payment can allocate to; pending (accrued) interest is only the due portion.
  const openInterestValue = openInterest ?? interestPending;
  const rateValue = safeMoney(interestRate ?? "") ?? D(0);

  const allocation = React.useMemo(() => {
    if (!isVatti) return { interest: D(0), principal: D(0) };
    const amt = amount ?? D(0);
    if (paymentType === "FULL_SETTLEMENT") return { interest: iBalance, principal: pBalance };
    if (paymentType === "PRINCIPAL_ONLY") return { interest: D(0), principal: amt };
    // INTEREST_ONLY is the default for Vatti / Run Vati — never touches principal.
    return { interest: amt, principal: D(0) };
  }, [isVatti, amount, paymentType, iBalance, pBalance]);

  // Keep the submitted breakdown aligned with the selected payment type so the
  // backend always receives an explicit, safe split (interest never becomes principal).
  React.useEffect(() => {
    if (!isVatti) return;
    setValue("interestAmount", money(allocation.interest), { shouldValidate: false });
    setValue("principalAmount", money(allocation.principal), { shouldValidate: false });
  }, [isVatti, allocation.interest, allocation.principal, setValue]);

  const nextCycleInterest = React.useMemo(() => {
    if (!isVatti || paymentType !== "PRINCIPAL_ONLY" || rateValue.lte(0)) return null;
    const nextPrincipal = pBalance.minus(allocation.principal).clamp(0, Infinity);
    const periodDays =
      frequency === "DAILY" ? 1 : frequency === "MONTHLY" ? 30 : 7;
    const perPeriod = nextPrincipal.times(rateValue.dividedBy(100));
    // In per-day mode the rate applies to each day of the collection period.
    return money(runVatiPerDayRate ? perPeriod.times(periodDays) : perPeriod);
  }, [isVatti, paymentType, rateValue, pBalance, allocation.principal, runVatiPerDayRate, frequency]);

  const applicableInstallment = React.useMemo(() => {
    if (nextDueAmount && safeMoney(nextDueAmount)?.gt(0)) {
      return nextDueAmount;
    }
    if (!isVatti && installmentAmount && safeMoney(installmentAmount)?.gt(0)) {
      return installmentAmount;
    }
    if (isVatti && openInterestValue && safeMoney(openInterestValue)?.gt(0)) {
      return openInterestValue;
    }
    return null;
  }, [nextDueAmount, isVatti, installmentAmount, openInterestValue]);

  const amountPlaceholder = formatInstallmentPlaceholder(applicableInstallment) || "Enter amount";
  const vattiAmountPlaceholder =
    paymentType === "PRINCIPAL_ONLY"
      ? formatInstallmentPlaceholder(principalOutstanding) || "Enter principal"
      : paymentType === "FULL_SETTLEMENT"
        ? formatInstallmentPlaceholder(outstanding) || "Enter amount"
        : amountPlaceholder;
  const after = React.useMemo(() => {
    if (!amount) return null;
    if (!isVatti) {
      return amount.lte(balance) ? balance.minus(amount) : null;
    }
    if (allocation.principal.gt(pBalance)) return null;
    const nextPrin = pBalance.minus(allocation.principal).clamp(0, Infinity);
    const nextInt = iBalance.minus(allocation.interest).clamp(0, Infinity);
    return nextPrin.plus(nextInt);
  }, [amount, isVatti, balance, allocation, pBalance, iBalance]);

  const onePeriodVatti = React.useMemo(() => {
    if (!isRunVati) return null;
    const candidate = weeklyScheduledInterest && safeMoney(weeklyScheduledInterest)?.gt(0)
      ? weeklyScheduledInterest
      : nextDueAmount && safeMoney(nextDueAmount)?.gt(0)
        ? nextDueAmount
        : null;
    return candidate ? money(candidate) : null;
  }, [isRunVati, weeklyScheduledInterest, nextDueAmount]);

  const fourWeeksVatti = React.useMemo(() => {
    if (!onePeriodVatti) return null;
    return money(D(onePeriodVatti).times(4));
  }, [onePeriodVatti]);

  const thirtyDaysVatti = React.useMemo(() => {
    if (!onePeriodVatti) return null;
    return money(D(onePeriodVatti).times(30));
  }, [onePeriodVatti]);
  const active = loanStatus === "ACTIVE";
  const [lastReceipt, setLastReceipt] = React.useState<{
    provisional?: boolean;
    paymentId: string;
    receiptNumber: string;
    outstandingAfter: string;
  } | null>(null);

  React.useEffect(() => {
    setValue("idempotencyKey", crypto.randomUUID());
  }, [setValue]);

  function selectVattiType(
    next: "INTEREST_ONLY" | "PRINCIPAL_ONLY" | "FULL_SETTLEMENT",
    presetAmount?: string,
  ) {
    setValue("paymentType", next, { shouldValidate: true });
    if (next === "FULL_SETTLEMENT") {
      setValue("amount", money(pBalance.plus(iBalance)), { shouldValidate: true });
      return;
    }
    if (next === "INTEREST_ONLY") {
      const preset = presetAmount ?? (iBalance.gt(0) ? money(iBalance) : "");
      setValue("amount", preset, { shouldValidate: true });
      return;
    }
    // PRINCIPAL_ONLY — never prefill silently; user must state the reduction.
    setValue("amount", presetAmount ?? "", { shouldValidate: true });
  }

  function fillInterestOnly() {
    selectVattiType("INTEREST_ONLY");
  }

  function fillPrincipalOnly() {
    selectVattiType("PRINCIPAL_ONLY", principalOutstanding);
  }

  function fillFullSettlement() {
    selectVattiType("FULL_SETTLEMENT");
  }

  function fillVattiInterestPreset(presetAmount: string) {
    selectVattiType("INTEREST_ONLY", presetAmount);
  }

  async function onSubmit(values: PaymentInput) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setFormError(null);
    try {
      const parsed = safeMoney(values.amount);
      if (!parsed) {
        setError("amount", { message: "Enter the amount received." });
        return;
      }
      // Build the Vatti breakdown from the live allocation so the backend always
      // receives the safe split that matches the selected payment type.
      const payload: PaymentInput = isVatti
        ? {
            ...values,
            interestAmount: money(allocation.interest),
            principalAmount: money(allocation.principal),
            paymentType,
          }
        : {
            ...values,
            interestAmount: normalizeMoneyString(values.interestAmount),
            principalAmount: normalizeMoneyString(values.principalAmount),
            paymentType: "INSTALLMENT",
          };
      if (isVatti) {
        if (allocation.principal.gt(pBalance)) {
          setError("principalAmount", {
            message: `Principal balance is only ${formatINR(pBalance)}; cannot collect ${formatINR(allocation.principal)}.`,
          });
          return;
        }
        if (allocation.principal.eq(0) && allocation.interest.eq(0) && parsed.gt(balance)) {
          setError("amount", {
            message: `Balance is only ${formatINR(outstanding)}; cannot collect ${formatINR(parsed)}.`,
          });
          return;
        }
      } else if (parsed.gt(balance)) {
        const msg = `Balance is only ${formatINR(outstanding)}; cannot collect ${formatINR(parsed)}.`;
        setError("amount", {
          message: tamilHelperLabels ? `${msg} (பாக்கி ${formatINR(outstanding)} மட்டுமே)` : msg,
        });
        return;
      }
      if (parsed.lte(0)) {
        setError("amount", { message: "Payment amount must be greater than zero." });
        return;
      }

      const result = await submitPaymentWithOutbox({
        scope: offline?.scope ?? null,
        isOnline: offline?.isOnline,
        offlineEnabled: offline?.canEnqueueOffline ?? false,
        submitOnline: recordPaymentAction,
        input: {
          ...payload,
          clientMutationId: payload.idempotencyKey,
        },
      });
      if (!result.ok) {
        const message = result.message || "Could not record the payment. Please try again.";
        setFormError(message);
        toast.error(message);
        if (result.fieldErrors?.amount) setError("amount", { message: result.fieldErrors.amount });
        if (result.fieldErrors?.paidAt) setError("paidAt", { message: result.fieldErrors.paidAt });
        if (result.fieldErrors?.notes) setError("notes", { message: result.fieldErrors.notes });
        return;
      }

      if (result.provisional) {
        void offline?.refreshCounts();
        toast.success(result.message);
        setLastReceipt({
          provisional: true,
          paymentId: result.clientMutationId,
          receiptNumber: "Provisional · Pending sync",
          outstandingAfter: money(D(outstanding).minus(parsed).clamp(0, Infinity)),
        });
        reset({
          loanId,
          amount: "",
          interestAmount: "0",
          principalAmount: "0",
          paymentType: isVatti ? "INTEREST_ONLY" : "INSTALLMENT",
          paidAt: values.paidAt,
          mode: values.mode,
          notes: "",
          idempotencyKey: crypto.randomUUID(),
        });
        return;
      }

      if (customerMobile) {
        showPostPaymentActionToast({
          paymentId: result.paymentId,
          receiptNumber: result.receiptNumber,
          amountPaid: money(parsed),
          remainingBalance: result.outstandingAfter,
          customerName,
          customerMobile,
          loanReference,
          businessName,
          trackingUrl,
          tamilHelperLabels,
          onUndone: () => router.refresh(),
        });
      } else {
        toast.success(result.message);
      }
      setLastReceipt({
        provisional: false,
        paymentId: result.paymentId,
        receiptNumber: result.receiptNumber,
        outstandingAfter: result.outstandingAfter,
      });
      reset({
        loanId,
        amount: "",
        interestAmount: "0",
        principalAmount: "0",
        paymentType: isVatti ? "INTEREST_ONLY" : "INSTALLMENT",
        paidAt: values.paidAt,
        mode: values.mode,
        notes: "",
        idempotencyKey: crypto.randomUUID(),
      });
      if (onSuccess) {
        onSuccess();
      } else {
        router.refresh();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not record the payment. Please try again.";
      setFormError(message);
      toast.error(message);
    } finally {
      submittingRef.current = false;
    }
  }

  const onInvalid = (fieldErrors: Record<string, { message?: string }>) => {
    if (ADVANCED_FIELD_KEYS.some((key) => key in fieldErrors)) setAdvancedOpen(true);
    const firstKey = Object.keys(fieldErrors)[0];
    const message = fieldErrors[firstKey]?.message || "Please enter a valid payment amount.";
    setFormError(message);
    toast.error(message);
  };

  if (!active) {
    return (
      <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
        Payments can only be recorded for an active loan. This loan is currently{" "}
        <span className="font-medium text-foreground">{loanStatus.toLowerCase().replace("_", " ")}</span>.
      </div>
    );
  }

  const pendingForLoan = offline?.pendingByLoan.get(loanId);

  return (
    <div className="space-y-3.5">
      {/* Compact Customer & Loan Context */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/35 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{customerName}</p>
          <p className="text-xs text-muted-foreground">
            Loan No: <span className="num font-medium text-foreground/80">{loanReference}</span>
            {nextDueSequence && nextDueDate ? ` · Due #${nextDueSequence} (${nextDueDate})` : ""}
          </p>
        </div>
      </div>

      {pendingForLoan ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Collected offline {formatINR(pendingForLoan.totalAmount)} (pending sync
          {pendingForLoan.count > 1 ? ` · ${pendingForLoan.count} entries` : ""}) for this loan.
        </div>
      ) : null}

      {lastReceipt ? (
        <div
          className={`rounded-lg border p-3.5 ${
            lastReceipt.provisional
              ? "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30"
              : "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30"
          }`}
        >
          <p
            className={`flex items-center gap-2 text-sm font-semibold ${
              lastReceipt.provisional
                ? "text-amber-900 dark:text-amber-200"
                : "text-emerald-800 dark:text-emerald-300"
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            {lastReceipt.provisional
              ? "Saved offline (Provisional) · Pending sync"
              : `Payment recorded · ${lastReceipt.receiptNumber}`}
          </p>
          <p
            className={`mt-1 text-xs ${
              lastReceipt.provisional
                ? "text-amber-800 dark:text-amber-300"
                : "text-emerald-700 dark:text-emerald-400"
            }`}
          >
            {lastReceipt.provisional
              ? `Will sync automatically when online. Estimated remaining balance: ${formatINR(lastReceipt.outstandingAfter)}.`
              : `Remaining balance is now ${formatINR(lastReceipt.outstandingAfter)}.`}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {!lastReceipt.provisional ? (
              <>
                <Button asChild size="sm" variant="outline">
                  <Link href={`/payments/${lastReceipt.paymentId}`}>
                    <ReceiptText className="h-3.5 w-3.5" /> View receipt
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={`/api/payments/${lastReceipt.paymentId}/receipt`} target="_blank" rel="noreferrer">
                    Download PDF
                  </a>
                </Button>
              </>
            ) : null}
            <Button type="button" size="sm" variant="ghost" onClick={() => setLastReceipt(null)}>
              Record another
            </Button>
            {onCancel ? (
              <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
                Back to loan
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-3.5">
        {formError ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {formError}
          </div>
        ) : null}
        <input type="hidden" {...register("loanId")} />
        <input type="hidden" {...register("paymentType")} />
        <input type="hidden" {...register("idempotencyKey")} />

        {/* Compact Balance Strip */}
        <div className={`grid gap-2 ${isVatti ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3"}`}>
          {isVatti ? (
            <>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Principal Due</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.principalBalance} />
                <p className="num text-xs font-semibold sm:text-sm">{formatINR(principalOutstanding)}</p>
              </div>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Pending Interest</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.interestBalance} />
                <p className="num text-xs font-semibold sm:text-sm text-amber-700 dark:text-amber-400">{formatINR(interestPending)}</p>
              </div>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Received</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
                <p className="num text-xs font-semibold sm:text-sm">{amount ? formatINR(amount) : "—"}</p>
              </div>
              <div className="rounded-lg bg-accent/70 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Balance After</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
                <p className="num text-xs font-semibold sm:text-sm text-primary">{after ? formatINR(after) : "—"}</p>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Balance before</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
                <p className="num text-xs font-semibold sm:text-sm">{formatINR(outstanding)}</p>
              </div>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Payment</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
                <p className="num text-xs font-semibold sm:text-sm">{amount ? formatINR(amount) : "—"}</p>
              </div>
              <div className="col-span-2 rounded-lg bg-accent/70 px-3 py-2 sm:col-span-1">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Balance after</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
                <p className="num text-xs font-semibold sm:text-sm text-primary">{after ? formatINR(after) : "—"}</p>
              </div>
            </>
          )}
        </div>

        {isRunVati && runVatiPerDayRate ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <span className="font-semibold">Per-day interest:</span>{" "}
            <span className="num">{interestRate}% / day</span> ·{" "}
            {frequency === "DAILY" ? "Daily (1 Day)" : frequency === "MONTHLY" ? "Monthly (30 Days)" : "Weekly (7 Days)"} ={" "}
            <span className="num font-semibold">{onePeriodVatti ? formatINR(onePeriodVatti) : "—"}</span>. Partial
            payments are tracked as paid/pending days.
          </div>
        ) : null}

        {/* Amount Received */}
        {isVatti ? (
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-xs font-medium text-foreground">Payment type</p>
              <div className="flex flex-wrap gap-1.5">
                {PAYMENT_TYPE_CHIPS.map((chip) => (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={
                      chip.value === "INTEREST_ONLY"
                        ? fillInterestOnly
                        : chip.value === "PRINCIPAL_ONLY"
                          ? fillPrincipalOnly
                          : fillFullSettlement
                    }
                    aria-pressed={paymentType === chip.value}
                    className={`min-h-11 rounded-lg border px-3 text-xs font-semibold transition ${
                      paymentType === chip.value
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              {offline?.canEnqueueOffline &&
              !offline.isOnline &&
              !isOfflineQueueAllowedPaymentType(paymentType, money(allocation.principal)) ? (
                <p
                  role="status"
                  className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  Full Settlement, Principal-Only, and Combined payments with a principal portion require an active
                  connection and cannot be queued offline.
                </p>
              ) : null}
            </div>

            <FormField
              label="Amount received (INR)"
              tamilLabel={getTamilHelperLabel(tamilHelperLabels, "collected")}
              htmlFor="amount"
              error={errors.amount?.message}
              required
            >
              <Input
                id="amount"
                inputMode="decimal"
                placeholder={vattiAmountPlaceholder}
                readOnly={paymentType === "FULL_SETTLEMENT"}
                autoComplete="off"
                autoFocus
                className="num text-base font-medium"
                {...register("amount")}
              />
            </FormField>

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Interest portion</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.interest} />
                <p className="num text-xs font-semibold sm:text-sm text-amber-700 dark:text-amber-400">
                  {formatINR(allocation.interest)}
                </p>
              </div>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Principal portion</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.principal} />
                <p className="num text-xs font-semibold sm:text-sm">{formatINR(allocation.principal)}</p>
              </div>
            </div>

            {paymentType === "PRINCIPAL_ONLY" && amount ? (
              <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
                <span className="font-medium">Remaining Principal:</span>{" "}
                <span className="num">{formatINR(pBalance)}</span> →{" "}
                <span className="num">{formatINR(pBalance.minus(allocation.principal).clamp(0, Infinity))}</span>
                {nextCycleInterest ? (
                  <>
                    {" | "}
                    <span className="font-medium">Next Interest:</span>{" "}
                    <span className="num">{formatINR(nextCycleInterest)}</span>
                  </>
                ) : null}
              </div>
            ) : null}

            {paymentType === "INTEREST_ONLY" ? (
              <p className="text-xs text-muted-foreground">
                The full amount is applied to interest periods (oldest first, including upcoming periods). Remaining
                principal will not change.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Quick fill:</span>
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
                onClick={fillInterestOnly}
              >
                Interest ({formatINR(openInterestValue)})
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
                onClick={fillPrincipalOnly}
              >
                Principal ({formatINR(principalOutstanding)})
              </button>
              <button
                type="button"
                className="rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                onClick={fillFullSettlement}
              >
                Full ({formatINR(outstanding)})
              </button>
              {isRunVati && onePeriodVatti && frequency === "DAILY" && thirtyDaysVatti ? (
                <>
                  <button
                    type="button"
                    className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                    onClick={() => fillVattiInterestPreset(onePeriodVatti)}
                  >
                    1 Day Vatti ({formatINR(onePeriodVatti)})
                  </button>
                  <button
                    type="button"
                    className="rounded-md border border-amber-400 bg-amber-100/80 px-2 py-1 text-xs font-medium text-amber-950 hover:bg-amber-200/80 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-100"
                    onClick={() => fillVattiInterestPreset(thirtyDaysVatti)}
                  >
                    30 Days Vatti ({formatINR(thirtyDaysVatti)})
                  </button>
                </>
              ) : null}
              {isRunVati && onePeriodVatti && frequency === "WEEKLY" && fourWeeksVatti ? (
                <>
                  <button
                    type="button"
                    className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                    onClick={() => fillVattiInterestPreset(onePeriodVatti)}
                  >
                    1 Week Vatti ({formatINR(onePeriodVatti)})
                  </button>
                  <button
                    type="button"
                    className="rounded-md border border-amber-400 bg-amber-100/80 px-2 py-1 text-xs font-medium text-amber-950 hover:bg-amber-200/80 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-100"
                    onClick={() => fillVattiInterestPreset(fourWeeksVatti)}
                  >
                    4 Weeks Vatti ({formatINR(fourWeeksVatti)})
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <FormField
              label="Amount received (INR)"
              tamilLabel={getTamilHelperLabel(tamilHelperLabels, "collected")}
              htmlFor="amount"
              error={errors.amount?.message}
              hint={
                applicableInstallment
                  ? `Scheduled installment: ${formatINR(applicableInstallment)}. Enter the actual amount collected.`
                  : undefined
              }
              required
            >
              <Input
                id="amount"
                inputMode="decimal"
                placeholder={amountPlaceholder}
                autoComplete="off"
                autoFocus
                className="num text-base font-medium"
                {...register("amount")}
              />
            </FormField>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Wallet className="h-3 w-3" /> Quick fill:
              </span>
              {applicableInstallment ? (
                <button
                  type="button"
                  className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-muted"
                  onClick={() => setValue("amount", applicableInstallment, { shouldValidate: true })}
                >
                  Installment {formatINR(applicableInstallment)}
                </button>
              ) : null}
              <button
                type="button"
                className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-muted"
                onClick={() => setValue("amount", outstanding, { shouldValidate: true })}
              >
                Full balance {formatINR(outstanding)}
              </button>
            </div>
          </div>
        )}

        <FormField label="Payment mode" htmlFor="mode" error={errors.mode?.message}>
          <input type="hidden" id="mode" {...register("mode")} />
          <div className="flex flex-wrap gap-1.5">
            {MODE_OPTIONS.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setValue("mode", value, { shouldValidate: true })}
                className={`min-h-11 rounded-lg border px-3 text-xs font-medium transition ${
                  mode === value
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border text-muted-foreground hover:bg-muted"
                }`}
              >
                {MODE_CHIP_LABELS[value]}
              </button>
            ))}
          </div>
        </FormField>

        <details
          open={advancedOpen}
          onToggle={(event) => setAdvancedOpen((event.currentTarget as HTMLDetailsElement).open)}
          className="card-surface px-4"
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-semibold text-[#072422] dark:text-[#F0EDE5]">
            Advanced Options
            <ChevronDown className="details-chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform" />
          </summary>
          <div className="space-y-3 border-t border-border pb-4 pt-3">
            <FormField label="Payment date & time" htmlFor="paidAt" error={errors.paidAt?.message} required>
              <Input id="paidAt" type="datetime-local" className="h-9 max-w-[200px] px-2.5 text-xs" {...register("paidAt")} />
            </FormField>

            <FormField label="Notes (optional)" htmlFor="notes" error={errors.notes?.message}>
              <Input id="notes" placeholder="Optional note for receipt" {...register("notes")} />
            </FormField>
          </div>
        </details>

        <div className="sticky bottom-0 -mx-1 flex flex-col-reverse gap-2 border-t border-border/60 bg-card/95 px-1 pt-3 backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between">
          {onCancel ? (
            <Button type="button" variant="outline" className="min-h-11 w-full sm:w-auto" onClick={onCancel} disabled={isSubmitting}>
              <ArrowLeft className="h-4 w-4" /> Back to loan details
            </Button>
          ) : (
            <span className="hidden sm:inline" />
          )}
          <Button type="submit" size="lg" className="min-h-11 w-full sm:w-auto" disabled={isSubmitting || !active}>
            {isSubmitting ? <RoyalInlineSpinner /> : <CheckCircle2 className="h-4 w-4" />}
            {isSubmitting ? "Recording…" : "Record payment"}
          </Button>
        </div>
      </form>
    </div>
  );
}
