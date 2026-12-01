import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { prisma } from "@/lib/db";
import { formatDateTimeISOIndia, formatDateTimeIndia } from "@/lib/dates";
import { money } from "@/lib/money";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EntryManagementClient } from "@/components/settings/entry-management-client";

export const metadata: Metadata = { title: "Entry Management" };
export const dynamic = "force-dynamic";

export default async function EntryManagementPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tab?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const initialTab = sp.tab === "loans" || sp.tab === "payments" ? sp.tab : "customers";

  const [customers, loans, payments, correctionLogs] = await Promise.all([
    prisma.customer.findMany({
      where: q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { mobile: { contains: q } },
              { code: { contains: q, mode: "insensitive" } },
            ],
          }
        : undefined,
      orderBy: { updatedAt: "desc" },
      take: 40,
      include: { _count: { select: { loans: true } } },
    }),
    prisma.loan.findMany({
      where: q
        ? {
            OR: [
              { reference: { contains: q, mode: "insensitive" } },
              { customer: { fullName: { contains: q, mode: "insensitive" } } },
              { customer: { mobile: { contains: q } } },
            ],
          }
        : undefined,
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        customer: { select: { fullName: true, mobile: true } },
        payments: { where: { status: "POSTED" }, select: { id: true } },
      },
    }),
    prisma.payment.findMany({
      where: q
        ? {
            OR: [
              { receiptNumber: { contains: q, mode: "insensitive" } },
              { customer: { fullName: { contains: q, mode: "insensitive" } } },
              { loan: { reference: { contains: q, mode: "insensitive" } } },
            ],
          }
        : undefined,
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
      take: 40,
      include: {
        customer: { select: { fullName: true } },
        loan: { select: { reference: true, category: true } },
        reversal: { select: { reason: true } },
      },
    }),
    prisma.auditLog.findMany({
      where: {
        action: {
          in: [
            "CUSTOMER_UPDATED",
            "LOAN_UPDATED",
            "LOAN_METADATA_UPDATED",
            "PAYMENT_VOIDED",
            "PAYMENT_CORRECTED",
          ],
        },
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { actor: { select: { name: true } } },
    }),
  ]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Entry Management"
        description="Safely fix wrong entries in customers, loans, or payments with full audit history."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings">
              <ArrowLeft className="h-4 w-4" /> Back to Settings
            </Link>
          </Button>
        }
      />

      <Card className="p-4">
        <form method="get" className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <input type="hidden" name="tab" value={initialTab} />
          <div className="flex-1 space-y-1.5">
            <label htmlFor="entry-search" className="text-xs font-medium text-muted-foreground">
              Search across customers, loans, or receipts
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="entry-search"
                name="q"
                defaultValue={q}
                placeholder="Customer name, mobile, loan number, or receipt number"
                className="pl-9"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              <Search className="h-4 w-4" /> Search
            </Button>
            {q ? (
              <Button asChild variant="ghost" size="sm">
                <Link href="/settings/entries">Reset</Link>
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      <EntryManagementClient
        initialTab={initialTab}
        customers={customers.map((c) => ({
          id: c.id,
          code: c.code,
          fullName: c.fullName,
          mobile: c.mobile,
          alternateMobile: c.alternateMobile,
          address: c.address,
          notes: c.notes,
          archivedAt: c.archivedAt ? c.archivedAt.toISOString() : null,
          totalLoans: c._count.loans,
        }))}
        loans={loans.map((l) => ({
          id: l.id,
          reference: l.reference,
          category: l.category,
          status: l.status,
          customerId: l.customerId,
          customerName: l.customer.fullName,
          customerMobile: l.customer.mobile,
          nominalAmount: money(l.nominalAmount),
          deductionAmount: money(l.deductionAmount),
          installmentAmount: money(l.installmentAmount),
          installmentCount: l.installmentCount,
          frequency: l.frequency,
          startDate: l.startDate.toISOString().slice(0, 10),
          firstDueDate: l.firstDueDate ? l.firstDueDate.toISOString().slice(0, 10) : "",
          disbursementDate: l.disbursementDate ? l.disbursementDate.toISOString().slice(0, 10) : "",
          interestRate: l.interestRate ? l.interestRate.toString() : "",
          interestType: l.interestType ?? "FLAT_SIMPLE",
          collectionDay: l.collectionDay != null ? String(l.collectionDay) : "",
          maturityDate: l.maturityDate ? l.maturityDate.toISOString().slice(0, 10) : "",
          notes: l.notes ?? "",
          terms: l.terms ?? "",
          postedPaymentsCount: l.payments.length,
        }))}
        payments={payments.map((p) => ({
          id: p.id,
          receiptNumber: p.receiptNumber,
          loanId: p.loanId,
          loanReference: p.loan.reference,
          loanCategory: p.loan.category,
          customerId: p.customerId,
          customerName: p.customer.fullName,
          amount: money(p.amount),
          principalAmount: money(p.principalAmount),
          interestAmount: money(p.interestAmount),
          paidAtDisplay: formatDateTimeIndia(p.paidAt),
          paidAtInput: formatDateTimeISOIndia(p.paidAt),
          mode: p.mode,
          status: p.status,
          notes: p.notes ?? "",
          voidReason: p.reversal?.reason ?? p.voidReason ?? null,
        }))}
        correctionLogs={correctionLogs.map((log) => ({
          id: log.id,
          action: log.action,
          summary: log.summary,
          actorName: log.actor?.name ?? "Admin",
          createdAtDisplay: formatDateTimeIndia(log.createdAt),
        }))}
      />
    </div>
  );
}
