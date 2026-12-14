import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import {
  getActiveLoanCategoryPermissions,
  isRunVatiFlexibleDaysEnabled,
  isTamilHelperLabelsEnabled,
} from "@/lib/services/feature-guard";
import { getIndiaTodayISO } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
import { NewCustomerFlow } from "@/components/forms/customer-create-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "New customer" };
export const dynamic = "force-dynamic";

export default async function NewCustomerPage() {
  await requireAdmin();
  const today = getIndiaTodayISO();
  const [permissions, runVatiFlexibleDays, tamilHelperLabels] = await Promise.all([
    getActiveLoanCategoryPermissions(),
    isRunVatiFlexibleDaysEnabled(),
    isTamilHelperLabelsEnabled(),
  ]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Add customer"
        description="Only the minimum information needed to manage loans and share receipts is collected. No government identifiers are required."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/customers">
              <ArrowLeft className="h-4 w-4" /> Back
            </Link>
          </Button>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Customer details</CardTitle>
          <p className="text-xs text-muted-foreground">A customer code is generated automatically.</p>
        </CardHeader>
        <CardContent>
          <NewCustomerFlow
            permissions={permissions}
            runVatiFlexibleDays={runVatiFlexibleDays}
            tamilHelperLabels={tamilHelperLabels}
            today={today}
          />
        </CardContent>
      </Card>
    </div>
  );
}
