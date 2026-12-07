import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { getClientControlConfig, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { isFundPartnersEnabled } from "@/lib/services/feature-guard";
import { getFundPartnersDashboardData } from "@/lib/services/fund-partners";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FundPartnersDashboard } from "@/components/fund-partners/fund-partners-dashboard";

export const metadata: Metadata = { title: "Fund & Partners" };
export const dynamic = "force-dynamic";

export default async function FundPartnersPage() {
  const admin = await requireAdmin();
  const enabled = await isFundPartnersEnabled();

  if (!enabled) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <Card className="border-[#8EB69B]/40">
          <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#DAF1DE] text-[#163832] dark:bg-[#163832] dark:text-[#DAF1DE]">
              <Lock className="h-6 w-6" />
            </span>
            <h1 className="text-lg font-bold">Fund &amp; Partners Module Disabled</h1>
            <p className="text-xs text-muted-foreground">
              This module is currently turned off for your business workspace. Contact your Platform Administrator to enable Fund &amp; Partners.
            </p>
            <Button asChild className="mt-2 min-h-[44px] bg-[#235347] text-white hover:bg-[#163832]">
              <Link href="/dashboard">
                <ArrowLeft className="h-4 w-4" /> Back to Dashboard
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const control = await getClientControlConfig(resolveTenantControlScopeKey(admin));
  const isReadOnly = !admin.isDemo && (control.maintenanceMode || control.billingHold);
  const data = await getFundPartnersDashboardData();

  return <FundPartnersDashboard initialData={data} isReadOnly={isReadOnly} />;
}
