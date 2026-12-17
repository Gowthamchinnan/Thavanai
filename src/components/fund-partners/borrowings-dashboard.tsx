"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { History, Pencil, Plus, Search, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, SelectNative } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { formatDateISO } from "@/lib/dates";
import { D, formatINR } from "@/lib/money";
import {
  computeBorrowingSummary,
  computeBorrowingsTotals,
  computeLenderRollups,
  type BorrowingInstallmentFrequency,
  type BorrowingLender,
  type BorrowingPaymentMode,
  type BorrowingRecord,
  type BorrowingRepayment,
  type BorrowingRepaymentKind,
  type BorrowingRepaymentType,
  type LenderRollup,
} from "@/lib/borrowings-calc";
import {
  createBorrowingAction,
  createBorrowingLenderAction,
  deleteBorrowingAction,
  deleteBorrowingRepaymentAction,
  recordBorrowingRepaymentAction,
  toggleBorrowingStatusAction,
  updateBorrowingAction,
  updateBorrowingLenderAction,
} from "@/app/actions/fund-partners";
import type { BorrowingsDashboardPayload } from "@/lib/services/fund-partners";
import { cn } from "@/lib/utils";

const REPAYMENT_TYPE_LABELS: Record<BorrowingRepaymentType, string> = {
  HAND_LOAN: "Hand Loan",
  INTEREST: "Interest",
  INSTALLMENT: "Installment",
};

const REPAYMENT_KIND_LABELS: Record<BorrowingRepaymentKind, string> = {
  PRINCIPAL: "Principal",
  INTEREST: "Interest",
  FULL_SETTLEMENT: "Full Settlement",
};

const MODE_LABELS: Record<BorrowingPaymentMode, string> = {
  CASH: "Cash",
  UPI: "UPI",
  BANK_TRANSFER: "Bank",
};

interface BorrowingFormState {
  amount: string;
  borrowedDate: string;
  reason: string;
  repaymentType: BorrowingRepaymentType;
  interestRatePercent: string;
  fixedInterestAmount: string;
  installmentFrequency: BorrowingInstallmentFrequency;
  installmentAmount: string;
  dueDate: string;
}

function emptyBorrowingForm(today: string): BorrowingFormState {
  return {
    amount: "",
    borrowedDate: today,
    reason: "",
    repaymentType: "HAND_LOAN",
    interestRatePercent: "",
    fixedInterestAmount: "",
    installmentFrequency: "WEEKLY",
    installmentAmount: "",
    dueDate: "",
  };
}

function borrowingToForm(borrowing: BorrowingRecord): BorrowingFormState {
  return {
    amount: borrowing.amount,
    borrowedDate: borrowing.borrowedDate,
    reason: borrowing.reason,
    repaymentType: borrowing.repaymentType,
    interestRatePercent: borrowing.interestRatePercent,
    fixedInterestAmount: borrowing.fixedInterestAmount,
    installmentFrequency: borrowing.installmentFrequency ?? "WEEKLY",
    installmentAmount: borrowing.installmentAmount,
    dueDate: borrowing.dueDate,
  };
}

