import Link from "next/link";
import { ArrowRight, CalendarClock, CheckCircle2 } from "lucide-react";
import type { DashboardData } from "@/lib/services/dashboard";
import { DEFAULT_LOAN_CATEGORY_PERMISSIONS, type LoanCategoryPermissions } from "@/lib/loan-permissions";
import { formatINR } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { LOAN_CATEGORY_LABELS, LOAN_CATEGORY_TONES, PAYMENT_MODE_LABELS } from "@/lib/constants";

export function DashboardView({
  data,
  permissions = DEFAULT_LOAN_CATEGORY_PERMISSIONS,
}: {
  data: DashboardData;
  permissions?: LoanCategoryPermissions;
}) {
  const { overall, thavanai, monthlyVatti, runVati, dueToday, recentPayments } = data;
  const hasOverdue = Number(overall.overdueAmount) > 0;
  const showThavanai = permissions.enableThavanai || thavanai.totalLoans > 0;
  const showMonthlyVatti = permissions.enableMonthlyVatti || monthlyVatti.activeLoans > 0;
  const showRunVati = permissions.enableWeeklyRunVati || runVati.activeLoans > 0;
  const visibleCategoryCount = [showThavanai, showMonthlyVatti, showRunVati].filter(Boolean).length;
  const categoryGridCols =
    visibleCategoryCount === 1
      ? "md:grid-cols-1"
      : visibleCategoryCount === 2
        ? "md:grid-cols-2"
        : "md:grid-cols-3";

  return (
    <div className="space-y-6">
      {/* Main Collection Overview */}
      <section aria-label="Main collection overview" className="grid gap-3 sm:grid-cols-3">
        <Link
          href="/collections/today"
          className="group flex flex-col justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:bg-muted/30 sm:p-5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-foreground/85">Today&apos;s Collection</p>
              <p className="text-[11px] text-muted-foreground">Innaiku Vasool</p>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </div>
          <div className="mt-3">
            <p className="num text-2xl font-bold tracking-tight text-foreground">{formatINR(overall.todayCollection)}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Week: {formatINR(overall.weekCollection)} · Month: {formatINR(overall.monthCollection)}
            </p>
          </div>
        </Link>

        <Link
          href="/loans?status=ACTIVE"
          className="group flex flex-col justify-between rounded-xl border border-primary/25 bg-accent/45 p-4 transition-colors hover:bg-accent/70 sm:p-5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-foreground/90">Total Pending Amount</p>
              <p className="text-[11px] text-muted-foreground">Innum Vasool Aaganum</p>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-primary/70 transition-transform group-hover:translate-x-0.5" />
          </div>
          <div className="mt-3">
            <p className="num text-2xl font-bold tracking-tight text-primary">{formatINR(overall.outstandingReceivables)}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">Amount left across active loans</p>
          </div>
        </Link>

        <Link
          href="/collections/overdue"
          className={`group flex flex-col justify-between rounded-xl border p-4 transition-colors sm:p-5 ${
            hasOverdue
              ? "border-rose-200 bg-rose-50/70 hover:bg-rose-100/70 dark:border-rose-900 dark:bg-rose-950/30"
              : "border-border bg-card hover:bg-muted/30"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-foreground/85">Overdue Amount</p>
              <p className="text-[11px] text-muted-foreground">Due Thaandina Thogai</p>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </div>
          <div className="mt-3">
            <p className={`num text-2xl font-bold tracking-tight ${hasOverdue ? "text-rose-700 dark:text-rose-300" : "text-foreground"}`}>
              {formatINR(overall.overdueAmount)}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {hasOverdue ? "Tap to view overdue accounts" : "All accounts up to date"}
            </p>
          </div>
        </Link>
      </section>

      {/* Compact Portfolio Overview */}
      <section
        aria-label="Portfolio overview"
        className="grid grid-cols-1 divide-y divide-border rounded-xl border border-border bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0"
      >
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-muted-foreground">Total Customers</p>
          <p className="text-[11px] text-muted-foreground/80">Motha Customers</p>
          <p className="num mt-1 text-lg font-semibold text-foreground">{overall.totalCustomers}</p>
        </div>
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-muted-foreground">Active Loans</p>
          <p className="text-[11px] text-muted-foreground/80">Ippo Running-la Irukkura Loans</p>
          <p className="num mt-1 text-lg font-semibold text-foreground">{overall.activeLoans}</p>
        </div>
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-xs font-medium text-muted-foreground">Total Received</p>
          <p className="text-[11px] text-muted-foreground/80">Ippo Varai Vasool Aanathu</p>
          <p className="num mt-1 text-lg font-semibold text-emerald-700 dark:text-emerald-400">
            {formatINR(overall.activeCollected)}
          </p>
          <p className="num mt-0.5 text-[11px] text-muted-foreground">Total Given: {formatINR(overall.cashDisbursed)}</p>
        </div>
      </section>

      {/* Loan Category Overview */}
      <section aria-label="Loan categories" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">Loan Categories</h2>
          <Link href="/loans" className="text-xs font-medium text-primary hover:underline">
            View all loans →
          </Link>
        </div>

        <div className={`grid grid-cols-1 divide-y divide-border rounded-xl border border-border bg-card ${categoryGridCols} md:divide-x md:divide-y-0`}>
          {showThavanai ? (
            <Link href="/loans?category=THAVANAI" className="block p-4 transition-colors hover:bg-muted/30">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${LOAN_CATEGORY_TONES.THAVANAI}`}>
                  Thavanai
                </span>
                <span className="num text-xs text-muted-foreground">{thavanai.totalLoans} active</span>
              </div>
              <p className="mt-2.5 text-[11px] text-muted-foreground">Amount Left · Installments</p>
              <p className="num mt-0.5 text-lg font-semibold text-foreground">{formatINR(thavanai.remainingBalance)}</p>
            </Link>
          ) : null}

          {showMonthlyVatti ? (
            <Link href="/loans?category=MONTHLY_VATTI" className="block p-4 transition-colors hover:bg-muted/30">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${LOAN_CATEGORY_TONES.MONTHLY_VATTI}`}>
                  Vatti
                </span>
                <span className="num text-xs text-muted-foreground">{monthlyVatti.activeLoans} active</span>
              </div>
              <p className="mt-2.5 text-[11px] text-muted-foreground">Amount Left · Monthly interest</p>
              <p className="num mt-0.5 text-lg font-semibold text-foreground">{formatINR(monthlyVatti.totalOutstanding)}</p>
            </Link>
          ) : null}

          {showRunVati ? (
            <Link href="/loans?category=WEEKLY_RUN_VATI" className="block p-4 transition-colors hover:bg-muted/30">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${LOAN_CATEGORY_TONES.WEEKLY_RUN_VATI}`}>
                  Run Vati
                </span>
                <span className="num text-xs text-muted-foreground">{runVati.activeLoans} active</span>
              </div>
              <p className="mt-2.5 text-[11px] text-muted-foreground">Amount Left · Weekly interest</p>
              <p className="num mt-0.5 text-lg font-semibold text-foreground">{formatINR(runVati.totalOutstanding)}</p>
            </Link>
          ) : null}
        </div>
      </section>

      {/* Due Today & Recent Collections */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <CalendarClock className="h-4 w-4 text-primary" /> Due Today
              </h2>
              <p className="text-[11px] text-muted-foreground">Innaiku Kattanum</p>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/collections/today">
                View all <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
          <div className="px-4 py-2">
            {dueToday.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-muted-foreground">
                <CheckCircle2 className="mb-2 h-7 w-7 text-emerald-500/80" />
                <p className="text-sm font-medium text-foreground">All clear for today</p>
                <p className="mt-0.5">No collections scheduled for today.</p>
              </div>
            ) : (
              <div className="divide-y divide-border text-xs">
                {dueToday.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <Link href={`/loans/${item.loan.id}`} className="truncate font-semibold text-foreground hover:underline">
                          {item.customer.fullName}
                        </Link>
                        <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] ${LOAN_CATEGORY_TONES[item.category]}`}>
                          {LOAN_CATEGORY_LABELS[item.category]}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">
                        Loan No: {item.loan.reference} · {item.customer.mobile}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="num font-semibold text-primary">{formatINR(item.outstanding)}</p>
                      <Link href={`/loans/${item.loan.id}?pay=1`} className="text-[11px] font-medium text-primary hover:underline">
                        Pay →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Recent Collections</h2>
              <p className="text-[11px] text-muted-foreground">Samibathiya Vasool</p>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/payments">
                All <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
          <div className="px-4 py-2">
            {recentPayments.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">No payments recorded yet.</p>
            ) : (
              <div className="divide-y divide-border text-xs">
                {recentPayments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <Link href={`/payments/${p.id}`} className="block truncate font-semibold text-foreground hover:underline">
                        {p.customer.fullName}
                      </Link>
                      <p className="truncate text-[11px] text-muted-foreground">
                        Loan No: {p.loan.reference} · {p.receiptNumber}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="num font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(p.amount)}</p>
                      <p className="text-[10px] text-muted-foreground">{PAYMENT_MODE_LABELS[p.mode] ?? p.mode}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
