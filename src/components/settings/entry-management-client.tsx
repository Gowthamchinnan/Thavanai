"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  History,
  Loader2,
  Lock,
  Pencil,
  ReceiptIndianRupee,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { IndianCurrencyInput } from "@/components/ui/indian-currency-input";
import { Badge } from "@/components/ui/badge";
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
import { VoidPaymentButton } from "@/components/shared/void-payment-button";
import { formatINR } from "@/lib/money";
import { PAYMENT_MODE_LABELS } from "@/lib/constants";
import { updateCustomerAction } from "@/app/actions/customers";
import { updateLoanAction } from "@/app/actions/loans";
import { correctPaymentAction } from "@/app/actions/payments";

export interface EntryCustomerRow {
  id: string;
  code: string;
  fullName: string;
  mobile: string;
  alternateMobile: string | null;
  address: string | null;
  notes: string | null;
  archivedAt: string | null;
  totalLoans: number;
}

export interface EntryLoanRow {
  id: string;
  reference: string;
  category: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  status: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  nominalAmount: string;
  deductionAmount: string;
  installmentAmount: string;
  installmentCount: number;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  startDate: string;
  firstDueDate: string;
  disbursementDate: string;
  interestRate: string;
  interestType: "FLAT_SIMPLE" | "REDUCING_BALANCE";
  collectionDay: string;
  maturityDate: string;
  notes: string;
  terms: string;
  postedPaymentsCount: number;
}

export interface EntryPaymentRow {
  id: string;
  receiptNumber: string;
  loanId: string;
  loanReference: string;
  loanCategory: string;
  customerId: string;
  customerName: string;
  amount: string;
  principalAmount: string;
  interestAmount: string;
  paidAtDisplay: string;
  paidAtInput: string;
  mode: "CASH" | "BANK_TRANSFER" | "UPI" | "OTHER";
  status: "POSTED" | "VOIDED";
  notes: string;
  voidReason: string | null;
}

export interface CorrectionLogRow {
  id: string;
  action: string;
  summary: string;
  actorName: string;
  createdAtDisplay: string;
}

