import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { getEntryManagementData } from "@/lib/services/entries";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { EntryManagementClient } from "@/components/settings/entry-management-client";

export const metadata: Metadata = { title: "Entry Management" };
export const dynamic = "force-dynamic";

export default async function EntryManagementPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tab?: string; from?: string; to?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const initialTab = sp.tab === "loans" || sp.tab === "payments" ? sp.tab : "customers";

  const data = await getEntryManagementData({
    q,
    tab: initialTab,
    from: sp.from,
    to: sp.to,
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Entry Management"
        description="Search customers, loans, or payment receipts to safely update details or record validated corrections with complete audit history."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings">
              <ArrowLeft className="h-4 w-4" /> Back to Settings
            </Link>
          </Button>
        }
      />

      <EntryManagementClient
        initialTab={initialTab}
        initialQuery={q}
        customers={data.customers}
        loans={data.loans}
        payments={data.payments}
        auditLogs={data.auditLogs}
      />
    </div>
  );
}
