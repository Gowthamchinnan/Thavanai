import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, UserPlus } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { listActiveCustomerOptions } from "@/lib/services/customers";
import {
  getActiveLoanCategoryPermissions,
  isRunVatiFlexibleDaysEnabled,
  isTamilHelperLabelsEnabled,
} from "@/lib/services/feature-guard";
import { getIndiaTodayISO } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { LoanForm } from "@/components/forms/loan-form";
import { EmptyState } from "@/components/shared/empty-state";

export const metadata: Metadata = { title: "Create loan" };
export const dynamic = "force-dynamic";

export default async function NewLoanPage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string; category?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const [customers, permissions, runVatiFlexibleDays, tamilHelperLabels] = await Promise.all([
    listActiveCustomerOptions(),
    getActiveLoanCategoryPermissions(),
    isRunVatiFlexibleDaysEnabled(),
    isTamilHelperLabelsEnabled(),
  ]);
  const today = getIndiaTodayISO();
  const preselected = sp.customerId && customers.some((c) => c.id === sp.customerId) ? sp.customerId : undefined;
  const requestedCategory =
    sp.category === "MONTHLY_VATTI" || sp.category === "WEEKLY_RUN_VATI" || sp.category === "THAVANAI"
      ? sp.category
      : "THAVANAI";
  const initialCategory =
    (requestedCategory === "THAVANAI" && permissions.enableThavanai) ||
    (requestedCategory === "MONTHLY_VATTI" && permissions.enableMonthlyVatti) ||
    (requestedCategory === "WEEKLY_RUN_VATI" && permissions.enableWeeklyRunVati)
      ? requestedCategory
      : permissions.enableThavanai
        ? "THAVANAI"
        : permissions.enableMonthlyVatti
          ? "MONTHLY_VATTI"
          : "WEEKLY_RUN_VATI";

  return (
    <div>
      <PageHeader
        title="Create loan"
        description="Configure the deduction, contractual repayment total and installment schedule independently for this loan."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/loans">
              <ArrowLeft className="h-4 w-4" /> Back
            </Link>
          </Button>
        }
      />

      {customers.length === 0 ? (
        <EmptyState
          icon={UserPlus}
          title="Add a customer before creating a loan"
          description="Loans are always linked to a customer record. Create a customer, then return to build the schedule."
          actionHref="/customers/new"
          actionLabel="Add customer"
        />
      ) : (
        <LoanForm
          customers={customers}
          today={today}
          initialCustomerId={preselected}
          initialCategory={initialCategory}
          permissions={permissions}
          runVatiFlexibleDays={runVatiFlexibleDays}
          tamilHelperLabels={tamilHelperLabels}
        />
      )}
    </div>
  );
}