export function EntryManagementClient({
  initialTab,
  customers,
  loans,
  payments,
  correctionLogs,
}: {
  initialTab: "customers" | "loans" | "payments";
  customers: EntryCustomerRow[];
  loans: EntryLoanRow[];
  payments: EntryPaymentRow[];
  correctionLogs: CorrectionLogRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = React.useState<"customers" | "loans" | "payments">(initialTab);
  const [editingCustomer, setEditingCustomer] = React.useState<EntryCustomerRow | null>(null);
  const [editingLoan, setEditingLoan] = React.useState<EntryLoanRow | null>(null);
  const [editingPayment, setEditingPayment] = React.useState<EntryPaymentRow | null>(null);

  return (
    <div className="space-y-5">
      {/* Simple 3-tab selector */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => setTab("customers")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
            tab === "customers" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
          }`}
        >
          <Users className="h-4 w-4" /> Customers ({customers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("loans")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
            tab === "loans" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
          }`}
        >
          <Wallet className="h-4 w-4" /> Loans ({loans.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("payments")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
            tab === "payments" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
          }`}
        >
          <ReceiptIndianRupee className="h-4 w-4" /> Payments ({payments.length})
        </button>
      </div>

      {/* CUSTOMERS TAB */}
      {tab === "customers" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Correct customer information</CardTitle>
            <p className="text-xs text-muted-foreground">
              Update customer name, phone number, address, or notes. Every change is saved to the audit log.
            </p>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {customers.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted-foreground">No matching customers found.</p>
            ) : (
              customers.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Link href={`/customers/${c.id}`} className="font-semibold text-foreground hover:underline">
                        {c.fullName}
                      </Link>
                      {c.archivedAt ? <Badge variant="secondary">Archived</Badge> : null}
                    </div>
                    <p className="num text-xs text-muted-foreground">
                      {c.mobile} · {c.code} · {c.totalLoans} loan(s)
                    </p>
                    {c.address ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{c.address}</p> : null}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditingCustomer(c)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* LOANS TAB */}
      {tab === "loans" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Correct loan details</CardTitle>
            <p className="text-xs text-muted-foreground">
              Loan amounts and schedules can be edited when no payments have been recorded. Once payments exist, only notes, terms, and disbursement date can be edited safely.
            </p>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {loans.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted-foreground">No matching loans found.</p>
            ) : (
              loans.map((loan) => {
                const locked = loan.postedPaymentsCount > 0 || (loan.status !== "DRAFT" && loan.status !== "ACTIVE");
                return (
                  <div key={loan.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/loans/${loan.id}`} className="font-semibold text-foreground hover:underline">
                          {loan.customerName}
                        </Link>
                        <LoanCategoryBadge category={loan.category} className="text-[10px]" />
                        <LoanStatusBadge status={loan.status} className="text-[10px]" />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Loan No: {loan.reference} · Amount: <span className="num font-medium">{formatINR(loan.nominalAmount)}</span> · {loan.postedPaymentsCount} posted payment(s)
                      </p>
                    </div>
                    <Button type="button" variant="outline" size="sm" onClick={() => setEditingLoan(loan)}>
                      {locked ? <Lock className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                      {locked ? "Edit notes / terms" : "Edit loan"}
                    </Button>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      )}

      {/* PAYMENTS TAB */}
      {tab === "payments" && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Correct or reverse payments</CardTitle>
            <p className="text-xs text-muted-foreground">
              Editing a payment safely voids the original receipt (keeping it in history) and creates a corrected receipt with recalculated balances.
            </p>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {payments.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted-foreground">No matching payments found.</p>
            ) : (
              payments.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/payments/${p.id}`} className="font-semibold text-foreground hover:underline">
                        {p.customerName}
                      </Link>
                      <PaymentStatusBadge status={p.status} />
                      <LoanCategoryBadge category={p.loanCategory} className="text-[10px]" />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Loan No: {p.loanReference} · Receipt: <span className="num">{p.receiptNumber}</span> ·{" "}
                      <span className={`num font-semibold text-foreground ${p.status === "VOIDED" ? "line-through" : ""}`}>
                        {formatINR(p.amount)}
                      </span>{" "}
                      ({PAYMENT_MODE_LABELS[p.mode] ?? p.mode}) · {p.paidAtDisplay}
                    </p>
                    {p.voidReason ? (
                      <p className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400">Reason: {p.voidReason}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {p.status === "POSTED" ? (
                      <>
                        <Button type="button" variant="outline" size="sm" onClick={() => setEditingPayment(p)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit payment
                        </Button>
                        <VoidPaymentButton paymentId={p.id} receiptNumber={p.receiptNumber} amount={formatINR(p.amount)} />
                      </>
                    ) : (
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/payments/${p.id}`}>View</Link>
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Recent Correction History */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-primary" /> Correction &amp; reversal history
          </CardTitle>
        </CardHeader>
        <CardContent>
          {correctionLogs.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">No entry corrections recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {correctionLogs.map((log) => (
                <div key={log.id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      {log.action}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">{log.createdAtDisplay}</span>
                  </div>
                  <p className="mt-1 text-foreground">{log.summary}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">By: {log.actorName}</p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Customer Dialog */}
      {editingCustomer ? (
        <CustomerEditDialog
          customer={editingCustomer}
          onClose={() => setEditingCustomer(null)}
          onSaved={() => {
            setEditingCustomer(null);
            router.refresh();
          }}
        />
      ) : null}

      {/* Edit Loan Dialog */}
      {editingLoan ? (
        <LoanEditDialog
          loan={editingLoan}
          onClose={() => setEditingLoan(null)}
          onSaved={() => {
            setEditingLoan(null);
            router.refresh();
          }}
        />
      ) : null}

      {/* Edit Payment Dialog */}
      {editingPayment ? (
        <PaymentCorrectDialog
          payment={editingPayment}
          onClose={() => setEditingPayment(null)}
          onSaved={() => {
            setEditingPayment(null);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function CustomerEditDialog({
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
  const [pending, setPending] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      const res = await updateCustomerAction(customer.id, {
        fullName,
        mobile,
        alternateMobile,
        address,
        notes,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Customer updated.");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update customer.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Customer · {customer.fullName}</DialogTitle>
          <DialogDescription>Customer Code: {customer.code}. Changes are recorded in the audit log.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-3">
          <FormField label="Full name" htmlFor="edit-cust-name" required>
            <Input id="edit-cust-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Mobile number" htmlFor="edit-cust-mobile" required>
              <Input id="edit-cust-mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} required />
            </FormField>
            <FormField label="Alternate mobile" htmlFor="edit-cust-alt">
              <Input id="edit-cust-alt" value={alternateMobile} onChange={(e) => setAlternateMobile(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Address" htmlFor="edit-cust-address">
            <Textarea id="edit-cust-address" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
          </FormField>
          <FormField label="Notes" htmlFor="edit-cust-notes">
            <Textarea id="edit-cust-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LoanEditDialog({
  loan,
  onClose,
  onSaved,
}: {
  loan: EntryLoanRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const locked = loan.postedPaymentsCount > 0 || (loan.status !== "DRAFT" && loan.status !== "ACTIVE");
  const isThavanai = loan.category === "THAVANAI";

  const [nominalAmount, setNominalAmount] = React.useState(loan.nominalAmount);
  const [deductionAmount, setDeductionAmount] = React.useState(loan.deductionAmount);
  const [installmentAmount, setInstallmentAmount] = React.useState(loan.installmentAmount);
  const [frequency, setFrequency] = React.useState(loan.frequency);
  const [firstDueDate, setFirstDueDate] = React.useState(loan.firstDueDate);
  const [startDate, setStartDate] = React.useState(loan.startDate);
  const [disbursementDate, setDisbursementDate] = React.useState(loan.disbursementDate);
  const [interestRate, setInterestRate] = React.useState(loan.interestRate);
  const [interestType, setInterestType] = React.useState(loan.interestType);
  const [collectionDay, setCollectionDay] = React.useState(loan.collectionDay);
  const [maturityDate, setMaturityDate] = React.useState(loan.maturityDate);
  const [notes, setNotes] = React.useState(loan.notes);
  const [terms, setTerms] = React.useState(loan.terms);
  const [reason, setReason] = React.useState("");
  const [pending, setPending] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) {
      toast.error("Please enter a clear correction reason (at least 5 characters).");
      return;
    }
    setPending(true);
    try {
      const res = await updateLoanAction({
        loanId: loan.id,
        reason,
        ...(locked
          ? { disbursementDate, notes, terms }
          : {
              nominalAmount,
              deductionAmount,
              installmentAmount: isThavanai ? installmentAmount : undefined,
              frequency: isThavanai ? frequency : undefined,
              firstDueDate: isThavanai ? firstDueDate : undefined,
              startDate,
              disbursementDate,
              interestRate: !isThavanai ? interestRate : undefined,
              interestType: !isThavanai ? interestType : undefined,
              collectionDay: !isThavanai ? collectionDay : undefined,
              maturityDate: !isThavanai ? maturityDate : undefined,
              notes,
              terms,
            }),
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Loan updated.");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update loan.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Loan · {loan.customerName}</DialogTitle>
          <DialogDescription>Loan No: {loan.reference}</DialogDescription>
        </DialogHeader>

        {locked ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            Financial terms are locked because {loan.postedPaymentsCount} payment(s) already exist or the loan is closed. Void existing payments first to change amounts or schedules.
          </div>
        ) : null}

        <form onSubmit={onSubmit} className="space-y-3">
          {!locked ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Loan amount (INR)" htmlFor="edit-loan-nominal" required>
                  <IndianCurrencyInput id="edit-loan-nominal" value={nominalAmount} onValueChange={setNominalAmount} required />
                </FormField>
                <FormField label="Upfront deduction (INR)" htmlFor="edit-loan-deduction">
                  <Input id="edit-loan-deduction" value={deductionAmount} onChange={(e) => setDeductionAmount(e.target.value)} />
                </FormField>
              </div>
              {isThavanai ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField label="Installment amount" htmlFor="edit-loan-inst" required>
                    <Input id="edit-loan-inst" value={installmentAmount} onChange={(e) => setInstallmentAmount(e.target.value)} required />
                  </FormField>
                  <FormField label="Frequency" htmlFor="edit-loan-freq">
                    <SelectNative id="edit-loan-freq" value={frequency} onChange={(e) => setFrequency(e.target.value as EntryLoanRow["frequency"])}>
                      <option value="DAILY">Daily</option>
                      <option value="WEEKLY">Weekly</option>
                      <option value="MONTHLY">Monthly</option>
                    </SelectNative>
                  </FormField>
                  <FormField label="First due date" htmlFor="edit-loan-firstdue" required>
                    <Input id="edit-loan-firstdue" type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)} required />
                  </FormField>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField label="Interest rate (%)" htmlFor="edit-loan-rate" required>
                    <Input id="edit-loan-rate" value={interestRate} onChange={(e) => setInterestRate(e.target.value)} required />
                  </FormField>
                  <FormField label="Interest method" htmlFor="edit-loan-method">
                    <SelectNative id="edit-loan-method" value={interestType} onChange={(e) => setInterestType(e.target.value as EntryLoanRow["interestType"])}>
                      <option value="FLAT_SIMPLE">Flat simple</option>
                      <option value="REDUCING_BALANCE">Reducing balance</option>
                    </SelectNative>
                  </FormField>
                  <FormField label="Collection day" htmlFor="edit-loan-cday">
                    <Input id="edit-loan-cday" value={collectionDay} onChange={(e) => setCollectionDay(e.target.value)} />
                  </FormField>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Start date" htmlFor="edit-loan-start" required>
                  <Input id="edit-loan-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
                </FormField>
                {!isThavanai ? (
                  <FormField label="Maturity date" htmlFor="edit-loan-maturity">
                    <Input id="edit-loan-maturity" type="date" value={maturityDate} onChange={(e) => setMaturityDate(e.target.value)} />
                  </FormField>
                ) : (
                  <FormField label="Disbursement date" htmlFor="edit-loan-disb">
                    <Input id="edit-loan-disb" type="date" value={disbursementDate} onChange={(e) => setDisbursementDate(e.target.value)} />
                  </FormField>
                )}
              </div>
            </>
          ) : (
            <FormField label="Disbursement date" htmlFor="edit-loan-disb-locked">
              <Input id="edit-loan-disb-locked" type="date" value={disbursementDate} onChange={(e) => setDisbursementDate(e.target.value)} />
            </FormField>
          )}

          <FormField label="Agreed terms" htmlFor="edit-loan-terms">
            <Textarea id="edit-loan-terms" rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} />
          </FormField>
          <FormField label="Internal notes" htmlFor="edit-loan-notes">
            <Textarea id="edit-loan-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
          <FormField label="Reason for correction" htmlFor="edit-loan-reason" required>
            <Input
              id="edit-loan-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Entered wrong installment amount during creation"
              required
            />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || reason.trim().length < 5}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Save loan correction
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PaymentCorrectDialog({
  payment,
  onClose,
  onSaved,
}: {
  payment: EntryPaymentRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isVatti = payment.loanCategory === "MONTHLY_VATTI" || payment.loanCategory === "WEEKLY_RUN_VATI";
  const [amount, setAmount] = React.useState(payment.amount);
  const [interestAmount, setInterestAmount] = React.useState(payment.interestAmount);
  const [principalAmount, setPrincipalAmount] = React.useState(payment.principalAmount);
  const [paidAt, setPaidAt] = React.useState(payment.paidAtInput);
  const [mode, setMode] = React.useState(payment.mode);
  const [notes, setNotes] = React.useState(payment.notes);
  const [reason, setReason] = React.useState("");
  const [pending, setPending] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) {
      toast.error("Please enter a clear correction reason (at least 5 characters).");
      return;
    }
    setPending(true);
    try {
      const res = await correctPaymentAction({
        paymentId: payment.id,
        reason,
        amount,
        paidAt,
        mode,
        notes,
        interestAmount: isVatti ? interestAmount : "0",
        principalAmount: isVatti ? principalAmount : "0",
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not correct payment.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Payment · {payment.customerName}</DialogTitle>
          <DialogDescription>
            Loan No: {payment.loanReference} · Original Receipt: {payment.receiptNumber}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
          The original receipt ({payment.receiptNumber}) will be marked voided with your reason, and a replacement receipt will be created with updated balances.
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          <FormField label="Corrected amount (INR)" htmlFor="correct-pay-amount" required>
            <Input id="correct-pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </FormField>

          {isVatti ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Interest portion (INR)" htmlFor="correct-pay-int">
                <Input id="correct-pay-int" inputMode="decimal" value={interestAmount} onChange={(e) => setInterestAmount(e.target.value)} />
              </FormField>
              <FormField label="Principal portion (INR)" htmlFor="correct-pay-prin">
                <Input id="correct-pay-prin" inputMode="decimal" value={principalAmount} onChange={(e) => setPrincipalAmount(e.target.value)} />
              </FormField>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Payment mode" htmlFor="correct-pay-mode">
              <SelectNative id="correct-pay-mode" value={mode} onChange={(e) => setMode(e.target.value as EntryPaymentRow["mode"])}>
                <option value="CASH">Cash</option>
                <option value="BANK_TRANSFER">Bank transfer (offline)</option>
                <option value="UPI">UPI (offline)</option>
                <option value="OTHER">Other</option>
              </SelectNative>
            </FormField>
            <FormField label="Payment date & time" htmlFor="correct-pay-date" required>
              <Input id="correct-pay-date" type="datetime-local" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} required />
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
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || reason.trim().length < 5}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Save payment correction
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
