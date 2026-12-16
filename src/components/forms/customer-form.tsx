"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, Loader2, Save, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { customerInputSchema, type CustomerInput } from "@/lib/validation";
import { createCustomerAction, updateCustomerAction } from "@/app/actions/customers";
import { formatEnabledCategoriesLabel } from "@/lib/loan-permissions";

export interface CustomerFormValues {
  id?: string;
  fullName: string;
  mobile: string;
  alternateMobile: string;
  address: string;
  notes: string;
}

export interface CreatedCustomerSummary {
  id: string;
  code: string;
  fullName: string;
  mobile: string;
}

export interface CustomerFormSuccessMeta {
  openLoanModal?: boolean;
  customer?: CreatedCustomerSummary;
}

function newCustomerIdempotencyKey() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `cus-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Fields tucked inside the Advanced Options group; they auto-open on error. */
const ADVANCED_FIELD_KEYS: (keyof CustomerInput)[] = ["alternateMobile", "address", "notes"];

const customerFieldResolver = zodResolver(customerInputSchema) as Resolver<CustomerInput>;

/**
 * The first loan is collected in the LoanCreateDialog opened right after the
 * customer is saved, so this form must not block on initial-loan field
 * validation (those fields are intentionally not rendered here).
 */
const customerFormResolver: Resolver<CustomerInput> = (values, context, options) =>
  customerFieldResolver({ ...values, createInitialLoan: false }, context, options);

function extractCustomerCode(message?: string): string {
  const match = message?.match(/Customer\s+([A-Z0-9-]+)\s+created/i);
  return match?.[1] ?? "NEW";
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
  onSuccess?: (id: string, meta?: CustomerFormSuccessMeta) => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const submittingRef = React.useRef(false);
  const [idempotencyKey, setIdempotencyKey] = React.useState(newCustomerIdempotencyKey);

  const form = useForm<CustomerInput>({
    resolver: customerFormResolver,
    defaultValues: {
      fullName: customer?.fullName ?? "",
      mobile: customer?.mobile ?? "",
      alternateMobile: customer?.alternateMobile ?? "",
      address: customer?.address ?? "",
      notes: customer?.notes ?? "",
      createInitialLoan: false,
    },
  });

  const { register, handleSubmit, setError, reset, watch, formState } = form;
  const { errors } = formState;
  const createInitialLoan = watch("createInitialLoan");
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const hasAdvancedError = ADVANCED_FIELD_KEYS.some((key) => Boolean(errors[key]));
  React.useEffect(() => {
    if (hasAdvancedError) setAdvancedOpen(true);
  }, [hasAdvancedError]);

  async function onSubmit(values: CustomerInput) {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setFormError(null);

    try {
      const wantsImmediateLoan = mode === "create" && Boolean(values.createInitialLoan);
      const payload: CustomerInput =
        mode === "create"
          ? {
              fullName: values.fullName,
              mobile: values.mobile,
              alternateMobile: values.alternateMobile,
              address: values.address,
              notes: values.notes,
              createInitialLoan: false,
              idempotencyKey,
            }
          : {
              fullName: values.fullName,
              mobile: values.mobile,
              alternateMobile: values.alternateMobile,
              address: values.address,
              notes: values.notes,
            };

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

      const createdSummary: CreatedCustomerSummary | undefined = result.id
        ? {
            id: result.id,
            code: extractCustomerCode(result.message),
            fullName: values.fullName.trim(),
            mobile: values.mobile.trim(),
          }
        : undefined;

      toast.success(
        result.message ?? (mode === "create" ? "Customer created successfully" : "Customer updated successfully"),
      );
      if (mode === "create") {
        reset();
        setIdempotencyKey(newCustomerIdempotencyKey());
      }
      if (onSuccess && result.id) {
        onSuccess(result.id, { openLoanModal: wantsImmediateLoan, customer: createdSummary });
      } else if (result.id) {
        window.location.assign(wantsImmediateLoan ? `/loans/new?customerId=${result.id}` : `/customers/${result.id}`);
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
    if (ADVANCED_FIELD_KEYS.some((key) => key in fieldErrors)) setAdvancedOpen(true);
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
      <div className="grid gap-3 sm:grid-cols-2">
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
      </div>

      <details
        open={advancedOpen}
        onToggle={(event) => setAdvancedOpen((event.currentTarget as HTMLDetailsElement).open)}
        className="card-surface px-4"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
          Advanced Options
          <ChevronDown className="details-chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform" />
        </summary>
        <div className="border-t border-border pb-4 pt-3">
          <div className="grid gap-3 sm:grid-cols-2">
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
        </div>
      </details>

      {mode === "create" && (
        <div className="rounded-xl border border-border bg-card p-4">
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
                Save this customer and immediately open the {formatEnabledCategoriesLabel(permissions, "or")} loan form with full schedule &amp; rate options.
              </span>
            </div>
          </label>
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
        <Button type="submit" size="lg" className="min-h-11 w-full sm:w-auto" disabled={isBusy}>
          {isBusy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {mode === "create" ? "Creating customer..." : "Saving..."}
            </>
          ) : (
            <>
              <Save className="h-4 w-4" />
              {mode === "create"
                ? createInitialLoan
                  ? "Save & Create Loan"
                  : "Create customer"
                : "Save changes"}
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
