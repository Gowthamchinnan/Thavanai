import type { Metadata } from "next";
import Link from "next/link";
import { UserPlus, Wallet, ReceiptIndianRupee } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { getDashboardData } from "@/lib/services/dashboard";
import {
  getActiveLoanCategoryPermissions,
  isSmartVoiceEnabled,
  isTamilHelperLabelsEnabled,
} from "@/lib/services/feature-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { SmartEntryLauncher } from "@/components/smart-entry/smart-entry-launcher";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  await requireAdmin();
  const [data, permissions, tamilHelperLabels, smartVoiceEnabled] = await Promise.all([
    getDashboardData(),
    getActiveLoanCategoryPermissions(),
    isTamilHelperLabelsEnabled(),
    isSmartVoiceEnabled(),
  ]);
  const anyLoanModuleEnabled =
    permissions.enableThavanai || permissions.enableMonthlyVatti || permissions.enableWeeklyRunVati;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finance Dashboard"
        description="Daily collections and balances."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/customers/new">
                <UserPlus className="h-4 w-4" /> Add customer
              </Link>
            </Button>
            {anyLoanModuleEnabled ? (
              <Button asChild size="sm">
                <Link href="/loans/new">
                  <Wallet className="h-4 w-4" /> Create loan
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link href="/loans?status=ACTIVE">
                <ReceiptIndianRupee className="h-4 w-4" /> Record collection
              </Link>
            </Button>
          </>
        }
      />

      <DashboardView data={data} permissions={permissions} tamilHelperLabels={tamilHelperLabels} />
      {smartVoiceEnabled ? <SmartEntryLauncher /> : null}
    </div>
  );
}
