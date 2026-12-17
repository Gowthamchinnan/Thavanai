import type { Metadata } from "next";
import Link from "next/link";
import { ReceiptIndianRupee, Search } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { listPayments } from "@/lib/services/payments";
import { getActiveLoanCategoryPermissions } from "@/lib/services/feature-guard";
import { formatEnabledCategoriesLabel } from "@/lib/loan-permissions";
import { formatINR } from "@/lib/money";
import { formatDateTimeIndia } from "@/lib/dates";
import { PAYMENT_MODE_LABELS } from "@/lib/constants";
import { PageHeader } from "@/components/shared/page-header";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { LoanCategoryBadge, PaymentStatusBadge } from "@/components/shared/status-badge";

export const metadata: Metadata = { title: "Payments" };
export const dynamic = "force-dynamic";

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; from?: string; to?: string; status?: string; mode?: string; page?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const [result, permissions] = await Promise.all([
    listPayments({
      q: sp.q,
      category: sp.category ?? "ALL",
      from: sp.from,
      to: sp.to,
      status: sp.status ?? "ALL",
      mode: sp.mode ?? "ALL",
      page: Number(sp.page ?? 1) || 1,
    }),
    getActiveLoanCategoryPermissions(),
  ]);
  const hasFilters = Boolean(
    sp.q ||
      (sp.category && sp.category !== "ALL") ||
      sp.from ||
      sp.to ||
      (sp.status && sp.status !== "ALL") ||
      (sp.mode && sp.mode !== "ALL"),
  );
  const showCategory =
    [permissions.enableThavanai, permissions.enableMonthlyVatti, permissions.enableWeeklyRunVati].filter(Boolean).length > 1;

  return (
    <div>
      <PageHeader
        title="Payments"
        description={`Immutable ledger of every manually recorded collection across ${formatEnabledCategoriesLabel(permissions)} accounts.`}
        actions={
          <Button asChild size="sm">
            <Link href="/loans">
              <ReceiptIndianRupee className="h-4 w-4" /> Record a collection
            </Link>
          </Button>
        }
      />

      <section aria-label="Payments summary" className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="card-surface divide-y divide-border px-4 sm:contents sm:divide-y-0">
          <div className="flex min-h-11 items-center justify-between gap-2 py-2.5 sm:flex-col sm:items-stretch sm:justify-between sm:rounded-xl sm:border sm:border-border sm:border-l-[3px] sm:border-l-[#072422] sm:bg-card sm:p-4 sm:shadow-sm dark:sm:border-l-[#F0EDE5]">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#465B58] dark:text-[#C4C7C5]">Matching entries</p>
            <p className="num shrink-0 text-xl font-semibold text-[#072422] dark:text-[#F0EDE5] sm:mt-1.5">{result.total}</p>
          </div>
          <div className="py-2.5 sm:rounded-xl sm:border sm:border-border sm:border-l-[3px] sm:border-l-[#004643] sm:bg-card sm:p-4 sm:shadow-sm dark:sm:border-l-[#F0EDE5]">
            <div className="flex min-h-11 items-center justify-between gap-2 sm:min-h-0 sm:flex-col sm:items-stretch sm:justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#465B58] dark:text-[#C4C7C5]">Total Posted</p>
              <div className="shrink-0 sm:mt-1.5">
                <CurrencyDisplay amount={result.summary.postedAmount} tone="emerald" size="xl" />
              </div>
            </div>
            <p className="num mt-1 text-xs text-[#465B58] dark:text-[#C4C7C5]">
              Prin: {formatINR(result.summary.principalAmount)} | Int: {formatINR(result.summary.interestAmount)}
            </p>
          </div>
          <div className="flex min-h-11 items-center justify-between gap-2 py-2.5 sm:flex-col sm:items-stretch sm:justify-between sm:rounded-xl sm:border sm:border-border sm:border-l-[3px] sm:border-l-rose-700 sm:bg-card sm:p-4 sm:shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#465B58] dark:text-[#C4C7C5]">Voided entries</p>
            <p className="num shrink-0 text-xl font-semibold text-[#BE123C] dark:text-rose-400 sm:mt-1.5">{result.summary.voidedCount}</p>
          </div>
        </div>
      </section>

      <Card className="mb-4 p-4">
        <form method="get" className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end">
          <div className="min-w-55 flex-1 space-y-1.5">
            <label htmlFor="payment-search" className="text-xs font-medium text-muted-foreground">
              Search
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="payment-search"
                name="q"
                defaultValue={sp.q ?? ""}
                placeholder="Receipt, customer, mobile or loan reference"
                className="pl-9"
              />
            </div>
          </div>
          <div className="space-y-1.5 lg:w-44">
            <label htmlFor="payment-category" className="text-xs font-medium text-muted-foreground">
              Category
            </label>
            <SelectNative id="payment-category" name="category" defaultValue={sp.category ?? "ALL"}>
              <option value="ALL">All categories</option>
              {permissions.enableThavanai || sp.category === "THAVANAI" ? (
                <option value="THAVANAI">Thavanai (Installment)</option>
              ) : null}
              {permissions.enableMonthlyVatti || sp.category === "MONTHLY_VATTI" ? (
                <option value="MONTHLY_VATTI">Vatti (Monthly)</option>
              ) : null}
              {permissions.enableWeeklyRunVati || sp.category === "WEEKLY_RUN_VATI" ? (
                <option value="WEEKLY_RUN_VATI">Run Vati (Weekly)</option>
              ) : null}
            </SelectNative>
          </div>
          <div className="space-y-1.5 lg:w-36">
            <label htmlFor="payment-from" className="text-xs font-medium text-muted-foreground">
              Paid from
            </label>
            <Input id="payment-from" name="from" type="date" defaultValue={sp.from ?? ""} />
          </div>
          <div className="space-y-1.5 lg:w-36">
            <label htmlFor="payment-to" className="text-xs font-medium text-muted-foreground">
              Paid to
            </label>
            <Input id="payment-to" name="to" type="date" defaultValue={sp.to ?? ""} />
          </div>
          <div className="space-y-1.5 lg:w-32">
            <label htmlFor="payment-mode" className="text-xs font-medium text-muted-foreground">
              Mode
            </label>
            <SelectNative id="payment-mode" name="mode" defaultValue={sp.mode ?? "ALL"}>
              <option value="ALL">All</option>
              <option value="CASH">Cash</option>
              <option value="BANK_TRANSFER">Bank transfer</option>
              <option value="UPI">UPI</option>
              <option value="OTHER">Other</option>
            </SelectNative>
          </div>
          <div className="space-y-1.5 lg:w-32">
            <label htmlFor="payment-status" className="text-xs font-medium text-muted-foreground">
              Status
            </label>
            <SelectNative id="payment-status" name="status" defaultValue={sp.status ?? "ALL"}>
              <option value="ALL">All</option>
              <option value="POSTED">Posted</option>
              <option value="VOIDED">Voided</option>
            </SelectNative>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              <Search className="h-4 w-4" /> Filter
            </Button>
            {hasFilters && (
              <Button asChild variant="ghost" size="sm">
                <Link href="/payments">Reset</Link>
              </Button>
            )}
          </div>
        </form>
      </Card>

      {result.items.length === 0 ? (
        <EmptyState
          icon={ReceiptIndianRupee}
          title={hasFilters ? "No payments match these filters" : "No payments recorded yet"}
          description={
            hasFilters
              ? "Try adjusting filters or widening the date range."
              : "Payments appear here when you record a manual collection against an active loan."
          }
          actionHref="/loans"
          actionLabel="Browse loans"
        />
      ) : (
        <>
          <Card className="hidden overflow-hidden lg:block">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-left">Customer</th>
                    <th className="px-4 py-3 text-left">Loan / Receipt</th>
                    {showCategory ? <th className="px-4 py-3 text-left">Category</th> : null}
                    <th className="px-4 py-3 text-left">Paid at</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-left">Mode</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.items.map((payment) => (
                    <tr key={payment.id} className={payment.status === "VOIDED" ? "text-muted-foreground opacity-70" : undefined}>
                      <td className="px-4 py-3">
                        <Link href={`/customers/${payment.customer.id}`} className="font-semibold text-foreground hover:underline">
                          {payment.customer.fullName}
                        </Link>
                        <p className="num text-xs text-muted-foreground">{payment.customer.mobile}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Link href={`/loans/${payment.loan.id}`} className="text-xs font-medium text-foreground/80 hover:underline">
                          Loan No: {payment.loan.reference}
                        </Link>
                        <p>
                          <Link href={`/payments/${payment.id}`} className="num text-xs text-muted-foreground hover:underline">
                            Receipt: {payment.receiptNumber}
                          </Link>
                        </p>
                      </td>
                      {showCategory ? (
                        <td className="px-4 py-3">
                          <LoanCategoryBadge category={payment.loan.category} />
                        </td>
                      ) : null}
                      <td className="px-4 py-3 text-xs">{formatDateTimeIndia(payment.paidAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <CurrencyDisplay
                          amount={payment.amount}
                          size="sm"
                          strikethrough={payment.status === "VOIDED"}
                        />
                      </td>
                      <td className="px-4 py-3 text-xs">{PAYMENT_MODE_LABELS[payment.mode] ?? payment.mode}</td>
                      <td className="px-4 py-3">
                        <PaymentStatusBadge status={payment.status} />
                        {payment.reversal && (
                          <p className="mt-0.5 max-w-45 truncate text-xs text-rose-600 dark:text-rose-400">
                            {payment.reversal.reason}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/payments/${payment.id}`}>Receipt</Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-3 lg:hidden">
            {result.items.map((payment) => (
              <Link key={payment.id} href={`/payments/${payment.id}`} className="card-surface block p-4 hover:bg-muted/30">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{payment.customer.fullName}</p>
                    <p className="num text-xs text-muted-foreground">
                      Loan No: {payment.loan.reference} · {payment.customer.mobile}
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="num text-xs text-muted-foreground">{payment.receiptNumber}</span>
                      {showCategory ? <LoanCategoryBadge category={payment.loan.category} /> : null}
                    </div>
                  </div>
                  <PaymentStatusBadge status={payment.status} />
                </div>
                <div className="mt-3 flex items-end justify-between">
                  <div>
                    <CurrencyDisplay
                      amount={payment.amount}
                      size="lg"
                      strikethrough={payment.status === "VOIDED"}
                    />
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {PAYMENT_MODE_LABELS[payment.mode] ?? payment.mode}
                    </p>
                  </div>
                  <p className="text-right text-xs text-muted-foreground">{formatDateTimeIndia(payment.paidAt)}</p>
                </div>
              </Link>
            ))}
          </div>

          <Pagination
            basePath="/payments"
            params={{
              q: sp.q,
              category: sp.category ?? "ALL",
              from: sp.from,
              to: sp.to,
              mode: sp.mode ?? "ALL",
              status: sp.status ?? "ALL",
            }}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
          />
        </>
      )}
    </div>
  );
}
