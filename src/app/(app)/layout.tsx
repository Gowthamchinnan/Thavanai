import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth-guard";
import { getSettings } from "@/lib/services/settings";
import {
  getClientControlConfig,
  getGlobalBroadcastBanner,
  isBroadcastActive,
  resolveTenantControlScopeKey,
} from "@/lib/platform-control";
import { AppNav } from "@/components/layout/app-nav";
import { DemoBanner } from "@/components/layout/demo-banner";
import { OfflineProvider } from "@/components/offline/offline-provider";
import {
  TenantBillingHoldBanner,
  TenantGlobalBroadcastBanner,
  TenantMaintenanceScreen,
} from "@/components/layout/tenant-banners";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  const controlScopeId = resolveTenantControlScopeKey(admin);
  const [settings, clientControl, broadcast] = await Promise.all([
    getSettings(),
    getClientControlConfig(controlScopeId),
    getGlobalBroadcastBanner(),
  ]);

  if (!admin.isDemo && clientControl.maintenanceMode) {
    return (
      <TenantMaintenanceScreen
        businessName={settings.businessName}
        logoUrl={settings.logoUrl}
        notice={clientControl.maintenanceNotice}
      />
    );
  }

  const cssOverrides = settings.primaryColor
    ? ({ "--primary": settings.primaryColor } as React.CSSProperties)
    : undefined;

  const showBroadcast = isBroadcastActive(broadcast);
  const showBillingHold = !admin.isDemo && clientControl.billingHold;
  const enableFundPartners = admin.isDemo || Boolean(clientControl.enableCapitalLedger);
  const enableOfflineMode = admin.isDemo || Boolean(clientControl.enableOfflineMode);
  const enableTamilHelperLabels = Boolean(clientControl.tamilHelperLabels);

  return (
    <div className="min-h-dvh" style={cssOverrides}>
      {admin.isDemo ? <DemoBanner /> : null}
      {showBroadcast ? <TenantGlobalBroadcastBanner banner={broadcast} /> : null}
      {showBillingHold ? <TenantBillingHoldBanner /> : null}
      <OfflineProvider
        offlineEnabled={enableOfflineMode}
        tamilHelperLabels={enableTamilHelperLabels}
        userRole={
          admin.isDemo || admin.role === "DEMO_GUEST"
            ? "DEMO_GUEST"
            : admin.role === "LEGACY_ADMIN"
              ? "LEGACY_ADMIN"
              : "CLIENT_OWNER"
        }
        userName={admin.name}
        scopeInput={{
          userId: admin.id,
          tenantId: admin.clientId ?? null,
          isDemo: admin.isDemo,
          demoSessionId: admin.demoSessionId ?? null,
        }}
      >
        <AppNav
          admin={{ name: admin.name, email: admin.email, isDemo: admin.isDemo }}
          businessName={settings.businessName}
          logoUrl={settings.logoUrl}
          enableFundPartners={enableFundPartners}
        >
          {children}
        </AppNav>
      </OfflineProvider>
    </div>
  );
}
