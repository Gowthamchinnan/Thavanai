"use client";

import * as React from "react";
import Link from "next/link";
import {
  CalendarClock,
  Coins,
  FileText,
  Hourglass,
  Landmark,
  Percent,
  ReceiptIndianRupee,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import type { Customer } from "@prisma/client";
import type { CustomerLoanSummary } from "@/lib/services/customers";
import { formatINR, percent } from "@/lib/money";
import { formatDateISO, formatDateTimeIndia, getIndiaTodayISO } from "@/lib/dates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { getTamilCategoryLabel, TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { LoanCategoryBadge, LoanStatusBadge, PaymentStatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import {
  FREQUENCY_LABELS,
  INTEREST_CALCULATION_METHOD_LABELS,
  PAYMENT_MODE_LABELS,
} from "@/lib/constants";
import {
  DEFAULT_LOAN_CATEGORY_PERMISSIONS,
  formatEnabledCategoriesLabel,
  type LoanCategoryPermissions,
} from "@/lib/loan-permissions";

interface PaymentRow {
  id: string;
  receiptNumber: string;
  paidAt: Date;
  amount: { toString(): string } | string | number;
  principalAmount?: { toString(): string } | string | number | null;
  interestAmount?: { toString(): string } | string | number | null;
  previousPrincipal?: { toString(): string } | string | number | null;
  newPrincipal?: { toString(): string } | string | number | null;
  previousInterest?: { toString(): string } | string | number | null;
  newInterest?: { toString(): string } | string | number | null;
  mode: string;
  status: string;
  notes?: string | null;
  loan: {
    reference: string;
    category: string;
  };
  createdBy: {
    name: string;
  } | null;
}

interface CustomerDetailViewProps {
  customer: Customer;
  loans: CustomerLoanSummary[];
  thavanaiLoans: CustomerLoanSummary[];
  monthlyVattiLoans: CustomerLoanSummary[];
  weeklyRunVatiLoans: CustomerLoanSummary[];
  payments: PaymentRow[];
  permissions?: LoanCategoryPermissions;
  tamilHelperLabels?: boolean;
  stats: {
    totalLoans: number;
    activeLoans: number;
    totalPrincipalDisbursed: string;
    totalCollected: string;
    outstandingPrincipal: string;
    outstandingInterest: string;
    totalOutstandingBalance: string;
    totalOverdue: string;
  };
}

