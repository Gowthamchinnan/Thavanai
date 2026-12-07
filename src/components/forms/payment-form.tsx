"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, CheckCircle2, ReceiptText, Wallet } from "lucide-react";
import { toast } from "sonner";
import type Decimal from "decimal.js";
import { Button } from "@/components/ui/button";
import { Input, SelectNative } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { LoanCategoryBadge } from "@/components/shared/status-badge";
import { RoyalInlineSpinner } from "@/components/shared/royal-loader";
import { D, formatINR, formatInstallmentPlaceholder, money } from "@/lib/money";
import { paymentInputSchema, type PaymentInput } from "@/lib/validation";
import { recordPaymentAction } from "@/app/actions/payments";

function safeMoney(value: string): Decimal | null {
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(value.trim())) return null;
  try {
    return D(value);
  } catch {
    return null;
  }
}

export function PaymentForm({
  loanId,
  loanReference,
  customerName,
  category = "THAVANAI",
  frequency = "WEEKLY",
  outstanding,
  installmentAmount,
  principalOutstanding = "0.00",
  interestPending = "0.00",
  nextDueDate,
  nextDueAmount = null,
  nextDueSequence = null,
  weeklyScheduledInterest = null,
  nowInput,
  loanStatus,
  onCancel,
  onSuccess,
}: {
  loanId: string;
  loanReference: string;
  customerName: string;
  category?: string;
  frequency?: string;
  outstanding: string;
  installmentAmount: string;
  principalOutstanding?: string;
  interestPending?: string;
  nextDueDate: string | null;
  nextDueAmount?: string | null;
  nextDueSequence?: number | null;
  weeklyScheduledInterest?: string | null;
  nowInput: string;
  loanStatus: string;
  onCancel?: () => void;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const isVatti = category === "MONTHLY_VATTI" || category === "WEEKLY_RUN_VATI";
  const isRunVati = category === "WEEKLY_RUN_VATI";
  const submittingRef = React.useRef(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const form = useForm<PaymentInput>({
    resolver: zodResolver(paymentInputSchema) as Resolver<PaymentInput>,
    defaultValues: {
      loanId,
      amount: "",
      interestAmount: "0",
      principalAmount: "0",
      paidAt: nowInput,
      mode: "CASH",
      notes: "",
      idempotencyKey: "",
    },
  });

  const { register, handleSubmit, setError, watch, setValue, reset, formState } = form;
  const { errors, isSubmitting } = formState;

  const amountStr = watch("amount") || "";
  const principalStr = watch("principalAmount") || "0";
  const interestStr = watch("interestAmount") || "0";

  const amount = safeMoney(amountStr);
  const balance = safeMoney(outstanding) ?? D(0);
  const pBalance = safeMoney(principalOutstanding) ?? D(0);
  const iBalance = safeMoney(interestPending) ?? D(0);

  const applicableInstallment = React.useMemo(() => {
    if (nextDueAmount && safeMoney(nextDueAmount)?.gt(0)) {
      return nextDueAmount;
    }
    if (!isVatti && installmentAmount && safeMoney(installmentAmount)?.gt(0)) {
      return installmentAmount;
    }
    if (isVatti && interestPending && safeMoney(interestPending)?.gt(0)) {
      return interestPending;
    }
    return null;
  }, [nextDueAmount, isVatti, installmentAmount, interestPending]);

  const amountPlaceholder = formatInstallmentPlaceholder(applicableInstallment) || "Enter amount";
  const principalEntered = safeMoney(principalStr) ?? D(0);
  const interestEntered = safeMoney(interestStr) ?? D(0);
  const after = React.useMemo(() => {
    if (!amount) return null;
    if (!isVatti) {
      return amount.lte(balance) ? balance.minus(amount) : null;
    }
    const usesBreakdown = principalEntered.gt(0) || interestEntered.gt(0);
    if (usesBreakdown) {
      if (principalEntered.gt(pBalance)) return null;
      const nextPrin = pBalance.minus(principalEntered).clamp(0, Infinity);
      const nextInt = iBalance.minus(interestEntered).clamp(0, Infinity);
      return nextPrin.plus(nextInt);
    }
    return amount.lte(balance) ? balance.minus(amount) : null;
  }, [amount, isVatti, balance, principalEntered, interestEntered, pBalance, iBalance]);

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
    paymentId: string;
    receiptNumber: string;
    outstandingAfter: string;
  } | null>(null);

  React.useEffect(() => {
    setValue("idempotencyKey", crypto.randomUUID());
  }, [setValue]);

  function handleVattiChange(type: "interest" | "principal", val: string) {
    if (type === "interest") {
      setValue("interestAmount", val);
      const p = safeMoney(principalStr) ?? D(0);
      const i = safeMoney(val) ?? D(0);
      setValue("amount", p.plus(i).gt(0) ? money(p.plus(i)) : "", { shouldValidate: true });
    } else {
      setValue("principalAmount", val);
      const p = safeMoney(val) ?? D(0);
      const i = safeMoney(interestStr) ?? D(0);
      setValue("amount", p.plus(i).gt(0) ? money(p.plus(i)) : "", { shouldValidate: true });
    }
  }

  function fillInterestOnly() {
    setValue("interestAmount", interestPending);
    setValue("principalAmount", "0.00");
    setValue("amount", interestPending, { shouldValidate: true });
  }

  function fillPrincipalOnly() {
    setValue("interestAmount", "0.00");
    setValue("principalAmount", principalOutstanding);
    setValue("amount", principalOutstanding, { shouldValidate: true });
  }

  function fillFullSettlement() {
    setValue("interestAmount", interestPending);
    setValue("principalAmount", principalOutstanding);
    const total = pBalance.plus(iBalance);
    setValue("amount", money(total), { shouldValidate: true });
  }

  function fillVattiInterestPreset(presetAmount: string) {
    setValue("interestAmount", presetAmount);
    setValue("principalAmount", "0.00");
    setValue("amount", presetAmount, { shouldValidate: true });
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
      if (isVatti) {
        const prinVal = safeMoney(values.principalAmount || "0") ?? D(0);
        const intVal = safeMoney(values.interestAmount || "0") ?? D(0);
        if (prinVal.gt(pBalance)) {
          setError("principalAmount", {
            message: `Principal payment cannot exceed remaining principal of ${formatINR(principalOutstanding)}.`,
          });
          return;
        }
        if (prinVal.eq(0) && intVal.eq(0) && parsed.gt(balance)) {
          setError("amount", { message: `Amount cannot exceed the remaining balance of ${formatINR(outstanding)}.` });
          return;
        }
      } else if (parsed.gt(balance)) {
        setError("amount", { message: `Amount cannot exceed the remaining balance of ${formatINR(outstanding)}.` });
        return;
      }
      if (parsed.lte(0)) {
        setError("amount", { message: "Payment amount must be greater than zero." });
        return;
      }

      const result = await recordPaymentAction(values);
      if (!result.ok) {
        const message = result.message || "Could not record the payment. Please try again.";
        setFormError(message);
        toast.error(message);
        if (result.fieldErrors?.amount) setError("amount", { message: result.fieldErrors.amount });
        return;
      }
      toast.success(result.message);
      setLastReceipt({
        paymentId: result.paymentId,
        receiptNumber: result.receiptNumber,
        outstandingAfter: result.outstandingAfter,
      });
      reset({
        loanId,
        amount: "",
        interestAmount: "0",
        principalAmount: "0",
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
        <LoanCategoryBadge category={category} className="text-[10px]" />
      </div>

      {lastReceipt ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/30">
          <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> Payment recorded · {lastReceipt.receiptNumber}
          </p>
          <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
            Remaining balance is now {formatINR(lastReceipt.outstandingAfter)}.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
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
        <input type="hidden" {...register("idempotencyKey")} />

        {/* Compact Balance Strip */}
        <div className={`grid gap-2 ${isVatti ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
          {isVatti ? (
            <>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Principal Due</p>
                <p className="num text-sm font-semibold">{formatINR(principalOutstanding)}</p>
              </div>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Pending Interest</p>
                <p className="num text-sm font-semibold text-amber-700 dark:text-amber-400">{formatINR(interestPending)}</p>
              </div>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Received</p>
                <p className="num text-sm font-semibold">{amount ? formatINR(amount) : "—"}</p>
              </div>
              <div className="rounded-lg bg-accent/70 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Balance After</p>
                <p className="num text-sm font-semibold text-primary">{after ? formatINR(after) : "—"}</p>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Balance before</p>
                <p className="num text-sm font-semibold">{formatINR(outstanding)}</p>
              </div>
              <div className="rounded-lg bg-muted/50 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Payment</p>
                <p className="num text-sm font-semibold">{amount ? formatINR(amount) : "—"}</p>
              </div>
              <div className="rounded-lg bg-accent/70 px-3 py-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Balance after</p>
                <p className="num text-sm font-semibold text-primary">{after ? formatINR(after) : "—"}</p>
              </div>
            </>
          )}
        </div>

        {/* Amount Received */}
        {isVatti ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Quick fill:</span>
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
                onClick={fillInterestOnly}
              >
                Interest ({formatINR(interestPending)})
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
            <div className="grid gap-3 sm:grid-cols-3">
              <FormField label="Amount received (INR)" htmlFor="amount" error={errors.amount?.message} required>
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
              <FormField label="Interest (INR)" htmlFor="interestAmount" error={errors.interestAmount?.message}>
                <Input
                  id="interestAmount"
                  inputMode="decimal"
                  placeholder={amountPlaceholder === "Enter amount" ? "0" : amountPlaceholder}
                  value={interestStr}
                  onChange={(e) => handleVattiChange("interest", e.target.value)}
                />
              </FormField>
              <FormField label="Principal (INR)" htmlFor="principalAmount" error={errors.principalAmount?.message}>
                <Input
                  id="principalAmount"
                  inputMode="decimal"
                  placeholder="0"
                  value={principalStr}
                  onChange={(e) => handleVattiChange("principal", e.target.value)}
                />
              </FormField>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <FormField
              label="Amount received (INR)"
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

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Payment mode" htmlFor="mode" error={errors.mode?.message}>
            <SelectNative id="mode" {...register("mode")}>
              <option value="CASH">Cash</option>
              <option value="BANK_TRANSFER">Bank transfer (offline)</option>
              <option value="UPI">UPI (offline)</option>
              <option value="OTHER">Other</option>
            </SelectNative>
          </FormField>
          <FormField label="Payment date & time" htmlFor="paidAt" error={errors.paidAt?.message} required>
            <Input id="paidAt" type="datetime-local" {...register("paidAt")} />
          </FormField>
        </div>

        <FormField label="Notes (optional)" htmlFor="notes" error={errors.notes?.message}>
          <Input id="notes" placeholder="Optional note for receipt" {...register("notes")} />
        </FormField>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {onCancel ? (
            <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
              <ArrowLeft className="h-4 w-4" /> Back to loan details
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={isSubmitting || !active}>
            {isSubmitting ? <RoyalInlineSpinner /> : <CheckCircle2 className="h-4 w-4" />}
            {isSubmitting ? "Recording…" : "Record payment"}
          </Button>
        </div>
      </form>
    </div>
  );
}
