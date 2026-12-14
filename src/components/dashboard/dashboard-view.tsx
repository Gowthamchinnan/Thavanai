import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Coins,
  Hourglass,
  Landmark,
  Percent,
  ReceiptIndianRupee,
  TriangleAlert,
} from "lucide-react";
import type { DashboardData } from "@/lib/services/dashboard";
import { DEFAULT_LOAN_CATEGORY_PERMISSIONS, type LoanCategoryPermissions } from "@/lib/loan-permissions";
import { formatINR, percent } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { getTamilCategoryLabel, TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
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
  const categoryGridCols =
    visibleCategoryCount === 1
      ? "md:grid-cols-1"
      : visibleCategoryCount === 2
        ? "md:grid-cols-2"
        : "md:grid-cols-3";

  const totalBookValue = Number(overall.activeCollected) + Number(overall.outstandingReceivables);
  const collectionProgress = totalBookValue > 0 ? Math.min(100, percent(overall.activeCollected, totalBookValue)) : 0;

  return (
    <div className="space-y-6">
      {/* 4-Card KPI Overview */}
      <section aria-label="Main collection overview" className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {/* Total Disbursed - Forest Obsidian / Mint Pearl */}
        <Link
          href="/loans"
          className="card-surface group flex flex-col justify-between border-l-[3px] border-l-[#051F20] p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:border-l-[#DAF1DE] dark:hover:border-[#235347] sm:p-4"
        >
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
            <CurrencyDisplay amount={overall.cashDisbursed} size="xl" />
          </div>
          <div className="mt-2.5 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            <span className="num font-semibold text-[#051F20] dark:text-[#DAF1DE]">{overall.activeLoans}</span> active ·{" "}
            <span className="num font-semibold text-[#051F20] dark:text-[#DAF1DE]">{overall.totalCustomers}</span> customers
            {tamilHelperLabels ? (
              <span className="mt-0.5 block text-[11px] text-muted-foreground break-words">
                {TAMIL_HELPER_LABELS.loans} · {TAMIL_HELPER_LABELS.customers}
              </span>
            ) : null}
          </div>
        </Link>

        {/* Total Collected - Rich Pine Emerald */}
        <Link
          href="/collections/today"
          className="card-surface group flex flex-col justify-between border-l-[3px] border-l-[#235347] p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:border-l-[#8EB69B] dark:hover:border-[#235347] sm:p-4"
        >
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
            <CurrencyDisplay amount={overall.activeCollected} tone="emerald" size="xl" />
          </div>
          <div className="mt-2.5 space-y-1.5 border-t border-[#D3E6D8]/60 pt-2 dark:border-[#163832]">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#4A6B5D] dark:text-[#8EB69B]">
              <span>
                Today:{" "}
                <CurrencyDisplay amount={overall.todayCollection} tone="emerald" size="xs" showDecimals={false} />
              </span>
              <span className="num font-semibold">{collectionProgress}%</span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-[#DAF1DE] dark:bg-[#163832]">
              <div
                className="h-full rounded-full bg-[#235347] transition-all dark:bg-[#8EB69B]"
                style={{ width: `${collectionProgress}%` }}
              />
            </div>
          </div>
        </Link>

        {/* Pending Balance - Semantic Amber */}
        <Link
          href="/loans?status=ACTIVE"
          className="card-surface group flex flex-col justify-between border-l-[3px] border-l-amber-600 p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:hover:border-[#235347] sm:p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Pending Balance
              </span>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
              <Hourglass className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={overall.outstandingReceivables} tone="gold" size="xl" />
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            <span>
              Wk: <CurrencyDisplay amount={overall.weekCollection} size="xs" showDecimals={false} />
            </span>
            <span>·</span>
            <span>
              Mo: <CurrencyDisplay amount={overall.monthCollection} size="xs" showDecimals={false} />
            </span>
          </div>
        </Link>

        {/* Overdue Amount - Semantic Rose */}
        <Link
          href="/collections/overdue"
          className="card-surface group flex flex-col justify-between border-l-[3px] border-l-rose-700 p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:hover:border-[#235347] sm:p-4"
        >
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
            <CurrencyDisplay
              amount={overall.overdueAmount}
              tone={hasOverdue ? "rose" : "default"}
              size="xl"
            />
          </div>
          <div className="mt-2.5 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            {hasOverdue ? (
              <span className="font-semibold text-[#BE123C] dark:text-rose-400">Review overdue accounts →</span>
            ) : (
              <span>All accounts up to date</span>
            )}
          </div>
        </Link>
      </section>

      {/* Loan Category Overview */}
      <section aria-label="Loan categories" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight text-[#051F20] dark:text-[#DAF1DE]">
            Loan Categories
          </h2>
          <Link
            href="/loans"
            className="text-xs font-semibold text-[#235347] hover:underline dark:text-[#8EB69B]"
          >
            View all loans →
          </Link>
        </div>

        <div className={`grid grid-cols-1 gap-3 ${categoryGridCols}`}>
          {showThavanai ? (
            <Link
              href="/loans?category=THAVANAI"
              className="card-surface block p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:hover:border-[#235347]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#DAF1DE]">
                    <ReceiptIndianRupee className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Thavanai</p>
                    <p className="text-[11px] text-[#4A6B5D] dark:text-[#8EB69B]">
                      Installments{tamilHelperLabels ? ` · ${TAMIL_HELPER_LABELS.thavanai}` : ""}
                    </p>
                  </div>
                </div>
                <span className="num rounded-full border border-[#8EB69B]/60 bg-[#DAF1DE] px-2.5 py-0.5 text-[11px] font-semibold text-[#235347] dark:border-[#235347] dark:bg-[#163832] dark:text-[#DAF1DE]">
                  {thavanai.totalLoans} active
                </span>
              </div>
              <div className="mt-3.5 grid grid-cols-2 gap-3 border-t border-[#D3E6D8]/60 pt-3 dark:border-[#163832]">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                    Amount Left
                  </p>
                  <div className="mt-0.5">
                    <CurrencyDisplay amount={thavanai.remainingBalance} size="md" />
                  </div>
                </div>
                <div className="border-l border-[#D3E6D8]/60 pl-3 dark:border-[#163832]">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                    Period Collection
                  </p>
                  <div className="mt-0.5">
                    <CurrencyDisplay amount={thavanai.todayInstallmentsAmount} tone="emerald" size="md" />
                  </div>
                </div>
              </div>
            </Link>
          ) : null}

          {showMonthlyVatti ? (
            <Link
              href="/loans?category=MONTHLY_VATTI"
              className="card-surface block p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:hover:border-[#235347]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF7F0] text-[#163832] dark:bg-[#163832] dark:text-[#8EB69B]">
                    <Percent className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Vatti</p>
                    <p className="text-[11px] text-[#4A6B5D] dark:text-[#8EB69B]">
                      Monthly interest{tamilHelperLabels ? ` · ${TAMIL_HELPER_LABELS.monthlyVatti}` : ""}
                    </p>
                  </div>
                </div>
                <span className="num rounded-full border border-[#8EB69B]/55 bg-[#EEF7F0] px-2.5 py-0.5 text-[11px] font-semibold text-[#163832] dark:border-[#235347] dark:bg-[#0B2B26] dark:text-[#8EB69B]">
                  {monthlyVatti.activeLoans} active
                </span>
              </div>
              <div className="mt-3.5 grid grid-cols-2 gap-3 border-t border-[#D3E6D8]/60 pt-3 dark:border-[#163832]">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                    Amount Left
                  </p>
                  <div className="mt-0.5">
                    <CurrencyDisplay amount={monthlyVatti.totalOutstanding} size="md" />
                  </div>
                </div>
                <div className="border-l border-[#D3E6D8]/60 pl-3 dark:border-[#163832]">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                    Period Collection
                  </p>
                  <div className="mt-0.5">
                    <CurrencyDisplay amount={monthlyVatti.monthCollections} tone="emerald" size="md" />
                  </div>
                </div>
              </div>
            </Link>
          ) : null}

          {showRunVati ? (
            <Link
              href="/loans?category=WEEKLY_RUN_VATI"
              className="card-surface block p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:hover:border-[#235347]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#B45309] dark:bg-amber-950/50 dark:text-amber-400">
                    <Coins className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Run Vati</p>
                    <p className="text-[11px] text-[#4A6B5D] dark:text-[#8EB69B]">
                      Daily / Weekly / Monthly{tamilHelperLabels ? ` · ${TAMIL_HELPER_LABELS.runVati}` : ""}
                    </p>
                  </div>
                </div>
                <span className="num rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-400">
                  {runVati.activeLoans} active
                </span>
              </div>
              <div className="mt-3.5 grid grid-cols-2 gap-3 border-t border-[#D3E6D8]/60 pt-3 dark:border-[#163832]">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                    Amount Left
                  </p>
                  <div className="mt-0.5">
                    <CurrencyDisplay amount={runVati.totalOutstanding} size="md" />
                  </div>
                </div>
                <div className="border-l border-[#D3E6D8]/60 pl-3 dark:border-[#163832]">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                    Period Collection
                  </p>
                  <div className="mt-0.5">
                    <CurrencyDisplay amount={runVati.weekCollections} tone="emerald" size="md" />
                  </div>
                </div>
              </div>
            </Link>
          ) : null}
        </div>
      </section>

      {/* Due Today & Recent Collections */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="card-surface min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
                <CalendarClock className="h-4 w-4 shrink-0 text-[#235347] dark:text-[#8EB69B]" /> Due Today
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {tamilHelperLabels ? TAMIL_HELPER_LABELS.dueToday : "Innaiku Kattanum"}
              </p>
            </div>
            <Button asChild variant="ghost" size="sm" className="shrink-0">
              <Link href="/collections/today">
                View all <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
          <div className="px-4 py-2">
            {dueToday.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-muted-foreground">
                <CheckCircle2 className="mb-2 h-7 w-7 text-[#235347]/80 dark:text-[#8EB69B]/80" />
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
                        <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${LOAN_CATEGORY_TONES[item.category]}`}>
                          {LOAN_CATEGORY_LABELS[item.category]}
                          {tamilHelperLabels ? ` · ${getTamilCategoryLabel(item.category)}` : ""}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">
                        Loan No: {item.loan.reference} · {item.customer.mobile}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <div>
                        <CurrencyDisplay amount={item.outstanding} size="sm" tone="indigo" />
                      </div>
                      <Link
                        href={`/loans/${item.loan.id}?pay=1`}
                        className="text-[11px] font-semibold text-[#235347] hover:underline dark:text-[#8EB69B]"
                      >
                        Pay →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="card-surface min-w-0">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Recent Collections</h2>
              <p className="text-[11px] text-muted-foreground">
                {tamilHelperLabels ? TAMIL_HELPER_LABELS.collected : "Samibathiya Vasool"}
              </p>
            </div>
            <Button asChild variant="ghost" size="sm" className="shrink-0">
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
                      <div>
                        <CurrencyDisplay amount={p.amount} size="sm" tone="emerald" />
                      </div>
                      <p className="text-[10px] text-muted-foreground">{PAYMENT_MODE_LABELS[p.mode] ?? p.mode}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Net Profit Summary Card */}
      <section aria-label="Net profit">
        <div className="card-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE]/70 text-[#235347] dark:bg-[#163832] dark:text-[#8EB69B]">
                <Landmark className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">Net Profit</h2>
                <p className="text-[11px] text-muted-foreground">
                  {tamilHelperLabels ? `Realized earnings · ${TAMIL_HELPER_LABELS.netProfit}` : "Realized earnings"}
                </p>
              </div>
            </div>
            <p className="num text-xl font-bold tracking-tight text-[#235347] dark:text-[#8EB69B] sm:text-2xl">
              {formatINR(netProfit.totalProfit)}
            </p>
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-2 border-t border-[#D3E6D8]/60 pt-3 sm:grid-cols-3 sm:gap-3 dark:border-[#163832]">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Thavanai
              </p>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.thavanai} />
              <p className="num mt-0.5 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
                {formatINR(netProfit.thavanaiProfit)}
              </p>
            </div>
            <div className="border-t border-[#D3E6D8]/60 pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0 dark:border-[#163832]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Monthly Vatti
              </p>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.monthlyVatti} />
              <p className="num mt-0.5 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
                {formatINR(netProfit.monthlyVattiProfit)}
              </p>
            </div>
            <div className="border-t border-[#D3E6D8]/60 pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0 dark:border-[#163832]">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                Run Vati
              </p>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.runVati} />
              <p className="num mt-0.5 text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
                {formatINR(netProfit.runVatiProfit)}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
