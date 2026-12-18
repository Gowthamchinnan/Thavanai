"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  History,
  Loader2,
  Lock,
  Pencil,
  ReceiptIndianRupee,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { IndianCurrencyInput } from "@/components/ui/indian-currency-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField } from "@/components/forms/form-field";
import { LoanCategoryBadge, LoanStatusBadge, PaymentStatusBadge } from "@/components/shared/status-badge";
import {
  FREQUENCY_LABELS,
  INTEREST_METHOD_EXPLANATIONS,
  INTEREST_METHOD_FORM_OPTIONS,
  LOAN_CATEGORY_LABELS,
  PAYMENT_MODE_LABELS,
  RUN_VATI_DEFAULT_RATES,
  RUN_VATI_FREQUENCY_OPTIONS,
  RUN_VATI_RATE_HELPERS,
  RUN_VATI_RATE_LABELS,
  VATTI_RATE_HELPER_TEXT,
} from "@/lib/constants";
import { formatDateISO, type ISODate } from "@/lib/dates";
import { D, formatINR, money } from "@/lib/money";
import { buildSchedule } from "@/lib/schedule";
import { buildMonthlyInterestSchedule } from "@/lib/vatti-engine";
import { buildWeeklyInterestSchedule } from "@/lib/run-vati-engine";
import { updateCustomerAction } from "@/app/actions/customers";
import { updateLoanAction } from "@/app/actions/loans";
import { correctPaymentAction } from "@/app/actions/payments";
import type {
  EntryAuditLogRow,
  EntryCustomerRow,
  EntryLoanRow,
  EntryPaymentRow,
} from "@/lib/services/entries";

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  CUSTOMER_UPDATED: "Customer Updated",
  LOAN_UPDATED: "Loan Terms Corrected",
  LOAN_METADATA_UPDATED: "Loan Dates / Notes Updated",
  LOAN_WRITTEN_OFF: "Loan Closed",
  LOAN_DELETED: "Loan Deleted",
  PAYMENT_RECORDED: "Payment Recorded",
  PAYMENT_VOIDED: "Payment Voided",
  PAYMENT_CORRECTED: "Payment Corrected",
};

interface DiffLine {
  label: string;
  before: string;
  after: string;
}

function moneyEditableInit(val: string): string {
  if (!val) return "";
  return val.endsWith(".00") ? val.slice(0, -3) : val;
}

