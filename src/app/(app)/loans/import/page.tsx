import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { BulkImportClient } from "@/components/import/bulk-import-client";

export const metadata: Metadata = { title: "Bulk Import (Excel / CSV)" };
export const dynamic = "force-dynamic";

export default async function BulkImportPage() {
  await requireAdmin();

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bulk Import (Excel / CSV)"
        description="Migrate historical notebook records — customers, loans, and backdated payments — into your workspace in one validated transaction."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/loans">
              <ArrowLeft className="h-4 w-4" /> Back to Loans
            </Link>
          </Button>
        }
      />

      <BulkImportClient />
    </div>
  );
}
