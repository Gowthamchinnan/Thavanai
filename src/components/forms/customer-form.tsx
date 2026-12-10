"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Coins, Loader2, Percent, ReceiptIndianRupee, Save, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { IndianCurrencyInput } from "@/components/ui/indian-currency-input";
import { FormField } from "@/components/forms/form-field";
import { customerInputSchema, type CustomerInput } from "@/lib/validation";
import { createCustomerAction, updateCustomerAction } from "@/app/actions/customers";
import { formatEnabledCategoriesLabel } from "@/lib/loan-permissions";
import {
  INTEREST_METHOD_EXPLANATIONS,
  INTEREST_METHOD_FORM_OPTIONS,
  RUN_VATI_DEFAULT_RATES,
  RUN_VATI_FREQUENCY_OPTIONS,
  RUN_VATI_RATE_HELPERS,
  RUN_VATI_RATE_LABELS,
  VATTI_RATE_HELPER_TEXT,
} from "@/lib/constants";
import { calculateMonthlyInterest } from "@/lib/vatti-engine";
import { calculateWeeklyInterest } from "@/lib/run-vati-engine";
import { D, formatINR, money } from "@/lib/money";

export interface CustomerFormValues {
  id?: string;
  fullName: string;
  mobile: string;
  alternateMobile: string;
  address: string;
  notes: string;
}

