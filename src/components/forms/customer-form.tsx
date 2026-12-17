"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, Loader2, Save, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { customerInputSchema, type CustomerInput } from "@/lib/validation";
import { checkCustomerNameAction, createCustomerAction, updateCustomerAction } from "@/app/actions/customers";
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

type CustomerNameMatch = { id: string; fullName: string; maskedMobile: string; area: string };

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

  const { register, handleSubmit, setError, reset, setValue, watch, formState } = form;
  const { errors } = formState;
  const createInitialLoan = watch("createInitialLoan");
  const fullName = watch("fullName");
  const [nameMatches, setNameMatches] = React.useState<CustomerNameMatch[]>([]);
  const [checkingName, setCheckingName] = React.useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = React.useState(false);
  const nameCheckSeq = React.useRef(0);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const hasAdvancedError = ADVANCED_FIELD_KEYS.some((key) => Boolean(errors[key]));
  React.useEffect(() => {
    if (hasAdvancedError) setAdvancedOpen(true);
  }, [hasAdvancedError]);

  const runNameCheck = React.useCallback(
    async (rawName: string) => {
      const name = rawName.trim();
      if (name.length < 2) {
        setNameMatches([]);
        return;
      }
      const seq = ++nameCheckSeq.current;
      setCheckingName(true);
      try {
        const result = await checkCustomerNameAction(name, customer?.id);
        if (seq !== nameCheckSeq.current) return;
        setNameMatches(result.ok ? result.matches : []);
      } finally {
        if (seq === nameCheckSeq.current) setCheckingName(false);
      }
    },
    [customer?.id],
  );

  // Debounced duplicate-name lookup while typing (also runs on mount in edit mode).
  React.useEffect(() => {
    setConfirmDuplicate(false);
    const timer = setTimeout(() => void runNameCheck(fullName ?? ""), 400);
    return () => clearTimeout(timer);
  }, [fullName, runNameCheck]);

  const duplicateSuggestions = React.useMemo(() => {
    if (nameMatches.length === 0) return [];
    const base = (fullName ?? "").trim();
    if (!base) return [];
    const area = nameMatches[0]!.area;
    const areaWord = area !== "No area" ? area.split(" ")[0] : null;
    const values = [
      areaWord ? `${base} (${areaWord})` : `${base} (Shop)`,
      `${base} (Shop)`,
      `${base} (Home)`,
    ];
    return values.filter((value, index) => values.indexOf(value) === index);
  }, [nameMatches, fullName]);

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
              confirmDuplicateName: confirmDuplicate,
            }
          : {
              fullName: values.fullName,
              mobile: values.mobile,
              alternateMobile: values.alternateMobile,
              address: values.address,
              notes: values.notes,
              confirmDuplicateName: confirmDuplicate,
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
        setNameMatches([]);
        setConfirmDuplicate(false);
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
          <Input
            id="fullName"
            autoComplete="name"
            placeholder="e.g. Sivaprabhu"
            disabled={isBusy}
            {...register("fullName", { onBlur: (event) => void runNameCheck(event.target.value) })}
          />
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

      {checkingName ? <p className="text-xs text-muted-foreground">Checking existing customers…</p> : null}

      {nameMatches.length > 0 ? (
        <div className="space-y-3">
          <div
            role="alert"
            className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <p className="font-medium">
              {nameMatches.length === 1
                ? "An active customer with this name already exists:"
                : `${nameMatches.length} active customers already use this name:`}
            </p>
            <ul className="mt-1 space-y-0.5">
              {nameMatches.map((match) => (
                <li key={match.id}>
                  <Link href={`/customers/${match.id}`} className="font-semibold underline">
                    {match.fullName}
                  </Link>{" "}
                  · {match.maskedMobile} · {match.area}
                </li>
              ))}
            </ul>
            <p className="mt-1.5">
              Same person? You can still save. Different person? Add an initial or nickname so collections are not mixed up.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {duplicateSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setValue("fullName", suggestion, { shouldDirty: true, shouldValidate: true })}
                  className="min-h-11 rounded-full border border-amber-400/60 bg-background/60 px-3 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:text-amber-200 dark:hover:bg-amber-900/40"
                >
                  {suggestion}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setValue("fullName", `${(fullName ?? "").trim()} `, { shouldDirty: true });
                  document.getElementById("fullName")?.focus();
                }}
                className="min-h-11 rounded-full border border-amber-400/60 bg-background/60 px-3 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:text-amber-200 dark:hover:bg-amber-900/40"
              >
                + Initial
              </button>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-amber-300/70 bg-amber-50/60 p-3 dark:border-amber-800/60 dark:bg-amber-950/30">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-amber-600"
              checked={confirmDuplicate}
              onChange={(event) => setConfirmDuplicate(event.target.checked)}
            />
            <span className="text-xs">
              <span className="block font-medium text-foreground">Save anyway with the same name</span>
              <span className="block text-muted-foreground">
                Only if this is the same person or you added a distinguishing initial/nickname.
              </span>
            </span>
          </label>
        </div>
      ) : null}

      <details
        open={advancedOpen}
        onToggle={(event) => setAdvancedOpen((event.currentTarget as HTMLDetailsElement).open)}
        className="card-surface px-4"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 py-2 text-sm font-semibold text-[#072422] dark:text-[#F0EDE5]">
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
        <Button
          type="submit"
          size="lg"
          className="min-h-11 w-full sm:w-auto"
          disabled={isBusy || (nameMatches.length > 0 && !confirmDuplicate)}
        >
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
