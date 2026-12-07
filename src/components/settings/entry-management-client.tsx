"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  FolderOpen,
  History,
  Lock,
  Pencil,
  ReceiptIndianRupee,
  RotateCcw,
  Search,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { LoanCategoryBadge, LoanStatusBadge, PaymentStatusBadge } from "@/components/shared/status-badge";
import { VoidPaymentButton } from "@/components/shared/void-payment-button";
import { FREQUENCY_LABELS, PAYMENT_MODE_LABELS } from "@/lib/constants";
import { formatDateISO } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import {
  AUDIT_ACTION_LABELS,
  AuditHistoryDialog,
  CustomerEditDialog,
  CustomerRecordsDialog,
  LoanEditDialog,
  PaymentCorrectDialog,
} from "@/components/settings/entry-edit-dialogs";
import type {
  EntryAuditLogRow,
  EntryCustomerRow,
  EntryLoanRow,
  EntryPaymentRow,
} from "@/lib/services/entries";

export function EntryManagementClient({
  initialTab,
  initialQuery,
  customers,
  loans,
  payments,
  auditLogs,
}: {
  initialTab: "customers" | "loans" | "payments";
  initialQuery: string;
  customers: EntryCustomerRow[];
  loans: EntryLoanRow[];
  payments: EntryPaymentRow[];
  auditLogs: EntryAuditLogRow[];
}) {
  const router = useRouter();
  const [tab, setTab] = React.useState<"customers" | "loans" | "payments">(initialTab);
  const [search, setSearch] = React.useState(initialQuery);

  // Customer filters
  const [customerStatus, setCustomerStatus] = React.useState<"ALL" | "ACTIVE" | "ARCHIVED">("ALL");

  // Loan filters
  const [loanCustomerId, setLoanCustomerId] = React.useState("ALL");
  const [loanCategory, setLoanCategory] = React.useState("ALL");
  const [loanStatus, setLoanStatus] = React.useState("ALL");

  // Payment filters
  const [paymentCustomerId, setPaymentCustomerId] = React.useState("ALL");
  const [paymentLoanId, setPaymentLoanId] = React.useState("ALL");
  const [paymentStatus, setPaymentStatus] = React.useState("ALL");
  const [paymentFrom, setPaymentFrom] = React.useState("");
  const [paymentTo, setPaymentTo] = React.useState("");

  // Active modals
  const [editingCustomer, setEditingCustomer] = React.useState<EntryCustomerRow | null>(null);
  const [viewingCustomer, setViewingCustomer] = React.useState<EntryCustomerRow | null>(null);
  const [editingLoan, setEditingLoan] = React.useState<EntryLoanRow | null>(null);
  const [editingPayment, setEditingPayment] = React.useState<EntryPaymentRow | null>(null);
  const [historyTarget, setHistoryTarget] = React.useState<{
    entityType: "Customer" | "Loan" | "Payment" | "ALL";
    entityId: string;
    title: string;
  } | null>(null);

  const normalizedSearch = search.trim().toLowerCase();

  const filteredCustomers = React.useMemo(() => {
    return customers.filter((c) => {
      if (customerStatus === "ACTIVE" && c.archivedAt) return false;
      if (customerStatus === "ARCHIVED" && !c.archivedAt) return false;
      if (!normalizedSearch) return true;
      return (
        c.fullName.toLowerCase().includes(normalizedSearch) ||
        c.code.toLowerCase().includes(normalizedSearch) ||
        c.mobile.includes(normalizedSearch) ||
        (c.alternateMobile ?? "").includes(normalizedSearch)
      );
    });
  }, [customers, customerStatus, normalizedSearch]);

  const filteredLoans = React.useMemo(() => {
    return loans.filter((l) => {
      if (loanCustomerId !== "ALL" && l.customerId !== loanCustomerId) return false;
      if (loanCategory !== "ALL" && l.category !== loanCategory) return false;
      if (loanStatus !== "ALL" && l.status !== loanStatus) return false;
      if (!normalizedSearch) return true;
      return (
        l.reference.toLowerCase().includes(normalizedSearch) ||
        l.customerName.toLowerCase().includes(normalizedSearch) ||
        l.customerCode.toLowerCase().includes(normalizedSearch) ||
        l.customerMobile.includes(normalizedSearch)
      );
    });
  }, [loans, loanCustomerId, loanCategory, loanStatus, normalizedSearch]);

  const loanOptionsForPaymentFilter = React.useMemo(() => {
    if (paymentCustomerId === "ALL") return loans;
    return loans.filter((l) => l.customerId === paymentCustomerId);
  }, [loans, paymentCustomerId]);

  const filteredPayments = React.useMemo(() => {
    return payments.filter((p) => {
      if (paymentCustomerId !== "ALL" && p.customerId !== paymentCustomerId) return false;
      if (paymentLoanId !== "ALL" && p.loanId !== paymentLoanId) return false;
      if (paymentStatus !== "ALL" && p.status !== paymentStatus) return false;
      if (paymentFrom && p.paidDateISO < paymentFrom) return false;
      if (paymentTo && p.paidDateISO > paymentTo) return false;
      if (!normalizedSearch) return true;
      return (
        p.receiptNumber.toLowerCase().includes(normalizedSearch) ||
        p.loanReference.toLowerCase().includes(normalizedSearch) ||
        p.customerName.toLowerCase().includes(normalizedSearch) ||
        p.customerCode.toLowerCase().includes(normalizedSearch)
      );
    });
  }, [payments, paymentCustomerId, paymentLoanId, paymentStatus, paymentFrom, paymentTo, normalizedSearch]);

  const modalAuditLogs = React.useMemo(() => {
    if (!historyTarget) return [];
    if (historyTarget.entityType === "ALL") return auditLogs.slice(0, 50);
    if (historyTarget.entityType === "Customer") {
      const custLoanIds = new Set(loans.filter((l) => l.customerId === historyTarget.entityId).map((l) => l.id));
      const custPaymentIds = new Set(payments.filter((p) => p.customerId === historyTarget.entityId).map((p) => p.id));
      return auditLogs.filter(
        (log) =>
          (log.entityType === "Customer" && log.entityId === historyTarget.entityId) ||
          (log.loanId && custLoanIds.has(log.loanId)) ||
          custLoanIds.has(log.entityId) ||
          custPaymentIds.has(log.entityId),
      );
    }
    if (historyTarget.entityType === "Loan") {
      const loanPaymentIds = new Set(payments.filter((p) => p.loanId === historyTarget.entityId).map((p) => p.id));
      return auditLogs.filter(
        (log) =>
          (log.entityType === "Loan" && log.entityId === historyTarget.entityId) ||
          log.loanId === historyTarget.entityId ||
          loanPaymentIds.has(log.entityId),
      );
    }
    return auditLogs.filter(
      (log) =>
        log.entityId === historyTarget.entityId ||
        log.originalPaymentId === historyTarget.entityId ||
        log.newPaymentId === historyTarget.entityId,
    );
  }, [historyTarget, auditLogs, loans, payments]);

  const hasLocalFilters =
    Boolean(search.trim()) ||
    customerStatus !== "ALL" ||
    loanCustomerId !== "ALL" ||
    loanCategory !== "ALL" ||
    loanStatus !== "ALL" ||
    paymentCustomerId !== "ALL" ||
    paymentLoanId !== "ALL" ||
    paymentStatus !== "ALL" ||
    Boolean(paymentFrom) ||
    Boolean(paymentTo);

  function resetAllFilters() {
    setSearch("");
    setCustomerStatus("ALL");
    setLoanCustomerId("ALL");
    setLoanCategory("ALL");
    setLoanStatus("ALL");
    setPaymentCustomerId("ALL");
    setPaymentLoanId("ALL");
    setPaymentStatus("ALL");
    setPaymentFrom("");
    setPaymentTo("");
    if (initialQuery) {
      router.push(`/settings/entries?tab=${tab}`);
    }
  }

  function jumpToCustomerLoans(customerId: string) {
    setLoanCustomerId(customerId);
    setTab("loans");
  }

  function jumpToLoanPayments(loan: EntryLoanRow) {
    setPaymentCustomerId(loan.customerId);
    setPaymentLoanId(loan.id);
    setTab("payments");
  }

  return (
    <div className="space-y-5">
      {/* Compact Portfolio Summary Strip */}
      <section className="grid grid-cols-2 divide-x divide-y divide-border overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-4 sm:divide-y-0">
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted-foreground">Customers</p>
          <p className="num mt-0.5 text-lg font-semibold text-foreground">{customers.length}</p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted-foreground">Loans</p>
          <p className="num mt-0.5 text-lg font-semibold text-foreground">{loans.length}</p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted-foreground">Payments</p>
          <p className="num mt-0.5 text-lg font-semibold text-foreground">{payments.length}</p>
        </div>
        <div className="px-4 py-3">
          <p className="text-[11px] font-medium text-muted-foreground">Audit Entries</p>
          <p className="num mt-0.5 text-lg font-semibold text-primary">{auditLogs.length}</p>
        </div>
      </section>

      {/* Section Tabs + Search & Filter Bar */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTab("customers")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                tab === "customers" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
              }`}
            >
              <Users className="h-4 w-4" /> Customers ({filteredCustomers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("loans")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                tab === "loans" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
              }`}
            >
              <Wallet className="h-4 w-4" /> Loans ({filteredLoans.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("payments")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                tab === "payments" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
              }`}
            >
              <ReceiptIndianRupee className="h-4 w-4" /> Payments ({filteredPayments.length})
            </button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setHistoryTarget({
                entityType: "ALL",
                entityId: "ALL",
                title: "All recent record edits, loan adjustments, and payment corrections",
              })
            }
          >
            <History className="h-3.5 w-3.5" /> View History
          </Button>
        </div>

        {/* Filter Controls */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const qs = new URLSearchParams();
            qs.set("tab", tab);
            if (search.trim()) qs.set("q", search.trim());
            router.push(`/settings/entries?${qs.toString()}`);
          }}
          className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end"
        >
          <div className="min-w-[220px] flex-1 space-y-1">
            <label htmlFor="entry-quick-search" className="text-xs font-medium text-muted-foreground">
              {tab === "customers"
                ? "Find customer by name, phone, or customer ID"
                : tab === "loans"
                  ? "Find loan by customer name, phone, or loan number"
                  : "Find payment by customer, loan number, or receipt number"}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="entry-quick-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  tab === "customers"
                    ? "e.g. Murugan, 9876543210, TM-C0001"
                    : tab === "loans"
                      ? "e.g. Murugan or TM-L2026-00001"
                      : "e.g. TM-R2026-00001 or customer name"
                }
                className="pl-9"
              />
            </div>
          </div>

          {tab === "customers" ? (
            <div className="space-y-1 lg:w-44">
              <label htmlFor="cust-status-filter" className="text-xs font-medium text-muted-foreground">
                Customer Status
              </label>
              <SelectNative
                id="cust-status-filter"
                value={customerStatus}
                onChange={(e) => setCustomerStatus(e.target.value as "ALL" | "ACTIVE" | "ARCHIVED")}
              >
                <option value="ALL">All customers</option>
                <option value="ACTIVE">Active only</option>
                <option value="ARCHIVED">Archived only</option>
              </SelectNative>
            </div>
          ) : null}

          {tab === "loans" ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:flex lg:items-end">
              <div className="col-span-2 space-y-1 sm:col-span-1 lg:w-48">
                <label htmlFor="loan-customer-filter" className="text-xs font-medium text-muted-foreground">
                  Customer
                </label>
                <SelectNative
                  id="loan-customer-filter"
                  value={loanCustomerId}
                  onChange={(e) => setLoanCustomerId(e.target.value)}
                >
                  <option value="ALL">All customers</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.code})
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1 lg:w-36">
                <label htmlFor="loan-category-filter" className="text-xs font-medium text-muted-foreground">
                  Loan Type
                </label>
                <SelectNative
                  id="loan-category-filter"
                  value={loanCategory}
                  onChange={(e) => setLoanCategory(e.target.value)}
                >
                  <option value="ALL">All types</option>
                  <option value="THAVANAI">Thavanai</option>
                  <option value="MONTHLY_VATTI">Vatti</option>
                  <option value="WEEKLY_RUN_VATI">Run Vati</option>
                </SelectNative>
              </div>
              <div className="space-y-1 lg:w-36">
                <label htmlFor="loan-status-filter" className="text-xs font-medium text-muted-foreground">
                  Loan Status
                </label>
                <SelectNative
                  id="loan-status-filter"
                  value={loanStatus}
                  onChange={(e) => setLoanStatus(e.target.value)}
                >
                  <option value="ALL">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="DRAFT">Draft</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="WRITTEN_OFF">Written off</option>
                  <option value="CANCELLED">Cancelled</option>
                </SelectNative>
              </div>
            </div>
          ) : null}

          {tab === "payments" ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:flex lg:flex-wrap lg:items-end">
              <div className="space-y-1 lg:w-44">
                <label htmlFor="pay-customer-filter" className="text-xs font-medium text-muted-foreground">
                  Customer
                </label>
                <SelectNative
                  id="pay-customer-filter"
                  value={paymentCustomerId}
                  onChange={(e) => {
                    setPaymentCustomerId(e.target.value);
                    setPaymentLoanId("ALL");
                  }}
                >
                  <option value="ALL">All customers</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.code})
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1 lg:w-44">
                <label htmlFor="pay-loan-filter" className="text-xs font-medium text-muted-foreground">
                  Loan
                </label>
                <SelectNative
                  id="pay-loan-filter"
                  value={paymentLoanId}
                  onChange={(e) => setPaymentLoanId(e.target.value)}
                >
                  <option value="ALL">All loans</option>
                  {loanOptionsForPaymentFilter.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.reference} · {l.customerName}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1 lg:w-36">
                <label htmlFor="pay-from-filter" className="text-xs font-medium text-muted-foreground">
                  From Date
                </label>
                <Input
                  id="pay-from-filter"
                  type="date"
                  value={paymentFrom}
                  onChange={(e) => setPaymentFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1 lg:w-36">
                <label htmlFor="pay-to-filter" className="text-xs font-medium text-muted-foreground">
                  To Date
                </label>
                <Input
                  id="pay-to-filter"
                  type="date"
                  value={paymentTo}
                  onChange={(e) => setPaymentTo(e.target.value)}
                />
              </div>
              <div className="space-y-1 lg:w-32">
                <label htmlFor="pay-status-filter" className="text-xs font-medium text-muted-foreground">
                  Status
                </label>
                <SelectNative
                  id="pay-status-filter"
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value)}
                >
                  <option value="ALL">All</option>
                  <option value="POSTED">Posted</option>
                  <option value="VOIDED">Voided</option>
                </SelectNative>
              </div>
            </div>
          ) : null}

          {hasLocalFilters ? (
            <Button type="button" variant="ghost" size="sm" onClick={resetAllFilters}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </Button>
          ) : null}
        </form>
      </div>

      {/* ================= CUSTOMERS SECTION ================= */}
      {tab === "customers" && (
        <section className="space-y-3">
          {filteredCustomers.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              No customers match your search or filter.
            </Card>
          ) : (
            <>
              <div className="hidden overflow-hidden rounded-xl border border-border bg-card lg:block">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-border bg-muted/35 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 text-left">Customer Name &amp; ID</th>
                        <th className="px-4 py-3 text-left">Phone</th>
                        <th className="px-4 py-3 text-left">Address</th>
                        <th className="px-4 py-3 text-right">Loans &amp; Remaining</th>
                        <th className="px-4 py-3 text-left">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredCustomers.map((c) => (
                        <tr key={c.id} className="transition-colors hover:bg-muted/25">
                          <td className="px-4 py-3">
                            <Link href={`/customers/${c.id}`} className="font-semibold text-foreground hover:underline">
                              {c.fullName}
                            </Link>
                            <p className="num text-xs text-muted-foreground">ID: {c.code}</p>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <p className="num font-medium text-foreground">{c.mobile}</p>
                            {c.alternateMobile ? <p className="num text-muted-foreground">Alt: {c.alternateMobile}</p> : null}
                          </td>
                          <td className="max-w-[240px] px-4 py-3 text-xs text-muted-foreground">
                            <p className="truncate">{c.address || "—"}</p>
                          </td>
                          <td className="px-4 py-3 text-right text-xs">
                            <p className="font-medium text-foreground">
                              {c.activeLoans} active / {c.totalLoans} total
                            </p>
                            <p className="num text-primary">{formatINR(c.totalRemaining)} left</p>
                          </td>
                          <td className="px-4 py-3">
                            {c.archivedAt ? (
                              <Badge variant="secondary">Archived</Badge>
                            ) : (
                              <Badge variant="secondary" className="border-0 bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                Active
                              </Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button type="button" variant="outline" size="sm" onClick={() => setEditingCustomer(c)}>
                                <Pencil className="h-3.5 w-3.5" /> Edit
                              </Button>
                              <Button type="button" variant="outline" size="sm" onClick={() => setViewingCustomer(c)}>
                                <FolderOpen className="h-3.5 w-3.5" /> Loans &amp; Payments
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setHistoryTarget({
                                    entityType: "Customer",
                                    entityId: c.id,
                                    title: `Customer History · ${c.fullName} (${c.code})`,
                                  })
                                }
                              >
                                <History className="h-3.5 w-3.5" /> History
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Customer Cards */}
              <div className="grid gap-3 lg:hidden">
                {filteredCustomers.map((c) => (
                  <Card key={c.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link href={`/customers/${c.id}`} className="font-semibold text-foreground hover:underline">
                          {c.fullName}
                        </Link>
                        <p className="num text-xs text-muted-foreground">
                          ID: {c.code} · {c.mobile}
                        </p>
                      </div>
                      {c.archivedAt ? <Badge variant="secondary">Archived</Badge> : null}
                    </div>
                    {c.address ? <p className="mt-1.5 text-xs text-muted-foreground">{c.address}</p> : null}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                      <div className="text-xs">
                        <span className="text-muted-foreground">{c.totalLoans} loan(s) · </span>
                        <span className="num font-semibold text-primary">{formatINR(c.totalRemaining)} left</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Button type="button" variant="outline" size="sm" onClick={() => setEditingCustomer(c)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => jumpToCustomerLoans(c.id)}>
                          Loans
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setViewingCustomer(c)}>
                          Overview
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* ================= LOANS SECTION ================= */}
      {tab === "loans" && (
        <section className="space-y-3">
          {filteredLoans.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              No loans match your search or filters.
            </Card>
          ) : (
            <>
              <div className="hidden overflow-hidden rounded-xl border border-border bg-card lg:block">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-border bg-muted/35 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 text-left">Customer / Loan No</th>
                        <th className="px-4 py-3 text-left">Type</th>
                        <th className="px-4 py-3 text-right">Original Amount</th>
                        <th className="px-4 py-3 text-right">Received</th>
                        <th className="px-4 py-3 text-right">Remaining</th>
                        <th className="px-4 py-3 text-left">Start Date</th>
                        <th className="px-4 py-3 text-left">Installment Terms</th>
                        <th className="px-4 py-3 text-left">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredLoans.map((loan) => {
                        const locked = loan.status === "CANCELLED" || loan.status === "WRITTEN_OFF";
                        return (
                          <tr key={loan.id} className="transition-colors hover:bg-muted/25">
                            <td className="px-4 py-3">
                              <Link href={`/loans/${loan.id}`} className="font-semibold text-foreground hover:underline">
                                {loan.customerName}
                              </Link>
                              <p className="num text-xs text-muted-foreground">
                                {loan.reference} · {loan.customerCode}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <LoanCategoryBadge category={loan.category} />
                            </td>
                            <td className="num px-4 py-3 text-right font-medium text-foreground">
                              {formatINR(loan.nominalAmount)}
                            </td>
                            <td className="num px-4 py-3 text-right text-emerald-700 dark:text-emerald-400">
                              {formatINR(loan.receivedAmount)}
                            </td>
                            <td className="num px-4 py-3 text-right font-semibold text-primary">
                              {formatINR(loan.remainingAmount)}
                            </td>
                            <td className="px-4 py-3 text-xs text-foreground">{formatDateISO(loan.startDate)}</td>
                            <td className="px-4 py-3 text-xs">
                              {loan.category === "THAVANAI" ? (
                                <>
                                  <p className="num font-medium text-foreground">
                                    {formatINR(loan.installmentAmount)} / {FREQUENCY_LABELS[loan.frequency] ?? loan.frequency}
                                  </p>
                                  <p className="text-muted-foreground">{loan.installmentCount} installments</p>
                                </>
                              ) : (
                                <>
                                  <p className="num font-medium text-foreground">
                                    {loan.interestRate}% /{" "}
                                    {loan.category === "MONTHLY_VATTI"
                                      ? "month"
                                      : loan.frequency === "DAILY"
                                      ? "day"
                                      : loan.frequency === "MONTHLY"
                                      ? "month"
                                      : "week"}
                                  </p>
                                  <p className="text-muted-foreground">{loan.installmentCount} periods</p>
                                </>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <LoanStatusBadge status={loan.status} />
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <Button type="button" variant="outline" size="sm" onClick={() => setEditingLoan(loan)}>
                                  {locked ? <Lock className="h-3.5 w-3.5 text-amber-600" /> : <Pencil className="h-3.5 w-3.5" />}
                                  Edit Loan
                                </Button>
                                <Button type="button" variant="ghost" size="sm" onClick={() => jumpToLoanPayments(loan)}>
                                  Payments
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    setHistoryTarget({
                                      entityType: "Loan",
                                      entityId: loan.id,
                                      title: `Loan History · ${loan.reference} (${loan.customerName})`,
                                    })
                                  }
                                >
                                  <History className="h-3.5 w-3.5" />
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

              {/* Mobile Loan Cards */}
              <div className="grid gap-3 lg:hidden">
                {filteredLoans.map((loan) => {
                  const locked = loan.status === "CANCELLED" || loan.status === "WRITTEN_OFF";
                  return (
                    <Card key={loan.id} className="p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link href={`/loans/${loan.id}`} className="font-semibold text-foreground hover:underline">
                            {loan.customerName}
                          </Link>
                          <p className="num text-xs text-muted-foreground">
                            {loan.reference} · Start: {formatDateISO(loan.startDate)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <LoanCategoryBadge category={loan.category} className="text-[10px]" />
                          <LoanStatusBadge status={loan.status} className="text-[10px]" />
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/60 pt-3 text-xs">
                        <div>
                          <p className="text-[11px] text-muted-foreground">Original</p>
                          <p className="num font-medium text-foreground">{formatINR(loan.nominalAmount)}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">Received</p>
                          <p className="num font-medium text-emerald-700 dark:text-emerald-400">
                            {formatINR(loan.receivedAmount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">Remaining</p>
                          <p className="num font-semibold text-primary">{formatINR(loan.remainingAmount)}</p>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                        <span className="text-xs text-muted-foreground">
                          {loan.category === "THAVANAI"
                            ? `${formatINR(loan.installmentAmount)} · ${FREQUENCY_LABELS[loan.frequency]} · ${loan.installmentCount} inst.`
                            : `${loan.interestRate}% · ${loan.installmentCount} periods`}
                        </span>
                        <div className="flex gap-1.5">
                          <Button type="button" variant="outline" size="sm" onClick={() => setEditingLoan(loan)}>
                            {locked ? <Lock className="h-3.5 w-3.5 text-amber-600" /> : <Pencil className="h-3.5 w-3.5" />}
                            Edit Loan
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setHistoryTarget({
                                entityType: "Loan",
                                entityId: loan.id,
                                title: `Loan History · ${loan.reference}`,
                              })
                            }
                          >
                            <History className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* ================= PAYMENTS SECTION ================= */}
      {tab === "payments" && (
        <section className="space-y-3">
          {filteredPayments.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              No payments match your search or filters.
            </Card>
          ) : (
            <>
              <div className="hidden overflow-hidden rounded-xl border border-border bg-card lg:block">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-border bg-muted/35 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 text-left">Customer / Loan No</th>
                        <th className="px-4 py-3 text-left">Receipt Number</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3 text-left">Payment Date</th>
                        <th className="px-4 py-3 text-left">Method</th>
                        <th className="px-4 py-3 text-left">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredPayments.map((p) => (
                        <tr key={p.id} className="transition-colors hover:bg-muted/25">
                          <td className="px-4 py-3">
                            <Link href={`/customers/${p.customerId}`} className="font-semibold text-foreground hover:underline">
                              {p.customerName}
                            </Link>
                            <p className="num text-xs text-muted-foreground">
                              <Link href={`/loans/${p.loanId}`} className="hover:underline">
                                {p.loanReference}
                              </Link>
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <Link href={`/payments/${p.id}`} className="num font-medium text-foreground hover:underline">
                              {p.receiptNumber}
                            </Link>
                            {p.replacesReceiptNumber ? (
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                Corrected record (replaces {p.replacesReceiptNumber})
                              </p>
                            ) : null}
                            {p.replacedByReceiptNumber ? (
                              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                                Original record (replaced by {p.replacedByReceiptNumber})
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <span
                              className={`num font-semibold ${
                                p.status === "VOIDED" ? "text-muted-foreground line-through" : "text-foreground"
                              }`}
                            >
                              {formatINR(p.amount)}
                            </span>
                            {p.loanCategory !== "THAVANAI" ? (
                              <p className="num text-[11px] text-muted-foreground">
                                P: {formatINR(p.principalAmount, { decimals: false })} · I:{" "}
                                {formatINR(p.interestAmount, { decimals: false })}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-xs text-foreground">{p.paidAtDisplay}</td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {PAYMENT_MODE_LABELS[p.mode] ?? p.mode}
                          </td>
                          <td className="px-4 py-3">
                            <PaymentStatusBadge status={p.status} />
                            {p.voidReason ? (
                              <p className="mt-0.5 max-w-[200px] truncate text-[11px] text-rose-600 dark:text-rose-400">
                                {p.voidReason}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {p.status === "POSTED" ? (
                                <>
                                  <Button type="button" variant="outline" size="sm" onClick={() => setEditingPayment(p)}>
                                    <Pencil className="h-3.5 w-3.5" /> Correct Payment
                                  </Button>
                                  <VoidPaymentButton
                                    paymentId={p.id}
                                    receiptNumber={p.receiptNumber}
                                    amount={formatINR(p.amount)}
                                  />
                                </>
                              ) : (
                                <Button asChild variant="ghost" size="sm">
                                  <Link href={`/payments/${p.id}`}>View</Link>
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  setHistoryTarget({
                                    entityType: "Payment",
                                    entityId: p.id,
                                    title: `Payment History · ${p.receiptNumber} (${p.customerName})`,
                                  })
                                }
                              >
                                <History className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Payment Cards */}
              <div className="grid gap-3 lg:hidden">
                {filteredPayments.map((p) => (
                  <Card key={p.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">{p.customerName}</p>
                        <p className="num text-xs text-muted-foreground">
                          {p.receiptNumber} · {p.loanReference}
                        </p>
                      </div>
                      <PaymentStatusBadge status={p.status} />
                    </div>
                    {p.replacesReceiptNumber ? (
                      <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                        Corrected record (replaces {p.replacesReceiptNumber})
                      </p>
                    ) : null}
                    {p.replacedByReceiptNumber ? (
                      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                        Original record (replaced by {p.replacedByReceiptNumber})
                      </p>
                    ) : null}
                    <div className="mt-2.5 flex items-center justify-between border-t border-border/60 pt-2.5 text-xs">
                      <div>
                        <p className={`num font-semibold ${p.status === "VOIDED" ? "line-through text-muted-foreground" : "text-foreground"}`}>
                          {formatINR(p.amount)}
                        </p>
                        <p className="text-muted-foreground">
                          {PAYMENT_MODE_LABELS[p.mode] ?? p.mode} · {p.paidAtDisplay}
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        {p.status === "POSTED" ? (
                          <Button type="button" variant="outline" size="sm" onClick={() => setEditingPayment(p)}>
                            <Pencil className="h-3.5 w-3.5" /> Correct
                          </Button>
                        ) : (
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/payments/${p.id}`}>View</Link>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setHistoryTarget({
                              entityType: "Payment",
                              entityId: p.id,
                              title: `Payment History · ${p.receiptNumber}`,
                            })
                          }
                        >
                          <History className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* Immutable Audit & Correction Trail */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-primary" /> Recent Edit &amp; Correction History
          </CardTitle>
          {auditLogs.length > 10 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setHistoryTarget({
                  entityType: "ALL",
                  entityId: "ALL",
                  title: "Complete Recent Edit & Correction Log",
                })
              }
            >
              Show all ({auditLogs.length})
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {auditLogs.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">No edits or corrections recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {auditLogs.slice(0, 10).map((log) => (
                <div key={log.id} className="rounded-lg border border-border p-3 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary" className="text-[11px] font-medium">
                        {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                      </Badge>
                      <span className="text-muted-foreground">By {log.actorName}</span>
                    </div>
                    <span className="num text-[11px] text-muted-foreground">{log.createdAtDisplay}</span>
                  </div>
                  <p className="text-foreground">{log.summary}</p>
                  {log.reason ? (
                    <p className="text-muted-foreground">
                      Reason: <span className="font-medium text-foreground">{log.reason}</span>
                    </p>
                  ) : null}
                  {log.diffs.length > 0 ? (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 rounded bg-muted/40 px-2.5 py-1.5 text-[11px]">
                      {log.diffs.map((d) => (
                        <span key={d.label} className="inline-flex items-center gap-1">
                          <span className="font-medium text-muted-foreground">{d.label}:</span>
                          <span className="line-through text-muted-foreground">{d.before}</span>
                          <ArrowRight className="h-3 w-3 text-muted-foreground" />
                          <span className="font-semibold text-foreground">{d.after}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modals */}
      {viewingCustomer ? (
        <CustomerRecordsDialog
          customer={viewingCustomer}
          loans={loans.filter((l) => l.customerId === viewingCustomer.id)}
          payments={payments.filter((p) => p.customerId === viewingCustomer.id)}
          onClose={() => setViewingCustomer(null)}
          onEditCustomer={(cust) => {
            setViewingCustomer(null);
            setEditingCustomer(cust);
          }}
          onEditLoan={(loan) => {
            setViewingCustomer(null);
            setEditingLoan(loan);
          }}
          onCorrectPayment={(payment) => {
            setViewingCustomer(null);
            setEditingPayment(payment);
          }}
          onViewHistory={(target) => {
            setViewingCustomer(null);
            setHistoryTarget(target);
          }}
        />
      ) : null}

      {editingCustomer ? (
        <CustomerEditDialog
          customer={editingCustomer}
          onClose={() => setEditingCustomer(null)}
          onSaved={() => {
            setEditingCustomer(null);
            router.refresh();
          }}
        />
      ) : null}

      {editingLoan ? (
        <LoanEditDialog
          loan={editingLoan}
          onClose={() => setEditingLoan(null)}
          onSaved={() => {
            setEditingLoan(null);
            router.refresh();
          }}
        />
      ) : null}

      {editingPayment ? (
        <PaymentCorrectDialog
          payment={editingPayment}
          onClose={() => setEditingPayment(null)}
          onSaved={() => {
            setEditingPayment(null);
            router.refresh();
          }}
        />
      ) : null}

      {historyTarget ? (
        <AuditHistoryDialog
          title={historyTarget.title}
          logs={modalAuditLogs}
          onClose={() => setHistoryTarget(null)}
        />
      ) : null}
    </div>
  );
}