function newCustomerIdempotencyKey() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `cus-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function CustomerForm({
  mode,
  customer,
  permissions = { enableThavanai: true, enableMonthlyVatti: true, enableWeeklyRunVati: true },
  onSuccess,
  onCancel,
}: {
  mode: "create" | "edit";
  customer?: CustomerFormValues;
  permissions?: { enableThavanai: boolean; enableMonthlyVatti: boolean; enableWeeklyRunVati: boolean };
  onSuccess?: (id: string) => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const submittingRef = React.useRef(false);
  const [idempotencyKey, setIdempotencyKey] = React.useState(newCustomerIdempotencyKey);

  const defaultInitialCategory: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI" = permissions.enableThavanai
    ? "THAVANAI"
    : permissions.enableMonthlyVatti
      ? "MONTHLY_VATTI"
      : "WEEKLY_RUN_VATI";

  const form = useForm<CustomerInput>({
    resolver: zodResolver(customerInputSchema) as Resolver<CustomerInput>,
    defaultValues: {
      fullName: customer?.fullName ?? "",
      mobile: customer?.mobile ?? "",
      alternateMobile: customer?.alternateMobile ?? "",
      address: customer?.address ?? "",
      notes: customer?.notes ?? "",
      createInitialLoan: false,
      initialLoanCategory: defaultInitialCategory,
      initialNominalAmount: "",
      initialDeductionAmount: "0",
      initialTotalRepayment: "",
      initialInstallmentAmount: "",
      initialFrequency: "WEEKLY",
      initialInterestRate: defaultInitialCategory === "WEEKLY_RUN_VATI" ? "2.0" : "3.0",
      initialInterestType: "FLAT_SIMPLE",
    },
  });

  const { control, register, handleSubmit, setError, watch, setValue, reset, formState } = form;
  const { errors } = formState;

  const createInitialLoan = watch("createInitialLoan");
  const initialCategory = watch("initialLoanCategory");
  const initialNominalAmount = watch("initialNominalAmount");
  const initialDeductionAmount = watch("initialDeductionAmount");
  const initialFrequency = watch("initialFrequency");
  const initialInterestRate = watch("initialInterestRate");
  const initialInterestType = watch("initialInterestType");
  const interestRateEditedRef = React.useRef(false);
  const runVatiFrequency: "DAILY" | "WEEKLY" | "MONTHLY" =
    initialFrequency === "DAILY" || initialFrequency === "WEEKLY" || initialFrequency === "MONTHLY"
      ? initialFrequency
      : "WEEKLY";

  const initialNetDisbursed = React.useMemo(() => {
    if (!initialNominalAmount || !/^\d{1,11}(\.\d{1,2})?$/.test(initialNominalAmount.trim())) return null;
    const nom = D(initialNominalAmount);
    const dedStr = initialDeductionAmount?.trim() || "0";
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(dedStr)) return null;
    const ded = D(dedStr);
    if (nom.lte(0) || ded.gte(nom)) return null;
    return money(nom.minus(ded));
  }, [initialNominalAmount, initialDeductionAmount]);

  const initialPeriodicInterest = React.useMemo(() => {
    if (!initialNominalAmount || !initialInterestRate || Number(initialInterestRate) <= 0) return null;
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(initialNominalAmount.trim())) return null;
    if (initialCategory === "MONTHLY_VATTI") {
      return calculateMonthlyInterest({
        principal: initialNominalAmount,
        rate: initialInterestRate,
        method: initialInterestType,
      });
    }
    if (initialCategory === "WEEKLY_RUN_VATI") {
      return calculateWeeklyInterest({
        principal: initialNominalAmount,
        rate: initialInterestRate,
        method: initialInterestType,
      });
    }
    return null;
  }, [initialCategory, initialNominalAmount, initialInterestRate, initialInterestType]);

  React.useEffect(() => {
    if (createInitialLoan && initialCategory === "THAVANAI") {
      setValue("initialTotalRepayment", initialNominalAmount ?? "");
    }
  }, [createInitialLoan, initialCategory, initialNominalAmount, setValue]);

  async function onSubmit(values: CustomerInput) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setFormError(null);

    try {
      const payload: CustomerInput = mode === "create" ? { ...values, idempotencyKey } : { ...values };

      const result =
        mode === "create"
          ? await createCustomerAction(payload)
          : await updateCustomerAction(customer?.id ?? "", payload);

      if (!result.ok) {
        const message = result.message || "Could not save the customer. Please try again.";
        setFormError(message);
        toast.error(message);
        if (result.fieldErrors) {
          for (const [key, fieldMessage] of Object.entries(result.fieldErrors)) {
            setError(key as keyof CustomerInput, { message: fieldMessage });
          }
        }
        return;
      }

      toast.success(result.message ?? (mode === "create" ? "Customer created successfully" : "Customer updated successfully"));
      if (mode === "create") {
        reset();
        setIdempotencyKey(newCustomerIdempotencyKey());
      }
      if (onSuccess && result.id) {
        onSuccess(result.id);
      } else if (result.id) {
        window.location.assign(`/customers/${result.id}`);
        return;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save the customer. Please try again.";
      setFormError(message);
      toast.error(message);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const onInvalid = (fieldErrors: Record<string, { message?: string }>) => {
    const firstKey = Object.keys(fieldErrors)[0];
    const message = fieldErrors[firstKey]?.message || "Please check the highlighted fields.";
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
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label="Full name" htmlFor="fullName" error={errors.fullName?.message} required>
          <Input id="fullName" autoComplete="name" placeholder="e.g. Sivaprabhu" disabled={isBusy} {...register("fullName")} />
        </FormField>
        <FormField
          label="Mobile number"
          htmlFor="mobile"
          error={errors.mobile?.message}
          hint="10-digit Indian mobile number, used for WhatsApp prefills."
          required
        >
          <Input id="mobile" inputMode="tel" autoComplete="tel" placeholder="98765 43210" disabled={isBusy} {...register("mobile")} />
        </FormField>
        <FormField label="Alternate mobile" htmlFor="alternateMobile" error={errors.alternateMobile?.message}>
          <Input id="alternateMobile" inputMode="tel" placeholder="Optional" disabled={isBusy} {...register("alternateMobile")} />
        </FormField>
        <FormField label="Address" htmlFor="address" error={errors.address?.message} className="sm:col-span-2">
          <Textarea id="address" rows={2} placeholder="Optional residential or shop address" disabled={isBusy} {...register("address")} />
        </FormField>
        <FormField
          label="Internal notes"
          htmlFor="notes"
          error={errors.notes?.message}
          hint="Visible only to the administrator."
          className="sm:col-span-2"
        >
          <Textarea id="notes" rows={2} placeholder="Optional notes about this customer" disabled={isBusy} {...register("notes")} />
        </FormField>
      </div>

      {mode === "create" && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-teal-600 rounded"
              disabled={isBusy}
              {...register("createInitialLoan")}
            />
            <div>
              <span className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-teal-600" /> Create first loan immediately
              </span>
              <span className="block text-xs text-muted-foreground mt-0.5">
                Optionally disburse an initial {formatEnabledCategoriesLabel(permissions, "or")} loan right now.
              </span>
            </div>
          </label>

          {createInitialLoan && (
            <div className="pt-3 border-t border-border space-y-4">
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Select Loan Category
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {permissions.enableThavanai ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border text-left text-xs font-medium transition-all ${
                        initialCategory === "THAVANAI"
                          ? "border-teal-500 bg-teal-50/70 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200"
                          : "border-border hover:bg-muted"
                      }`}
                      onClick={() => setValue("initialLoanCategory", "THAVANAI")}
                    >
                      <ReceiptIndianRupee className="h-4 w-4 text-teal-600" /> Thavanai
                    </button>
                  ) : null}
                  {permissions.enableMonthlyVatti ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border text-left text-xs font-medium transition-all ${
                        initialCategory === "MONTHLY_VATTI"
                          ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200"
                          : "border-border hover:bg-muted"
                      }`}
                      onClick={() => {
                        setValue("initialLoanCategory", "MONTHLY_VATTI");
                        if (!interestRateEditedRef.current || !initialInterestRate || initialInterestRate === "2.0") {
                          setValue("initialInterestRate", "3.0");
                        }
                      }}
                    >
                      <Percent className="h-4 w-4 text-blue-600" /> Vatti
                    </button>
                  ) : null}
                  {permissions.enableWeeklyRunVati ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border text-left text-xs font-medium transition-all ${
                        initialCategory === "WEEKLY_RUN_VATI"
                          ? "border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200"
                          : "border-border hover:bg-muted"
                      }`}
                      onClick={() => {
                        setValue("initialLoanCategory", "WEEKLY_RUN_VATI");
                        if (!interestRateEditedRef.current || !initialInterestRate || initialInterestRate === "3.0") {
                          setValue("initialInterestRate", RUN_VATI_DEFAULT_RATES[runVatiFrequency]);
                        }
                      }}
                    >
                      <Coins className="h-4 w-4 text-amber-600" /> Run Vati
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Principal / Loan amount (INR)" htmlFor="initialNominalAmount" error={errors.initialNominalAmount?.message}>
                  <Controller
                    control={control}
                    name="initialNominalAmount"
                    render={({ field }) => (
                      <IndianCurrencyInput
                        id="initialNominalAmount"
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
                <FormField label="Upfront deduction (INR)" htmlFor="initialDeductionAmount" error={errors.initialDeductionAmount?.message}>
                  <Input id="initialDeductionAmount" inputMode="decimal" placeholder="0.00" disabled={isBusy} {...register("initialDeductionAmount")} />
                </FormField>

                {initialCategory === "THAVANAI" ? (
                  <>
                    <FormField
                      label="Contractual total repayment (INR)"
                      htmlFor="initialTotalRepayment"
                      hint="Repayment amount is automatically fixed to the loan amount."
                    >
                      <Input
                        id="initialTotalRepayment"
                        inputMode="decimal"
                        placeholder="30000.00"
                        readOnly
                        tabIndex={-1}
                        className="bg-muted/50 num cursor-not-allowed"
                        aria-readonly="true"
                        {...register("initialTotalRepayment")}
                      />
                    </FormField>
                    <FormField label="Installment amount (INR)" htmlFor="initialInstallmentAmount" error={errors.initialInstallmentAmount?.message}>
                      <Input id="initialInstallmentAmount" inputMode="decimal" placeholder="1500.00" disabled={isBusy} {...register("initialInstallmentAmount")} />
                    </FormField>
                    <FormField label="Frequency" htmlFor="initialFrequency" error={errors.initialFrequency?.message}>
                      <SelectNative id="initialFrequency" disabled={isBusy} {...register("initialFrequency")}>
                        <option value="DAILY">Daily</option>
                        <option value="WEEKLY">Weekly</option>
                        <option value="MONTHLY">Monthly</option>
                      </SelectNative>
                    </FormField>
                  </>
                ) : (
                  <>
                    {initialCategory === "WEEKLY_RUN_VATI" && (
                      <FormField
                        label="Run Vati Collection Frequency"
                        htmlFor="initialRunVatiFrequency"
                        error={errors.initialFrequency?.message}
                        className="sm:col-span-2"
                      >
                        <SelectNative
                          id="initialRunVatiFrequency"
                          disabled={isBusy}
                          value={runVatiFrequency}
                          onChange={(e) => {
                            const nextFreq = e.target.value as "DAILY" | "WEEKLY" | "MONTHLY";
                            setValue("initialFrequency", nextFreq);
                            if (
                              !interestRateEditedRef.current ||
                              !initialInterestRate ||
                              Object.values(RUN_VATI_DEFAULT_RATES).includes(initialInterestRate.trim())
                            ) {
                              setValue("initialInterestRate", RUN_VATI_DEFAULT_RATES[nextFreq]);
                            }
                          }}
                        >
                          <option value="DAILY">{RUN_VATI_FREQUENCY_OPTIONS.DAILY}</option>
                          <option value="WEEKLY">{RUN_VATI_FREQUENCY_OPTIONS.WEEKLY}</option>
                          <option value="MONTHLY">{RUN_VATI_FREQUENCY_OPTIONS.MONTHLY}</option>
                        </SelectNative>
                      </FormField>
                    )}
                    <FormField
                      label={
                        initialCategory === "MONTHLY_VATTI"
                          ? "Monthly interest rate (% / ₹ per ₹100)"
                          : RUN_VATI_RATE_LABELS[runVatiFrequency]
                      }
                      htmlFor="initialInterestRate"
                      error={errors.initialInterestRate?.message}
                      hint={
                        initialCategory === "MONTHLY_VATTI"
                          ? VATTI_RATE_HELPER_TEXT
                          : RUN_VATI_RATE_HELPERS[runVatiFrequency]
                      }
                      className="sm:col-span-2"
                    >
                      <Input
                        id="initialInterestRate"
                        inputMode="decimal"
                        placeholder={
                          initialCategory === "MONTHLY_VATTI"
                            ? "e.g. 3.0"
                            : `e.g. ${RUN_VATI_DEFAULT_RATES[runVatiFrequency]}`
                        }
                        disabled={isBusy}
                        {...register("initialInterestRate", {
                          onChange: () => {
                            interestRateEditedRef.current = true;
                          },
                        })}
                      />
                    </FormField>
                    <FormField
                      label="Calculation method"
                      htmlFor="initialInterestType"
                      hint={INTEREST_METHOD_EXPLANATIONS[initialInterestType ?? "FLAT_SIMPLE"]}
                    >
                      <SelectNative id="initialInterestType" disabled={isBusy} {...register("initialInterestType")}>
                        <option value="FLAT_SIMPLE">{INTEREST_METHOD_FORM_OPTIONS.FLAT_SIMPLE}</option>
                        <option value="REDUCING_BALANCE">{INTEREST_METHOD_FORM_OPTIONS.REDUCING_BALANCE}</option>
                      </SelectNative>
                    </FormField>
                    <FormField label="Actual cash disbursed" hint="Principal minus upfront deduction.">
                      <Input
                        value={initialNetDisbursed ? formatINR(initialNetDisbursed) : "—"}
                        readOnly
                        tabIndex={-1}
                        className="bg-muted/50 num"
                      />
                    </FormField>
                    {initialPeriodicInterest ? (
                      <div className="sm:col-span-2 rounded-lg border border-border bg-muted/35 px-3.5 py-2.5 text-xs">
                        {initialCategory === "MONTHLY_VATTI" ? (
                          <p className="num font-semibold text-foreground">
                            Monthly Vatti: {formatINR(initialPeriodicInterest)} / month (₹{initialInterestRate} per ₹100)
                          </p>
                        ) : runVatiFrequency === "DAILY" ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="num font-semibold text-foreground">
                              Daily Vatti: {formatINR(initialPeriodicInterest)} / day
                            </p>
                            <p className="num font-semibold text-amber-800 dark:text-amber-300">
                              30-Day (Monthly) Equivalent: {formatINR(D(initialPeriodicInterest).times(30))}
                            </p>
                          </div>
                        ) : runVatiFrequency === "WEEKLY" ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="num font-semibold text-foreground">
                              Weekly Vatti: {formatINR(initialPeriodicInterest)} / week
                            </p>
                            <p className="num font-semibold text-amber-800 dark:text-amber-300">
                              4-Week (Monthly) Equivalent: {formatINR(D(initialPeriodicInterest).times(4))}
                            </p>
                          </div>
                        ) : (
                          <p className="num font-semibold text-foreground">
                            Monthly Vatti: {formatINR(initialPeriodicInterest)} / month (₹{initialInterestRate} per ₹100)
                          </p>
                        )}
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="sticky bottom-0 -mx-1 flex flex-col-reverse gap-2 border-t border-border/60 bg-card/95 px-1 pt-3 backdrop-blur-sm sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full sm:w-auto"
          onClick={() => {
            if (onCancel) onCancel();
            else router.back();
          }}
          disabled={isBusy}
        >
          Cancel
        </Button>
        <Button type="submit" className="min-h-11 w-full sm:w-auto" disabled={isBusy}>
          {isBusy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {mode === "create" ? "Creating customer..." : "Saving..."}
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              {mode === "create" ? "Create customer" : "Save changes"}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
