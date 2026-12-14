"use client";

import * as React from "react";
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Landmark,
  Percent,
  ReceiptIndianRupee,
} from "lucide-react";
import type {
  PublicScheduleRow,
  PublicScheduleStatus,
  PublicThavanaiLoan,
  PublicTrackedLoan,
  PublicTrackingData,
  PublicVattiLoan,
} from "@/lib/services/tracking";
import { APP_NAME, FREQUENCY_LABELS, LOAN_CATEGORY_LABELS, LOAN_CATEGORY_TONES, LOAN_STATUS_LABELS, LOAN_STATUS_TONES } from "@/lib/constants";
import { formatDateISO } from "@/lib/dates";
import { D, formatINR } from "@/lib/money";
import { Badge } from "@/components/ui/badge";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { getTamilCategoryLabel, TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";

function StatusPill({ status }: { status: string }) {
  const tone = LOAN_STATUS_TONES[status] ?? "bg-muted text-muted-foreground";
  const label = LOAN_STATUS_LABELS[status] ?? status;
  return <Badge className={tone}>{label}</Badge>;
}

const SCHEDULE_STATUS_META: Record<PublicScheduleStatus, { label: string; badgeClass: string }> = {
  PAID: {
    label: "Paid",
    badgeClass:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
  },
  PARTIALLY_PAID: {
    label: "Partial",
    badgeClass:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300",
  },
  PENDING: {
    label: "Pending",
    badgeClass: "border-border bg-muted/60 text-muted-foreground",
  },
  OVERDUE: {
    label: "Overdue",
    badgeClass:
      "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300",
  },
};

function ScheduleStatusBadge({ status }: { status: PublicScheduleStatus }) {
  const meta = SCHEDULE_STATUS_META[status] ?? SCHEDULE_STATUS_META.PENDING;
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}>
      {meta.label}
    </span>
  );
}

const INITIAL_VISIBLE_SCHEDULE_ROWS = 10;

