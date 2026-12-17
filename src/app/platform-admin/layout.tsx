import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth-guard";
import { getLatestClientId } from "@/lib/services/platform-clients";
import { PlatformNav } from "@/components/platform-admin/platform-nav";
import { APP_NAME } from "@/lib/constants";

export const metadata: Metadata = {
  title: {
    default: `Platform Admin | ${APP_NAME}`,
    template: `%s | ${APP_NAME}`,
  },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PlatformAdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  const latestClientId = await getLatestClientId();

  return (
    <div className="min-h-screen bg-background">
      <PlatformNav admin={admin} latestClientId={latestClientId} />
      <div className="lg:pl-64">
        <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
