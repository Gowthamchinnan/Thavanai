"use client";

import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, CalendarClock, CheckCircle2 } from "lucide-react";
import type { DashboardData } from "@/lib/services/dashboard";
import { formatINR } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/dashboard/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LOAN_CATEGORY_LABELS, LOAN_CATEGORY_TONES } from "@/lib/constants";

const CollectionTrendChart = dynamic(
  () => import("@/components/dashboard/dashboard-charts").then((m) => m.CollectionTrendChart),
  { ssr: false, loading: () => <div className="h-64 w-full animate-pulse rounded-lg bg-muted/40" /> },
);

const LoanStatusChart = dynamic(
  () => import("@/components/dashboard/dashboard-charts").then((m) => m.LoanStatusChart),
  { ssr: false, loading: () => <div className="h-56 w-full animate-pulse rounded-lg bg-muted/40" /> },
);

export function DashboardView({ data }: { data: DashboardData }) {
  const [activeTab, setActiveTab] = React.useState<"overall" | "thavanai" | "monthlyVatti" | "runVati" | "all">("overall");

  const { overall, thavanai, monthlyVatti, runVati, trend, statusCounts, dueToday, recentPayments } = data;

  return (
    <div className="space-y-6">
      {/* Clean Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        {[
          { key: "overall", label: "Overall", count: null },
          { key: "thavanai", label: "Thavanai", count: thavanai.totalLoans },
          { key: "monthlyVatti", label: "Vatti", count: monthlyVatti.activeLoans },
          { key: "runVati", label: "Run Vati", count: runVati.activeLoans },
          { key: "all", label: "All Views", count: null },
        ].map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as typeof activeTab)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== null ? (
                <span className={`num rounded-full px-1.5 py-0.5 text-[11px] ${active ? "bg-white/20" : "bg-muted"}`}>
                  {tab.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* OVERALL TAB */}
      {(activeTab === "overall" || activeTab === "all") && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Overall Summary</h2>
              <p className="text-xs text-muted-foreground">Motha Kanakku · All loan types together</p>
            </div>
          </div>

          {/* Quick Collection & Overdue Links */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Link
              href="/collections/today"
              className="group flex items-center justify-between rounded-xl border border-border bg-card p-4 transition-colors hover:bg-muted/30"
            >
              <div>
                <p className="text-xs font-medium text-foreground">Today&apos;s Collection</p>
                <p className="text-[11px] text-muted-foreground">Innaiku Vasool</p>
                <p className="num mt-1.5 text-xl font-semibold text-primary">{formatINR(overall.todayCollection)}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  This week: {formatINR(overall.weekCollection)} · This month: {formatINR(overall.monthCollection)}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>

            <Link
              href="/collections/overdue"
              className={`group flex items-center justify-between rounded-xl border p-4 transition-colors ${
                Number(overall.overdueAmount) > 0
                  ? "border-rose-200 bg-rose-50/70 hover:bg-rose-100/70 dark:border-rose-900 dark:bg-rose-950/30"
                  : "border-border bg-card hover:bg-muted/30"
              }`}
            >
              <div>
                <p className="text-xs font-medium text-foreground">Overdue Amount</p>
                <p className="text-[11px] text-muted-foreground">Due Thaandina Thogai</p>
                <p className={`num mt-1.5 text-xl font-semibold ${Number(overall.overdueAmount) > 0 ? "text-rose-700 dark:text-rose-300" : ""}`}>
                  {formatINR(overall.overdueAmount)}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">Tap to view overdue accounts</p>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>

          {/* Primary Overall Stat Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Total Customers"
              sublabel="Motha Customers"
              value={String(overall.totalCustomers)}
              hint="With active loans"
            />
            <StatCard
              label="Active Loans"
              sublabel="Ippo Running-la Irukkura Loans"
              value={String(overall.activeLoans)}
              hint="Thavanai, Vatti & Run Vati"
            />
            <StatCard
              label="Total Collected"
              sublabel="Ippo Varai Vasool Aanathu"
              value={formatINR(overall.activeCollected)}
              hint={`Cash given: ${formatINR(overall.cashDisbursed)}`}
              tone="soft"
            />
            <StatCard
              label="Pending Amount"
              sublabel="Innum Vasool Aaganum"
              value={formatINR(overall.outstandingReceivables)}
              hint="Remaining balance across all loans"
              tone="primary"
            />
          </div>

          {/* Category Summary Cards */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs font-medium text-foreground">Thavanai Loans</p>
              <p className="text-[11px] text-muted-foreground">Thavanai Kanakku (Installments)</p>
              <p className="num mt-2 text-lg font-semibold">{formatINR(thavanai.remainingBalance)}</p>
              <p className="text-[11px] text-muted-foreground">Pending balance</p>
              <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
                <span>{thavanai.totalLoans} active</span>
                <span className="num font-medium text-foreground">{formatINR(thavanai.totalCollected)} collected</span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs font-medium text-foreground">Vatti Loans</p>
              <p className="text-[11px] text-muted-foreground">Maasa Vatti (Monthly Interest)</p>
              <p className="num mt-2 text-lg font-semibold">{formatINR(monthlyVatti.totalOutstanding)}</p>
              <p className="num text-[11px] text-muted-foreground">
                Principal: {formatINR(monthlyVatti.outstandingPrincipal)} · Int: {formatINR(monthlyVatti.interestPending)}
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
                <span>{monthlyVatti.activeLoans} active</span>
                <span className="num font-medium text-foreground">{formatINR(monthlyVatti.interestCollected)} int. paid</span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs font-medium text-foreground">Run Vati Loans</p>
              <p className="text-[11px] text-muted-foreground">Vaara Vatti (Weekly Interest)</p>
              <p className="num mt-2 text-lg font-semibold">{formatINR(runVati.totalOutstanding)}</p>
              <p className="num text-[11px] text-muted-foreground">
                Principal: {formatINR(runVati.outstandingPrincipal)} · Int: {formatINR(runVati.interestPending)}
              </p>
              <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
                <span>{runVati.activeLoans} active</span>
                <span className="num font-medium text-foreground">{formatINR(runVati.interestCollected)} int. paid</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* THAVANAI TAB */}
      {(activeTab === "thavanai" || activeTab === "all") && (
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between border-t border-border pt-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Thavanai Loans</h2>
              <p className="text-xs text-muted-foreground">Daily, Weekly &amp; Monthly Installment Loans</p>
            </div>
            <Link href="/loans?category=THAVANAI" className="text-xs font-medium text-primary hover:underline">
              View all Thavanai →
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Active Loans" sublabel="Ippo Running-la Irukkura Loans" value={String(thavanai.totalLoans)} />
            <StatCard label="Cash Disbursed" sublabel="Kaiyil Kodutha Panam" value={formatINR(thavanai.amountDisbursed)} />
            <StatCard label="Total Repayment" sublabel="Motha Thiruppi Kattum Thogai" value={formatINR(thavanai.repaymentCommitment)} />
            <StatCard label="Pending Amount" sublabel="Innum Vasool Aaganum" value={formatINR(thavanai.remainingBalance)} tone="primary" />
            <StatCard label="Total Collected" sublabel="Vasool Aana Thogai" value={formatINR(thavanai.totalCollected)} tone="soft" />
            <StatCard
              label="Due Today"
              sublabel="Innaiku Kattanum"
              value={formatINR(thavanai.todayInstallmentsAmount)}
              hint={`${thavanai.todayInstallmentsCount} installment(s)`}
            />
            <StatCard
              label="Overdue Loans"
              sublabel="Due Thaandina Thavanai"
              value={formatINR(thavanai.overdueInstallmentsAmount)}
              hint={`${thavanai.overdueInstallmentsCount} installment(s)`}
              tone={Number(thavanai.overdueInstallmentsAmount) > 0 ? "rose" : "default"}
            />
            <StatCard label="Expected Margin" sublabel="Ethirpaarkkum Laabam" value={formatINR(thavanai.expectedGrossMargin)} />
          </div>
        </div>
      )}

      {/* VATTI (MONTHLY) TAB */}
      {(activeTab === "monthlyVatti" || activeTab === "all") && (
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between border-t border-border pt-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Vatti (Monthly)</h2>
              <p className="text-xs text-muted-foreground">Maasa Vatti · Monthly interest accounts</p>
            </div>
            <Link href="/loans?category=MONTHLY_VATTI" className="text-xs font-medium text-primary hover:underline">
              View all Vatti →
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Active Loans" sublabel="Ippo Running-la Irukkura Loans" value={String(monthlyVatti.activeLoans)} />
            <StatCard label="Principal Given" sublabel="Kodutha Asal" value={formatINR(monthlyVatti.principalDisbursed)} />
            <StatCard label="Pending Principal" sublabel="Baaki Asal" value={formatINR(monthlyVatti.outstandingPrincipal)} tone="soft" />
            <StatCard label="Pending Amount" sublabel="Innum Vasool Aaganum" value={formatINR(monthlyVatti.totalOutstanding)} hint="Principal + Pending Interest" tone="primary" />
            <StatCard label="Interest Accrued" sublabel="Ippo Varai Aana Vatti" value={formatINR(monthlyVatti.interestAccrued)} />
            <StatCard label="Interest Collected" sublabel="Vasool Aana Vatti" value={formatINR(monthlyVatti.interestCollected)} />
            <StatCard label="Pending Interest" sublabel="Innum Vara Vendiya Vatti" value={formatINR(monthlyVatti.interestPending)} />
            <StatCard
              label="Overdue Interest"
              sublabel="Due Thaandina Vatti"
              value={formatINR(monthlyVatti.overdueInterest)}
              hint={`${monthlyVatti.overdueCount} cycle(s)`}
              tone={Number(monthlyVatti.overdueInterest) > 0 ? "rose" : "default"}
            />
          </div>
        </div>
      )}

      {/* RUN VATI TAB */}
      {(activeTab === "runVati" || activeTab === "all") && (
        <div className="space-y-4 pt-2">
          <div className="flex items-center justify-between border-t border-border pt-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Run Vati (Weekly)</h2>
              <p className="text-xs text-muted-foreground">Vaara Vatti · Weekly interest accounts</p>
            </div>
            <Link href="/loans?category=WEEKLY_RUN_VATI" className="text-xs font-medium text-primary hover:underline">
              View all Run Vati →
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Active Loans" sublabel="Ippo Running-la Irukkura Loans" value={String(runVati.activeLoans)} />
            <StatCard label="Principal Given" sublabel="Kodutha Asal" value={formatINR(runVati.principalDisbursed)} />
            <StatCard label="Pending Principal" sublabel="Baaki Asal" value={formatINR(runVati.outstandingPrincipal)} tone="soft" />
            <StatCard label="Pending Amount" sublabel="Innum Vasool Aaganum" value={formatINR(runVati.totalOutstanding)} hint="Principal + Pending Interest" tone="primary" />
            <StatCard label="Weekly Interest" sublabel="Ippo Varai Aana Vatti" value={formatINR(runVati.weeklyInterestAccrued)} />
            <StatCard label="Interest Collected" sublabel="Vasool Aana Vatti" value={formatINR(runVati.interestCollected)} />
            <StatCard label="Pending Interest" sublabel="Innum Vara Vendiya Vatti" value={formatINR(runVati.interestPending)} />
            <StatCard
              label="Overdue Interest"
              sublabel="Due Thaandina Vatti"
              value={formatINR(runVati.overdueInterest)}
              hint={`${runVati.overdueCount} cycle(s)`}
              tone={Number(runVati.overdueInterest) > 0 ? "rose" : "default"}
            />
          </div>
        </div>
      )}

      {/* Charts & Due Today */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">Collection Trend (Last 14 Days)</CardTitle>
              <p className="text-xs text-muted-foreground">Daily Vasool · Amount collected each day</p>
            </CardHeader>
            <CardContent>
              <CollectionTrendChart data={trend} />
            </CardContent>
          </Card>

          {/* Due Today Table */}
          <Card>
            <CardHeader className="flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="flex items-center gap-1.5 text-sm font-semibold">
                  <CalendarClock className="h-4 w-4 text-primary" /> Due today
                </CardTitle>
                <p className="text-[11px] text-muted-foreground">Innaiku Kattanum</p>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href="/collections/today">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {dueToday.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-muted-foreground">
                  <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-500/80" />
                  <p className="text-sm font-medium text-foreground">All clear for today</p>
                  <p>No payments scheduled for collection today.</p>
                </div>
              ) : (
                <div className="divide-y divide-border text-xs">
                  {dueToday.map((item) => (
                    <div key={item.id} className="flex items-center justify-between py-2.5">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <Link href={`/loans/${item.loan.id}`} className="font-semibold text-foreground hover:underline">
                            {item.customer.fullName}
                          </Link>
                          <span className={`rounded-full border px-1.5 py-0.5 text-[10px] ${LOAN_CATEGORY_TONES[item.category]}`}>
                            {LOAN_CATEGORY_LABELS[item.category]}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Loan No: {item.loan.reference} · {item.customer.mobile}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="num font-semibold text-primary">{formatINR(item.outstanding)}</p>
                        <Link href={`/loans/${item.loan.id}?pay=1`} className="text-[11px] font-medium text-primary hover:underline">
                          Collect →
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">Loan Status</CardTitle>
              <p className="text-xs text-muted-foreground">Loans Nilai</p>
            </CardHeader>
            <CardContent>
              <LoanStatusChart statusCounts={statusCounts} />
            </CardContent>
          </Card>

          {/* Recent Payments */}
          <Card>
            <CardHeader className="flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-sm font-semibold">Recent collections</CardTitle>
                <p className="text-[11px] text-muted-foreground">Samibathiya Vasool</p>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href="/payments">
                  All <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {recentPayments.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">No payments recorded yet.</p>
              ) : (
                <div className="divide-y divide-border text-xs">
                  {recentPayments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between py-2">
                      <div>
                        <Link href={`/payments/${p.id}`} className="font-semibold text-foreground hover:underline">
                          {p.customer.fullName}
                        </Link>
                        <p className="text-[11px] text-muted-foreground">
                          Loan No: {p.loan.reference} · {p.receiptNumber}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="num font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(p.amount)}</p>
                        <p className="text-[10px] text-muted-foreground">{p.mode}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
