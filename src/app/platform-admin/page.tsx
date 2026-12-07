import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth-guard";
import { getPlatformSuperControlData } from "@/lib/services/platform-fleet";
import { SuperControlDashboard } from "@/components/platform-admin/super-control-dashboard";

export const metadata: Metadata = { title: "Platform Super-Control" };
export const dynamic = "force-dynamic";

export default async function PlatformAdminDashboardPage() {
  await requirePlatformAdmin();
  const data = await getPlatformSuperControlData();

  return <SuperControlDashboard initialData={data} />;
}
