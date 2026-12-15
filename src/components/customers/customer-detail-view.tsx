"use client";

import * as React from "react";
import Link from "next/link";
import {
  CalendarClock,
  ChevronDown,
  Coins,
  Hourglass,
  Percent,
  ReceiptIndianRupee,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import type { Customer } from "@prisma/client";
import type { CustomerLoanSummary } from "@/lib/services/customers";
import { formatINR } from "@/lib/money";
import { formatDateISO, formatDateTimeIndia, getIndiaTodayISO } from "@/lib/dates";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { getTamilCategoryLabel, TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { LoanCategoryBadge, LoanStatusBadge, PaymentStatusBadge } from "@/components/shared/status-badge";
import { EmptyState } from "@/components/shared/empty-state";
import { PAYMENT_MODE_LABELS } from "@/lib/constants";
import {
  DEFAULT_LOAN_CATEGORY_PERMISSIONS,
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
  const showCategoryBadge =
    [permissions.enableThavanai, permissions.enableMonthlyVatti, permissions.enableWeeklyRunVati].filter(Boolean)
      .length > 1;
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

  const hasOverdue = Number(stats.totalOverdue) > 0;

  return (
    <div className="space-y-6">
      {/* Key numbers: compact rows on phones, tiles from sm up */}
      <section aria-label="Customer summary" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface divide-y divide-border px-4 sm:contents sm:divide-y-0">
          <div className="py-2.5 sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-sm">
            <div className="flex min-h-11 items-center justify-between gap-3 sm:min-h-0 sm:flex-col sm:items-stretch sm:gap-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400 sm:flex">
                  <Hourglass className="h-4 w-4" />
                </span>
                <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Total balance
                </span>
              </div>
              <div className="shrink-0 sm:mt-1">
                <CurrencyDisplay amount={stats.totalOutstandingBalance} tone="gold" size="xl" />
              </div>
            </div>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
          </div>

          <div className="py-2.5 sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-sm">
            <div className="flex min-h-11 items-center justify-between gap-3 sm:min-h-0 sm:flex-col sm:items-stretch sm:gap-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#8EB69B] sm:flex">
                  <Wallet className="h-4 w-4" />
                </span>
                <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Active loans
                </span>
              </div>
              <div className="shrink-0 sm:mt-1">
                <p className="num text-xl font-semibold">
                  {stats.activeLoans}
                  <span className="text-xs font-normal text-muted-foreground"> of {stats.totalLoans}</span>
                </p>
              </div>
            </div>
          </div>

          <div className="py-2.5 sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-sm">
            <div className="flex min-h-11 items-center justify-between gap-3 sm:min-h-0 sm:flex-col sm:items-stretch sm:gap-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400 sm:flex">
                  <TriangleAlert className="h-4 w-4" />
                </span>
                <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Overdue
                </span>
              </div>
              <div className="shrink-0 sm:mt-1">
                <CurrencyDisplay amount={stats.totalOverdue} tone={hasOverdue ? "rose" : "default"} size="xl" />
              </div>
            </div>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.overdue} />
          </div>

          <div className="py-2.5 sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-sm">
            <div className="flex min-h-11 items-center justify-between gap-3 sm:min-h-0 sm:flex-col sm:items-stretch sm:gap-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#8EB69B] sm:flex">
                  <ReceiptIndianRupee className="h-4 w-4" />
                </span>
                <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Total collected
                </span>
              </div>
              <div className="shrink-0 sm:mt-1">
                <CurrencyDisplay amount={stats.totalCollected} tone="emerald" size="xl" />
              </div>
            </div>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
          </div>
        </div>
      </section>

      {/* Loans: open by default so the primary content is visible on load */}
      <details open className="card-surface px-4">
        <summary className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
          <span>
            Loans <span className="num font-normal text-muted-foreground">({loans.length})</span>
          </span>
          <ChevronDown className="details-chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform" />
        </summary>

        <div className="border-t border-border pb-4 pt-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("all")}
                className={`flex min-h-11 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === "all"
                    ? "bg-[#235347] text-white shadow-sm dark:bg-[#235347] dark:text-[#DAF1DE]"
                    : "text-[#4A6B5D] hover:bg-[#DAF1DE]/60 dark:text-[#8EB69B] dark:hover:bg-[#163832]"
                }`}
              >
                All Loans
                <span className="num rounded-full bg-white/20 px-1.5 py-0.5 text-xs">{loans.length}</span>
              </button>

              {showThavanaiTab ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("thavanai")}
                  className={`flex min-h-11 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === "thavanai"
                      ? "bg-[#163832] text-[#DAF1DE] shadow-sm dark:bg-[#235347] dark:text-[#DAF1DE]"
                      : "text-[#4A6B5D] hover:bg-[#DAF1DE]/60 dark:text-[#8EB69B] dark:hover:bg-[#163832]"
                  }`}
                >
                  <ReceiptIndianRupee className="h-3.5 w-3.5" /> Thavanai
                  <span className="num rounded-full bg-white/20 px-1.5 py-0.5 text-xs">{thavanaiLoans.length}</span>
                </button>
              ) : null}

              {showVattiTab ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("vatti")}
                  className={`flex min-h-11 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === "vatti"
                      ? "bg-[#051F20] text-[#DAF1DE] shadow-sm dark:bg-[#235347] dark:text-[#DAF1DE]"
                      : "text-[#4A6B5D] hover:bg-[#DAF1DE]/60 dark:text-[#8EB69B] dark:hover:bg-[#163832]"
                  }`}
                >
                  <Percent className="h-3.5 w-3.5" /> Vatti
                  <span className="num rounded-full bg-white/20 px-1.5 py-0.5 text-xs">{monthlyVattiLoans.length}</span>
                </button>
              ) : null}

              {showRunVatiTab ? (
                <button
                  type="button"
                  onClick={() => setActiveTab("runVati")}
                  className={`flex min-h-11 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === "runVati"
                      ? "bg-amber-600 text-white shadow-sm"
                      : "text-[#4A6B5D] hover:bg-[#DAF1DE]/60 dark:text-[#8EB69B] dark:hover:bg-[#163832]"
                  }`}
                >
                  <Coins className="h-3.5 w-3.5" /> Run Vati
                  <span className="num rounded-full bg-white/25 px-1.5 py-0.5 text-xs">
                    {(weeklyRunVatiLoans ?? []).length}
                  </span>
                </button>
              ) : null}
            </div>

            <Button asChild size="sm" variant="outline">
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
                New loan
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
                <Card key={loan.id} className="flex flex-col justify-between gap-3 p-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {showCategoryBadge ? <LoanCategoryBadge category={loan.category} /> : null}
                      <Link
                        href={`/loans/${loan.id}`}
                        className="num text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                      >
                        Loan No: {loan.reference}
                      </Link>
                      {tamilHelperLabels ? (
                        <span className="text-xs text-muted-foreground">{getTamilCategoryLabel(loan.category)}</span>
                      ) : null}
                      {loan.status !== "ACTIVE" ? <LoanStatusBadge status={loan.status} /> : null}
                    </div>

                    <div className="grid grid-cols-1 gap-1 border-t border-border/60 pt-2 sm:grid-cols-3 sm:gap-2">
                      <div className="flex items-center justify-between gap-2 sm:block">
                        <span className="text-xs text-muted-foreground">Collected</span>
                        <div className="sm:mt-0.5">
                          <CurrencyDisplay amount={loan.collected} tone="emerald" size="sm" />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 sm:block">
                        <span className="text-xs text-muted-foreground">Outstanding</span>
                        <div className="sm:mt-0.5">
                          <CurrencyDisplay amount={loan.outstanding} tone="indigo" size="lg" />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 sm:block">
                        <span className="text-xs text-muted-foreground">
                          {loan.overdueCount > 0 ? "Overdue" : "Next due"}
                        </span>
                        {loan.overdueCount > 0 ? (
                          <p className="num text-right text-xs font-semibold text-rose-600 dark:text-rose-400 sm:mt-0.5 sm:text-left">
                            {loan.overdueCount} · {formatINR(loan.overdueAmount)}
                          </p>
                        ) : loan.nextDueDate ? (
                          <p className="num text-right text-xs font-medium sm:mt-0.5 sm:text-left">
                            {formatDateISO(loan.nextDueDate)}
                            <span className="text-muted-foreground"> · {formatINR(loan.nextDueAmount ?? "0")}</span>
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground sm:mt-0.5">—</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 border-t border-border/60 pt-3">
                    {loan.status === "ACTIVE" ? (
                      <Button asChild size="lg" className="flex-1">
                        <Link href={`/loans/${loan.id}?pay=1`}>Pay</Link>
                      </Button>
                    ) : null}
                    <Button asChild variant="outline" size="lg" className="shrink-0">
                      <Link href={`/loans/${loan.id}`}>View</Link>
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </details>

      {/* Payment history */}
      <details className="card-surface px-4">
        <summary className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
          <span>
            Payment history <span className="num font-normal text-muted-foreground">({payments.length})</span>
          </span>
          <ChevronDown className="details-chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform" />
        </summary>

        <div className="border-t border-border pb-4 pt-4">
          {payments.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No payments recorded for this customer.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-190 text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 text-left">Receipt</th>
                    {showCategoryBadge ? <th className="px-2 py-2 text-left">Category</th> : null}
                    <th className="px-2 py-2 text-left">Loan</th>
                    <th className="px-2 py-2 text-left">Date</th>
                    <th className="px-2 py-2 text-left">Breakdown / Balances</th>
                    <th className="px-2 py-2 text-right">Amount</th>
                    <th className="px-2 py-2 text-left">Mode</th>
                    <th className="px-2 py-2 text-left">Status</th>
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
                        {showCategoryBadge ? (
                          <td className="px-2 py-2.5">
                            <LoanCategoryBadge category={payment.loan.category} />
                          </td>
                        ) : null}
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
                              <span className="font-medium text-amber-700 dark:text-amber-400">
                                Int: {formatINR(payment.interestAmount ?? "0")}
                              </span>
                              {payment.newPrincipal && (
                                <p className="text-xs text-muted-foreground">Bal: {formatINR(payment.newPrincipal)}</p>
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
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </details>

      {/* Address & internal notes */}
      {customer.address || customer.notes ? (
        <details className="card-surface px-4">
          <summary className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
            Notes &amp; address
            <ChevronDown className="details-chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform" />
          </summary>
          <div className="grid gap-4 border-t border-border pb-4 pt-4 sm:grid-cols-2">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Address</p>
              <p className="mt-1 text-sm">{customer.address || "—"}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Internal notes</p>
              <p className="mt-1 whitespace-pre-line text-sm">{customer.notes || "—"}</p>
            </div>
          </div>
        </details>
      ) : null}

      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        <Badge variant="outline">
          <CalendarClock className="mr-1 h-3 w-3" /> Customer registered {formatDateISO(getIndiaTodayISO(customer.createdAt))}
        </Badge>
      </div>
    </div>
  );
}
