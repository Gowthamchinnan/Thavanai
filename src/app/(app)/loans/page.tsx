import type { Metadata } from "next";
import Link from "next/link";
import { Search, Wallet } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { listLoans } from "@/lib/services/loans";
import { searchCustomers } from "@/lib/services/customers";
import { getActiveLoanCategoryPermissions } from "@/lib/services/feature-guard";
import { formatINR } from "@/lib/money";
import { formatDateISO, getIndiaTodayISO } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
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
  const [result, customers, permissions] = await Promise.all([
    listLoans({
      q: sp.q,
      category: sp.category ?? "ALL",
      status: sp.status ?? "ALL",
      frequency: sp.frequency ?? "ALL",
      page: Number(sp.page ?? 1) || 1,
    }),
    searchCustomers("", 200),
    getActiveLoanCategoryPermissions(),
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
        actions={<LoanCreateDialog customers={customers} today={today} permissions={permissions} />}
      />

      {/* Compact Unified Portfolio Summary */}
      <section
        aria-label="Loans portfolio summary"
        className="grid grid-cols-2 divide-x divide-y divide-border rounded-xl border border-border bg-card lg:grid-cols-4 lg:divide-y-0"
      >
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">Total Active Loans</p>
          <p className="num mt-1 text-lg font-semibold text-foreground">{activeLoansCount}</p>
          <p className="num text-[11px] text-muted-foreground">{result.total} total matched</p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">Total Given</p>
          <p className="num mt-1 text-lg font-semibold text-foreground">{formatINR(result.summary.totalDisbursed)}</p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">Total Received</p>
          <p className="num mt-1 text-lg font-semibold text-emerald-700 dark:text-emerald-400">
            {formatINR(result.summary.totalCollected)}
          </p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-muted-foreground">Amount Left</p>
          <p className="num mt-1 text-lg font-semibold text-primary">{formatINR(result.summary.totalOutstanding)}</p>
        </div>
      </section>

      {/* Search and Filters */}
      <form
        method="get"
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 lg:flex-row lg:flex-wrap lg:items-end"
      >
        <div className="min-w-[220px] flex-1 space-y-1">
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
                        <td className="num px-4 py-3 text-right text-foreground">{formatINR(loan.netDisbursed)}</td>
                        <td className={`num px-4 py-3 text-right font-semibold ${hasLeft ? "text-primary" : "text-foreground"}`}>
                          {formatINR(loan.outstanding)}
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
                <div key={loan.id} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link href={`/loans/${loan.id}`} className="block truncate font-semibold text-foreground hover:underline">
                        {loan.customer.fullName}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        Loan No: {loan.reference} · {FREQUENCY_LABELS[loan.frequency] ?? loan.frequency}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <LoanCategoryBadge category={loan.category} />
                      <LoanStatusBadge status={loan.status} />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/60 pt-3 text-xs">
                    <div>
                      <p className="text-[11px] text-muted-foreground">Amount Given</p>
                      <p className="num mt-0.5 font-medium text-foreground">{formatINR(loan.netDisbursed)}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground">Amount Left</p>
                      <p className={`num mt-0.5 font-semibold ${hasLeft ? "text-primary" : "text-foreground"}`}>
                        {formatINR(loan.outstanding)}
                      </p>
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
