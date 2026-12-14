import type { Metadata } from "next";
import Link from "next/link";
import { Hourglass, Landmark, ReceiptIndianRupee, Search, Wallet } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { listLoans } from "@/lib/services/loans";
import { searchCustomers } from "@/lib/services/customers";
import {
  getActiveLoanCategoryPermissions,
  isRunVatiFlexibleDaysEnabled,
  isTamilHelperLabelsEnabled,
} from "@/lib/services/feature-guard";
import { formatINR } from "@/lib/money";
import { formatDateISO, getIndiaTodayISO } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { Button } from "@/components/ui/button";
import { Input, SelectNative } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { LoanCategoryBadge, LoanStatusBadge } from "@/components/shared/status-badge";
import { FREQUENCY_LABELS } from "@/lib/constants";
import { LoanCreateDialog } from "@/components/forms/loan-create-dialog";

export const metadata: Metadata = { title: "Loans" };
export const dynamic = "force-dynamic";

export default async function LoansPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; status?: string; frequency?: string; page?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const today = getIndiaTodayISO();
  const [result, customers, permissions, runVatiFlexibleDays, tamilHelperLabels] = await Promise.all([
    listLoans({
      q: sp.q,
      category: sp.category ?? "ALL",
      status: sp.status ?? "ALL",
      frequency: sp.frequency ?? "ALL",
      page: Number(sp.page ?? 1) || 1,
    }),
    searchCustomers("", 200),
    getActiveLoanCategoryPermissions(),
    isRunVatiFlexibleDaysEnabled(),
    isTamilHelperLabelsEnabled(),
  ]);

  const activeLoansCount = result.summary.statusCounts.ACTIVE ?? 0;
  const hasFilters = Boolean(
    sp.q ||
      (sp.category && sp.category !== "ALL") ||
      (sp.status && sp.status !== "ALL") ||
      (sp.frequency && sp.frequency !== "ALL"),
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Loans"
        description="View and manage all customer loans."
        actions={
          <LoanCreateDialog
            customers={customers}
            today={today}
            permissions={permissions}
            runVatiFlexibleDays={runVatiFlexibleDays}
            tamilHelperLabels={tamilHelperLabels}
          />
        }
      />

      {/* 4-Card Portfolio Summary */}
      <section
        aria-label="Loans portfolio summary"
        className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4"
      >
        <div className="card-surface flex flex-col justify-between border-l-[3px] border-l-[#163832] p-3.5 dark:border-l-[#8EB69B] sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
              Active Loans
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF7F0] text-[#163832] dark:bg-[#163832] dark:text-[#DAF1DE]">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p className="num mt-2.5 text-xl font-bold tracking-tight text-[#051F20] dark:text-[#DAF1DE] sm:text-2xl">
            {activeLoansCount}
          </p>
          <p className="num mt-2.5 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            {result.total} matched loans
          </p>
        </div>

        <div className="card-surface flex flex-col justify-between border-l-[3px] border-l-[#051F20] p-3.5 dark:border-l-[#DAF1DE] sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
              Total Disbursed
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE]/70 text-[#051F20] dark:bg-[#163832] dark:text-[#DAF1DE]">
              <Landmark className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={result.summary.totalDisbursed} size="xl" />
          </div>
          <p className="mt-2.5 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            Net cash given
          </p>
        </div>

        <div className="card-surface flex flex-col justify-between border-l-[3px] border-l-[#235347] p-3.5 dark:border-l-[#8EB69B] sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
              Total Collected
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#8EB69B]">
              <ReceiptIndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={result.summary.totalCollected} tone="emerald" size="xl" />
          </div>
          <p className="mt-2.5 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            Posted collections
          </p>
        </div>

        <div className="card-surface flex flex-col justify-between border-l-[3px] border-l-amber-600 p-3.5 sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
              Amount Left
            </span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
              <Hourglass className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5">
            <CurrencyDisplay amount={result.summary.totalOutstanding} tone="gold" size="xl" />
          </div>
          <p className="mt-2.5 border-t border-[#D3E6D8]/60 pt-2 text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B]">
            Receivable balance
          </p>
        </div>
      </section>

      {/* Search and Filters */}
      <form
        method="get"
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 lg:flex-row lg:flex-wrap lg:items-end"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor="loan-search" className="text-xs font-medium text-muted-foreground">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="loan-search"
              name="q"
              defaultValue={sp.q ?? ""}
              placeholder="Customer name, mobile number, or loan number"
              className="pl-9"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:flex lg:items-end">
          <div className="space-y-1 lg:w-36">
            <label htmlFor="loan-category" className="text-xs font-medium text-muted-foreground">
              Loan Type
            </label>
            <SelectNative id="loan-category" name="category" defaultValue={sp.category ?? "ALL"}>
              <option value="ALL">All types</option>
              {permissions.enableThavanai || sp.category === "THAVANAI" ? <option value="THAVANAI">Thavanai</option> : null}
              {permissions.enableMonthlyVatti || sp.category === "MONTHLY_VATTI" ? <option value="MONTHLY_VATTI">Vatti</option> : null}
              {permissions.enableWeeklyRunVati || sp.category === "WEEKLY_RUN_VATI" ? <option value="WEEKLY_RUN_VATI">Run Vati</option> : null}
            </SelectNative>
          </div>
          <div className="space-y-1 lg:w-32">
            <label htmlFor="loan-status" className="text-xs font-medium text-muted-foreground">
              Status
            </label>
            <SelectNative id="loan-status" name="status" defaultValue={sp.status ?? "ALL"}>
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="COMPLETED">Completed</option>
              <option value="WRITTEN_OFF">Written off</option>
              <option value="DRAFT">Draft</option>
              <option value="CANCELLED">Cancelled</option>
            </SelectNative>
          </div>
          <div className="col-span-2 space-y-1 sm:col-span-1 lg:w-28">
            <label htmlFor="loan-frequency" className="text-xs font-medium text-muted-foreground">
              Frequency
            </label>
            <SelectNative id="loan-frequency" name="frequency" defaultValue={sp.frequency ?? "ALL"}>
              <option value="ALL">All</option>
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
            </SelectNative>
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="sm">
            <Search className="h-4 w-4" /> Filter
          </Button>
          {hasFilters ? (
            <Button asChild variant="ghost" size="sm">
              <Link href="/loans">Reset</Link>
            </Button>
          ) : null}
        </div>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title={hasFilters ? "No loans match your filters" : "No loans yet"}
          description={hasFilters ? "Try changing the search text, loan type, or status." : "Create your first loan to start tracking repayments."}
          actionHref="/loans/new"
          actionLabel="Create loan"
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card lg:block">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/35 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-left">Customer / Loan</th>
                    <th className="px-4 py-3 text-left">Loan Type</th>
                    <th className="px-4 py-3 text-right">Amount Given</th>
                    <th className="px-4 py-3 text-right">Amount Left</th>
                    <th className="px-4 py-3 text-left">Next Due</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.items.map((loan) => {
                    const hasLeft = Number(loan.outstanding) > 0;
                    return (
                      <tr key={loan.id} className="transition-colors hover:bg-muted/25">
                        <td className="px-4 py-3">
                          <Link href={`/loans/${loan.id}`} className="font-semibold text-foreground hover:underline">
                            {loan.customer.fullName}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            Loan No: {loan.reference} · {FREQUENCY_LABELS[loan.frequency] ?? loan.frequency}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <LoanCategoryBadge category={loan.category} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <CurrencyDisplay amount={loan.netDisbursed} size="sm" />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <CurrencyDisplay
                            amount={loan.outstanding}
                            tone={hasLeft ? "indigo" : "default"}
                            size="sm"
                          />
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {loan.nextDueDate ? (
                            <>
                              <p className="font-medium text-foreground">{formatDateISO(loan.nextDueDate)}</p>
                              <p className="num text-muted-foreground">{loan.nextDueAmount ? formatINR(loan.nextDueAmount) : ""}</p>
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <LoanStatusBadge status={loan.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {loan.status === "ACTIVE" ? (
                              <Button asChild size="sm">
                                <Link href={`/loans/${loan.id}?pay=1`}>Pay</Link>
                              </Button>
                            ) : null}
                            <Button asChild variant="outline" size="sm">
                              <Link href={`/loans/${loan.id}`}>View</Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Cards */}
          <div className="grid gap-3 lg:hidden">
            {result.items.map((loan) => {
              const hasLeft = Number(loan.outstanding) > 0;
              return (
                <div
                  key={loan.id}
                  className="card-surface p-4 transition-all duration-150 hover:-translate-y-0.5 hover:border-[#8EB69B] dark:hover:border-[#235347]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <Link href={`/loans/${loan.id}`} className="block truncate font-semibold text-foreground hover:underline">
                        {loan.customer.fullName}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        Loan No: {loan.reference} · {FREQUENCY_LABELS[loan.frequency] ?? loan.frequency}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <LoanCategoryBadge category={loan.category} />
                      <LoanStatusBadge status={loan.status} />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Amount Given</p>
                      <div className="mt-0.5"><CurrencyDisplay amount={loan.netDisbursed} size="sm" /></div>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Amount Left</p>
                      <div className="mt-0.5">
                        <CurrencyDisplay amount={loan.outstanding} tone={hasLeft ? "indigo" : "default"} size="sm" />
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-muted-foreground">Next Due</p>
                      <p className="num mt-0.5 font-medium text-foreground">
                        {loan.nextDueDate ? formatDateISO(loan.nextDueDate) : "—"}
                      </p>
                      {loan.nextDueAmount ? (
                        <p className="num text-[11px] text-muted-foreground">{formatINR(loan.nextDueAmount)}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2 border-t border-border/60 pt-3">
                    {loan.status === "ACTIVE" ? (
                      <Button asChild size="sm" className="flex-1">
                        <Link href={`/loans/${loan.id}?pay=1`}>Pay</Link>
                      </Button>
                    ) : null}
                    <Button asChild variant="outline" size="sm" className="flex-1">
                      <Link href={`/loans/${loan.id}`}>View</Link>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <Pagination
            basePath="/loans"
            params={{ q: sp.q, category: sp.category, status: sp.status, frequency: sp.frequency }}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
          />
        </>
      )}
    </div>
  );
}
