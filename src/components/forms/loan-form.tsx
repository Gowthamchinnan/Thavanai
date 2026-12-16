"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ChevronDown,
  Coins,
  Loader2,
  Percent,
  ReceiptIndianRupee,
  Save,
} from "lucide-react";
import { toast } from "sonner";
import type Decimal from "decimal.js";
import { Button } from "@/components/ui/button";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { IndianCurrencyInput } from "@/components/ui/indian-currency-input";
import { FormField } from "@/components/forms/form-field";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { getTamilHelperLabel, TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { loanInputSchema, type LoanInput } from "@/lib/validation";
import { buildSchedule } from "@/lib/schedule";
import { calculateMonthlyInterest, buildMonthlyInterestSchedule } from "@/lib/vatti-engine";
import { calculateWeeklyInterest, buildWeeklyInterestSchedule } from "@/lib/run-vati-engine";
import { D, formatINR, money } from "@/lib/money";
import { addDaysISO, computeDefaultFirstDueDate, formatDateISO, isValidISODate, type Frequency } from "@/lib/dates";
import { createLoanAction } from "@/app/actions/loans";
import {
  INTEREST_METHOD_EXPLANATIONS,
  INTEREST_METHOD_FORM_OPTIONS,
  LOAN_CATEGORY_LABELS,
  LOAN_CATEGORY_TONES,
  RUN_VATI_DEFAULT_RATES,
  RUN_VATI_FREQUENCY_OPTIONS,
  RUN_VATI_RATE_HELPERS,
  RUN_VATI_RATE_LABELS,
  VATTI_RATE_HELPER_TEXT,
} from "@/lib/constants";

interface CustomerOption {
  id: string;
  code: string;
  fullName: string;
  mobile: string;
}

function safeMoney(value?: string | null): Decimal | null {
  if (!value || !/^\d{1,11}(\.\d{1,2})?$/.test(value.trim())) return null;
  try {
    return D(value);
  } catch {
    return null;
  }
}

export function LoanForm({
  customers,
  today,
  initialCustomerId,
  initialCategory = "THAVANAI",
  permissions = { enableThavanai: true, enableMonthlyVatti: true, enableWeeklyRunVati: true },
  runVatiFlexibleDays = false,
  tamilHelperLabels = false,
  onSuccess,
  onCancel,
  isDialog = false,
}: {
  customers: CustomerOption[];
  today: string;
  initialCustomerId?: string;
  initialCategory?: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  permissions?: { enableThavanai: boolean; enableMonthlyVatti: boolean; enableWeeklyRunVati: boolean };
  /** Platform-admin gate: treat the Run Vati rate as a per-day rate. */
  runVatiFlexibleDays?: boolean;
  /** Platform-admin gate: show spoken Tamil helper sub-labels beneath English terms. */
  tamilHelperLabels?: boolean;
  onSuccess?: (id: string) => void;
  onCancel?: () => void;
  isDialog?: boolean;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [dayPreset, setDayPreset] = React.useState<"100-day" | "custom">("100-day");
  const submittingRef = React.useRef(false);
  const firstDueSyncedRef = React.useRef(true);
  const interestRateEditedRef = React.useRef(false);
  const [idempotencyKey, setIdempotencyKey] = React.useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `loan-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  const effectiveInitialCategory: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI" =
    (initialCategory === "THAVANAI" && permissions.enableThavanai) ||
    (initialCategory === "MONTHLY_VATTI" && permissions.enableMonthlyVatti) ||
    (initialCategory === "WEEKLY_RUN_VATI" && permissions.enableWeeklyRunVati)
      ? initialCategory
      : permissions.enableThavanai
        ? "THAVANAI"
        : permissions.enableMonthlyVatti
          ? "MONTHLY_VATTI"
          : "WEEKLY_RUN_VATI";

  const form = useForm<LoanInput>({
    resolver: zodResolver(loanInputSchema) as Resolver<LoanInput>,
    defaultValues: {
      customerId: initialCustomerId ?? (customers.length === 1 ? customers[0].id : ""),
      category: effectiveInitialCategory,
      nominalAmount: "",
      deductionAmount: "0",
      totalRepayment: "",
      installmentAmount: "",
      frequency: "WEEKLY",
      startDate: today,
      firstDueDate: computeDefaultFirstDueDate(today, "WEEKLY"),
      disbursementDate: "",
      installmentCount: "",
      interestRate: effectiveInitialCategory === "MONTHLY_VATTI" ? "3.0" : effectiveInitialCategory === "WEEKLY_RUN_VATI" ? (runVatiFlexibleDays ? "0.3" : "2.0") : "",
      interestType: "FLAT_SIMPLE",
      collectionDay: "",
      maturityDate: "",
      principalRepaymentArrangement: "",
      unpaidInterestHandling: "PENDING_ACCUMULATION",
      notes: "",
      terms: "",
      activate: true,
    },
  });

  const { control, register, handleSubmit, setError, watch, formState, setValue } = form;
  const { errors } = formState;

  const category = watch("category");
  const nominalAmount = watch("nominalAmount");
  const deductionAmount = watch("deductionAmount");
  const totalRepayment = watch("totalRepayment");
  const installmentAmount = watch("installmentAmount");
  const frequency = watch("frequency");
  const firstDueDate = watch("firstDueDate");
  const installmentCount = watch("installmentCount");
  const interestRate = watch("interestRate");
  const interestType = watch("interestType");
  const collectionDay = watch("collectionDay");
  const startDate = watch("startDate");
  const maturityDate = watch("maturityDate");

  const nominal = safeMoney(nominalAmount);
  const deduction = safeMoney(deductionAmount);
  const deductionForPreview = deductionAmount?.trim() === "" ? D(0) : deduction;
  const total = category === "THAVANAI" ? nominal : safeMoney(totalRepayment);
  const installment = safeMoney(installmentAmount);
  const net = nominal && deductionForPreview && deductionForPreview.lt(nominal) ? nominal.minus(deductionForPreview) : null;
  const margin = total && net ? total.minus(net) : null;

  // Live previews run on every keystroke, so half-typed values ("", "0.", "abc")
  // must never reach the Decimal maths. Only a valid positive percentage is used.
  const parsedInterestRate = React.useMemo(() => {
    const raw = (interestRate ?? "").trim();
    if (!/^\d{1,3}(\.\d{1,4})?$/.test(raw)) return null;
    const numeric = Number(raw);
    return Number.isFinite(numeric) && numeric > 0 && numeric <= 100 ? raw : null;
  }, [interestRate]);

  const parsedCollectionDay = React.useMemo(() => {
    const raw = (collectionDay ?? "").trim();
    if (!raw) return null;
    const numeric = Number(raw);
    return Number.isInteger(numeric) && numeric >= 0 && numeric <= 31 ? numeric : null;
  }, [collectionDay]);

  React.useEffect(() => {
    if (category === "THAVANAI") {
      setValue("totalRepayment", nominalAmount ?? "", {
        shouldValidate: formState.isSubmitted,
      });
    }
  }, [category, nominalAmount, setValue, formState.isSubmitted]);

  // Thavanai 100-day standard preset: 100 daily / 14 weekly / 3 monthly installments.
  // It only prefills values; every input stays editable and a manual edit switches to Custom.
  React.useEffect(() => {
    if (category !== "THAVANAI" || dayPreset !== "100-day") return;
    const count = frequency === "DAILY" ? 100 : frequency === "MONTHLY" ? 3 : 14;
    setValue("installmentCount", String(count), { shouldValidate: formState.isSubmitted });
    const total = safeMoney(nominalAmount ?? "");
    if (total && total.gt(0)) {
      setValue("installmentAmount", money(total.dividedBy(count)), { shouldValidate: formState.isSubmitted });
    }
  }, [category, frequency, nominalAmount, dayPreset, setValue, formState.isSubmitted]);

  // Thavanai schedule preview
  const parsedCount = React.useMemo(() => {
    if (!installmentCount || !installmentCount.trim()) return null;
    const value = Number(installmentCount);
    return Number.isInteger(value) && value > 0 ? value : NaN;
  }, [installmentCount]);

  const thavanaiSchedule = React.useMemo(() => {
    if (category !== "THAVANAI" || !total || !installment || !firstDueDate) return null;
    const count = parsedCount === null ? null : Number.isNaN(parsedCount) ? null : parsedCount;
    return buildSchedule({
      firstDueDate,
      frequency: (frequency ?? "WEEKLY") as Frequency,
      installmentAmount: installmentAmount || "0",
      totalRepayment: totalRepayment || "0",
      installmentCount: count,
    });
  }, [category, total, installment, firstDueDate, frequency, installmentAmount, totalRepayment, parsedCount]);

  // Vatti schedule preview
  const monthlyVattiSchedule = React.useMemo(() => {
    if (category !== "MONTHLY_VATTI" || !nominal || !parsedInterestRate) return null;
    return buildMonthlyInterestSchedule({
      startDate: startDate || today,
      principal: nominalAmount,
      rate: parsedInterestRate,
      method: interestType,
      collectionDay: parsedCollectionDay,
      maturityDate: maturityDate || null,
      periodCount: 6,
    });
  }, [category, nominal, nominalAmount, parsedInterestRate, interestType, parsedCollectionDay, startDate, today, maturityDate]);

  const runVatiFrequency: "DAILY" | "WEEKLY" | "MONTHLY" =
    frequency === "DAILY" || frequency === "WEEKLY" || frequency === "MONTHLY" ? frequency : "WEEKLY";

  // When the platform-admin gate is on, the Run Vati rate is a DAILY rate and
  // each collection period is priced as dailyInterest × periodDays.
  const runVatiPerDayRate = runVatiFlexibleDays && category === "WEEKLY_RUN_VATI";

  // Run Vati schedule preview
  const runVatiSchedule = React.useMemo(() => {
    if (category !== "WEEKLY_RUN_VATI" || !nominal || !parsedInterestRate) return null;
    return buildWeeklyInterestSchedule({
      startDate: startDate || today,
      principal: nominalAmount,
      rate: parsedInterestRate,
      method: interestType,
      frequency: runVatiFrequency,
      collectionDay: runVatiFrequency === "DAILY" ? null : parsedCollectionDay,
      maturityDate: maturityDate || null,
      periodCount: 6,
      perDayRate: runVatiPerDayRate,
    });
  }, [category, nominal, nominalAmount, parsedInterestRate, interestType, runVatiFrequency, parsedCollectionDay, startDate, today, maturityDate, runVatiPerDayRate]);

  // Calculated periodic interest
  const calculatedMonthlyInterest = React.useMemo(() => {
    if (!nominal || !parsedInterestRate) return null;
    return calculateMonthlyInterest({ principal: nominalAmount, rate: parsedInterestRate, method: interestType });
  }, [nominal, nominalAmount, parsedInterestRate, interestType]);

  const calculatedWeeklyInterest = React.useMemo(() => {
    if (!nominal || !parsedInterestRate) return null;
    return calculateWeeklyInterest({ principal: nominalAmount, rate: parsedInterestRate, method: interestType });
  }, [nominal, nominalAmount, parsedInterestRate, interestType]);

  const calculatedFourWeekInterest = React.useMemo(() => {
    if (!calculatedWeeklyInterest) return null;
    return money(D(calculatedWeeklyInterest).times(4));
  }, [calculatedWeeklyInterest]);

  const calculatedThirtyDayInterest = React.useMemo(() => {
    if (!calculatedWeeklyInterest) return null;
    return money(D(calculatedWeeklyInterest).times(30));
  }, [calculatedWeeklyInterest]);

  // Per-day Run Vati preview: daily interest × collection days.
  const perDayDailyInterest = runVatiPerDayRate ? calculatedWeeklyInterest : null;
  const perDayWeeklyTotal = perDayDailyInterest ? money(D(perDayDailyInterest).times(7)) : null;
  const perDayMonthlyTotal = perDayDailyInterest ? money(D(perDayDailyInterest).times(30)) : null;

  const liveSummaryLine = React.useMemo(() => {
    if (!net) return null;
    const handoverLabel = `Handover ${formatINR(net, { decimals: !net.mod(1).eq(0) })}`;
    const shortDate = (iso: string) => {
      if (!isValidISODate(iso)) return "";
      const full = formatDateISO(iso);
      const startYear = (startDate || today).slice(0, 4);
      return iso.slice(0, 4) === startYear ? full.slice(0, 6) : full;
    };

    if (category === "THAVANAI" && thavanaiSchedule?.ok && thavanaiSchedule.rows.length > 0 && installment) {
      const lastDue = thavanaiSchedule.rows[thavanaiSchedule.rows.length - 1]!.dueDate;
      const instLabel = formatINR(installment, { decimals: !installment.mod(1).eq(0) });
      return `${handoverLabel} · ${thavanaiSchedule.installmentCount} × ${instLabel} · Ends ${shortDate(lastDue)}`;
    }
    if (category === "MONTHLY_VATTI" && calculatedMonthlyInterest) {
      const mVal = D(calculatedMonthlyInterest);
      const intLabel = formatINR(mVal, { decimals: !mVal.mod(1).eq(0) });
      const firstRow = monthlyVattiSchedule?.rows[0]?.dueDate;
      return `${handoverLabel} · ${intLabel} / mo${firstRow ? ` · First due ${shortDate(firstRow)}` : ""}`;
    }
    if (category === "WEEKLY_RUN_VATI" && runVatiSchedule?.ok && runVatiSchedule.rows.length > 0) {
      const periodAmt = D(runVatiSchedule.rows[0]!.scheduledAmount);
      const intLabel = formatINR(periodAmt, { decimals: !periodAmt.mod(1).eq(0) });
      const unit = runVatiFrequency === "DAILY" ? "/ day" : runVatiFrequency === "MONTHLY" ? "/ mo" : "/ wk";
      return `${handoverLabel} · ${intLabel} ${unit} · First due ${shortDate(runVatiSchedule.rows[0]!.dueDate)}`;
    }
    return handoverLabel;
  }, [
    net,
    category,
    thavanaiSchedule,
    installment,
    calculatedMonthlyInterest,
    monthlyVattiSchedule,
    runVatiSchedule,
    runVatiFrequency,
    startDate,
    today,
  ]);

  // Advanced Options auto-opens whenever a field inside it has a validation error;
  // the user can still close it again afterwards.
  const advancedErrorKeys: (keyof LoanInput)[] = React.useMemo(
    () =>
      category === "THAVANAI"
        ? ["startDate", "firstDueDate", "totalRepayment", "installmentCount", "terms", "notes", "activate"]
        : ["collectionDay", "interestType", "deductionAmount", "notes"],
    [category],
  );
  const hasAdvancedError = advancedErrorKeys.some((key) => Boolean(errors[key]));
  React.useEffect(() => {
    if (hasAdvancedError) setAdvancedOpen(true);
  }, [hasAdvancedError]);

  async function onSubmit(values: LoanInput) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setFormError(null);

    let navigating = false;
    try {
      const payload: LoanInput = { ...values, idempotencyKey };

      if (payload.category === "THAVANAI") {
        payload.totalRepayment = payload.nominalAmount;
      } else {
        payload.totalRepayment = payload.nominalAmount;
        payload.installmentAmount = "0";
        payload.firstDueDate = payload.startDate || today;
        payload.maturityDate = "";
        payload.principalRepaymentArrangement = "";
        payload.terms = "";
        payload.activate = true;
        if (payload.category === "WEEKLY_RUN_VATI" && payload.frequency === "DAILY") {
          payload.collectionDay = "";
        }
      }

      const result = await createLoanAction(payload);
      if (!result.ok) {
        const message = result.message || "Could not create the loan. Please try again.";
        setFormError(message);
        toast.error(message);
        if (result.fieldErrors) {
          for (const [key, fieldMessage] of Object.entries(result.fieldErrors)) {
            setError(key as keyof LoanInput, { message: fieldMessage });
          }
        }
        return;
      }

      setIdempotencyKey(
        typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `loan-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      );
      toast.success(result.message ?? "Loan created successfully");
      if (onSuccess && result.id) {
        onSuccess(result.id);
      } else if (result.id) {
        navigating = true;
        window.location.assign(`/loans/${result.id}`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not create the loan. Please try again.";
      setFormError(message);
      toast.error(message);
    } finally {
      if (!navigating) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  }

  const onInvalid = (fieldErrors: Record<string, { message?: string }>) => {
    if (advancedErrorKeys.some((key) => key in fieldErrors)) setAdvancedOpen(true);
    const firstKey = Object.keys(fieldErrors)[0];
    const message = fieldErrors[firstKey]?.message || "Please fill in all required fields correctly.";
    setFormError(message);
    toast.error(message);
  };

  const isBusy = submitting;

  return (
    <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-6">
      {formError ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
        >
          {formError}
        </div>
      ) : null}
      {/* Category Selection Tabs */}
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-3">
          Select Loan Category
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {permissions.enableThavanai ? (
            <button
              type="button"
              disabled={isBusy}
              className={`flex flex-col items-start p-3.5 rounded-lg border text-left transition-colors ${
                category === "THAVANAI"
                  ? "border-teal-500 bg-teal-50/70 dark:bg-teal-950/30 ring-2 ring-teal-500/20"
                  : "border-border hover:bg-muted/50"
              }`}
              onClick={() => {
                setValue("category", "THAVANAI");
                setValue("totalRepayment", nominalAmount ?? "");
              }}
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-600/10 text-teal-700 dark:text-teal-300">
                  <ReceiptIndianRupee className="h-3.5 w-3.5" />
                </span>
                <div>
                  <span className="font-semibold text-sm">Thavanai</span>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.thavanai} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Fixed installments (daily, weekly, monthly).</p>
            </button>
          ) : null}

          {permissions.enableMonthlyVatti ? (
            <button
              type="button"
              disabled={isBusy}
              className={`flex flex-col items-start p-3.5 rounded-lg border text-left transition-colors ${
                category === "MONTHLY_VATTI"
                  ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 ring-2 ring-blue-500/20"
                  : "border-border hover:bg-muted/50"
              }`}
              onClick={() => {
                setValue("category", "MONTHLY_VATTI");
                if (!interestRateEditedRef.current || !interestRate || interestRate === "2.0") {
                  setValue("interestRate", "3.0");
                }
              }}
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600/10 text-blue-700 dark:text-blue-300">
                  <Percent className="h-3.5 w-3.5" />
                </span>
                <div>
                  <span className="font-semibold text-sm">Vatti</span>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.monthlyVatti} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Monthly interest rate (%) with flexible repayments.</p>
            </button>
          ) : null}

          {permissions.enableWeeklyRunVati ? (
            <button
              type="button"
              disabled={isBusy}
              className={`flex flex-col items-start p-3.5 rounded-lg border text-left transition-colors ${
                category === "WEEKLY_RUN_VATI"
                  ? "border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 ring-2 ring-amber-500/20"
                  : "border-border hover:bg-muted/50"
              }`}
              onClick={() => {
                setValue("category", "WEEKLY_RUN_VATI");
                if (!interestRateEditedRef.current || !interestRate || interestRate === "3.0") {
                  setValue("interestRate", runVatiFlexibleDays ? "0.3" : RUN_VATI_DEFAULT_RATES[runVatiFrequency]);
                }
              }}
            >
              <div className="flex items-center gap-2 mb-1">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-600/10 text-amber-700 dark:text-amber-300">
                  <Coins className="h-3.5 w-3.5" />
                </span>
                <div>
                  <span className="font-semibold text-sm">Run Vati</span>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.runVati} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Daily, weekly, or monthly interest rate (%).</p>
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5">
          {/* Essentials: 4-5 key fields per category */}
          <section className="card-surface p-4">
            <h2 className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Loan details</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <FormField label="Customer" htmlFor="customerId" error={errors.customerId?.message} required className="sm:col-span-2">
                <SelectNative id="customerId" disabled={isBusy} {...register("customerId")}>
                  <option value="">Select a customer…</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.fullName} · {customer.mobile} ({customer.code})
                    </option>
                  ))}
                </SelectNative>
                {customers.length === 0 ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    No customers yet.{" "}
                    <Link href="/customers/new" className="underline">
                      Create a customer first
                    </Link>
                    .
                  </p>
                ) : null}
              </FormField>

              <FormField
                label="Principal / Loan amount (INR)"
                tamilLabel={tamilHelperLabels ? `${TAMIL_HELPER_LABELS.loanAmount} · ${TAMIL_HELPER_LABELS.principal}` : null}
                htmlFor="nominalAmount"
                error={errors.nominalAmount?.message}
                required
              >
                <Controller
                  control={control}
                  name="nominalAmount"
                  render={({ field }) => (
                    <IndianCurrencyInput
                      id="nominalAmount"
                      name={field.name}
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                      onBlur={field.onBlur}
                      inputRef={field.ref}
                      placeholder="₹30,000.00"
                      disabled={isBusy}
                    />
                  )}
                />
              </FormField>

              {category === "THAVANAI" || category === "MONTHLY_VATTI" ? (
                <FormField
                  label="Upfront deduction (INR)"
                  tamilLabel={getTamilHelperLabel(tamilHelperLabels, "deduction")}
                  htmlFor="deductionAmount"
                  error={errors.deductionAmount?.message}
                  hint="Deducted upfront. Net cash disbursed = Principal - Deduction."
                  required
                >
                  <Input id="deductionAmount" inputMode="decimal" placeholder="0.00" disabled={isBusy} {...register("deductionAmount")} />
                </FormField>
              ) : null}

              {category === "THAVANAI" ? (
                <FormField label="Frequency" htmlFor="frequency" error={errors.frequency?.message} required>
                  <SelectNative
                    id="frequency"
                    disabled={isBusy}
                    {...register("frequency", {
                      onChange: (event) => {
                        const nextFrequency = event.target.value as Frequency;
                        if (firstDueSyncedRef.current && isValidISODate(startDate)) {
                          setValue("firstDueDate", computeDefaultFirstDueDate(startDate, nextFrequency), {
                            shouldValidate: formState.isSubmitted,
                          });
                        }
                      },
                    })}
                  >
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="MONTHLY">Monthly</option>
                  </SelectNative>
                </FormField>
              ) : null}

              {category === "MONTHLY_VATTI" ? (
                <>
                  <FormField
                    label="Monthly interest rate (% / ₹ per ₹100)"
                    tamilLabel={getTamilHelperLabel(tamilHelperLabels, "interest")}
                    htmlFor="interestRate"
                    error={errors.interestRate?.message}
                    hint={VATTI_RATE_HELPER_TEXT}
                    required
                    className="sm:col-span-2"
                  >
                    <Input
                      id="interestRate"
                      inputMode="decimal"
                      placeholder="e.g. 3.0"
                      disabled={isBusy}
                      {...register("interestRate", {
                        onChange: () => {
                          interestRateEditedRef.current = true;
                        },
                      })}
                    />
                  </FormField>

                  <FormField
                    label="Loan start date"
                    htmlFor="startDate"
                    error={errors.startDate?.message}
                    hint="Date loan was given to client (past dates allowed)."
                    required
                  >
                    <Input
                      id="startDate"
                      type="date"
                      disabled={isBusy}
                      {...register("startDate", {
                        onChange: (event) => {
                          const nextStart = String(event.target.value || "");
                          if (firstDueSyncedRef.current && isValidISODate(nextStart)) {
                            setValue("firstDueDate", computeDefaultFirstDueDate(nextStart, (frequency ?? "WEEKLY") as Frequency), {
                              shouldValidate: formState.isSubmitted,
                            });
                          }
                        },
                      })}
                    />
                  </FormField>

                  <div className="sm:col-span-2 rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 dark:border-blue-900 dark:bg-blue-950/30">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-blue-700 dark:text-blue-300">
                          Live Interest Preview
                        </p>
                        <p className="num mt-0.5 text-base font-semibold text-foreground">
                          Monthly Vatti: {calculatedMonthlyInterest ? `${formatINR(calculatedMonthlyInterest)} / month` : "—"}
                        </p>
                      </div>
                      <p className="num text-xs font-medium text-blue-800 dark:text-blue-200">
                        {interestRate && Number(interestRate) > 0 ? `₹${interestRate} per ₹100` : "Enter rate %"}
                      </p>
                    </div>
                  </div>
                </>
              ) : null}

              {category === "WEEKLY_RUN_VATI" ? (
                <>
                  <FormField
                    label={runVatiPerDayRate ? "Daily Interest Rate (% per day)" : RUN_VATI_RATE_LABELS[runVatiFrequency]}
                    tamilLabel={getTamilHelperLabel(tamilHelperLabels, "interest")}
                    htmlFor="interestRate"
                    error={errors.interestRate?.message}
                    hint={
                      runVatiPerDayRate
                        ? "e.g. 0.3 = ₹300 per day per ₹1,00,000. Interest is charged for each day."
                        : RUN_VATI_RATE_HELPERS[runVatiFrequency]
                    }
                    required
                    className="sm:col-span-2"
                  >
                    <Input
                      id="interestRate"
                      inputMode="decimal"
                      placeholder={`e.g. ${runVatiPerDayRate ? "0.3" : RUN_VATI_DEFAULT_RATES[runVatiFrequency]}`}
                      disabled={isBusy}
                      {...register("interestRate", {
                        onChange: () => {
                          interestRateEditedRef.current = true;
                        },
                      })}
                    />
                  </FormField>

                  <FormField
                    label="Run Vati Collection Frequency"
                    htmlFor="runVatiFrequency"
                    error={errors.frequency?.message}
                    required
                    className="sm:col-span-2"
                  >
                    <SelectNative
                      id="runVatiFrequency"
                      disabled={isBusy}
                      value={runVatiFrequency}
                      onChange={(e) => {
                        const nextFreq = e.target.value as "DAILY" | "WEEKLY" | "MONTHLY";
                        const nextDefault = runVatiPerDayRate ? "0.3" : RUN_VATI_DEFAULT_RATES[nextFreq];
                        setValue("frequency", nextFreq);
                        if (
                          !interestRateEditedRef.current ||
                          !interestRate ||
                          runVatiPerDayRate ||
                          Object.values(RUN_VATI_DEFAULT_RATES).includes(interestRate.trim())
                        ) {
                          setValue("interestRate", nextDefault);
                        }
                        if (nextFreq !== runVatiFrequency) {
                          setValue("collectionDay", "");
                        }
                      }}
                    >
                      <option value="DAILY">
                        {runVatiPerDayRate ? "Daily (1 Day)" : RUN_VATI_FREQUENCY_OPTIONS.DAILY}
                      </option>
                      <option value="WEEKLY">
                        {runVatiPerDayRate ? "Weekly (7 Days)" : RUN_VATI_FREQUENCY_OPTIONS.WEEKLY}
                      </option>
                      <option value="MONTHLY">
                        {runVatiPerDayRate ? "Monthly (30 Days)" : RUN_VATI_FREQUENCY_OPTIONS.MONTHLY}
                      </option>
                    </SelectNative>
                  </FormField>

                  <FormField
                    label="Loan start date"
                    htmlFor="startDate"
                    error={errors.startDate?.message}
                    hint="Date loan was given to client (past dates allowed)."
                    required
                  >
                    <Input
                      id="startDate"
                      type="date"
                      disabled={isBusy}
                      {...register("startDate", {
                        onChange: (event) => {
                          const nextStart = String(event.target.value || "");
                          if (firstDueSyncedRef.current && isValidISODate(nextStart)) {
                            setValue("firstDueDate", computeDefaultFirstDueDate(nextStart, (frequency ?? "WEEKLY") as Frequency), {
                              shouldValidate: formState.isSubmitted,
                            });
                          }
                        },
                      })}
                    />
                  </FormField>

                  <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 dark:border-amber-900 dark:bg-amber-950/30">
                    <p className="text-xs font-medium uppercase tracking-wide text-amber-800 dark:text-amber-300">
                      Live Interest Preview
                    </p>
                    {runVatiPerDayRate ? (
                      <>
                        <div className="mt-1 grid gap-2 sm:grid-cols-3">
                          <p className="num text-sm font-semibold text-foreground">
                            Daily Interest (1 Day):{" "}
                            <span className="text-amber-900 dark:text-amber-100">
                              {perDayDailyInterest ? formatINR(perDayDailyInterest) : "—"}
                            </span>
                          </p>
                          <p className="num text-sm font-semibold text-foreground">
                            Weekly (7 Days):{" "}
                            <span className="text-amber-900 dark:text-amber-100">
                              {perDayWeeklyTotal ? formatINR(perDayWeeklyTotal) : "—"}
                            </span>
                          </p>
                          <p className="num text-sm font-semibold text-foreground">
                            Monthly (30 Days):{" "}
                            <span className="text-amber-900 dark:text-amber-100">
                              {perDayMonthlyTotal ? formatINR(perDayMonthlyTotal) : "—"}
                            </span>
                          </p>
                        </div>
                        <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-300">
                          Collection frequency:{" "}
                          <span className="font-semibold">
                            {runVatiFrequency === "DAILY"
                              ? "Daily (1 Day)"
                              : runVatiFrequency === "MONTHLY"
                                ? "Monthly (30 Days)"
                                : "Weekly (7 Days)"}
                          </span>{" "}
                          · rate charged per day. Partial payments are tracked as paid/pending days.
                        </p>
                      </>
                    ) : runVatiFrequency === "DAILY" ? (
                      <div className="mt-1 grid gap-2 sm:grid-cols-2">
                        <p className="num text-base font-semibold text-foreground">
                          Daily Vatti: {calculatedWeeklyInterest ? `${formatINR(calculatedWeeklyInterest)} / day` : "—"}
                        </p>
                        <p className="num text-base font-semibold text-amber-900 dark:text-amber-200">
                          30-Day (Monthly) Equivalent: {calculatedThirtyDayInterest ? formatINR(calculatedThirtyDayInterest) : "—"}
                        </p>
                      </div>
                    ) : runVatiFrequency === "WEEKLY" ? (
                      <div className="mt-1 grid gap-2 sm:grid-cols-2">
                        <p className="num text-base font-semibold text-foreground">
                          Weekly Vatti: {calculatedWeeklyInterest ? `${formatINR(calculatedWeeklyInterest)} / week` : "—"}
                        </p>
                        <p className="num text-base font-semibold text-amber-900 dark:text-amber-200">
                          4-Week (Monthly) Equivalent: {calculatedFourWeekInterest ? formatINR(calculatedFourWeekInterest) : "—"}
                        </p>
                      </div>
                    ) : (
                      <div className="mt-1">
                        <p className="num text-base font-semibold text-foreground">
                          Monthly Vatti: {calculatedWeeklyInterest ? `${formatINR(calculatedWeeklyInterest)} / month` : "—"}
                        </p>
                      </div>
                    )}
                  </div>
                </>
              ) : null}

              {category === "THAVANAI" ? (
                <FormField
                  label="Installment amount (INR)"
                  tamilLabel={getTamilHelperLabel(tamilHelperLabels, "thavanai")}
                  htmlFor="installmentAmount"
                  error={errors.installmentAmount?.message}
                  required
                >
                  <Input
                    id="installmentAmount"
                    inputMode="decimal"
                    placeholder="1500.00"
                    disabled={isBusy}
                    {...register("installmentAmount", {
                      onChange: () => {
                        setDayPreset("custom");
                        setValue("installmentCount", "");
                      },
                    })}
                  />
                </FormField>
              ) : null}

              {category === "THAVANAI" ? (
                <div className="space-y-1.5 sm:col-span-2">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={dayPreset === "100-day"}
                      onClick={() => setDayPreset("100-day")}
                      className={`min-h-11 rounded-full border px-3 text-xs font-medium transition-colors ${
                        dayPreset === "100-day"
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      100-day standard
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={dayPreset === "custom"}
                      onClick={() => setDayPreset("custom")}
                      className={`min-h-11 rounded-full border px-3 text-xs font-medium transition-colors ${
                        dayPreset === "custom"
                          ? "border-primary bg-primary/15 text-primary"
                          : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      Custom
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    100-day standard is a preset (100 daily / 14 weekly / 3 monthly installments). Counts stay editable up to 1000.
                  </p>
                </div>
              ) : null}

              <div className="rounded-lg bg-muted/40 px-3 py-2 sm:col-span-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                  <span className="text-xs font-medium text-muted-foreground">Net in hand</span>
                  <span className="num text-base font-semibold">{net ? formatINR(net) : "—"}</span>
                </div>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.netDisbursed} />
              </div>
            </div>
          </section>

          {/* Advanced Options: everything else stays mounted inside one native details */}
          <details
            open={advancedOpen}
            onToggle={(event) => setAdvancedOpen((event.currentTarget as HTMLDetailsElement).open)}
            className="card-surface px-4"
          >
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
              Advanced Options
              <ChevronDown className="details-chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform" />
            </summary>
            <div className="space-y-3 border-t border-border pb-4 pt-3">

          {/* Advanced: Thavanai extras */}
          {category === "THAVANAI" && (
            <>
              <FormField
                label="Loan start date"
                htmlFor="startDate"
                error={errors.startDate?.message}
                hint="Date loan was given to client (past dates allowed)."
                required
              >
                <Input
                  id="startDate"
                  type="date"
                  disabled={isBusy}
                  {...register("startDate", {
                    onChange: (event) => {
                      const nextStart = String(event.target.value || "");
                      if (firstDueSyncedRef.current && isValidISODate(nextStart)) {
                        setValue("firstDueDate", computeDefaultFirstDueDate(nextStart, (frequency ?? "WEEKLY") as Frequency), {
                          shouldValidate: formState.isSubmitted,
                        });
                      }
                    },
                  })}
                />
              </FormField>

                <FormField
                  label="First due date"
                  htmlFor="firstDueDate"
                  error={errors.firstDueDate?.message}
                  hint="Auto-set +1 day / +1 week / +1 month from start date, or pick any client date."
                  required
                >
                  <Input
                    id="firstDueDate"
                    type="date"
                    disabled={isBusy}
                    {...register("firstDueDate", {
                      onChange: (event) => {
                        const expected = isValidISODate(startDate)
                          ? computeDefaultFirstDueDate(startDate, (frequency ?? "WEEKLY") as Frequency)
                          : startDate;
                        firstDueSyncedRef.current = event.target.value === expected;
                      },
                    })}
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(
                      [
                        { label: "Today", value: today },
                        { label: "Tomorrow", value: addDaysISO(today, 1) },
                        { label: "Next Week", value: addDaysISO(today, 7) },
                      ] as const
                    ).map((chip) => {
                      const active = firstDueDate === chip.value;
                      return (
                        <button
                          key={chip.label}
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            firstDueSyncedRef.current = false;
                            setValue("firstDueDate", chip.value, { shouldValidate: formState.isSubmitted });
                          }}
                          className={`min-h-11 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? "border-primary bg-primary/15 text-primary"
                              : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </FormField>

                <FormField
                  label="Contractual total repayment (INR)"
                  tamilLabel={getTamilHelperLabel(tamilHelperLabels, "loanAmount")}
                  htmlFor="totalRepayment"
                  error={errors.totalRepayment?.message}
                  hint="Repayment amount is automatically fixed to the loan amount."
                  required
                >
                  <Input
                    id="totalRepayment"
                    inputMode="decimal"
                    placeholder="30000.00"
                    readOnly
                    tabIndex={-1}
                    className="bg-muted/50 num cursor-not-allowed"
                    aria-readonly="true"
                    {...register("totalRepayment")}
                  />
                </FormField>

                <FormField
                  label="Total installment count"
                  htmlFor="installmentCount"
                  error={errors.installmentCount?.message}
                  hint="Leave blank to derive from repayment ÷ installment amount."
                >
                  <Input
                    id="installmentCount"
                    inputMode="numeric"
                    placeholder="e.g. 20"
                    disabled={isBusy}
                    {...register("installmentCount", {
                      onChange: () => setDayPreset("custom"),
                    })}
                  />
                </FormField>

                <FormField label="Expected gross margin" hint="Repayment total minus net disbursed.">
                  <Input
                    value={margin ? formatINR(margin) : ""}
                    placeholder="—"
                    readOnly
                    className={margin && margin.lt(0) ? "bg-rose-50 text-rose-700 num dark:bg-rose-950/30 dark:text-rose-300" : "bg-muted/50 num"}
                    tabIndex={-1}
                  />
                </FormField>
            </>
          )}

          {/* Advanced: Monthly Vatti extras */}
          {category === "MONTHLY_VATTI" && (
            <>
                <FormField
                  label="Monthly collection day (1–31)"
                  htmlFor="collectionDay"
                  error={errors.collectionDay?.message}
                  hint="Optional. Auto-defaults to the day of Loan start date if left blank."
                >
                  <Input id="collectionDay" inputMode="numeric" placeholder="e.g. 5" disabled={isBusy} {...register("collectionDay")} />
                </FormField>

                <FormField
                  label="Calculation method"
                  htmlFor="interestType"
                  error={errors.interestType?.message}
                  hint={INTEREST_METHOD_EXPLANATIONS[interestType ?? "FLAT_SIMPLE"]}
                  required
                >
                  <SelectNative id="interestType" disabled={isBusy} {...register("interestType")}>
                    <option value="FLAT_SIMPLE">{INTEREST_METHOD_FORM_OPTIONS.FLAT_SIMPLE}</option>
                    <option value="REDUCING_BALANCE">{INTEREST_METHOD_FORM_OPTIONS.REDUCING_BALANCE}</option>
                  </SelectNative>
                </FormField>
            </>
          )}

          {/* Advanced: Run Vati extras */}
          {category === "WEEKLY_RUN_VATI" && (
            <>
                <FormField
                  label="Calculation method"
                  htmlFor="interestType"
                  error={errors.interestType?.message}
                  hint={INTEREST_METHOD_EXPLANATIONS[interestType ?? "FLAT_SIMPLE"]}
                  required
                  className={runVatiFrequency === "DAILY" ? "sm:col-span-2" : undefined}
                >
                  <SelectNative id="interestType" disabled={isBusy} {...register("interestType")}>
                    <option value="FLAT_SIMPLE">{INTEREST_METHOD_FORM_OPTIONS.FLAT_SIMPLE}</option>
                    <option value="REDUCING_BALANCE">{INTEREST_METHOD_FORM_OPTIONS.REDUCING_BALANCE}</option>
                  </SelectNative>
                </FormField>

                {runVatiFrequency === "WEEKLY" && (
                  <FormField
                    label="Weekly collection day"
                    htmlFor="collectionDay"
                    error={errors.collectionDay?.message}
                    hint="Auto-defaults to Same as start day of week if left unselected."
                  >
                    <SelectNative id="collectionDay" disabled={isBusy} {...register("collectionDay")}>
                      <option value="">Same as start day of week</option>
                      <option value="0">Sunday</option>
                      <option value="1">Monday</option>
                      <option value="2">Tuesday</option>
                      <option value="3">Wednesday</option>
                      <option value="4">Thursday</option>
                      <option value="5">Friday</option>
                      <option value="6">Saturday</option>
                    </SelectNative>
                  </FormField>
                )}

                {runVatiFrequency === "MONTHLY" && (
                  <FormField
                    label="Monthly collection day (1–31)"
                    htmlFor="collectionDay"
                    error={errors.collectionDay?.message}
                    hint="Optional; auto-defaults to day of Loan start date if left blank."
                  >
                    <Input
                      id="collectionDay"
                      type="number"
                      min={1}
                      max={31}
                      placeholder="Same as start day"
                      disabled={isBusy}
                      {...register("collectionDay")}
                    />
                  </FormField>
                )}

                <FormField
                  label="Upfront deduction (INR)"
                  tamilLabel={getTamilHelperLabel(tamilHelperLabels, "deduction")}
                  htmlFor="deductionAmount"
                  error={errors.deductionAmount?.message}
                  hint="Deducted upfront. Net cash disbursed = Principal - Deduction."
                  required
                >
                  <Input id="deductionAmount" inputMode="decimal" placeholder="0.00" disabled={isBusy} {...register("deductionAmount")} />
                </FormField>
            </>
          )}

          {/* Advanced: shared notes, terms & activation */}
          {category === "THAVANAI" ? (
            <>
              <FormField label="Contractual terms" htmlFor="terms" error={errors.terms?.message}>
                <Textarea id="terms" rows={2} placeholder="Agreed conditions, terms, or disclosures…" disabled={isBusy} {...register("terms")} />
              </FormField>
              <FormField label="Internal notes" htmlFor="notes" error={errors.notes?.message}>
                <Textarea id="notes" rows={2} placeholder="Optional administrator notes" disabled={isBusy} {...register("notes")} />
              </FormField>
              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-muted/30 p-3">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-600" disabled={isBusy} {...register("activate")} />
                <span>
                  <span className="block text-sm font-medium">Activate immediately</span>
                  <span className="block text-xs text-muted-foreground">
                    Generates schedule records immediately. Leave unchecked to save as draft.
                  </span>
                </span>
              </label>
            </>
          ) : (
            <FormField label="Notes (Optional)" htmlFor="notes" error={errors.notes?.message}>
              <Textarea
                id="notes"
                rows={2}
                placeholder="Optional surety details, document remarks, or notes"
                disabled={isBusy}
                {...register("notes")}
              />
            </FormField>
          )}
            </div>
          </details>
        </div>

        {/* Schedule Preview Column */}
        <div className="space-y-5 lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="flex items-center justify-between text-base">
                <span>Schedule preview</span>
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full border ${LOAN_CATEGORY_TONES[category ?? "THAVANAI"]}`}>
                  {LOAN_CATEGORY_LABELS[category ?? "THAVANAI"]}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {category === "THAVANAI" && (
                <div>
                  {thavanaiSchedule?.rows && thavanaiSchedule.rows.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground mb-2">
                        {thavanaiSchedule.installmentCount} installments of {formatINR(installmentAmount || "0")} ({(frequency || "WEEKLY").toLowerCase()})
                      </p>
                      <div className="max-h-95 overflow-y-auto space-y-1.5 pr-1 text-xs">
                        {thavanaiSchedule.rows.map((row) => (
                          <div key={row.sequence} className="flex items-center justify-between p-2 rounded-md bg-muted/40">
                            <span className="font-medium">#{row.sequence} · {formatDateISO(row.dueDate)}</span>
                            <span className="font-semibold num">{formatINR(row.scheduledAmount)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground py-6 text-center">
                      Enter repayment amount and installment amount to preview schedule.
                    </p>
                  )}
                </div>
              )}

              {category === "MONTHLY_VATTI" && (
                <div>
                  {monthlyVattiSchedule?.rows && monthlyVattiSchedule.rows.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground mb-2">
                        Monthly interest: {formatINR(calculatedMonthlyInterest ?? "0")} / month ({interestRate}% monthly)
                      </p>
                      <div className="max-h-95 overflow-y-auto space-y-1.5 pr-1 text-xs">
                        {monthlyVattiSchedule.rows.map((row) => (
                          <div key={row.sequence} className="flex items-center justify-between p-2 rounded-md bg-muted/40">
                            <span className="font-medium">Month {row.sequence} · Due {formatDateISO(row.dueDate)}</span>
                            <span className="font-semibold num text-blue-700 dark:text-blue-300">
                              {formatINR(row.scheduledAmount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground py-6 text-center">
                      Enter principal amount and monthly interest rate (%) to preview the monthly interest schedule.
                    </p>
                  )}
                </div>
              )}

              {category === "WEEKLY_RUN_VATI" && (
                <div>
                  {runVatiSchedule?.rows && runVatiSchedule.rows.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground mb-2">
                        {runVatiPerDayRate ? (
                          <>
                            Daily rate: {interestRate}% / day ·{" "}
                            {runVatiFrequency === "DAILY"
                              ? "Daily (1 Day)"
                              : runVatiFrequency === "MONTHLY"
                                ? "Monthly (30 Days)"
                                : "Weekly (7 Days)"}{" "}
                            · {formatINR(runVatiSchedule.rows[0]?.scheduledAmount ?? "0")} per collection
                          </>
                        ) : runVatiFrequency === "DAILY" ? (
                          <>
                            Daily Vatti: {formatINR(calculatedWeeklyInterest ?? "0")} / day · 30-Day Total:{" "}
                            {formatINR(calculatedThirtyDayInterest ?? "0")} ({interestRate}% daily)
                          </>
                        ) : runVatiFrequency === "WEEKLY" ? (
                          <>
                            Weekly Vatti: {formatINR(calculatedWeeklyInterest ?? "0")} / week · 4-Week Total:{" "}
                            {formatINR(calculatedFourWeekInterest ?? "0")} ({interestRate}% weekly)
                          </>
                        ) : (
                          <>
                            Monthly Vatti: {formatINR(calculatedWeeklyInterest ?? "0")} / month ({interestRate}% monthly)
                          </>
                        )}
                      </p>
                      <div className="max-h-95 overflow-y-auto space-y-1.5 pr-1 text-xs">
                        {runVatiSchedule.rows.map((row) => (
                          <div key={row.sequence} className="flex items-center justify-between p-2 rounded-md bg-muted/40">
                            <span className="font-medium">
                              {runVatiFrequency === "DAILY" ? "Day" : runVatiFrequency === "MONTHLY" ? "Month" : "Week"}{" "}
                              {row.sequence} · Due {formatDateISO(row.dueDate)}
                            </span>
                            <span className="font-semibold num text-amber-700 dark:text-amber-300">
                              {formatINR(row.scheduledAmount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground py-6 text-center">
                      Enter principal amount and {runVatiPerDayRate ? "daily" : runVatiFrequency.toLowerCase()} interest rate (%) to preview{" "}
                      {runVatiFrequency.toLowerCase()} interest schedule.
                    </p>
                  )}
                </div>
              )}

              {liveSummaryLine ? (
                <div className="mt-4 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2.5 text-xs font-semibold text-foreground">
                  <span className="num">{liveSummaryLine}</span>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.netDisbursed} />
                </div>
              ) : null}

              <div className="sticky bottom-0 -mx-1 mt-4 flex flex-col-reverse gap-2 border-t border-border/60 bg-card/95 px-1 pt-3 backdrop-blur-sm sm:flex-row">
                {isDialog && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full sm:flex-1"
                    onClick={() => {
                      if (onCancel) onCancel();
                      else router.back();
                    }}
                    disabled={isBusy}
                  >
                    Cancel
                  </Button>
                )}
                <Button type="submit" size="lg" className={isDialog ? "min-h-11 w-full sm:flex-1" : "min-h-11 w-full"} disabled={isBusy}>
                  {isBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {`Creating ${LOAN_CATEGORY_LABELS[category ?? "THAVANAI"]} loan...`}
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      {`Create ${LOAN_CATEGORY_LABELS[category ?? "THAVANAI"]} loan`}
                    </>
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}
