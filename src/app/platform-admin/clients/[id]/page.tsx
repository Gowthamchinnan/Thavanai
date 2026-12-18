import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Database, History, KeyRound, Palette, ShieldCheck, Sliders, UserCheck } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth-guard";
import { getPlatformClientDetail, listPlatformClientUsers } from "@/lib/services/platform-clients";
import { getClientControlConfig } from "@/lib/platform-control";
import { formatDateTimeIndia } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ClientStatusBadge } from "@/components/platform-admin/client-status-badge";
import { ClientUsersResetSection } from "@/components/platform-admin/client-users-reset-section";
import {
  ClientBrandingForm,
  ClientFeaturesForm,
  ClientLifecycleActions,
  ClientLogoUploader,
} from "@/components/platform-admin/client-detail-actions";

export const metadata: Metadata = { title: "Client Details" };
export const dynamic = "force-dynamic";

export default async function PlatformClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePlatformAdmin();
  const { id } = await params;
  const [detail, clientControl, usersResult] = await Promise.all([
    getPlatformClientDetail(id),
    getClientControlConfig(id),
    listPlatformClientUsers(id),
  ]);
  if (!detail) notFound();

  const { client, auditLogs } = detail;
  const displayName = client.branding?.businessDisplayName || client.legalName;

  return (
    <div className="space-y-6">
      <PageHeader
        title={displayName}
        description={`Slug: /${client.slug} · Created ${formatDateTimeIndia(client.createdAt)}`}
        actions={
          <div className="flex items-center gap-2">
            <ClientStatusBadge status={client.status} />
            <Button asChild variant="ghost" size="sm">
              <Link href="/platform-admin/clients">
                <ArrowLeft className="h-4 w-4" /> All Clients
              </Link>
            </Button>
          </div>
        }
      />

      {client.lastProvisioningError ? (
        <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <p className="font-semibold">Provisioning Error at step {client.provisioningStep}</p>
          <p className="mt-1">{client.lastProvisioningError}</p>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Owner Details */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserCheck className="h-4 w-4 text-primary" /> Single Owner Login
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {client.ownerIndex ? (
              <>
                <p><span className="text-muted-foreground">Owner Name:</span> <span className="font-medium">{client.ownerIndex.ownerName}</span></p>
                <p><span className="text-muted-foreground">Login Identifier:</span> <span className="font-mono font-medium">{client.ownerIndex.emailNormalized}</span></p>
                <div className="flex flex-wrap items-center gap-1.5"><span className="text-muted-foreground">Reservation State:</span> <Badge variant="outline">{client.ownerIndex.reservationStatus}</Badge></div>
                <p><span className="text-muted-foreground">Activated:</span> {client.ownerIndex.activatedAt ? formatDateTimeIndia(client.ownerIndex.activatedAt) : "Pending"}</p>
              </>
            ) : (
              <p className="text-muted-foreground">Owner reservation was released when onboarding was cancelled.</p>
            )}
          </CardContent>
        </Card>

        {/* Sanitized Database Provisioning Metadata */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4 text-primary" /> Database Provisioning
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5"><span className="text-muted-foreground">Provisioning Step:</span> <Badge variant="secondary">{client.provisioningStep}</Badge></div>
            {client.databaseCredential ? (
              <>
                <p><span className="text-muted-foreground">Host:</span> <span className="font-mono">{client.databaseCredential.hostSanitized}</span></p>
                <p><span className="text-muted-foreground">Database / Schema:</span> <span className="font-mono">{client.databaseCredential.databaseNameSanitized} ({client.databaseCredential.schemaSanitized})</span></p>
                <p><span className="text-muted-foreground">Encryption:</span> AES-256-GCM (v{client.databaseCredential.keyVersion}) · Credentials masked</p>
                <p><span className="text-muted-foreground">Last Verified:</span> {client.databaseCredential.lastValidatedAt ? formatDateTimeIndia(client.databaseCredential.lastValidatedAt) : "N/A"}</p>
              </>
            ) : (
              <p className="text-muted-foreground">Database credential reservation released.</p>
            )}
          </CardContent>
        </Card>

        {/* Lifecycle Controls */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" /> Account Lifecycle
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted-foreground">Current Status:</span>
              <ClientStatusBadge status={client.status} />
              {client.isLegacyProduction ? <Badge variant="outline">Attached Legacy DB</Badge> : null}
            </div>
            {client.suspensionReason ? <p><span className="text-muted-foreground">Suspension Reason:</span> {client.suspensionReason}</p> : null}
            {client.cancellationReason ? <p><span className="text-muted-foreground">Cancellation Reason:</span> {client.cancellationReason}</p> : null}
            <ClientLifecycleActions
              clientId={client.id}
              clientSlug={client.slug}
              businessName={displayName}
              status={client.status}
            />
          </CardContent>
        </Card>
      </div>

      {/* Tenant Users & Super-Admin Password Reset */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-primary" /> Tenant Users &amp; Credentials
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Super-admin only password reset for users belonging to {displayName}. Updating a password invalidates active sessions for that user.
          </p>
        </CardHeader>
        <CardContent>
          <ClientUsersResetSection
            clientId={client.id}
            clientName={displayName}
            clientPhone={client.branding?.supportPhone ?? null}
            enabledFeatures={{
              thavanai: client.enableThavanai,
              vatti: client.enableMonthlyVatti,
              runVati: client.enableWeeklyRunVati,
              fundPartners: clientControl.enableCapitalLedger,
            }}
            initialResult={usersResult}
          />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Authoritative Branding Editor */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Palette className="h-4 w-4 text-primary" /> Business &amp; Branding Configuration
            </CardTitle>
            <p className="text-xs text-muted-foreground">Authoritative source for client receipts, exports, and workspace theme.</p>
          </CardHeader>
          <CardContent className="space-y-5">
            <ClientLogoUploader
              clientId={client.id}
              businessName={displayName}
              initialLogoUrl={client.branding?.logoUrl ?? null}
            />
            <ClientBrandingForm
              clientId={client.id}
              initial={{
                businessDisplayName: displayName,
                tagline: client.branding?.tagline ?? "",
                primaryColor: client.branding?.primaryColor ?? "#0f766e",
                secondaryColor: client.branding?.secondaryColor ?? "#0b1f26",
                supportPhone: client.branding?.supportPhone ?? "",
                supportEmail: client.branding?.supportEmail ?? "",
                address: client.branding?.address ?? "",
                receiptHeader: client.branding?.receiptHeader ?? "",
                receiptFooter: client.branding?.receiptFooter ?? "",
              }}
            />
          </CardContent>
        </Card>

        <div className="space-y-6">
          {/* Loan Category Feature Permissions */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sliders className="h-4 w-4 text-primary" /> Module &amp; Feature Permissions
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ClientFeaturesForm
                clientId={client.id}
                initial={{
                  enableThavanai: client.enableThavanai,
                  enableMonthlyVatti: client.enableMonthlyVatti,
                  enableWeeklyRunVati: client.enableWeeklyRunVati,
                  smartVoiceEnabled: client.smartVoiceEnabled,
                  enableCapitalLedger: clientControl.enableCapitalLedger,
                  tamilHelperLabels: clientControl.tamilHelperLabels,
                  enableOfflineMode: clientControl.enableOfflineMode,
                }}
              />
            </CardContent>
          </Card>

          {/* Client Platform Audit History */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4 text-primary" /> Client Audit History
              </CardTitle>
            </CardHeader>
            <CardContent>
              {auditLogs.length === 0 ? (
                <p className="py-4 text-xs text-muted-foreground">No audit logs recorded yet.</p>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="rounded-lg border border-border p-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          {log.action}
                        </Badge>
                        <span className="text-[11px] text-muted-foreground">{formatDateTimeIndia(log.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Actor: {log.platformAdmin?.emailNormalized ?? "system"}
                        {log.ipAddress ? ` · IP: ${log.ipAddress}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
