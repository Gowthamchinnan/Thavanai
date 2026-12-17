import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { getClientControlConfig, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { isFundPartnersEnabled, isTamilHelperLabelsEnabled } from "@/lib/services/feature-guard";
import { getBorrowingsDashboardData, type BorrowingsDashboardPayload } from "@/lib/services/fund-partners";
import { isNextRedirectError, logServerError } from "@/lib/errors";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BorrowingsDashboard } from "@/components/fund-partners/borrowings-dashboard";

export const metadata: Metadata = { title: "Borrowings" };
export const dynamic = "force-dynamic";

export default async function FundPartnersPage() {
  const admin = await requireAdmin();
  const controlScopeId = resolveTenantControlScopeKey(admin);
  // The module flag and the read-only control config are independent reads -
  // resolve them together instead of paying two sequential round trips.
  const [enabled, control] = await Promise.all([
    isFundPartnersEnabled(),
    getClientControlConfig(controlScopeId),
  ]);

  if (!enabled) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <Card className="border-[#D5CFC2]/40">
          <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#D6E4E1] text-[#003634] dark:bg-[#282A2C] dark:text-[#F0EDE5]">
              <Lock className="h-6 w-6" />
            </span>
            <h1 className="text-lg font-bold">Borrowings Module Disabled</h1>
            <p className="text-xs text-muted-foreground">
              This module is currently turned off for your business workspace. Contact your Platform Administrator to enable Fund &amp; Borrowings.
            </p>
            <Button asChild className="mt-2 min-h-11 bg-[#004643] text-white hover:bg-[#003634]">
              <Link href="/dashboard">
                <ArrowLeft className="h-4 w-4" /> Back to Dashboard
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isReadOnly = !admin.isDemo && (control.maintenanceMode || control.billingHold);
  let data: BorrowingsDashboardPayload | null = null;
  let tamilHelperLabels = false;
  try {
    [data, tamilHelperLabels] = await Promise.all([
      getBorrowingsDashboardData(),
      isTamilHelperLabelsEnabled(),
    ]);
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    // Surface the real cause in the server log instead of an opaque error boundary.
    logServerError("fundPartnersPage.load", error);
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <Card className="border-[#D5CFC2]/40">
          <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
            <h1 className="text-lg font-bold">Borrowings could not load</h1>
            <p className="text-xs text-muted-foreground">
              Something went wrong loading the borrowings ledger. Please try again.
            </p>
            <Button asChild className="mt-2 min-h-11 bg-[#004643] text-white hover:bg-[#003634]">
              <Link href="/fund-partners">Try again</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <BorrowingsDashboard initialData={data} isReadOnly={isReadOnly} tamilHelperLabels={tamilHelperLabels} />;
}
