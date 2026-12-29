import type { Metadata } from "next";
import Link from "next/link";
import { FileSpreadsheet, Hourglass, Landmark, ReceiptIndianRupee, Search, Wallet } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { listLoans } from "@/lib/services/loans";
import { searchCustomers } from "@/lib/services/customers";
import {
  getActiveLoanCategoryPermissions,
  isRunVatiFlexibleDaysEnabled,
  isSmartVoiceEnabled,
  isTamilHelperLabelsEnabled,
} from "@/lib/services/feature-guard";
import { getIndiaTodayISO } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { Button } from "@/components/ui/button";
import { Input, SelectNative } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { LoanCategoryBadge, LoanStatusBadge } from "@/components/shared/status-badge";
import { LoanCreateDialog } from "@/components/forms/loan-create-dialog";
import { SmartEntryLauncher } from "@/components/smart-entry/smart-entry-launcher";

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
  const [result, customers, permissions, runVatiFlexibleDays, tamilHelperLabels, smartVoiceEnabled] = await Promise.all([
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
    isSmartVoiceEnabled(),
  ]);

  const activeLoansCount = result.summary.statusCounts.ACTIVE ?? 0;
  const anyLoanModuleEnabled =
    permissions.enableThavanai || permissions.enableMonthlyVatti || permissions.enableWeeklyRunVati;
  const showCategoryBadge =
    [permissions.enableThavanai, permissions.enableMonthlyVatti, permissions.enableWeeklyRunVati].filter(Boolean)
      .length > 1;
  const searchTerm = sp.q?.trim().toLowerCase() ?? "";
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
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/loans/import">
                <FileSpreadsheet className="h-4 w-4" /> Bulk Import
              </Link>
            </Button>
            {anyLoanModuleEnabled ? (
              <LoanCreateDialog
                customers={customers}
                today={today}
                permissions={permissions}
                runVatiFlexibleDays={runVatiFlexibleDays}
                tamilHelperLabels={tamilHelperLabels}
              />
            ) : null}
          </div>
        }
      />

      {/* Portfolio summary: one card of compact rows on phones, four tiles from sm up */}
      <section aria-label="Loans portfolio summary" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface divide-y divide-border px-4 sm:contents sm:divide-y-0">
          <div className="flex min-h-11 items-center justify-between gap-2 py-2.5 sm:flex-col sm:items-stretch sm:justify-between sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-sm">
            <div className="flex min-w-0 items-center justify-between gap-2 sm:w-full sm:items-start">
              <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-[#465B58] dark:text-[#C4C7C5]">
                Active loans
              </span>
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF7F0] text-[#003634] sm:flex dark:bg-[#282A2C] dark:text-[#F0EDE5]">
                <Wallet className="h-4 w-4" />
              </span>
            </div>
            <p className="num shrink-0 text-xl font-semibold tracking-tight text-[#072422] dark:text-[#F0EDE5] sm:mt-2.5">
              {activeLoansCount}
            </p>
          </div>

          <div className="flex min-h-11 items-center justify-between gap-2 py-2.5 sm:flex-col sm:items-stretch sm:justify-between sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-sm">
            <div className="flex min-w-0 items-center justify-between gap-2 sm:w-full sm:items-start">
              <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-[#465B58] dark:text-[#C4C7C5]">
                Total disbursed
              </span>
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D6E4E1]/70 text-[#072422] sm:flex dark:bg-[#282A2C] dark:text-[#F0EDE5]">
                <Landmark className="h-4 w-4" />
              </span>
            </div>
            <CurrencyDisplay
              className="shrink-0 sm:mt-2.5"
              amount={result.summary.totalDisbursed}
              size="xl"
            />
          </div>

          <div className="flex min-h-11 items-center justify-between gap-2 py-2.5 sm:flex-col sm:items-stretch sm:justify-between sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-sm">
            <div className="flex min-w-0 items-center justify-between gap-2 sm:w-full sm:items-start">
              <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-[#465B58] dark:text-[#C4C7C5]">
                Total collected
              </span>
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D6E4E1] text-[#004643] sm:flex dark:bg-[#282A2C] dark:text-[#C4C7C5]">
                <ReceiptIndianRupee className="h-4 w-4" />
              </span>
            </div>
            <CurrencyDisplay
              className="shrink-0 sm:mt-2.5"
              amount={result.summary.totalCollected}
              tone="emerald"
              size="xl"
            />
          </div>

          <div className="flex min-h-11 items-center justify-between gap-2 py-2.5 sm:flex-col sm:items-stretch sm:justify-between sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-4 sm:shadow-sm">
            <div className="flex min-w-0 items-center justify-between gap-2 sm:w-full sm:items-start">
              <span className="min-w-0 text-xs font-semibold uppercase tracking-wider text-[#465B58] dark:text-[#C4C7C5]">
                Amount left
              </span>
              <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700 sm:flex dark:bg-amber-950/50 dark:text-amber-400">
                <Hourglass className="h-4 w-4" />
              </span>
            </div>
            <CurrencyDisplay
              className="shrink-0 sm:mt-2.5"
              amount={result.summary.totalOutstanding}
              tone="gold"
              size="xl"
            />
          </div>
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
          <p className="num text-xs text-muted-foreground">
            {result.total} {result.total === 1 ? "loan matched" : "loans matched"}
          </p>

          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card lg:block">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/35 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-left">Customer</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.items.map((loan) => {
                    const hasLeft = Number(loan.outstanding) > 0;
                    const referenceMatched =
                      searchTerm.length > 0 && loan.reference.toLowerCase().includes(searchTerm);
                    return (
                      <tr key={loan.id} className="transition-colors hover:bg-muted/25">
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/loans/${loan.id}`}
                              className="font-semibold text-foreground hover:underline"
                            >
                              {loan.customer.fullName}
                            </Link>
                            {showCategoryBadge ? <LoanCategoryBadge category={loan.category} /> : null}
                          </div>
                          {referenceMatched ? (
                            <p className="num text-xs text-muted-foreground">Loan No: {loan.reference}</p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <CurrencyDisplay
                            amount={loan.outstanding}
                            tone={hasLeft ? "indigo" : "default"}
                            size="sm"
                          />
                        </td>
                        <td className="px-4 py-3">
                          {loan.status === "ACTIVE" ? null : <LoanStatusBadge status={loan.status} />}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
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
              const isActive = loan.status === "ACTIVE";
              return (
                <div key={loan.id} className="card-surface p-4">
                  <div className="min-w-0">
                    <Link
                      href={`/loans/${loan.id}`}
                      className="block truncate font-semibold text-foreground hover:underline"
                    >
                      {loan.customer.fullName}
                    </Link>
                    {showCategoryBadge || !isActive ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {showCategoryBadge ? <LoanCategoryBadge category={loan.category} /> : null}
                        {isActive ? null : <LoanStatusBadge status={loan.status} />}
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-3 border-t border-[#D3E6D8]/60 pt-3 dark:border-[#333537]">
                    <p className="text-xs text-muted-foreground">Balance</p>
                    <div className="mt-0.5">
                      <CurrencyDisplay
                        amount={loan.outstanding}
                        tone={hasLeft ? "indigo" : "default"}
                        size="md"
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2 border-t border-border/60 pt-3">
                    {isActive ? (
                      <>
                        <Button asChild size="lg" className="flex-1">
                          <Link href={`/loans/${loan.id}?pay=1`}>Pay</Link>
                        </Button>
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/loans/${loan.id}`}>View</Link>
                        </Button>
                      </>
                    ) : (
                      <Button asChild size="lg" className="flex-1">
                        <Link href={`/loans/${loan.id}`}>View</Link>
                      </Button>
                    )}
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
      {smartVoiceEnabled ? <SmartEntryLauncher /> : null}
    </div>
  );
}
