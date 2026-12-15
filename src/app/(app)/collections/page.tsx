import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { getUnifiedCollectQueueData } from "@/lib/services/collections";
import { CollectQueueClient, type CollectFilterTab } from "@/components/collections/collect-queue-client";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Collect" };
export const dynamic = "force-dynamic";

export default async function CollectionsIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string }>;
}) {
  await requireAdmin();
  const [sp, data, headerStore] = await Promise.all([
    searchParams,
    getUnifiedCollectQueueData(),
    headers(),
  ]);

  const forwardedProto = headerStore.get("x-forwarded-proto");
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "";
  const proto = forwardedProto ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  const fallbackAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()?.replace(/\/$/, "") ?? "";
  const originHint = host ? `${proto}://${host}` : fallbackAppUrl;

  const initialTab: CollectFilterTab =
    sp.tab === "overdue" || sp.tab === "all" || sp.tab === "today"
      ? sp.tab
      : data.todayProgress.todayCount > 0
        ? "today"
        : data.todayProgress.overdueCount > 0
          ? "overdue"
          : "all";
  const canCreateLoan =
    data.permissions.enableThavanai ||
    data.permissions.enableMonthlyVatti ||
    data.permissions.enableWeeklyRunVati;

  return (
    <div>
      <PageHeader
        title="Collect"
        description="Tap a borrower to record today's or overdue manual collections in 2 taps."
        actions={
          canCreateLoan ? (
            <Button asChild size="sm">
              <Link href="/loans/new">
                <Wallet className="h-4 w-4" /> New loan
              </Link>
            </Button>
          ) : null
        }
      />

      <CollectQueueClient
        data={data}
        initialTab={initialTab}
        initialQuery={sp.q ?? ""}
        originHint={originHint}
      />
    </div>
  );
}
