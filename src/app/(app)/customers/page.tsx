import type { Metadata } from "next";
import Link from "next/link";
import { Eye, MessageCircle, Search, Users } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { listCustomers } from "@/lib/services/customers";
import { getActiveLoanCategoryPermissions, isRunVatiFlexibleDaysEnabled, isTamilHelperLabelsEnabled } from "@/lib/services/feature-guard";
import { getIndiaTodayISO } from "@/lib/dates";
import { normalizeWhatsAppNumber } from "@/lib/whatsapp";
import { PageHeader } from "@/components/shared/page-header";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { Button } from "@/components/ui/button";
import { Input, SelectNative } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { CustomerCreateDialog } from "@/components/forms/customer-create-dialog";

export const metadata: Metadata = { title: "Customers" };
export const dynamic = "force-dynamic";

function firstGrapheme(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  try {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const first = segmenter.segment(trimmed)[Symbol.iterator]().next().value;
    if (first?.segment) return first.segment;
  } catch {
    // Older runtimes without Intl.Segmenter fall through to code-point slicing.
  }
  return Array.from(trimmed)[0] ?? "?";
}

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; page?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const status = sp.status === "archived" || sp.status === "all" ? sp.status : "active";
  const today = getIndiaTodayISO();
  const [result, permissions, runVatiFlexibleDays, tamilHelperLabels] = await Promise.all([
    listCustomers({
      q: sp.q,
      status,
      page: Number(sp.page ?? 1) || 1,
    }),
    getActiveLoanCategoryPermissions(),
    isRunVatiFlexibleDaysEnabled(),
    isTamilHelperLabelsEnabled(),
  ]);
  const hasFilters = Boolean(sp.q || (sp.status && sp.status !== "active"));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        description="Manage customers and view their loan details."
        actions={
          <CustomerCreateDialog
            permissions={permissions}
            runVatiFlexibleDays={runVatiFlexibleDays}
            tamilHelperLabels={tamilHelperLabels}
            today={today}
          />
        }
      />

      <form
        method="get"
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 sm:flex-row sm:items-end"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor="customer-search" className="text-xs font-medium text-muted-foreground">
            Search
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="customer-search"
              name="q"
              defaultValue={sp.q ?? ""}
              placeholder="Customer name, mobile number, or customer code"
              className="pl-9"
            />
          </div>
        </div>
        <div className="space-y-1 sm:w-40">
          <label htmlFor="customer-status" className="text-xs font-medium text-muted-foreground">
            Status
          </label>
          <SelectNative id="customer-status" name="status" defaultValue={status}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All</option>
          </SelectNative>
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="sm">
            <Search className="h-4 w-4" /> Search
          </Button>
          {hasFilters ? (
            <Button asChild type="button" variant="ghost" size="sm">
              <Link href="/customers">Reset</Link>
            </Button>
          ) : null}
        </div>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          icon={Users}
          title={hasFilters ? "No customers found" : "No customers yet"}
          description={
            hasFilters
              ? "Try a different customer name, mobile number, or code."
              : "Add your first customer to start creating loans and recording collections."
          }
          actionHref="/customers/new"
          actionLabel="Add customer"
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/35 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-left">Customer</th>
                    <th className="px-4 py-3 text-left">Mobile</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.items.map((customer) => {
                    const hasBalance = Number(customer.outstanding) > 0;
                    return (
                      <tr key={customer.id} className="transition-colors hover:bg-muted/25">
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/customers/${customer.id}`}
                              className="font-semibold text-foreground hover:underline"
                            >
                              {customer.fullName}
                            </Link>
                            {customer.archivedAt ? (
                              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                Archived
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="num px-4 py-3 text-muted-foreground">{customer.mobile}</td>
                        <td className="px-4 py-3 text-right">
                          <CurrencyDisplay
                            amount={customer.outstanding}
                            tone={hasBalance ? "indigo" : "default"}
                            size="sm"
                          />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button asChild variant="outline" size="sm">
                            <Link href={`/customers/${customer.id}`}>View</Link>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="grid gap-3 md:hidden">
            {result.items.map((customer) => {
              const hasBalance = Number(customer.outstanding) > 0;
              const waNumber = normalizeWhatsAppNumber(customer.mobile);
              return (
                <div key={customer.id} className="card-surface p-4">
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#DAF1DE] text-base font-semibold text-[#235347] dark:bg-[#163832] dark:text-[#8EB69B]"
                    >
                      {firstGrapheme(customer.fullName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/customers/${customer.id}`}
                          className="min-w-0 truncate font-semibold text-foreground hover:underline"
                        >
                          {customer.fullName}
                        </Link>
                        {customer.archivedAt ? (
                          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                            Archived
                          </span>
                        ) : null}
                      </div>
                      <a
                        href={`tel:${customer.mobile}`}
                        className="num mt-0.5 block text-xs text-muted-foreground hover:text-foreground hover:underline"
                      >
                        {customer.mobile}
                      </a>
                    </div>
                    <div className="shrink-0">
                      <CurrencyDisplay
                        amount={customer.outstanding}
                        tone={hasBalance ? "indigo" : "default"}
                        size="xl"
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2 border-t border-border/60 pt-3">
                    {customer.singleActiveLoanId ? (
                      <Button asChild size="lg" className="flex-1">
                        <Link href={`/loans/${customer.singleActiveLoanId}?pay=1`}>Collect</Link>
                      </Button>
                    ) : null}
                    {waNumber ? (
                      <Button asChild variant="outline" size="icon" className="h-11 w-11 shrink-0">
                        <a
                          href={`https://wa.me/${waNumber}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`WhatsApp ${customer.fullName}`}
                        >
                          <MessageCircle className="h-4 w-4" />
                        </a>
                      </Button>
                    ) : null}
                    <Button asChild variant="outline" size="icon" className="h-11 w-11 shrink-0">
                      <Link href={`/customers/${customer.id}`} aria-label={`View ${customer.fullName}`}>
                        <Eye className="h-4 w-4" />
                      </Link>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          <Pagination
            basePath="/customers"
            params={{ q: sp.q, status }}
            page={result.page}
            totalPages={result.totalPages}
            total={result.total}
          />
        </>
      )}
    </div>
  );
}
