import { AlertTriangle, Info, Lock, LogOut, Sparkles, Wrench } from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/app/actions/auth";
import type { GlobalBroadcastBanner } from "@/lib/platform-control";

export function TenantGlobalBroadcastBanner({ banner }: { banner: GlobalBroadcastBanner }) {
  const styles =
    banner.severity === "MAINTENANCE"
      ? "border-amber-400/50 bg-amber-50 text-amber-950 dark:border-amber-700/50 dark:bg-amber-950/50 dark:text-amber-100"
      : banner.severity === "FEATURE_UPDATE"
        ? "border-emerald-400/50 bg-[#D6E4E1]/80 text-[#072422] dark:border-[#004643] dark:bg-[#282A2C]/80 dark:text-[#F0EDE5]"
        : "border-[#D5CFC2]/50 bg-[#F0EDE5] text-[#072422] dark:border-[#004643] dark:bg-[#1E1F20] dark:text-[#F0EDE5]";

  const Icon =
    banner.severity === "MAINTENANCE"
      ? AlertTriangle
      : banner.severity === "FEATURE_UPDATE"
        ? Sparkles
        : Info;

  return (
    <div className="relative z-30 w-full px-3 pt-2.5 sm:px-4 md:pl-64">
      <div
        role="status"
        className={`mx-auto flex w-full max-w-5xl items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-sm ${styles}`}
      >
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="min-w-0 flex-1 leading-relaxed font-medium">{banner.message}</p>
      </div>
    </div>
  );
}

export function TenantBillingHoldBanner() {
  return (
    <div className="relative z-30 w-full px-3 pt-2.5 sm:px-4 md:pl-64">
      <div
        role="alert"
        className="mx-auto flex w-full max-w-5xl items-start gap-2.5 rounded-xl border border-rose-400/50 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 shadow-sm dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-100"
      >
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" />
        <div className="min-w-0 flex-1">
          <span className="font-semibold">Billing Hold (Read-Only Mode):</span> Read-only until subscription renewal.
        </div>
      </div>
    </div>
  );
}

export function TenantMaintenanceScreen({
  businessName,
  logoUrl,
  notice,
}: {
  businessName: string;
  logoUrl?: string | null;
  notice: string;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#072422] px-4 py-10 text-[#F0EDE5]">
      <div className="w-full max-w-md rounded-3xl border border-[#D5CFC2]/25 bg-[#1E1F20] p-6 text-center shadow-2xl sm:p-8">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F0EDE5] p-2 shadow-sm">
          <BrandLogo src={logoUrl} size="md" className="h-10 w-10 rounded-lg" alt={`${businessName} logo`} />
        </div>
        <div className="mx-auto mt-5 inline-flex items-center gap-1.5 rounded-full border border-[#D5CFC2]/30 bg-[#003634] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[#C7D8D5]">
          <Wrench className="h-3.5 w-3.5" /> Maintenance Mode
        </div>
        <h1 className="mt-4 text-xl font-bold tracking-tight text-white">{businessName}</h1>
        <p className="mt-2.5 text-sm leading-relaxed text-[#F0EDE5]/85">{notice}</p>
        <form action={logoutAction} className="mt-6">
          <Button
            type="submit"
            variant="outline"
            className="min-h-11 w-full rounded-full border-[#D5CFC2]/40 bg-[#003634] text-[#F0EDE5] hover:bg-[#004643] hover:text-white"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}