export function BorrowingsDashboard({
  initialData,
  isReadOnly = false,
  tamilHelperLabels = false,
}: {
  initialData: BorrowingsDashboardPayload;
  isReadOnly?: boolean;
  tamilHelperLabels?: boolean;
}) {
  const router = useRouter();
  const [data, setData] = React.useState(initialData);
  React.useEffect(() => setData(initialData), [initialData]);

  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "ACTIVE" | "SETTLED">("ALL");

  // Add / edit borrowing
  const [formOpen, setFormOpen] = React.useState(false);
  const [editTarget, setEditTarget] = React.useState<BorrowingRecord | null>(null);
  const [form, setForm] = React.useState<BorrowingFormState>(() => emptyBorrowingForm(initialData.today));
  const [formLenderId, setFormLenderId] = React.useState("");
  const [formNewLender, setFormNewLender] = React.useState(false);
  const [formLenderName, setFormLenderName] = React.useState("");
  const [formLenderPhone, setFormLenderPhone] = React.useState("");
  const [lenderSearch, setLenderSearch] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  // Lender profile dialog
  const [lenderDialog, setLenderDialog] = React.useState<{ lender: BorrowingLender | null } | null>(null);
  const [lenderName, setLenderName] = React.useState("");
  const [lenderPhone, setLenderPhone] = React.useState("");

  // Record return
  const [repayLenderId, setRepayLenderId] = React.useState<string | null>(null);
  const [repayTarget, setRepayTarget] = React.useState<BorrowingRecord | null>(null);
  const [repayAmount, setRepayAmount] = React.useState("");
  const [repayKind, setRepayKind] = React.useState<BorrowingRepaymentKind>("PRINCIPAL");
  const [repayMode, setRepayMode] = React.useState<BorrowingPaymentMode>("CASH");
  const [repayDate, setRepayDate] = React.useState(initialData.today);
  const [repayNote, setRepayNote] = React.useState("");

  // Lender history
  const [historyLender, setHistoryLender] = React.useState<BorrowingLender | null>(null);

  const rollups = React.useMemo(
    () => computeLenderRollups(data.borrowings, data.repayments, data.lenders),
    [data],
  );
  const totals = React.useMemo(() => computeBorrowingsTotals(data.borrowings, data.repayments), [data]);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredRollups = rollups.filter((rollup) => {
    if (statusFilter === "ACTIVE" && rollup.activeCount === 0) return false;
    if (statusFilter === "SETTLED" && rollup.activeCount > 0) return false;
    if (!normalizedSearch) return true;
    return (
      rollup.lender.name.toLowerCase().includes(normalizedSearch) ||
      rollup.lender.phone.includes(normalizedSearch) ||
      rollup.borrowings.some((borrowing) => borrowing.reason.toLowerCase().includes(normalizedSearch))
    );
  });

  const activeBorrowingsForLender = repayLenderId
    ? data.borrowings.filter(
        (borrowing) =>
          (borrowing.lenderId === repayLenderId ||
            (!borrowing.lenderId &&
              data.lenders.find((lender) => lender.id === repayLenderId) &&
              borrowing.lenderName.toLowerCase() ===
                (data.lenders.find((lender) => lender.id === repayLenderId)?.name ?? "").toLowerCase())) &&
          !computeBorrowingSummary(borrowing, data.repayments).isSettled,
      )
    : [];
  const repaySummary = repayTarget ? computeBorrowingSummary(repayTarget, data.repayments) : null;
  const historyBorrowings = historyLender
    ? data.borrowings
        .filter(
          (borrowing) =>
            borrowing.lenderId === historyLender.id ||
            (!borrowing.lenderId &&
              borrowing.lenderName.toLowerCase().trim() === historyLender.name.toLowerCase().trim()),
        )
        .sort((a, b) => (a.status === b.status ? 0 : a.status === "ACTIVE" ? -1 : 1))
    : [];

  function openCreate(prefillLender?: BorrowingLender) {
    setEditTarget(null);
    setForm(emptyBorrowingForm(data.today));
    setFormLenderId(prefillLender?.id ?? "");
    setFormNewLender(false);
    setFormLenderName("");
    setFormLenderPhone("");
    setLenderSearch("");
    setFormOpen(true);
  }

  function openEdit(borrowing: BorrowingRecord) {
    setEditTarget(borrowing);
    setForm(borrowingToForm(borrowing));
    setFormLenderId(borrowing.lenderId ?? "");
    setFormNewLender(false);
    setFormOpen(true);
  }

  function openLenderDialog(lender: BorrowingLender | null) {
    setLenderDialog({ lender });
    setLenderName(lender?.name ?? "");
    setLenderPhone(lender?.phone ?? "");
  }

  function openReturn(rollup: LenderRollup) {
    const active = rollup.borrowings.find(
      (borrowing) => !computeBorrowingSummary(borrowing, data.repayments).isSettled,
    );
    if (!active) return;
    const summary = computeBorrowingSummary(active, data.repayments);
    setRepayLenderId(rollup.lender.id);
    setRepayTarget(active);
    setRepayAmount(summary.balanceRemaining);
    setRepayKind("PRINCIPAL");
    setRepayMode("CASH");
    setRepayDate(data.today);
    setRepayNote("");
  }

  function selectRepayBorrowing(borrowingId: string) {
    const borrowing = data.borrowings.find((item) => item.id === borrowingId) ?? null;
    setRepayTarget(borrowing);
    if (borrowing) {
      setRepayAmount(computeBorrowingSummary(borrowing, data.repayments).balanceRemaining);
    }
  }

  async function handleSaveBorrowing() {
    setSaving(true);
    try {
      const payload = {
        lenderId: editTarget ? editTarget.lenderId : formNewLender ? undefined : formLenderId || undefined,
        lenderName: editTarget ? editTarget.lenderName : formNewLender ? formLenderName : undefined,
        phone: editTarget ? editTarget.phone : formNewLender ? formLenderPhone : undefined,
        amount: form.amount,
        borrowedDate: form.borrowedDate,
        reason: form.reason,
        repaymentType: form.repaymentType,
        interestRatePercent: form.interestRatePercent,
        fixedInterestAmount: form.fixedInterestAmount,
        installmentFrequency: form.installmentFrequency,
        installmentAmount: form.installmentAmount,
        dueDate: form.dueDate,
      };
      const result = editTarget
        ? await updateBorrowingAction(editTarget.id, payload)
        : await createBorrowingAction(payload);
      if (!result.ok) {
        toast.error(result.message ?? "Could not save the borrowing.");
        return;
      }
      toast.success(result.message ?? "Saved.");
      setFormOpen(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveLender() {
    if (!lenderDialog) return;
    setSaving(true);
    try {
      const result = lenderDialog.lender
        ? await updateBorrowingLenderAction(lenderDialog.lender.id, { name: lenderName, phone: lenderPhone })
        : await createBorrowingLenderAction({ name: lenderName, phone: lenderPhone });
      if (!result.ok) {
        toast.error(result.message ?? "Could not save the lender.");
        return;
      }
      toast.success(result.message ?? "Lender saved.");
      setLenderDialog(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordRepayment() {
    if (!repayTarget) return;
    setSaving(true);
    try {
      const result = await recordBorrowingRepaymentAction({
        borrowingId: repayTarget.id,
        amount: repayAmount,
        type: repayKind,
        mode: repayMode,
        paidDate: repayDate,
        note: repayNote,
      });
      if (!result.ok) {
        toast.error(result.message ?? "Could not record the return.");
        return;
      }
      toast.success("Return recorded.");
      setRepayTarget(null);
      setRepayLenderId(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteBorrowing(borrowing: BorrowingRecord) {
    const linked = data.repayments.filter((repayment) => repayment.borrowingId === borrowing.id).length;
    const confirmed = window.confirm(
      linked > 0
        ? `Delete this borrowing and its ${linked} repayment(s)? This cannot be undone.`
        : "Delete this borrowing?",
    );
    if (!confirmed) return;
    const result = await deleteBorrowingAction(borrowing.id, true);
    if (!result.ok) {
      toast.error(result.message ?? "Could not delete the borrowing.");
      return;
    }
    toast.success(result.message ?? "Borrowing deleted.");
    router.refresh();
  }

  async function handleToggleStatus(borrowing: BorrowingRecord) {
    const result = await toggleBorrowingStatusAction(
      borrowing.id,
      borrowing.status === "ACTIVE" ? "SETTLED" : "ACTIVE",
    );
    if (!result.ok) {
      toast.error(result.message ?? "Could not update the status.");
      return;
    }
    toast.success(result.message ?? "Status updated.");
    router.refresh();
  }

  async function handleDeleteRepayment(repayment: BorrowingRepayment) {
    if (!window.confirm("Delete this repayment?")) return;
    const result = await deleteBorrowingRepaymentAction(repayment.id);
    if (!result.ok) {
      toast.error(result.message ?? "Could not delete the repayment.");
      return;
    }
    toast.success("Repayment deleted.");
    router.refresh();
  }

  const pillClass = (active: boolean) =>
    cn(
      "min-h-9 rounded-full border px-3 text-xs font-medium transition-colors",
      active
        ? "border-[#004643] bg-[#004643] text-[#F0EDE5] dark:border-[#F0EDE5] dark:bg-[#F0EDE5] dark:text-[#131314]"
        : "border-border bg-card text-muted-foreground hover:text-foreground",
    );

  const visibleLenders = data.lenders.filter((lender) => {
    if (!lenderSearch.trim()) return true;
    const term = lenderSearch.trim().toLowerCase();
    return lender.name.toLowerCase().includes(term) || lender.phone.includes(term);
  });

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Outside Borrowings</h1>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.outsideBorrowings} />
        </div>
        <Button type="button" size="lg" className="min-h-11" onClick={() => openCreate()} disabled={isReadOnly}>
          <Plus className="h-4 w-4" /> Add Borrowing
        </Button>
      </div>

      {isReadOnly ? (
        <p className="rounded-lg border border-amber-300/60 bg-amber-50/60 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          Read-only mode (maintenance / billing hold) - borrowings cannot be changed right now.
        </p>
      ) : null}

      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card-surface p-4">
          <p className="text-xs text-muted-foreground">Total Borrowed</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.totalBorrowed} />
          <p className="num mt-1 text-lg font-bold">{formatINR(totals.totalBorrowed)}</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs text-muted-foreground">Returned</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.returned} />
          <p className="num mt-1 text-lg font-bold">{formatINR(totals.totalPrincipalPaid)}</p>
          {D(totals.totalInterestPaid).gt(0) ? (
            <p className="num mt-0.5 text-xs text-muted-foreground">Interest paid: {formatINR(totals.totalInterestPaid)}</p>
          ) : null}
        </div>
        <div className="card-surface border-[#004643]/40 bg-[#D6E4E1]/40 p-4 dark:border-[#F0EDE5]/20 dark:bg-[#282A2C]/60">
          <p className="text-xs text-muted-foreground">Balance to Pay</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balanceToPay} />
          <p className="num mt-1 text-lg font-bold text-[#004643] dark:text-[#F0EDE5]">
            {formatINR(totals.balanceRemaining)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="card-surface space-y-3 p-3.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search lender, phone or reason" className="pl-9" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["ALL", "ACTIVE", "SETTLED"] as const).map((value) => (
            <button key={value} type="button" onClick={() => setStatusFilter(value)} className={pillClass(statusFilter === value)}>
              {value === "ALL" ? "All" : value === "ACTIVE" ? "Active" : "Settled"}
            </button>
          ))}
        </div>
      </div>

      {/* Lender cards */}
      {filteredRollups.length === 0 ? (
        <div className="card-surface p-8 text-center text-sm text-muted-foreground">
          No lenders match. Add a borrowing to start tracking outside money.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filteredRollups.map((rollup) => (
            <div key={rollup.lender.id} className="card-surface flex flex-col gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{rollup.lender.name}</p>
                  {rollup.lender.phone ? <p className="num text-xs text-muted-foreground">{rollup.lender.phone}</p> : null}
                </div>
                <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  {rollup.borrowings.length} borrowings · {rollup.activeCount} active
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-border/60 pt-3 text-xs">
                <div>
                  <p className="text-muted-foreground">Borrowed</p>
                  <p className="num font-semibold">{formatINR(rollup.totalBorrowed)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Returned</p>
                  <p className="num font-semibold">{formatINR(rollup.totalPrincipalPaid)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Balance</p>
                  <p className="num font-bold text-[#004643] dark:text-[#F0EDE5]">{formatINR(rollup.balanceRemaining)}</p>
                </div>
              </div>

              <div className="space-y-1.5">
                <Button
                  type="button"
                  size="sm"
                  className="min-h-11 w-full flex-col gap-0 py-1.5"
                  onClick={() => openCreate(rollup.lender)}
                  disabled={isReadOnly}
                >
                  <span>+ Borrow Again</span>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.borrowAgain} className="text-current opacity-80" />
                </Button>
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-11 flex-1"
                    onClick={() => openReturn(rollup)}
                    disabled={isReadOnly || rollup.activeCount === 0}
                  >
                    + Return
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => setHistoryLender(rollup.lender)} aria-label="Lender history">
                    <History className="h-4 w-4" />
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={() => openLenderDialog(rollup.lender)} disabled={isReadOnly} aria-label="Edit lender">
                    <Pencil className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / edit borrowing */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editTarget ? "Edit Borrowing" : "Add Borrowing"}</DialogTitle>
            <DialogDescription>Track money borrowed from outside lenders.</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {!editTarget ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold">Lender</label>
                  <button
                    type="button"
                    onClick={() => setFormNewLender((value) => !value)}
                    className="cursor-pointer text-xs font-medium text-[#004643] underline-offset-4 hover:underline dark:text-[#F0EDE5]"
                  >
                    {formNewLender ? "Choose existing" : "+ New Lender"}
                  </button>
                </div>
                {formNewLender ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input value={formLenderName} onChange={(event) => setFormLenderName(event.target.value)} placeholder="Lender name" />
                    <Input value={formLenderPhone} onChange={(event) => setFormLenderPhone(event.target.value)} placeholder="Phone (optional)" />
                  </div>
                ) : (
                  <>
                    <Input value={lenderSearch} onChange={(event) => setLenderSearch(event.target.value)} placeholder="Search lender…" />
                    <SelectNative value={formLenderId} onChange={(event) => setFormLenderId(event.target.value)}>
                      <option value="">Select lender…</option>
                      {visibleLenders.map((lender) => (
                        <option key={lender.id} value={lender.id}>
                          {lender.name}
                          {lender.phone ? ` · ${lender.phone}` : ""}
                        </option>
                      ))}
                    </SelectNative>
                  </>
                )}
              </div>
            ) : (
              <p className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs">
                <UserRound className="h-3.5 w-3.5" /> {editTarget.lenderName}
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Amount (₹) *</label>
                <Input inputMode="decimal" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} placeholder="20000" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Borrowed date</label>
                <Input type="date" value={form.borrowedDate} onChange={(event) => setForm({ ...form, borrowedDate: event.target.value })} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Due date</label>
                <Input type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Reason</label>
                <Input value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} placeholder="e.g. Market rotation" />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Repayment type</label>
              <div className="flex flex-wrap gap-1.5">
                {(["HAND_LOAN", "INTEREST", "INSTALLMENT"] as const).map((value) => (
                  <button key={value} type="button" onClick={() => setForm({ ...form, repaymentType: value })} className={pillClass(form.repaymentType === value)}>
                    {REPAYMENT_TYPE_LABELS[value]}
                  </button>
                ))}
              </div>
            </div>

            {form.repaymentType === "INTEREST" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Interest % / month</label>
                  <Input inputMode="decimal" value={form.interestRatePercent} onChange={(event) => setForm({ ...form, interestRatePercent: event.target.value })} placeholder="e.g. 2" />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">or Fixed interest (₹)</label>
                  <Input inputMode="decimal" value={form.fixedInterestAmount} onChange={(event) => setForm({ ...form, fixedInterestAmount: event.target.value })} placeholder="e.g. 1000" />
                </div>
              </div>
            ) : null}

            {form.repaymentType === "INSTALLMENT" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Frequency</label>
                  <SelectNative value={form.installmentFrequency} onChange={(event) => setForm({ ...form, installmentFrequency: event.target.value as BorrowingInstallmentFrequency })}>
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="MONTHLY">Monthly</option>
                  </SelectNative>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Installment (₹)</label>
                  <Input inputMode="decimal" value={form.installmentAmount} onChange={(event) => setForm({ ...form, installmentAmount: event.target.value })} placeholder="e.g. 3000" />
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="button" size="lg" onClick={() => void handleSaveBorrowing()} disabled={saving}>
              {editTarget ? "Save changes" : "Add borrowing"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Lender profile */}
      <Dialog open={Boolean(lenderDialog)} onOpenChange={(open) => !open && setLenderDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{lenderDialog?.lender ? "Edit Lender" : "New Lender"}</DialogTitle>
            <DialogDescription>One profile shared by all their borrowings.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Name *</label>
              <Input value={lenderName} onChange={(event) => setLenderName(event.target.value)} placeholder="e.g. Ajay Pandian" />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Phone</label>
              <Input value={lenderPhone} onChange={(event) => setLenderPhone(event.target.value)} placeholder="Optional" />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setLenderDialog(null)}>Cancel</Button>
            <Button type="button" size="lg" onClick={() => void handleSaveLender()} disabled={saving}>Save lender</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Record return */}
      <Dialog open={Boolean(repayTarget)} onOpenChange={(open) => { if (!open) { setRepayTarget(null); setRepayLenderId(null); } }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record Return · {repayTarget?.lenderName}</DialogTitle>
            <DialogDescription>
              Balance {repaySummary ? formatINR(repaySummary.balanceRemaining) : "₹0.00"} · principal and interest are tracked separately.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {activeBorrowingsForLender.length > 1 ? (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Which borrowing?</label>
                <SelectNative value={repayTarget?.id ?? ""} onChange={(event) => selectRepayBorrowing(event.target.value)}>
                  {activeBorrowingsForLender.map((borrowing) => (
                    <option key={borrowing.id} value={borrowing.id}>
                      {REPAYMENT_TYPE_LABELS[borrowing.repaymentType]} · {formatINR(borrowing.amount)} · {formatDateISO(borrowing.borrowedDate)}
                    </option>
                  ))}
                </SelectNative>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Amount (₹) *</label>
              <Input inputMode="decimal" value={repayAmount} onChange={(event) => setRepayAmount(event.target.value)} placeholder="Enter amount" />
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={pillClass(false)} onClick={() => setRepayAmount(repaySummary?.balanceRemaining ?? "")}>
                  Balance {repaySummary ? formatINR(repaySummary.balanceRemaining) : ""}
                </button>
                {repaySummary && D(repaySummary.suggestedInterestAmount).gt(0) ? (
                  <button type="button" className={pillClass(false)} onClick={() => { setRepayKind("INTEREST"); setRepayAmount(repaySummary.suggestedInterestAmount); }}>
                    Interest {formatINR(repaySummary.suggestedInterestAmount)}
                  </button>
                ) : null}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Type</label>
                <SelectNative value={repayKind} onChange={(event) => setRepayKind(event.target.value as BorrowingRepaymentKind)}>
                  <option value="PRINCIPAL">Principal</option>
                  <option value="INTEREST">Interest</option>
                  <option value="FULL_SETTLEMENT">Full Settlement</option>
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Mode</label>
                <SelectNative value={repayMode} onChange={(event) => setRepayMode(event.target.value as BorrowingPaymentMode)}>
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank</option>
                </SelectNative>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Date</label>
                <Input type="date" value={repayDate} onChange={(event) => setRepayDate(event.target.value)} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold">Note</label>
                <Input value={repayNote} onChange={(event) => setRepayNote(event.target.value)} placeholder="Optional" />
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => { setRepayTarget(null); setRepayLenderId(null); }}>Cancel</Button>
              <Button type="button" size="lg" onClick={() => void handleRecordRepayment()} disabled={saving}>Record return</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Lender history */}
      <Dialog open={Boolean(historyLender)} onOpenChange={(open) => !open && setHistoryLender(null)}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>History · {historyLender?.name}</DialogTitle>
            <DialogDescription>Every borrowing and repayment for this lender.</DialogDescription>
          </DialogHeader>
          {historyBorrowings.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No borrowings recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {historyBorrowings.map((borrowing) => {
                const summary = computeBorrowingSummary(borrowing, data.repayments);
                const repayments = data.repayments
                  .filter((repayment) => repayment.borrowingId === borrowing.id)
                  .sort((a, b) => (a.paidDate < b.paidDate ? -1 : a.paidDate > b.paidDate ? 1 : 0));
                return (
                  <div key={borrowing.id} className="rounded-2xl border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded-full border border-border px-2 py-0.5 font-medium">{REPAYMENT_TYPE_LABELS[borrowing.repaymentType]}</span>
                        <span className="text-muted-foreground">{formatDateISO(borrowing.borrowedDate)}</span>
                        {borrowing.reason ? <span className="truncate text-muted-foreground">· {borrowing.reason}</span> : null}
                      </div>
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", summary.isSettled ? "bg-muted text-muted-foreground" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300")}>
                        {summary.isSettled ? "Settled" : "Active"}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                      <div><p className="text-muted-foreground">Borrowed</p><p className="num font-semibold">{formatINR(borrowing.amount)}</p></div>
                      <div><p className="text-muted-foreground">Principal paid</p><p className="num font-semibold">{formatINR(summary.principalPaid)}</p></div>
                      <div><p className="text-muted-foreground">Balance</p><p className="num font-bold text-[#004643] dark:text-[#F0EDE5]">{formatINR(summary.balanceRemaining)}</p></div>
                    </div>
                    {repayments.length > 0 ? (
                      <div className="mt-2 divide-y divide-border border-t border-border/60">
                        {repayments.map((repayment) => (
                          <div key={repayment.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                            <div className="min-w-0">
                              <span className="font-medium">{REPAYMENT_KIND_LABELS[repayment.type]} · {formatINR(repayment.amount)}</span>
                              <span className="text-muted-foreground"> · {formatDateISO(repayment.paidDate)} · {MODE_LABELS[repayment.mode]}{repayment.note ? ` · ${repayment.note}` : ""}</span>
                            </div>
                            <button type="button" onClick={() => void handleDeleteRepayment(repayment)} disabled={isReadOnly} className="shrink-0 cursor-pointer rounded p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-400 dark:hover:bg-rose-950/40" aria-label="Delete repayment">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <div className="mt-2 flex gap-1.5">
                      <Button type="button" size="sm" variant="outline" className="min-h-9 flex-1" onClick={() => { setHistoryLender(null); openEdit(borrowing); }} disabled={isReadOnly}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button type="button" size="sm" variant="ghost" className="min-h-9 text-rose-600 dark:text-rose-400" onClick={() => void handleDeleteBorrowing(borrowing)} disabled={isReadOnly}>
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </Button>
                      {borrowing.status === "ACTIVE" && summary.isSettled ? (
                        <Button type="button" size="sm" variant="outline" className="min-h-9" onClick={() => void handleToggleStatus(borrowing)}>
                          Mark settled
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
