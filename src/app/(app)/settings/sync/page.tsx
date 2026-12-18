import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { isTamilHelperLabelsEnabled } from "@/lib/services/feature-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { SyncManagementClient } from "@/components/offline/sync-management-client";

export const metadata: Metadata = { title: "Offline Sync Queue" };
export const dynamic = "force-dynamic";

export default async function OfflineSyncSettingsPage() {
  await requireAdmin();
  const tamilHelperLabels = await isTamilHelperLabelsEnabled();

  return (
    <div>
      <div className="mb-3">
        <Button asChild variant="ghost" size="sm" className="min-h-11 px-2">
          <Link href="/settings">
            <ArrowLeft className="h-4 w-4" /> Back to Settings
          </Link>
        </Button>
      </div>
      <PageHeader
        title="Offline Sync & Conflicts"
        description="Inspect queued offline collections, resolve failed syncs safely, prepare cached routes, and export emergency backups."
      />
      <SyncManagementClient tamilHelperLabels={tamilHelperLabels} />
    </div>
  );
}