function PaymentScheduleSection({
  loan,
  tamilHelperLabels = false,
}: {
  loan: PublicThavanaiLoan;
  tamilHelperLabels?: boolean;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const { schedule, scheduleSummary } = loan;

  const { visibleRows, hasMore } = React.useMemo(() => {
    if (expanded || schedule.length <= INITIAL_VISIBLE_SCHEDULE_ROWS) {
      return { visibleRows: schedule, hasMore: schedule.length > INITIAL_VISIBLE_SCHEDULE_ROWS };
    }
    const firstOpenIndex = schedule.findIndex((row) => row.status !== "PAID");
    const startIndex = firstOpenIndex > 2 ? Math.min(firstOpenIndex - 2, schedule.length - INITIAL_VISIBLE_SCHEDULE_ROWS) : 0;
    return {
      visibleRows: schedule.slice(startIndex, startIndex + INITIAL_VISIBLE_SCHEDULE_ROWS),
      hasMore: true,
    };
  }, [expanded, schedule]);

  return (
    <div className="border-t border-border/70 pt-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Payment Schedule</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">View your installment due dates and payment status.</p>
        </div>
        {hasMore ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" /> Show fewer
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" /> Show all {schedule.length} installments
              </>
            )}
          </button>
        ) : null}
      </div>

      {/* Compact Schedule Summary */}
      <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs sm:grid-cols-4">
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Installments</p>
          <p className="num mt-0.5 font-semibold text-foreground">{scheduleSummary.totalInstallments} total</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Paid</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
          <p className="num mt-0.5 font-semibold text-emerald-700 dark:text-emerald-400">{scheduleSummary.paidInstallments}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Pending</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
          <p className="num mt-0.5 font-semibold text-foreground">{scheduleSummary.pendingInstallments}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-rose-700 dark:text-rose-400">Overdue</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.overdue} />
          <p className="num mt-0.5 font-semibold text-rose-700 dark:text-rose-400">{scheduleSummary.overdueInstallments}</p>
        </div>
        <div className="col-span-2 grid grid-cols-1 gap-2 border-t border-border/60 pt-2 sm:col-span-4 sm:grid-cols-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Scheduled</p>
            <p className="num mt-0.5 font-semibold">{formatINR(scheduleSummary.totalScheduledAmount)}</p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Paid</p>
            <p className="num mt-0.5 font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(scheduleSummary.totalPaid)}</p>
          </div>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wide text-primary">Remaining</p>
            <p className="num mt-0.5 font-bold text-primary">{formatINR(scheduleSummary.remainingAmount)}</p>
          </div>
        </div>
      </div>

      {schedule.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border py-4 text-center text-xs text-muted-foreground">
          No installment schedule configured yet.
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border">
          <div className="grid grid-cols-[2rem_minmax(0,1fr)_auto_auto] items-center gap-2 border-b border-border bg-muted/40 px-2.5 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:grid-cols-[3rem_minmax(0,1fr)_7rem_7.5rem] sm:px-3">
            <span>#</span>
            <span>Due Date</span>
            <span className="text-right">Amount</span>
            <span className="text-right">Status</span>
          </div>
          <div className="divide-y divide-border">
            {visibleRows.map((row: PublicScheduleRow) => {
              const hasPartialPaid = row.status !== "PAID" && D(row.paidAmount).gt(0);
              return (
                <div
                  key={row.sequence}
                  className="grid grid-cols-[2rem_minmax(0,1fr)_auto_auto] items-center gap-2 px-2.5 py-2.5 text-xs sm:grid-cols-[3rem_minmax(0,1fr)_7rem_7.5rem] sm:px-3 sm:text-sm"
                >
                  <span className="num font-medium text-muted-foreground">{row.sequence}</span>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{formatDateISO(row.dueDate)}</p>
                    {hasPartialPaid ? (
                      <p className="num text-[11px] text-amber-700 dark:text-amber-300">
                        Paid {formatINR(row.paidAmount)} · Remaining {formatINR(row.remainingAmount)}
                      </p>
                    ) : null}
                  </div>
                  <span className="num text-right font-semibold text-foreground">{formatINR(row.scheduledAmount)}</span>
                  <div className="text-right">
                    <ScheduleStatusBadge status={row.status} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function ThavanaiCard({
  loan,
  tamilHelperLabels = false,
}: {
  loan: PublicThavanaiLoan;
  tamilHelperLabels?: boolean;
}) {
  return (
    <Card className="overflow-hidden border-teal-200/80 dark:border-teal-900/60">
      <CardHeader className="border-b border-border/60 bg-teal-50/40 pb-4 dark:bg-teal-950/20">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${LOAN_CATEGORY_TONES.THAVANAI}`}>
                <ReceiptIndianRupee className="h-3 w-3" /> {LOAN_CATEGORY_LABELS.THAVANAI}
              </span>
              {tamilHelperLabels ? (
                <span className="text-[11px] text-muted-foreground">{TAMIL_HELPER_LABELS.thavanai}</span>
              ) : null}
              <span className="num text-xs font-medium text-muted-foreground">{loan.reference}</span>
            </div>
            <CardTitle className="mt-2 text-lg">
              {FREQUENCY_LABELS[loan.frequency] ?? loan.frequency} Installment Plan
            </CardTitle>
          </div>
          <StatusPill status={loan.status} />
        </div>
      </CardHeader>

      <CardContent className="space-y-5 pt-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-muted/25 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Original Loan Amount</p>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.loanAmount} />
            <p className="num mt-1 text-base font-semibold">{formatINR(loan.originalLoanAmount)}</p>
          </div>
          <div className="rounded-xl border border-border bg-muted/25 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Installment</p>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.thavanai} />
            <p className="num mt-1 text-base font-semibold">
              {formatINR(loan.installmentAmount)}
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                / {(FREQUENCY_LABELS[loan.frequency] ?? loan.frequency).toLowerCase()}
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <p className="text-[11px] uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Total Paid</p>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
            <p className="num mt-1 text-base font-bold text-emerald-700 dark:text-emerald-300">{formatINR(loan.totalPaid)}</p>
          </div>
          <div className="rounded-xl border border-primary/30 bg-accent/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Remaining Amount</p>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
            <p className="num mt-1 text-base font-bold text-primary">{formatINR(loan.remainingAmount)}</p>
          </div>
          <div className="rounded-xl border border-border bg-muted/25 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Next Due Date</p>
            <p className="mt-1 flex items-center gap-1 text-sm font-semibold">
              {loan.nextDueDate ? (
                <>
                  <CalendarClock className="h-3.5 w-3.5 text-primary" />
                  {formatDateISO(loan.nextDueDate)}
                </>
              ) : loan.status === "COMPLETED" ? (
                <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Settled
                </span>
              ) : (
                "—"
              )}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">
              Payment progress: <span className="num font-semibold">{loan.progressPercent}%</span>
            </span>
            <span className="text-muted-foreground">
              <span className="num font-semibold text-foreground">{loan.installmentsPaid}</span> paid ·{" "}
              <span className="num font-semibold text-foreground">{loan.installmentsRemaining}</span> remaining (of{" "}
              {loan.installmentsTotal})
            </span>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${loan.progressPercent}%` }} />
          </div>
        </div>

        <PaymentScheduleSection loan={loan} tamilHelperLabels={tamilHelperLabels} />

        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Payment History ({loan.payments.length})
          </h3>
          {loan.payments.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-4 text-center text-xs text-muted-foreground">
              No payments recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border">
              {loan.payments.map((payment, index) => (
                <div key={`${payment.paidAtLabel}-${index}`} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                  <span className="text-xs text-muted-foreground">{payment.paidAtLabel}</span>
                  <span className="num font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(payment.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function InterestLoanCard({
  loan,
  tamilHelperLabels = false,
}: {
  loan: PublicVattiLoan;
  tamilHelperLabels?: boolean;
}) {
  const isRunVati = loan.category === "WEEKLY_RUN_VATI";
  const categoryLabel = LOAN_CATEGORY_LABELS[loan.category] ?? loan.category;
  const toneClass = LOAN_CATEGORY_TONES[loan.category] ?? "";
  const overdueAmount = D(loan.overdueInterest);
  const hasOverdue = loan.overdueCycles > 0 && overdueAmount.gt(0);
  const unitNoun = loan.cycleUnit === "day" ? "Day" : loan.cycleUnit === "month" ? "Month" : "Week";
  const unitPlural = `${unitNoun}s`;
  const frequencyLabel =
    loan.cycleUnit === "day" ? "Daily (1 Day)" : loan.cycleUnit === "month" ? "Monthly (30 Days)" : "Weekly (7 Days)";
  const rateSuffix = loan.interestRate
    ? loan.isPerDayRate
      ? `(${loan.interestRate}% / day · ${frequencyLabel})`
      : `(${loan.interestRate}% / ${loan.cycleUnit})`
    : null;

  return (
    <Card className={`overflow-hidden ${isRunVati ? "border-amber-200/80 dark:border-amber-900/60" : "border-blue-200/80 dark:border-blue-900/60"}`}>
      <CardHeader className={`border-b border-border/60 pb-4 ${isRunVati ? "bg-amber-50/40 dark:bg-amber-950/20" : "bg-blue-50/40 dark:bg-blue-950/20"}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${toneClass}`}>
                {isRunVati ? <Coins className="h-3 w-3" /> : <Percent className="h-3 w-3" />}
                {categoryLabel}
              </span>
              {tamilHelperLabels ? (
                <span className="text-[11px] text-muted-foreground">{getTamilCategoryLabel(loan.category)}</span>
              ) : null}
              <span className="num text-xs font-medium text-muted-foreground">{loan.reference}</span>
            </div>
            <CardTitle className="mt-2 text-lg">
              {isRunVati ? "Run Vati Interest Account" : "Monthly Vatti Interest Account"}
              {rateSuffix ? (
                <span className="ml-2 text-xs font-normal text-muted-foreground">{rateSuffix}</span>
              ) : null}
            </CardTitle>
          </div>
          <StatusPill status={loan.status} />
        </div>
      </CardHeader>

      <CardContent className="space-y-5 pt-5">
        {/* 1. Per-loan principal summary — isolated, never merged with other loans. */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-muted/25 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Original Principal</p>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.principal} />
            <p className="num mt-1 text-base font-semibold">{formatINR(loan.originalPrincipal)}</p>
          </div>
          <div className="rounded-xl border border-primary/30 bg-accent/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Remaining Principal</p>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.principalBalance} />
            <p className="num mt-1 text-base font-bold text-primary">{formatINR(loan.remainingPrincipal)}</p>
          </div>
        </div>

        {/* 2. Current cycle interest, next due date, and pending overdue interest. */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-muted/25 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Interest Due</p>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.interest} />
            <p className="num mt-1 text-base font-semibold">
              {formatINR(loan.currentCycleInterest)}
              <span className="ml-1 text-xs font-normal text-muted-foreground">/ {loan.cycleUnit}</span>
            </p>
            {loan.interestRate ? (
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {loan.isPerDayRate ? (
                  <>
                    Daily Rate: <span className="num">{loan.interestRate}%</span> / day · {frequencyLabel}
                  </>
                ) : (
                  <>
                    Rate: <span className="num">{loan.interestRate}%</span> / {loan.cycleUnit}
                  </>
                )}
              </p>
            ) : null}
          </div>
          <div className="rounded-xl border border-border bg-muted/25 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Next Due Date</p>
            <p className="mt-1 flex items-center gap-1 text-sm font-semibold">
              {loan.nextDueDate ? (
                <>
                  <CalendarClock className="h-3.5 w-3.5 text-primary" />
                  {formatDateISO(loan.nextDueDate)}
                </>
              ) : loan.status === "COMPLETED" ? (
                <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Settled
                </span>
              ) : (
                "—"
              )}
            </p>
          </div>
          <div
            className={`col-span-2 rounded-xl border p-3 sm:col-span-1 ${
              hasOverdue
                ? "border-rose-200/80 bg-rose-50/50 dark:border-rose-900/60 dark:bg-rose-950/20"
                : "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20"
            }`}
          >
            <p
              className={`text-[11px] uppercase tracking-wide ${
                hasOverdue ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300"
              }`}
            >
              Pending Overdue Interest
            </p>
            <TamilSubLabel
              show={tamilHelperLabels}
              text={hasOverdue ? TAMIL_HELPER_LABELS.overdue : TAMIL_HELPER_LABELS.interestBalance}
            />
            <p
              className={`num mt-1 text-base font-bold ${
                hasOverdue ? "text-rose-700 dark:text-rose-300" : "text-emerald-700 dark:text-emerald-300"
              }`}
            >
              {formatINR(loan.overdueInterest)}
            </p>
            <p className={`mt-0.5 text-[11px] ${hasOverdue ? "text-rose-600 dark:text-rose-300" : "text-emerald-600 dark:text-emerald-300"}`}>
              {hasOverdue ? (
                `${loan.overdueCycles} ${unitPlural} Due`
              ) : (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Paid up
                </span>
              )}
            </p>
          </div>
        </div>

        {/* 3. Concise cycle overview — no dozens of empty future rows. */}
        <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs">
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Paid {unitPlural}</p>
            <p className="num mt-0.5 font-semibold text-emerald-700 dark:text-emerald-400">
              {loan.paidCycles} of {loan.totalCycles}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Overdue {unitPlural}</p>
            <p className={`num mt-0.5 font-semibold ${hasOverdue ? "text-rose-700 dark:text-rose-400" : "text-foreground"}`}>
              {loan.overdueCycles}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Next Upcoming</p>
            <p className="num mt-0.5 font-semibold text-foreground">
              {loan.nextDueDate ? formatDateISO(loan.nextDueDate) : "—"}
            </p>
          </div>
        </div>

        {loan.dayBreakdowns.length > 0 ? (
          <div className="space-y-2 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 dark:border-amber-900/60 dark:bg-amber-950/20">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
              Partial Days Tracking
            </p>
            <div className="flex flex-wrap gap-1.5">
              {loan.dayBreakdowns.map((breakdown) => (
                <span
                  key={`${breakdown.sequence}-${breakdown.dueDate}`}
                  className="inline-flex max-w-full flex-wrap items-center gap-x-1 whitespace-normal rounded-full border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <span className="text-muted-foreground dark:text-amber-300/80">
                    #{breakdown.sequence} · {formatDateISO(breakdown.dueDate)}
                  </span>
                  {breakdown.paidDays > 0 ? (
                    <span className="num">
                      {breakdown.paidDays} Days Paid ({formatINR(breakdown.paidAmount)})
                    </span>
                  ) : null}
                  {breakdown.paidDays > 0 && breakdown.pendingDays > 0 ? <span>•</span> : null}
                  {breakdown.pendingDays > 0 ? (
                    <span className="num">
                      {breakdown.pendingDays} Days Pending ({formatINR(breakdown.pendingAmount)})
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        <p className="rounded-lg bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          {isRunVati
            ? "Interest payments cover interest charges only and do not reduce the principal balance."
            : "Interest payments cover interest charges only and do not reduce the principal balance."}
        </p>

        {/* 4. Payment history — clearly separates interest from principal reduction. */}
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Payment History ({loan.payments.length})
          </h3>
          {loan.payments.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-4 text-center text-xs text-muted-foreground">
              No payments recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border">
              {loan.payments.map((payment, index) => {
                const interest = D(payment.interestAmount);
                const principal = D(payment.principalAmount);
                return (
                  <div
                    key={`${payment.paidAtLabel}-${index}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{payment.paidAtLabel}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        {interest.gt(0) ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                            Interest Payment <span className="num">{formatINR(payment.interestAmount)}</span>
                          </span>
                        ) : null}
                        {principal.gt(0) ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-medium text-primary">
                            Principal Reduction <span className="num">-{formatINR(payment.principalAmount)}</span>
                          </span>
                        ) : null}
                        {interest.lte(0) && principal.lte(0) ? (
                          <span className="text-muted-foreground">Payment</span>
                        ) : null}
                      </div>
                    </div>
                    <span className="num font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(payment.amount)}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

const TRACKING_CATEGORY_ORDER = ["THAVANAI", "MONTHLY_VATTI", "WEEKLY_RUN_VATI"] as const;
type TrackingCategory = (typeof TRACKING_CATEGORY_ORDER)[number];

export function PublicTrackingView({ data }: { data: PublicTrackingData }) {
  const categoryGroups = React.useMemo(
    () =>
      TRACKING_CATEGORY_ORDER.map((category) => ({
        category,
        loans: data.loans.filter((loan) => loan.category === category),
      })).filter((group) => group.loans.length > 0),
    [data.loans],
  );

  const showCategoryTabs = categoryGroups.length >= 2 || data.loans.length >= 3;
  const [selectedCategory, setSelectedCategory] = React.useState<TrackingCategory>(
    () => categoryGroups[0]?.category ?? "THAVANAI",
  );

  const activeCategory = categoryGroups.some((group) => group.category === selectedCategory)
    ? selectedCategory
    : categoryGroups[0]?.category;

  const visibleLoans: PublicTrackedLoan[] = React.useMemo(() => {
    if (!showCategoryTabs || !activeCategory) return data.loans;
    return data.loans.filter((loan) => loan.category === activeCategory);
  }, [data.loans, showCategoryTabs, activeCategory]);

  const tamilHelperLabels = Boolean(data.tamilHelperLabels);

  return (
    <div className="min-h-screen overflow-x-hidden bg-background">
      <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
        {/* Header */}
        <header className="mb-6 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6">
          <div className="flex items-center gap-3">
            <BrandLogo src={data.logoUrl} size="md" className="h-11 w-11 shrink-0 rounded-2xl" />
            <div className="min-w-0 flex-1">
              <h1 className="wrap-break-word text-lg font-semibold tracking-tight text-foreground sm:text-xl">
                {data.businessName || APP_NAME} – Payment Status
              </h1>
              <p className="text-xs text-muted-foreground sm:text-sm">View your loan repayment progress</p>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-border/70 pt-4">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Customer</p>
              <p className="mt-0.5 wrap-break-word text-xl font-bold tracking-tight text-foreground sm:text-3xl">
                {data.customerName}
              </p>
            </div>
            <div className="shrink-0 text-left sm:text-right">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Loans</p>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.loans} />
              <p className="num mt-0.5 text-sm font-medium text-foreground">
                {data.summary.activeLoans} active · {data.summary.totalLoans} total
              </p>
            </div>
          </div>

          {/* Loan-type selector directly below the borrower name. Only categories the
              borrower actually holds are shown, and amounts are never combined here. */}
          {showCategoryTabs ? (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-border/70 pt-4">
              {categoryGroups.map((group) => {
                const isActive = group.category === activeCategory;
                return (
                  <button
                    key={group.category}
                    type="button"
                    onClick={() => setSelectedCategory(group.category)}
                    aria-pressed={isActive}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {LOAN_CATEGORY_LABELS[group.category] ?? group.category}
                    {tamilHelperLabels ? ` · ${getTamilCategoryLabel(group.category)}` : ""}
                    <span
                      className={`rounded-full px-1.5 text-[10px] font-bold ${
                        isActive ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-foreground"
                      }`}
                    >
                      {group.loans.length}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </header>

        {/* Loan Cards */}
        {visibleLoans.length === 0 ? (
          <Card className="p-8 text-center">
            <Landmark className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium text-foreground">No active or completed loans to display</p>
            <p className="mt-1 text-xs text-muted-foreground">Please check back later or contact your lender for details.</p>
          </Card>
        ) : (
          <div className="space-y-5">
            {visibleLoans.map((loan) =>
              loan.category === "THAVANAI" ? (
                <ThavanaiCard key={loan.reference} loan={loan} tamilHelperLabels={tamilHelperLabels} />
              ) : (
                <InterestLoanCard key={loan.reference} loan={loan} tamilHelperLabels={tamilHelperLabels} />
              ),
            )}
          </div>
        )}

        <footer className="mt-8 text-center text-[11px] text-muted-foreground">
          Refresh this page anytime to see your latest updated balances and payment history.
        </footer>
      </div>
    </div>
  );
}