export function CustomerDetailView({
  customer,
  loans,
  thavanaiLoans,
  monthlyVattiLoans,
  weeklyRunVatiLoans = [],
  payments,
  stats,
  permissions = DEFAULT_LOAN_CATEGORY_PERMISSIONS,
  tamilHelperLabels = false,
}: CustomerDetailViewProps) {
  const showThavanaiTab = permissions.enableThavanai || (thavanaiLoans ?? []).length > 0;
  const showVattiTab = permissions.enableMonthlyVatti || (monthlyVattiLoans ?? []).length > 0;
  const showRunVatiTab = permissions.enableWeeklyRunVati || (weeklyRunVatiLoans ?? []).length > 0;
  const [activeTab, setActiveTab] = React.useState<"all" | "thavanai" | "vatti" | "runVati">("all");

  const displayedLoans = React.useMemo(() => {
    switch (activeTab) {
      case "thavanai":
        return thavanaiLoans;
      case "vatti":
        return monthlyVattiLoans;
      case "runVati":
        return weeklyRunVatiLoans;
      default:
        return loans;
    }
  }, [activeTab, loans, thavanaiLoans, monthlyVattiLoans, weeklyRunVatiLoans]);

  const activeThavanaiCount = (thavanaiLoans ?? []).filter((l) => l.status === "ACTIVE").length;
  const activeMonthlyCount = (monthlyVattiLoans ?? []).filter((l) => l.status === "ACTIVE").length;
  const activeWeeklyCount = (weeklyRunVatiLoans ?? []).filter((l) => l.status === "ACTIVE").length;
  const hasOverdue = Number(stats.totalOverdue) > 0;
  const totalBook = Number(stats.totalCollected) + Number(stats.totalOutstandingBalance);
  const collectionProgress = totalBook > 0 ? Math.min(100, percent(stats.totalCollected, totalBook)) : 0;
  const activeMix = [
    showThavanaiTab ? `${activeThavanaiCount} Thav` : null,
    showVattiTab ? `${activeMonthlyCount} Vatti` : null,
    showRunVatiTab ? `${activeWeeklyCount} Run Vati` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-6">
      {/* 4-Card Customer KPI Grid */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <div className="card-surface flex flex-col justify-between border-l-[3px] border-l-[#051F20] p-3.5 dark:border-l-[#DAF1DE] sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Total Disbursed
              </span>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.netDisbursed} />
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE]/70 text-[#051F20] dark:bg-[#163832] dark:text-[#DAF1DE]">
              <Landmark className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={stats.totalPrincipalDisbursed} size="lg" />
          </div>
          <div className="mt-2.5 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            <span className="num font-semibold text-[#051F20] dark:text-[#DAF1DE]">{stats.activeLoans}</span> active /{" "}
            <span className="num font-semibold text-[#051F20] dark:text-[#DAF1DE]">{stats.totalLoans}</span> total
          </div>
        </div>

        <div className="card-surface flex flex-col justify-between border-l-[3px] border-l-[#235347] p-3.5 dark:border-l-[#8EB69B] sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Total Collected
              </span>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#8EB69B]">
              <ReceiptIndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={stats.totalCollected} tone="emerald" size="lg" />
          </div>
          <div className="mt-2.5 space-y-1.5 border-t border-[#D3E6D8]/60 pt-2 dark:border-[#163832]">
            <div className="flex items-center justify-between text-[11px] text-[#4A6B5D] dark:text-[#8EB69B]">
              <span>Prin + Vatti</span>
              <span className="num font-semibold">{collectionProgress}%</span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-[#DAF1DE] dark:bg-[#163832]">
              <div
                className="h-full rounded-full bg-[#235347] transition-all dark:bg-[#8EB69B]"
                style={{ width: `${collectionProgress}%` }}
              />
            </div>
          </div>
        </div>

        <div className="card-surface flex flex-col justify-between border-l-[3px] border-l-amber-600 p-3.5 sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Outstanding
              </span>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
              <Hourglass className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={stats.totalOutstandingBalance} tone="gold" size="lg" />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-1.5 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            <span>
              Prin: <CurrencyDisplay amount={stats.outstandingPrincipal} size="xs" showDecimals={false} />
            </span>
            <span>·</span>
            <span>
              Vatti: <CurrencyDisplay amount={stats.outstandingInterest} tone="gold" size="xs" showDecimals={false} />
            </span>
          </div>
        </div>

        <div className="card-surface flex flex-col justify-between border-l-[3px] border-l-rose-700 p-3.5 sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Overdue Amount
              </span>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.overdue} />
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400">
              <TriangleAlert className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={stats.totalOverdue} tone={hasOverdue ? "rose" : "default"} size="lg" />
          </div>
          <div className="mt-2.5 truncate border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            {activeMix || "0 active loans"}
          </div>
        </div>
      </div>

      {/* Customer Info Card */}
      {(customer.address || customer.notes) && (
        <Card>
          <CardContent className="grid gap-4 p-5 sm:grid-cols-2">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Address</p>
              <p className="mt-1 text-sm">{customer.address || "—"}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Internal notes</p>
              <p className="mt-1 whitespace-pre-line text-sm">{customer.notes || "—"}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Category Tabs for Loans */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                activeTab === "all"
                  ? "bg-[#235347] text-white shadow-sm dark:bg-[#235347] dark:text-[#DAF1DE]"
                  : "text-[#4A6B5D] hover:bg-[#DAF1DE]/60 dark:text-[#8EB69B] dark:hover:bg-[#163832]"
              }`}
            >
              All Loans
              <span className="text-[11px] bg-white/20 px-1.5 py-0.5 rounded-full">{loans.length}</span>
            </button>

            {showThavanaiTab ? (
              <button
                type="button"
                onClick={() => setActiveTab("thavanai")}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  activeTab === "thavanai"
                    ? "bg-[#163832] text-[#DAF1DE] shadow-sm dark:bg-[#235347] dark:text-[#DAF1DE]"
                    : "text-[#4A6B5D] hover:bg-[#DAF1DE]/60 dark:text-[#8EB69B] dark:hover:bg-[#163832]"
                }`}
              >
                <ReceiptIndianRupee className="h-3.5 w-3.5" /> Thavanai
                <span className="text-[11px] bg-white/20 px-1.5 py-0.5 rounded-full">{thavanaiLoans.length}</span>
              </button>
            ) : null}

            {showVattiTab ? (
              <button
                type="button"
                onClick={() => setActiveTab("vatti")}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  activeTab === "vatti"
                    ? "bg-[#051F20] text-[#DAF1DE] shadow-sm dark:bg-[#235347] dark:text-[#DAF1DE]"
                    : "text-[#4A6B5D] hover:bg-[#DAF1DE]/60 dark:text-[#8EB69B] dark:hover:bg-[#163832]"
                }`}
              >
                <Percent className="h-3.5 w-3.5" /> Vatti
                <span className="text-[11px] bg-white/20 px-1.5 py-0.5 rounded-full">{monthlyVattiLoans.length}</span>
              </button>
            ) : null}

            {showRunVatiTab ? (
              <button
                type="button"
                onClick={() => setActiveTab("runVati")}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                  activeTab === "runVati"
                    ? "bg-amber-600 text-white shadow-sm"
                    : "text-[#4A6B5D] hover:bg-[#DAF1DE]/60 dark:text-[#8EB69B] dark:hover:bg-[#163832]"
                }`}
              >
                <Coins className="h-3.5 w-3.5" /> Run Vati
                <span className="text-[11px] bg-white/25 px-1.5 py-0.5 rounded-full">{(weeklyRunVatiLoans ?? []).length}</span>
              </button>
            ) : null}
          </div>

          <Button asChild size="sm">
            <Link
              href={`/loans/new?customerId=${customer.id}${
                activeTab === "vatti"
                  ? "&category=MONTHLY_VATTI"
                  : activeTab === "runVati"
                    ? "&category=WEEKLY_RUN_VATI"
                    : activeTab === "thavanai"
                      ? "&category=THAVANAI"
                      : ""
              }`}
            >
              + New loan for {customer.fullName}
            </Link>
          </Button>
        </div>

        {displayedLoans.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title={`No ${activeTab === "all" ? "" : activeTab === "runVati" ? "Run Vati" : activeTab === "vatti" ? "Vatti" : "Thavanai"} loans for this customer`}
            description="Create an account under any loan category without restrictions."
            actionHref={`/loans/new?customerId=${customer.id}`}
            actionLabel="Create loan"
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {displayedLoans.map((loan) => (
              <Card
                key={loan.id}
                className="flex flex-col justify-between p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:hover:border-[#235347]"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <LoanCategoryBadge category={loan.category} />
                        {tamilHelperLabels ? (
                          <span className="text-[11px] text-muted-foreground">{getTamilCategoryLabel(loan.category)}</span>
                        ) : null}
                        <Link href={`/loans/${loan.id}`} className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">
                          Loan No: {loan.reference}
                        </Link>
                      </div>
                      <p className="mt-1.5 text-sm font-semibold text-foreground">
                        {customer.fullName}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {loan.category === "THAVANAI"
                          ? `${FREQUENCY_LABELS[loan.frequency]} · ${loan.installmentCount} × ${formatINR(loan.installmentAmount)}`
                          : loan.category === "MONTHLY_VATTI"
                          ? `${loan.interestRate}% / month · ${INTEREST_CALCULATION_METHOD_LABELS[loan.interestType ?? "FLAT_SIMPLE"]}`
                          : `${loan.interestRate}% / ${loan.frequency === "DAILY" ? "day" : loan.frequency === "MONTHLY" ? "month" : "week"} · ${INTEREST_CALCULATION_METHOD_LABELS[loan.interestType ?? "FLAT_SIMPLE"]}`}
                      </p>
                    </div>
                    <LoanStatusBadge status={loan.status} />
                  </div>

                  {loan.category === "THAVANAI" ? (
                    <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#D3E6D8]/60 pt-3 text-xs dark:border-[#163832]">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Repayment</p>
                        <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.loanAmount} />
                        <div className="mt-0.5"><CurrencyDisplay amount={loan.totalRepayment} size="sm" /></div>
                        <p className="num text-[10px] text-muted-foreground">Disb: {formatINR(loan.netDisbursed)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Collected</p>
                        <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
                        <div className="mt-0.5"><CurrencyDisplay amount={loan.collected} tone="emerald" size="sm" /></div>
                        <p className="num text-[10px] text-muted-foreground">Ded: {formatINR(loan.deductionAmount)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Outstanding</p>
                        <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
                        <div className="mt-0.5"><CurrencyDisplay amount={loan.outstanding} tone="indigo" size="sm" /></div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#D3E6D8]/60 pt-3 text-xs sm:grid-cols-4 dark:border-[#163832]">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Principal</p>
                        <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.principal} />
                        <div className="mt-0.5"><CurrencyDisplay amount={loan.nominalAmount} size="sm" /></div>
                        <p className="num text-[10px] text-muted-foreground">Paid: {formatINR(loan.principalPaid)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Outst. Prin.</p>
                        <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.principalBalance} />
                        <div className="mt-0.5"><CurrencyDisplay amount={loan.outstandingPrincipal} size="sm" /></div>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Pend. Vatti</p>
                        <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.interestBalance} />
                        <div className="mt-0.5"><CurrencyDisplay amount={loan.pendingInterest} tone="gold" size="sm" /></div>
                        <p className="num text-[10px] text-muted-foreground">Paid: {formatINR(loan.interestPaid)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Total Outst.</p>
                        <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
                        <div className="mt-0.5"><CurrencyDisplay amount={loan.outstanding} tone="indigo" size="sm" /></div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                  <div className="text-muted-foreground">
                    {loan.overdueCount > 0 ? (
                      <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
                        <TriangleAlert className="h-3.5 w-3.5" /> {loan.overdueCount} overdue · {formatINR(loan.overdueAmount)}
                      </span>
                    ) : loan.nextDueDate ? (
                      <span className="flex items-center gap-1">
                        <CalendarClock className="h-3.5 w-3.5" /> Next {formatDateISO(loan.nextDueDate)} · {formatINR(loan.nextDueAmount ?? "0")}
                      </span>
                    ) : (
                      <span>No active dues</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/loans/${loan.id}`}>
                        <FileText className="h-3.5 w-3.5" /> View
                      </Link>
                    </Button>
                    {loan.status === "ACTIVE" && (
                      <Button asChild size="sm">
                        <Link href={`/loans/${loan.id}?pay=1`}>
                          <ReceiptIndianRupee className="h-3.5 w-3.5" /> Pay
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* Chronological Combined Customer Ledger */}
      <Card>
        <CardHeader className="flex-row items-center justify-between pb-2">
          <div>
            <CardTitle>Chronological Combined Ledger</CardTitle>
            <p className="text-xs text-muted-foreground">
              All payment transactions across {formatEnabledCategoriesLabel(permissions)} accounts in chronological order.
            </p>
          </div>
          <Badge variant="outline">{payments.length} transactions</Badge>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No payments recorded for this customer.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-190 text-sm">
                <thead className="border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 text-left">Receipt</th>
                    <th className="px-2 py-2 text-left">Category</th>
                    <th className="px-2 py-2 text-left">Loan</th>
                    <th className="px-2 py-2 text-left">Date</th>
                    <th className="px-2 py-2 text-left">Breakdown / Balances</th>
                    <th className="px-2 py-2 text-right">Amount</th>
                    <th className="px-2 py-2 text-left">Mode</th>
                    <th className="px-2 py-2 text-left">Status</th>
                    <th className="px-2 py-2 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {payments.map((payment) => {
                    const isVatti = payment.loan.category === "MONTHLY_VATTI" || payment.loan.category === "WEEKLY_RUN_VATI";
                    return (
                      <tr key={payment.id} className={payment.status === "VOIDED" ? "text-muted-foreground opacity-70" : undefined}>
                        <td className="px-2 py-2.5">
                          <Link href={`/payments/${payment.id}`} className="num text-xs font-semibold hover:underline">
                            {payment.receiptNumber}
                          </Link>
                        </td>
                        <td className="px-2 py-2.5">
                          <LoanCategoryBadge category={payment.loan.category} className="text-[10px]" />
                        </td>
                        <td className="px-2 py-2.5 text-xs text-muted-foreground">
                          <Link href={`/loans?q=${payment.loan.reference}`} className="hover:underline">
                            {payment.loan.reference}
                          </Link>
                        </td>
                        <td className="px-2 py-2.5 text-xs">{formatDateTimeIndia(payment.paidAt)}</td>
                        <td className="px-2 py-2.5 text-xs">
                          {isVatti ? (
                            <div>
                              <span className="font-medium">Prin: {formatINR(payment.principalAmount ?? "0")}</span>
                              <span className="mx-1 text-muted-foreground">·</span>
                              <span className="font-medium text-amber-700 dark:text-amber-400">Int: {formatINR(payment.interestAmount ?? "0")}</span>
                              {payment.newPrincipal && (
                                <p className="text-[10px] text-muted-foreground">
                                  Bal: {formatINR(payment.newPrincipal)}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">Installment repayment</span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <CurrencyDisplay
                            amount={payment.amount}
                            size="sm"
                            strikethrough={payment.status === "VOIDED"}
                          />
                        </td>
                        <td className="px-2 py-2.5 text-xs">{PAYMENT_MODE_LABELS[payment.mode] ?? payment.mode}</td>
                        <td className="px-2 py-2.5">
                          <PaymentStatusBadge status={payment.status} />
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/payments/${payment.id}`}>View</Link>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <Badge variant="outline">
          <CalendarClock className="mr-1 h-3 w-3" /> Customer registered {formatDateISO(getIndiaTodayISO(customer.createdAt))}
        </Badge>
        <Badge variant="outline">All amounts in INR (₹)</Badge>
        <Badge variant="outline">Multi-loan accounts maintained separately</Badge>
      </div>
    </div>
  );
}