export function CustomerEditDialog({
  customer,
  onClose,
  onSaved,
}: {
  customer: EntryCustomerRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [fullName, setFullName] = React.useState(customer.fullName);
  const [mobile, setMobile] = React.useState(customer.mobile);
  const [alternateMobile, setAlternateMobile] = React.useState(customer.alternateMobile ?? "");
  const [address, setAddress] = React.useState(customer.address ?? "");
  const [notes, setNotes] = React.useState(customer.notes ?? "");
  const [reason, setReason] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  const changes: DiffLine[] = React.useMemo(() => {
    const out: DiffLine[] = [];
    if (fullName.trim() !== customer.fullName) {
      out.push({ label: "Customer name", before: customer.fullName, after: fullName.trim() || "—" });
    }
    if (mobile.trim() !== customer.mobile) {
      out.push({ label: "Phone number", before: customer.mobile, after: mobile.trim() || "—" });
    }
    if ((alternateMobile.trim() || "") !== (customer.alternateMobile ?? "")) {
      out.push({
        label: "Alternate phone",
        before: customer.alternateMobile ?? "—",
        after: alternateMobile.trim() || "—",
      });
    }
    if ((address.trim() || "") !== (customer.address ?? "")) {
      out.push({ label: "Address", before: customer.address ?? "—", after: address.trim() || "—" });
    }
    if ((notes.trim() || "") !== (customer.notes ?? "")) {
      out.push({ label: "Notes", before: customer.notes ?? "—", after: notes.trim() || "—" });
    }
    return out;
  }, [fullName, mobile, alternateMobile, address, notes, customer]);

  function handleReview(e: React.FormEvent) {
    e.preventDefault();
    if (changes.length === 0) {
      toast.error("No customer details were changed.");
      return;
    }
    if (fullName.trim().length < 2) {
      toast.error("Please enter a valid customer name.");
      return;
    }
    setConfirming(true);
  }

  async function handleConfirmSave() {
    setPending(true);
    try {
      const res = await updateCustomerAction(customer.id, {
        fullName,
        mobile,
        alternateMobile,
        address,
        notes,
        reason,
      });
      if (!res.ok) {
        toast.error(res.message);
        setConfirming(false);
        return;
      }
      toast.success(res.message ?? "Customer details updated.");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update customer.");
      setConfirming(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{confirming ? "Confirm Customer Update" : `Edit Customer · ${customer.fullName}`}</DialogTitle>
          <DialogDescription>
            Customer ID: <span className="num font-medium text-foreground">{customer.code}</span> · All edits are
            saved in audit history.
          </DialogDescription>
        </DialogHeader>

        {confirming ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs space-y-2">
              <p className="font-medium text-foreground">Please review these changes before saving:</p>
              <div className="space-y-1.5">
                {changes.map((c) => (
                  <div key={c.label} className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-muted-foreground">{c.label}:</span>
                    <span className="line-through text-muted-foreground">{c.before}</span>
                    <ArrowRight className="h-3 w-3 text-muted-foreground" />
                    <span className="font-semibold text-foreground">{c.after}</span>
                  </div>
                ))}
              </div>
              {reason.trim() ? (
                <p className="border-t border-border/60 pt-2 text-muted-foreground">
                  Reason: <span className="text-foreground">{reason.trim()}</span>
                </p>
              ) : null}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
                Back to edit
              </Button>
              <Button type="button" size="lg" onClick={handleConfirmSave} disabled={pending}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Confirm &amp; save
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleReview} className="space-y-3">
            <FormField label="Customer name" htmlFor="edit-cust-name" required>
              <Input id="edit-cust-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Phone number" htmlFor="edit-cust-mobile" required>
                <Input id="edit-cust-mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} required />
              </FormField>
              <FormField label="Alternate phone" htmlFor="edit-cust-alt">
                <Input id="edit-cust-alt" value={alternateMobile} onChange={(e) => setAlternateMobile(e.target.value)} />
              </FormField>
            </div>
            <FormField label="Address" htmlFor="edit-cust-address">
              <Textarea id="edit-cust-address" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
            </FormField>
            <FormField label="Notes" htmlFor="edit-cust-notes">
              <Textarea id="edit-cust-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
            <FormField label="Reason for update (recommended)" htmlFor="edit-cust-reason">
              <Input
                id="edit-cust-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Customer updated phone number"
              />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="lg" disabled={changes.length === 0}>
                Review changes
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function CustomerRecordsDialog({
  customer,
  loans,
  payments,
  onClose,
  onEditCustomer,
  onEditLoan,
  onCorrectPayment,
  onViewHistory,
}: {
  customer: EntryCustomerRow;
  loans: EntryLoanRow[];
  payments: EntryPaymentRow[];
  onClose: () => void;
  onEditCustomer: (customer: EntryCustomerRow) => void;
  onEditLoan: (loan: EntryLoanRow) => void;
  onCorrectPayment: (payment: EntryPaymentRow) => void;
  onViewHistory: (target: { entityType: "Customer" | "Loan" | "Payment"; entityId: string; title: string }) => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle>{customer.fullName}</DialogTitle>
              <DialogDescription>
                Customer ID: <span className="num font-medium text-foreground">{customer.code}</span> ·{" "}
                <span className="num">{customer.mobile}</span>
                {customer.alternateMobile ? ` · Alt: ${customer.alternateMobile}` : ""}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-1.5">
              <Button type="button" variant="outline" size="sm" onClick={() => onEditCustomer(customer)}>
                <Pencil className="h-3.5 w-3.5" /> Edit Customer
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  onViewHistory({
                    entityType: "Customer",
                    entityId: customer.id,
                    title: `${customer.fullName} (${customer.code})`,
                  })
                }
              >
                <History className="h-3.5 w-3.5" /> History
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Balance Strip */}
        <div className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-muted/30 text-xs">
          <div className="px-3 py-2.5">
            <p className="text-xs text-muted-foreground">Total Loan Amount</p>
            <p className="num mt-0.5 font-semibold text-foreground">{formatINR(customer.totalLoanAmount)}</p>
          </div>
          <div className="px-3 py-2.5">
            <p className="text-xs text-muted-foreground">Already Received</p>
            <p className="num mt-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
              {formatINR(customer.totalReceived)}
            </p>
          </div>
          <div className="px-3 py-2.5">
            <p className="text-xs text-muted-foreground">Active Remaining</p>
            <p className="num mt-0.5 font-semibold text-primary">{formatINR(customer.totalRemaining)}</p>
          </div>
        </div>

        {/* Associated Loans */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Wallet className="h-4 w-4 text-primary" /> Associated Loans ({loans.length})
            </h3>
            <Button asChild variant="ghost" size="sm">
              <Link href={`/customers/${customer.id}`}>Open full profile</Link>
            </Button>
          </div>
          {loans.length === 0 ? (
            <p className="rounded-lg border border-border px-4 py-4 text-center text-xs text-muted-foreground">
              No loans created for this customer yet.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {loans.map((loan) => (
                <div key={loan.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link href={`/loans/${loan.id}`} className="num font-semibold text-foreground hover:underline">
                        {loan.reference}
                      </Link>
                      <LoanCategoryBadge category={loan.category} />
                      <LoanStatusBadge status={loan.status} />
                    </div>
                    <p className="text-muted-foreground">
                      Original: <span className="num font-medium text-foreground">{formatINR(loan.nominalAmount)}</span> ·
                      Received: <span className="num font-medium text-emerald-700 dark:text-emerald-400">{formatINR(loan.receivedAmount)}</span> ·
                      Remaining: <span className="num font-semibold text-primary">{formatINR(loan.remainingAmount)}</span> ·
                      Start: {formatDateISO(loan.startDate)}
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => onEditLoan(loan)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit Loan
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Associated Payment History */}
        <div className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <ReceiptIndianRupee className="h-4 w-4 text-primary" /> Payment History ({payments.length})
          </h3>
          {payments.length === 0 ? (
            <p className="rounded-lg border border-border px-4 py-4 text-center text-xs text-muted-foreground">
              No payments recorded for this customer yet.
            </p>
          ) : (
            <div className="max-h-60 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {payments.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link href={`/payments/${p.id}`} className="num font-semibold text-foreground hover:underline">
                        {p.receiptNumber}
                      </Link>
                      <PaymentStatusBadge status={p.status} />
                      <span className="text-muted-foreground">· {p.loanReference}</span>
                    </div>
                    <p className="text-muted-foreground">
                      <span className={`num font-semibold text-foreground ${p.status === "VOIDED" ? "line-through" : ""}`}>
                        {formatINR(p.amount)}
                      </span>{" "}
                      ({PAYMENT_MODE_LABELS[p.mode] ?? p.mode}) · {p.paidAtDisplay}
                    </p>
                  </div>
                  {p.status === "POSTED" ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => onCorrectPayment(p)}>
                      <Pencil className="h-3.5 w-3.5" /> Correct Payment
                    </Button>
                  ) : (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/payments/${p.id}`}>View</Link>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function LoanEditDialog({
  loan,
  onClose,
  onSaved,
}: {
  loan: EntryLoanRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const locked = loan.status === "CANCELLED" || loan.status === "WRITTEN_OFF";
  const isThavanai = loan.category === "THAVANAI";
  const isRunVati = loan.category === "WEEKLY_RUN_VATI";

  const [nominalAmount, setNominalAmount] = React.useState(() => moneyEditableInit(loan.nominalAmount));
  const [deductionAmount, setDeductionAmount] = React.useState(() => moneyEditableInit(loan.deductionAmount) || "0");
  const [installmentAmount, setInstallmentAmount] = React.useState(() => moneyEditableInit(loan.installmentAmount));
  const [installmentCount, setInstallmentCount] = React.useState(() => String(loan.installmentCount));
  const [countManuallyEdited, setCountManuallyEdited] = React.useState(false);
  const [frequency, setFrequency] = React.useState(loan.frequency);
  const [firstDueDate, setFirstDueDate] = React.useState(loan.firstDueDate);
  const [startDate, setStartDate] = React.useState(loan.startDate);
  const [disbursementDate, setDisbursementDate] = React.useState(loan.disbursementDate);
  const [interestRate, setInterestRate] = React.useState(loan.interestRate);
  const interestRateEditedRef = React.useRef(false);
  const [interestType, setInterestType] = React.useState(loan.interestType);
  const [collectionDay, setCollectionDay] = React.useState(loan.collectionDay);
  const runVatiFrequency: "DAILY" | "WEEKLY" | "MONTHLY" =
    frequency === "DAILY" || frequency === "WEEKLY" || frequency === "MONTHLY" ? frequency : "WEEKLY";
  const maturityDate = loan.maturityDate;
  const [notes, setNotes] = React.useState(loan.notes);
  const [terms, setTerms] = React.useState(loan.terms);
  const [reason, setReason] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  // Live preview of recalculated schedule when unlocked
  const schedulePreview = React.useMemo(() => {
    if (locked) return null;
    try {
      const nom = D(nominalAmount || "0");
      const ded = D(deductionAmount || "0");
      if (nom.lte(0) || ded.lt(0) || ded.gte(nom)) {
        return { ok: false as const, error: "Upfront deduction must be less than the loan amount." };
      }
      if (isThavanai && D(loan.receivedAmount).gt(nom)) {
        return {
          ok: false as const,
          error: `Loan amount cannot be less than ${formatINR(loan.receivedAmount)} already received.`,
        };
      }
      if (!isThavanai && D(loan.principalPaid).gt(nom)) {
        return {
          ok: false as const,
          error: `Loan amount cannot be less than ${formatINR(loan.principalPaid)} principal already repaid.`,
        };
      }
      const net = money(nom.minus(ded));
      if (isThavanai) {
        const amt = D(installmentAmount || "0");
        if (amt.lte(0)) return { ok: false as const, error: "Enter an installment amount greater than zero." };
        const parsedCount = countManuallyEdited && installmentCount.trim() ? Number(installmentCount) : null;
        const schedule = buildSchedule({
          firstDueDate: (firstDueDate || startDate) as ISODate,
          frequency,
          installmentAmount: money(amt),
          totalRepayment: money(nom),
          installmentCount: parsedCount,
        });
        if (!schedule.ok) return { ok: false as const, error: schedule.errors[0] ?? "Schedule is invalid." };
        return {
          ok: true as const,
          netDisbursed: net,
          count: schedule.installmentCount,
          finalAmount: schedule.finalInstallmentAmount,
          firstDue: schedule.rows[0]?.dueDate ?? firstDueDate,
        };
      }
      const rateNum = Number(interestRate || "0");
      if (Number.isNaN(rateNum) || rateNum <= 0) {
        return { ok: false as const, error: "Enter a valid interest rate greater than 0%." };
      }
      const schedule =
        loan.category === "MONTHLY_VATTI"
          ? buildMonthlyInterestSchedule({
              startDate: startDate as ISODate,
              principal: money(nom),
              rate: interestRate,
              method: interestType,
              collectionDay: collectionDay.trim() ? Number(collectionDay) : null,
              maturityDate: maturityDate ? (maturityDate as ISODate) : null,
            })
          : buildWeeklyInterestSchedule({
              startDate: startDate as ISODate,
              principal: money(nom),
              rate: interestRate,
              method: interestType,
              frequency: runVatiFrequency,
              collectionDay: runVatiFrequency === "DAILY" ? null : collectionDay.trim() ? Number(collectionDay) : null,
              maturityDate: maturityDate ? (maturityDate as ISODate) : null,
            });
      if (!schedule.ok) return { ok: false as const, error: schedule.errors[0] ?? "Schedule is invalid." };
      return {
        ok: true as const,
        netDisbursed: net,
        count: schedule.rows.length,
        finalAmount: schedule.rows[0]?.scheduledAmount ?? "0.00",
        firstDue: schedule.rows[0]?.dueDate ?? startDate,
      };
    } catch {
      return { ok: false as const, error: "Check the entered amounts and dates." };
    }
  }, [
    locked,
    nominalAmount,
    deductionAmount,
    isThavanai,
    installmentAmount,
    countManuallyEdited,
    installmentCount,
    firstDueDate,
    startDate,
    frequency,
    interestRate,
    loan.category,
    loan.receivedAmount,
    loan.principalPaid,
    interestType,
    runVatiFrequency,
    collectionDay,
    maturityDate,
  ]);

  const effectiveInstallmentCountForSubmit = React.useMemo(() => {
    if (!isThavanai || locked) return undefined;
    if (countManuallyEdited && installmentCount.trim()) return installmentCount.trim();
    const amountChanged =
      !D(nominalAmount || "0").eq(D(loan.nominalAmount)) ||
      !D(installmentAmount || "0").eq(D(loan.installmentAmount));
    return amountChanged ? "" : String(loan.installmentCount);
  }, [isThavanai, locked, countManuallyEdited, installmentCount, nominalAmount, installmentAmount, loan]);

  const changes: DiffLine[] = React.useMemo(() => {
    const out: DiffLine[] = [];
    if (!locked) {
      try {
        if (!D(nominalAmount || "0").eq(D(loan.nominalAmount))) {
          out.push({ label: "Loan amount", before: formatINR(loan.nominalAmount), after: formatINR(nominalAmount || "0") });
        }
        if (!D(deductionAmount || "0").eq(D(loan.deductionAmount))) {
          out.push({ label: "Upfront deduction", before: formatINR(loan.deductionAmount), after: formatINR(deductionAmount || "0") });
        }
        if (isThavanai && !D(installmentAmount || "0").eq(D(loan.installmentAmount))) {
          out.push({ label: "Installment amount", before: formatINR(loan.installmentAmount), after: formatINR(installmentAmount || "0") });
        }
      } catch {
        // Ignore parse error until validation runs
      }
      if ((isThavanai || isRunVati) && frequency !== loan.frequency) {
        out.push({ label: "Frequency", before: FREQUENCY_LABELS[loan.frequency] ?? loan.frequency, after: FREQUENCY_LABELS[frequency] ?? frequency });
      }
      if (isThavanai && schedulePreview?.ok && schedulePreview.count !== loan.installmentCount) {
        out.push({ label: "Number of installments", before: String(loan.installmentCount), after: String(schedulePreview.count) });
      }
      if (!isThavanai && interestRate.trim() !== loan.interestRate.trim()) {
        out.push({ label: "Interest rate (%)", before: `${loan.interestRate}%`, after: `${interestRate}%` });
      }
      if (!isThavanai && interestType !== loan.interestType) {
        out.push({ label: "Interest method", before: loan.interestType, after: interestType });
      }
      const normalizedCollectionDay = isRunVati && runVatiFrequency === "DAILY" ? "" : collectionDay.trim();
      if (!isThavanai && normalizedCollectionDay !== loan.collectionDay.trim()) {
        out.push({ label: "Collection day", before: loan.collectionDay || "Auto", after: normalizedCollectionDay || "Auto" });
      }
    }
    if (startDate !== loan.startDate) {
      out.push({ label: "Start date", before: formatDateISO(loan.startDate), after: formatDateISO(startDate) });
    }
    if (isThavanai && firstDueDate !== loan.firstDueDate) {
      out.push({
        label: "First due date",
        before: loan.firstDueDate ? formatDateISO(loan.firstDueDate) : "—",
        after: firstDueDate ? formatDateISO(firstDueDate) : "—",
      });
    }
    if (disbursementDate !== loan.disbursementDate) {
      out.push({
        label: "Disbursement date",
        before: loan.disbursementDate ? formatDateISO(loan.disbursementDate) : "—",
        after: disbursementDate ? formatDateISO(disbursementDate) : "—",
      });
    }
    if (isThavanai && terms.trim() !== loan.terms.trim()) {
      out.push({ label: "Agreed terms", before: loan.terms || "—", after: terms.trim() || "—" });
    }
    if (notes.trim() !== loan.notes.trim()) {
      out.push({ label: "Notes", before: loan.notes || "—", after: notes.trim() || "—" });
    }
    return out;
  }, [
    locked,
    nominalAmount,
    deductionAmount,
    installmentAmount,
    isThavanai,
    isRunVati,
    frequency,
    runVatiFrequency,
    schedulePreview,
    interestRate,
    interestType,
    collectionDay,
    startDate,
    firstDueDate,
    disbursementDate,
    terms,
    notes,
    loan,
  ]);

  function handleReview(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) {
      toast.error("Please enter a clear reason for this correction (at least 5 characters).");
      return;
    }
    if (!locked && schedulePreview && !schedulePreview.ok) {
      toast.error(schedulePreview.error);
      return;
    }
    if (changes.length === 0) {
      toast.error("No fields were changed.");
      return;
    }
    setConfirming(true);
  }

  async function handleConfirmSave() {
    setPending(true);
    try {
      const res = await updateLoanAction({
        loanId: loan.id,
        reason,
        ...(locked
          ? {
              startDate,
              firstDueDate: isThavanai ? firstDueDate : undefined,
              disbursementDate,
              notes,
              terms: isThavanai ? terms : loan.terms,
            }
          : {
              nominalAmount: nominalAmount || "0",
              deductionAmount: deductionAmount || "0",
              installmentAmount: isThavanai ? installmentAmount || "0" : undefined,
              installmentCount: effectiveInstallmentCountForSubmit,
              frequency: isThavanai || isRunVati ? frequency : undefined,
              firstDueDate: isThavanai ? firstDueDate : undefined,
              startDate,
              disbursementDate,
              interestRate: !isThavanai ? interestRate : undefined,
              interestType: !isThavanai ? interestType : undefined,
              collectionDay: !isThavanai ? (isRunVati && runVatiFrequency === "DAILY" ? "" : collectionDay) : undefined,
              maturityDate: !isThavanai ? loan.maturityDate : undefined,
              notes,
              terms: isThavanai ? terms : loan.terms,
            }),
      });
      if (!res.ok) {
        toast.error(res.message);
        setConfirming(false);
        return;
      }
      toast.success(res.message ?? "Loan updated and schedule recalculated.");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update loan.");
      setConfirming(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{confirming ? "Confirm Loan Correction" : `Edit Loan · ${loan.customerName}`}</DialogTitle>
            <LoanCategoryBadge category={loan.category} />
            <LoanStatusBadge status={loan.status} />
          </div>
          <DialogDescription>
            Loan Number: <span className="num font-medium text-foreground">{loan.reference}</span> · Customer ID:{" "}
            <span className="num">{loan.customerCode}</span>
          </DialogDescription>
        </DialogHeader>

        {/* Read-only Financial Balance Strip */}
        <div className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-muted/30 text-xs">
          <div className="px-3.5 py-2.5">
            <p className="text-xs text-muted-foreground">Original Loan Amount</p>
            <p className="num mt-0.5 text-sm font-semibold text-foreground">{formatINR(loan.nominalAmount)}</p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-xs text-muted-foreground">Already Received</p>
            <p className="num mt-0.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
              {formatINR(loan.receivedAmount)}
            </p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-xs text-muted-foreground">Remaining Amount</p>
            <p className="num mt-0.5 text-sm font-semibold text-primary">{formatINR(loan.remainingAmount)}</p>
          </div>
        </div>

        {confirming ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-xs space-y-2.5">
              <p className="font-medium text-foreground">Please review the changes to be recorded:</p>
              <div className="space-y-1.5">
                {changes.map((c) => (
                  <div key={c.label} className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-muted-foreground">{c.label}:</span>
                    <span className="line-through text-muted-foreground">{c.before}</span>
                    <ArrowRight className="h-3 w-3 text-muted-foreground" />
                    <span className="font-semibold text-foreground">{c.after}</span>
                  </div>
                ))}
              </div>
              <p className="border-t border-border/60 pt-2 text-muted-foreground">
                Reason: <span className="font-medium text-foreground">{reason.trim()}</span>
              </p>
              {!locked ? (
                <p className="text-xs text-primary">
                  {loan.postedPaymentsCount > 0
                    ? "The repayment schedule will be recalculated and all existing recorded payments will be automatically re-applied."
                    : "The repayment schedule will be recalculated cleanly using these updated terms."}
                </p>
              ) : (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  Existing payment receipts and amounts will stay completely unchanged.
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
                Back to edit
              </Button>
              <Button type="button" size="lg" onClick={handleConfirmSave} disabled={pending}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Confirm &amp; save changes
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleReview} className="space-y-4">
            {locked ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">Loan is closed — only dates and notes can be edited</p>
                  <p className="mt-0.5 text-amber-800/90 dark:text-amber-200/80">
                    Because this loan is closed or cancelled, amounts cannot be changed. You can still update{" "}
                    <strong>Start Date</strong>,{" "}
                    {isThavanai ? (
                      <>
                        <strong>First Due Date</strong>,{" "}
                      </>
                    ) : null}
                    <strong>Disbursement Date</strong>
                    {isThavanai ? (
                      <>
                        , <strong>Terms</strong>, and{" "}
                      </>
                    ) : (
                      " and "
                    )}
                    <strong>Notes</strong>.
                  </p>
                </div>
              </div>
            ) : loan.postedPaymentsCount > 0 ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-teal-200 bg-teal-50 p-3 text-xs text-teal-900 dark:border-teal-900 dark:bg-teal-950/30 dark:text-teal-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">Existing payments will be kept and re-applied</p>
                  <p className="mt-0.5 text-teal-800/90 dark:text-teal-200/80">
                    {loan.postedPaymentsCount} payment(s) already recorded (total {formatINR(loan.receivedAmount)}).
                    Updating the loan amount, installment amount, or dates will recalculate the schedule and
                    automatically re-apply all recorded receipts.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">No payments recorded yet — full editing enabled</p>
                  <p className="mt-0.5 text-emerald-800/90 dark:text-emerald-200/80">
                    Saving changes will automatically recalculate the repayment schedule for{" "}
                    {LOAN_CATEGORY_LABELS[loan.category] ?? loan.category}. Loan type stays fixed after creation.
                  </p>
                </div>
              </div>
            )}

            {!locked ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Loan amount" htmlFor="edit-loan-nominal" required>
                    <IndianCurrencyInput id="edit-loan-nominal" value={nominalAmount} onValueChange={setNominalAmount} required />
                  </FormField>
                  <FormField label="Upfront deduction" htmlFor="edit-loan-deduction">
                    <IndianCurrencyInput id="edit-loan-deduction" value={deductionAmount} onValueChange={setDeductionAmount} />
                  </FormField>
                </div>

                {isThavanai ? (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <FormField label="Installment amount" htmlFor="edit-loan-inst" required>
                      <IndianCurrencyInput
                        id="edit-loan-inst"
                        value={installmentAmount}
                        onValueChange={(v) => {
                          setInstallmentAmount(v);
                          setCountManuallyEdited(false);
                        }}
                        required
                      />
                    </FormField>
                    <FormField label="Payment frequency" htmlFor="edit-loan-freq">
                      <SelectNative id="edit-loan-freq" value={frequency} onChange={(e) => setFrequency(e.target.value as EntryLoanRow["frequency"])}>
                        <option value="DAILY">Daily</option>
                        <option value="WEEKLY">Weekly</option>
                        <option value="MONTHLY">Monthly</option>
                      </SelectNative>
                    </FormField>
                    <FormField
                      label="Number of installments"
                      htmlFor="edit-loan-count"
                      hint={countManuallyEdited ? "Custom count" : "Leave or edit to adjust"}
                    >
                      <Input
                        id="edit-loan-count"
                        inputMode="numeric"
                        value={
                          countManuallyEdited
                            ? installmentCount
                            : schedulePreview?.ok
                              ? String(schedulePreview.count)
                              : installmentCount
                        }
                        onChange={(e) => {
                          setCountManuallyEdited(true);
                          setInstallmentCount(e.target.value.replace(/[^0-9]/g, ""));
                        }}
                      />
                    </FormField>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {isRunVati && (
                      <FormField
                        label="Run Vati Collection Frequency"
                        htmlFor="edit-run-vati-frequency"
                        required
                      >
                        <SelectNative
                          id="edit-run-vati-frequency"
                          value={runVatiFrequency}
                          onChange={(e) => {
                            const nextFreq = e.target.value as "DAILY" | "WEEKLY" | "MONTHLY";
                            setFrequency(nextFreq);
                            if (
                              !interestRateEditedRef.current &&
                              Object.values(RUN_VATI_DEFAULT_RATES).includes(interestRate.trim())
                            ) {
                              setInterestRate(RUN_VATI_DEFAULT_RATES[nextFreq]);
                            }
                            if (nextFreq !== runVatiFrequency) {
                              setCollectionDay("");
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
                        loan.category === "MONTHLY_VATTI"
                          ? "Monthly interest rate (% / ₹ per ₹100)"
                          : RUN_VATI_RATE_LABELS[runVatiFrequency]
                      }
                      htmlFor="edit-loan-rate"
                      hint={
                        loan.category === "MONTHLY_VATTI"
                          ? VATTI_RATE_HELPER_TEXT
                          : RUN_VATI_RATE_HELPERS[runVatiFrequency]
                      }
                      required
                    >
                      <Input
                        id="edit-loan-rate"
                        inputMode="decimal"
                        value={interestRate}
                        onChange={(e) => {
                          interestRateEditedRef.current = true;
                          setInterestRate(e.target.value);
                        }}
                        required
                      />
                    </FormField>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField
                        label="Calculation method"
                        htmlFor="edit-loan-method"
                        hint={INTEREST_METHOD_EXPLANATIONS[interestType]}
                        className={isRunVati && runVatiFrequency === "DAILY" ? "sm:col-span-2" : undefined}
                      >
                        <SelectNative
                          id="edit-loan-method"
                          value={interestType}
                          onChange={(e) => setInterestType(e.target.value as EntryLoanRow["interestType"])}
                        >
                          <option value="FLAT_SIMPLE">{INTEREST_METHOD_FORM_OPTIONS.FLAT_SIMPLE}</option>
                          <option value="REDUCING_BALANCE">{INTEREST_METHOD_FORM_OPTIONS.REDUCING_BALANCE}</option>
                        </SelectNative>
                      </FormField>
                      {loan.category === "MONTHLY_VATTI" || (isRunVati && runVatiFrequency === "MONTHLY") ? (
                        <FormField
                          label="Monthly collection day (1–31)"
                          htmlFor="edit-loan-cday"
                          hint="Optional. Defaults to start date day if blank."
                        >
                          <Input
                            id="edit-loan-cday"
                            inputMode="numeric"
                            value={collectionDay}
                            onChange={(e) => setCollectionDay(e.target.value)}
                            placeholder="Auto from start date"
                          />
                        </FormField>
                      ) : runVatiFrequency === "WEEKLY" ? (
                        <FormField
                          label="Weekly collection day"
                          htmlFor="edit-loan-cday"
                          hint="Auto-defaults to start day of week if unselected."
                        >
                          <SelectNative
                            id="edit-loan-cday"
                            value={collectionDay}
                            onChange={(e) => setCollectionDay(e.target.value)}
                          >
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
                      ) : null}
                    </div>
                  </div>
                )}

                <div className={`grid gap-3 ${isThavanai ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                  <FormField label="Loan start date" htmlFor="edit-loan-start" required>
                    <Input id="edit-loan-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
                  </FormField>
                  {isThavanai ? (
                    <FormField label="First due date" htmlFor="edit-loan-firstdue" required>
                      <Input id="edit-loan-firstdue" type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)} required />
                    </FormField>
                  ) : null}
                  <FormField label="Disbursement date" htmlFor="edit-loan-disb">
                    <Input id="edit-loan-disb" type="date" value={disbursementDate} onChange={(e) => setDisbursementDate(e.target.value)} />
                  </FormField>
                </div>

                {/* Calculated Schedule Summary Preview (Read-only) */}
                {schedulePreview ? (
                  schedulePreview.ok ? (
                    <div
                      className={`grid gap-2 rounded-lg border border-border bg-muted/25 px-3.5 py-2.5 text-xs ${
                        isRunVati && runVatiFrequency !== "MONTHLY" ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"
                      }`}
                    >
                      <div>
                        <p className="text-xs text-muted-foreground">Cash Given (Net)</p>
                        <p className="num font-semibold text-foreground">{formatINR(schedulePreview.netDisbursed)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">
                          {isThavanai ? "Scheduled Installments" : "Generated Periods"}
                        </p>
                        <p className="num font-semibold text-foreground">{schedulePreview.count}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">
                          {isThavanai
                            ? "Final Installment"
                            : isRunVati
                              ? runVatiFrequency === "DAILY"
                                ? "Daily Vatti"
                                : runVatiFrequency === "WEEKLY"
                                  ? "Weekly Vatti"
                                  : "Monthly Vatti"
                              : "Monthly Vatti"}
                        </p>
                        <p className="num font-semibold text-primary">{formatINR(schedulePreview.finalAmount)}</p>
                      </div>
                      {isRunVati && runVatiFrequency === "DAILY" ? (
                        <div>
                          <p className="text-xs text-muted-foreground">30-Day Equivalent</p>
                          <p className="num font-semibold text-amber-700 dark:text-amber-300">
                            {formatINR(D(schedulePreview.finalAmount).times(30))}
                          </p>
                        </div>
                      ) : isRunVati && runVatiFrequency === "WEEKLY" ? (
                        <div>
                          <p className="text-xs text-muted-foreground">4-Week Equivalent</p>
                          <p className="num font-semibold text-amber-700 dark:text-amber-300">
                            {formatINR(D(schedulePreview.finalAmount).times(4))}
                          </p>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>{schedulePreview.error}</span>
                    </div>
                  )
                ) : null}
              </>
            ) : (
              <div className={`grid gap-3 ${isThavanai ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
                <FormField label="Loan start date" htmlFor="edit-loan-start-locked" required>
                  <Input id="edit-loan-start-locked" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
                </FormField>
                {isThavanai ? (
                  <FormField label="First due date" htmlFor="edit-loan-first-due-locked">
                    <Input id="edit-loan-first-due-locked" type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)} />
                  </FormField>
                ) : null}
                <FormField label="Disbursement date" htmlFor="edit-loan-disb-locked">
                  <Input id="edit-loan-disb-locked" type="date" value={disbursementDate} onChange={(e) => setDisbursementDate(e.target.value)} />
                </FormField>
              </div>
            )}

            {isThavanai ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Agreed terms" htmlFor="edit-loan-terms">
                  <Textarea id="edit-loan-terms" rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} />
                </FormField>
                <FormField label="Notes" htmlFor="edit-loan-notes">
                  <Textarea id="edit-loan-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </FormField>
              </div>
            ) : (
              <FormField label="Notes (Optional)" htmlFor="edit-loan-notes">
                <Textarea id="edit-loan-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </FormField>
            )}

            <FormField label="Reason for correction" htmlFor="edit-loan-reason" required>
              <Input
                id="edit-loan-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Corrected start date entered during creation"
                required
              />
            </FormField>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="lg" disabled={reason.trim().length < 5 || changes.length === 0}>
                Review changes
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function PaymentCorrectDialog({
  payment,
  onClose,
  onSaved,
}: {
  payment: EntryPaymentRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isVatti = payment.loanCategory === "MONTHLY_VATTI" || payment.loanCategory === "WEEKLY_RUN_VATI";
  const [amount, setAmount] = React.useState(() => moneyEditableInit(payment.amount));
  const [interestAmount, setInterestAmount] = React.useState(() => moneyEditableInit(payment.interestAmount) || "0");
  const [principalAmount, setPrincipalAmount] = React.useState(() => moneyEditableInit(payment.principalAmount) || "0");
  const [paidAt, setPaidAt] = React.useState(payment.paidAtInput);
  const [mode, setMode] = React.useState(payment.mode);
  const [notes, setNotes] = React.useState(payment.notes);
  const [reason, setReason] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  function handleReview(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) {
      toast.error("Please enter a clear correction reason (at least 5 characters).");
      return;
    }
    const amt = D(amount || "0");
    if (amt.lte(0)) {
      toast.error("Payment amount must be greater than zero.");
      return;
    }
    if (isVatti) {
      const intVal = D(interestAmount || "0");
      const prinVal = D(principalAmount || "0");
      if ((intVal.gt(0) || prinVal.gt(0)) && !intVal.plus(prinVal).eq(amt)) {
        toast.error(
          `Interest (${formatINR(intVal)}) + Principal (${formatINR(prinVal)}) must equal total payment (${formatINR(amt)}).`,
        );
        return;
      }
    }
    setConfirming(true);
  }

  async function handleConfirmSave() {
    setPending(true);
    try {
      const res = await correctPaymentAction({
        paymentId: payment.id,
        reason,
        amount: amount || "0",
        paidAt,
        mode,
        notes,
        interestAmount: isVatti ? interestAmount || "0" : "0",
        principalAmount: isVatti ? principalAmount || "0" : "0",
      });
      if (!res.ok) {
        toast.error(res.message);
        setConfirming(false);
        return;
      }
      toast.success(res.message);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not correct payment.");
      setConfirming(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {confirming ? "Confirm Payment Correction" : `Correct Payment · ${payment.customerName}`}
          </DialogTitle>
          <DialogDescription>
            Loan No: <span className="num font-medium text-foreground">{payment.loanReference}</span> · Original Receipt:{" "}
            <span className="num font-medium text-foreground">{payment.receiptNumber}</span>
          </DialogDescription>
        </DialogHeader>

        {confirming ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-xs dark:border-rose-900 dark:bg-rose-950/25">
                <p className="text-xs font-medium uppercase tracking-wide text-rose-700 dark:text-rose-300">
                  Original (Will be Voided)
                </p>
                <p className="num mt-1 font-semibold text-foreground line-through">{formatINR(payment.amount)}</p>
                <p className="mt-0.5 text-muted-foreground">Receipt: {payment.receiptNumber}</p>
                <p className="text-muted-foreground">{PAYMENT_MODE_LABELS[payment.mode] ?? payment.mode}</p>
                <p className="text-muted-foreground">{payment.paidAtDisplay}</p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/25">
                <p className="text-xs font-medium uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                  New Replacement Receipt
                </p>
                <p className="num mt-1 font-semibold text-foreground">{formatINR(amount || "0")}</p>
                <p className="mt-0.5 text-muted-foreground">New receipt will be generated</p>
                <p className="text-muted-foreground">{PAYMENT_MODE_LABELS[mode] ?? mode}</p>
                <p className="text-muted-foreground">{paidAt.replace("T", " ")}</p>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <p className="text-muted-foreground">
                Reason: <span className="font-medium text-foreground">{reason.trim()}</span>
              </p>
              <p className="mt-1 text-muted-foreground">
                Loan balances and installment statuses will be automatically recalculated after saving.
              </p>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
                Back to edit
              </Button>
              <Button type="button" size="lg" onClick={handleConfirmSave} disabled={pending}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                Confirm &amp; issue corrected receipt
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              The original receipt (<span className="num font-medium text-foreground">{payment.receiptNumber}</span>) stays
              in records marked as Voided, and a replacement receipt will be issued with updated loan balances.
            </div>

            <form onSubmit={handleReview} className="space-y-3">
              <FormField label="Corrected payment amount" htmlFor="correct-pay-amount" required>
                <IndianCurrencyInput id="correct-pay-amount" value={amount} onValueChange={setAmount} required />
              </FormField>

              {isVatti ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label="Interest portion" htmlFor="correct-pay-int">
                    <IndianCurrencyInput id="correct-pay-int" value={interestAmount} onValueChange={setInterestAmount} />
                  </FormField>
                  <FormField label="Principal portion" htmlFor="correct-pay-prin">
                    <IndianCurrencyInput id="correct-pay-prin" value={principalAmount} onValueChange={setPrincipalAmount} />
                  </FormField>
                </div>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Payment method" htmlFor="correct-pay-mode">
                  <SelectNative id="correct-pay-mode" value={mode} onChange={(e) => setMode(e.target.value as EntryPaymentRow["mode"])}>
                    <option value="CASH">Cash</option>
                    <option value="BANK_TRANSFER">Bank transfer</option>
                    <option value="UPI">UPI (recorded offline)</option>
                    <option value="OTHER">Other</option>
                  </SelectNative>
                </FormField>
                <FormField label="Payment date & time" htmlFor="correct-pay-date" required>
                  <Input id="correct-pay-date" type="datetime-local" className="h-9 max-w-[200px] px-2.5 text-xs" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} required />
                </FormField>
              </div>

              <FormField label="Notes" htmlFor="correct-pay-notes">
                <Input id="correct-pay-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </FormField>

              <FormField label="Reason for correction" htmlFor="correct-pay-reason" required>
                <Input
                  id="correct-pay-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Entered ₹1,000 instead of ₹1,500"
                  required
                />
              </FormField>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" size="lg" disabled={reason.trim().length < 5}>
                  Review correction
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function AuditHistoryDialog({
  title,
  logs,
  onClose,
}: {
  title: string;
  logs: EntryAuditLogRow[];
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-primary" /> Edit &amp; Audit History
          </DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>

        {logs.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No edit or correction history recorded for this item yet.</p>
        ) : (
          <div className="space-y-3">
            {logs.map((log) => (
              <div key={log.id} className="rounded-lg border border-border bg-card p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className="text-xs font-medium">
                      {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                    </Badge>
                    <span className="text-muted-foreground">By {log.actorName}</span>
                  </div>
                  <span className="num text-xs text-muted-foreground">{log.createdAtDisplay}</span>
                </div>
                <p className="text-foreground">{log.summary}</p>
                {log.reason ? (
                  <p className="text-muted-foreground">
                    Reason: <span className="font-medium text-foreground">{log.reason}</span>
                  </p>
                ) : null}
                {log.diffs.length > 0 ? (
                  <div className="rounded-md border border-border/70 bg-muted/30 p-2.5 space-y-1">
                    {log.diffs.map((d) => (
                      <div key={d.label} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-muted-foreground">{d.label}:</span>
                        <span className="line-through text-muted-foreground">{d.before}</span>
                        <ArrowRight className="h-3 w-3 text-muted-foreground" />
                        <span className="font-semibold text-foreground">{d.after}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
