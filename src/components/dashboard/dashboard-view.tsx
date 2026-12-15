import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  ChevronDown,
  Coins,
  Hourglass,
  Landmark,
  Percent,
  ReceiptIndianRupee,
  TriangleAlert,
} from "lucide-react";
import type { DashboardData } from "@/lib/services/dashboard";
import { DEFAULT_LOAN_CATEGORY_PERMISSIONS, type LoanCategoryPermissions } from "@/lib/loan-permissions";
import { percent } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { LOAN_CATEGORY_LABELS, LOAN_CATEGORY_TONES, PAYMENT_MODE_LABELS } from "@/lib/constants";

export function DashboardView({
  data,
  permissions = DEFAULT_LOAN_CATEGORY_PERMISSIONS,
  tamilHelperLabels = false,
}: {
  data: DashboardData;
  permissions?: LoanCategoryPermissions;
  tamilHelperLabels?: boolean;
}) {
  const { overall, thavanai, monthlyVatti, runVati, dueToday, recentPayments, netProfit } = data;
  const hasOverdue = Number(overall.overdueAmount) > 0;
  const showThavanai = permissions.enableThavanai || thavanai.totalLoans > 0;
  const showMonthlyVatti = permissions.enableMonthlyVatti || monthlyVatti.activeLoans > 0;
  const showRunVati = permissions.enableWeeklyRunVati || runVati.activeLoans > 0;
  const visibleCategoryCount = [showThavanai, showMonthlyVatti, showRunVati].filter(Boolean).length;

  const totalBookValue = Number(overall.activeCollected) + Number(overall.outstandingReceivables);
  const collectionProgress = totalBookValue > 0 ? Math.min(100, percent(overall.activeCollected, totalBookValue)) : 0;

  return (
    <div className="space-y-6">
      {/* 4-Card KPI Overview — single column until sm so large amounts never overflow at 360px */}
      <section aria-label="Main collection overview" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Today's collection */}
        <Link
          href="/collections/today"
          className="card-surface group flex flex-col justify-between border-l-[3px] border-l-[#235347] p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:border-l-[#8EB69B] dark:hover:border-[#235347]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Today&apos;s collection
              </span>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#8EB69B]">
              <ReceiptIndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={overall.todayCollection} tone="emerald" size="xl" />
          </div>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-2 border-t border-[#D3E6D8]/60 pt-2 text-xs text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            <span>
              Week <CurrencyDisplay amount={overall.weekCollection} size="xs" showDecimals={false} />
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Month <CurrencyDisplay amount={overall.monthCollection} size="xs" showDecimals={false} />
            </span>
          </p>
        </Link>

        {/* Mobile: one card with three compact rows. sm+: three separate KPI cards in the grid. */}
        <div className="card-surface divide-y divide-border px-4 sm:contents sm:divide-y-0">
          {/* Total balance to collect */}
          <Link
            href="/loans?status=ACTIVE"
            className="flex min-h-11 items-center justify-between gap-2 py-2.5 transition-colors sm:flex-col sm:justify-between sm:rounded-xl sm:border sm:border-border sm:border-l-[3px] sm:border-l-amber-600 sm:bg-card sm:p-4 sm:shadow-sm sm:duration-150 sm:hover:-translate-y-0.5 sm:hover:border-[#8EB69B] dark:hover:border-[#235347]"
          >
            <div className="flex min-w-0 items-start justify-between gap-2 sm:w-full">
              <div className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Total balance to collect
                </span>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
              </div>
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 sm:flex dark:bg-amber-950/50 dark:text-amber-400">
                <Hourglass className="h-4 w-4" />
              </span>
            </div>
            <CurrencyDisplay
              className="shrink-0 sm:mt-2.5"
              amount={overall.outstandingReceivables}
              tone="gold"
              size="xl"
            />
            <div className="hidden w-full space-y-1.5 sm:mt-2.5 sm:block sm:border-t sm:border-[#D3E6D8]/60 sm:pt-2 dark:border-[#163832]">
              <div className="flex items-center justify-between gap-2 text-xs text-[#4A6B5D] dark:text-[#8EB69B]">
                <span>Collected so far</span>
                <span className="num font-semibold">{collectionProgress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#DAF1DE] dark:bg-[#163832]">
                <div
                  className="h-full rounded-full bg-[#235347] transition-all dark:bg-[#8EB69B]"
                  style={{ width: `${collectionProgress}%` }}
                />
              </div>
            </div>
          </Link>

          {/* Overdue */}
          <Link
            href="/collections/overdue"
            className="flex min-h-11 items-center justify-between gap-2 py-2.5 transition-colors sm:flex-col sm:justify-between sm:rounded-xl sm:border sm:border-border sm:border-l-[3px] sm:border-l-rose-700 sm:bg-card sm:p-4 sm:shadow-sm sm:duration-150 sm:hover:-translate-y-0.5 sm:hover:border-[#8EB69B] dark:hover:border-[#235347]"
          >
            <div className="flex min-w-0 items-start justify-between gap-2 sm:w-full">
              <div className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Overdue
                </span>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.overdue} />
              </div>
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700 sm:flex dark:bg-rose-950/50 dark:text-rose-400">
                <TriangleAlert className="h-4 w-4" />
              </span>
            </div>
            <CurrencyDisplay
              className="shrink-0 sm:mt-2.5"
              amount={overall.overdueAmount}
              tone={hasOverdue ? "rose" : "default"}
              size="xl"
            />
            <div className="hidden w-full text-xs sm:mt-2.5 sm:block sm:border-t sm:border-[#D3E6D8]/60 sm:pt-2 dark:border-[#163832]">
              {hasOverdue ? (
                <span className="font-semibold text-[#BE123C] dark:text-rose-400">Review overdue →</span>
              ) : (
                <span className="text-[#4A6B5D] dark:text-[#8EB69B]">None</span>
              )}
            </div>
          </Link>

          {/* Given on active loans */}
          <Link
            href="/loans"
            className="flex min-h-11 items-center justify-between gap-2 py-2.5 transition-colors sm:flex-col sm:justify-between sm:rounded-xl sm:border sm:border-border sm:border-l-[3px] sm:border-l-[#051F20] sm:bg-card sm:p-4 sm:shadow-sm sm:duration-150 sm:hover:-translate-y-0.5 sm:hover:border-[#8EB69B] dark:border-l-[#DAF1DE] dark:hover:border-[#235347]"
          >
            <div className="flex min-w-0 items-start justify-between gap-2 sm:w-full">
              <div className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Given on active loans
                </span>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.netDisbursed} />
              </div>
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE]/70 text-[#051F20] sm:flex dark:bg-[#163832] dark:text-[#DAF1DE]">
                <Landmark className="h-4 w-4" />
              </span>
            </div>
            <CurrencyDisplay className="shrink-0 sm:mt-2.5" amount={overall.cashDisbursed} size="xl" />
            <div className="hidden w-full text-xs text-[#4A6B5D] sm:mt-2.5 sm:block sm:border-t sm:border-[#D3E6D8]/60 sm:pt-2 dark:border-[#163832] dark:text-[#8EB69B]">
              <span className="num font-semibold text-[#051F20] dark:text-[#DAF1DE]">{overall.activeLoans}</span>{" "}
              active loans
            </div>
          </Link>
        </div>
      </section>

      {/* Due Today queue */}
      <section className="card-surface min-w-0" aria-label="Due today">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
              <CalendarClock className="h-4 w-4 shrink-0 text-[#235347] dark:text-[#8EB69B]" /> Due today
            </h2>
            <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.dueToday} />
          </div>
          <Button asChild variant="ghost" size="sm" className="shrink-0">
            <Link href="/collections/today">
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
        <div className="px-4 py-1">
          {dueToday.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nothing due today.</p>
          ) : (
            <div className="divide-y divide-border">
              {dueToday.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Link
                      href={`/loans/${item.loan.id}`}
                      className="truncate text-sm font-semibold text-foreground hover:underline"
                    >
                      {item.customer.fullName}
                    </Link>
                    {visibleCategoryCount > 1 ? (
                      <span
                        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-xs font-medium ${LOAN_CATEGORY_TONES[item.category]}`}
                      >
                        {LOAN_CATEGORY_LABELS[item.category]}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <CurrencyDisplay amount={item.outstanding} size="sm" tone="indigo" />
                    <Link
                      href={`/loans/${item.loan.id}?pay=1`}
                      className="text-xs font-semibold text-[#235347] hover:underline dark:text-[#8EB69B]"
                    >
                      Pay →
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Secondary analytics behind one collapsed group */}
      <details className="card-surface px-4">
        <summary className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
          View details
          <ChevronDown className="details-chevron h-4 w-4 shrink-0 text-muted-foreground transition-transform" />
        </summary>

        <div className="space-y-5 border-t border-border pb-4 pt-4">
          {/* Loan categories */}
          <section aria-label="Loan categories" className="space-y-1">
            <h3 className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Loan categories</h3>
            {showThavanai ? (
              <Link
                href="/loans?category=THAVANAI"
                className="flex items-center justify-between gap-2 rounded-lg px-1 py-2.5 transition-colors hover:bg-muted/50"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#DAF1DE]">
                    <ReceiptIndianRupee className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Thavanai</p>
                    <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.thavanai} />
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <CurrencyDisplay amount={thavanai.remainingBalance} size="sm" />
                  <p className="num text-xs text-[#4A6B5D] dark:text-[#8EB69B]">{thavanai.totalLoans} active</p>
                </div>
              </Link>
            ) : null}

            {showMonthlyVatti ? (
              <Link
                href="/loans?category=MONTHLY_VATTI"
                className="flex items-center justify-between gap-2 rounded-lg px-1 py-2.5 transition-colors hover:bg-muted/50"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF7F0] text-[#163832] dark:bg-[#163832] dark:text-[#8EB69B]">
                    <Percent className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Vatti</p>
                    <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.monthlyVatti} />
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <CurrencyDisplay amount={monthlyVatti.totalOutstanding} size="sm" />
                  <p className="num text-xs text-[#4A6B5D] dark:text-[#8EB69B]">{monthlyVatti.activeLoans} active</p>
                </div>
              </Link>
            ) : null}

            {showRunVati ? (
              <Link
                href="/loans?category=WEEKLY_RUN_VATI"
                className="flex items-center justify-between gap-2 rounded-lg px-1 py-2.5 transition-colors hover:bg-muted/50"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#B45309] dark:bg-amber-950/50 dark:text-amber-400">
                    <Coins className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Run Vati</p>
                    <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.runVati} />
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <CurrencyDisplay amount={runVati.totalOutstanding} size="sm" />
                  <p className="num text-xs text-[#4A6B5D] dark:text-[#8EB69B]">{runVati.activeLoans} active</p>
                </div>
              </Link>
            ) : null}
          </section>

          {/* Recent collections */}
          <section aria-label="Recent collections" className="border-t border-border pt-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Recent collections</h3>
              <Button asChild variant="ghost" size="sm" className="shrink-0">
                <Link href="/payments">
                  All <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
            {recentPayments.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No payments recorded yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {recentPayments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <Link
                        href={`/payments/${p.id}`}
                        className="block truncate text-sm font-semibold text-foreground hover:underline"
                      >
                        {p.customer.fullName}
                      </Link>
                      <p className="text-xs text-muted-foreground">{PAYMENT_MODE_LABELS[p.mode] ?? p.mode}</p>
                    </div>
                    <CurrencyDisplay className="shrink-0" amount={p.amount} size="sm" tone="emerald" />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Net profit */}
          <section aria-label="Net profit" className="border-t border-border pt-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Net profit</h3>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.netProfit} />
              </div>
              <CurrencyDisplay amount={netProfit.totalProfit} tone="emerald" size="xl" />
            </div>
            <div className="mt-2 divide-y divide-border border-t border-border">
              <div className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs text-[#4A6B5D] dark:text-[#8EB69B]">Thavanai</p>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.thavanai} />
                </div>
                <CurrencyDisplay amount={netProfit.thavanaiProfit} size="sm" />
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs text-[#4A6B5D] dark:text-[#8EB69B]">Monthly Vatti</p>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.monthlyVatti} />
                </div>
                <CurrencyDisplay amount={netProfit.monthlyVattiProfit} size="sm" />
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs text-[#4A6B5D] dark:text-[#8EB69B]">Run Vati</p>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.runVati} />
                </div>
                <CurrencyDisplay amount={netProfit.runVatiProfit} size="sm" />
              </div>
            </div>
          </section>
        </div>
      </details>
    </div>
  );
}
