import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth-guard";
import { CollectionsView } from "@/components/collections/collections-view";

export const metadata: Metadata = { title: "Overdue" };
export const dynamic = "force-dynamic";

export default async function CollectionsOverduePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; frequency?: string; from?: string; to?: string; page?: string }>;
}) {
  await requireAdmin();
  return <CollectionsView scope="overdue" searchParams={await searchParams} />;
}
