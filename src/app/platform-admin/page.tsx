import type { Metadata } from "next";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  PauseCircle,
  PlusCircle,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { getPlatformDashboardData } from "@/lib/services/platform-clients";
import { formatDateTimeIndia } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ClientStatusBadge } from "@/components/platform-admin/client-status-badge";

export const metadata: Metadata = { title: "Platform Admin Dashboard" };
export const dynamic = "force-dynamic";

export default async function PlatformAdminDashboardPage() {
  const { stats, recentClients, recentLogs } = await getPlatformDashboardData();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Control Dashboard"
        description="Manage isolated client businesses, owner logins, database provisioning, branding, and loan category permissions."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/platform-admin/clients/attach">
                <Building2 className="h-4 w-4" /> Attach Existing DB
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/platform-admin/clients/new">
                <PlusCircle className="h-4 w-4" /> Create Client
              </Link>
            </Button>
          </div>
        }
      />

      {/* Platform Isolation Reminder Banner */}
      <div className="flex items-start gap-3 rounded-xl border border-teal-500/25 bg-teal-500/5 p-3.5 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div>
          <span className="font-semibold text-foreground">Strict Financial Isolation Active:</span> Platform Admin
          governs onboarding, lifecycle, branding, and loan feature permissions in the Control DB without reading client
          customer, loan, or payment ledgers.
        </div>
      </div>

      {/* Live Metrics Grid (no hardcoded figures) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Total Clients</span>
            <Building2 className="h-4 w-4 text-primary" />
          </div>
          <p className="num mt-2 text-2xl font-semibold">{stats.totalClients}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Active Clients</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="num mt-2 text-2xl font-semibold text-emerald-600 dark:text-emerald-400">{stats.activeClients}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Suspended / Inactive</span>
            <PauseCircle className="h-4 w-4 text-amber-600" />
          </div>
          <p className="num mt-2 text-2xl font-semibold text-amber-600 dark:text-amber-400">{stats.suspendedClients}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Provisioning / Failed</span>
            <AlertTriangle className="h-4 w-4 text-rose-600" />
          </div>
          <p className="num mt-2 text-2xl font-semibold">{stats.attentionClients}</p>
        </Card>
      </div>

      {/* Quick Platform Actions */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="flex flex-col justify-between p-4">
          <div>
            <p className="text-sm font-semibold">Onboard New Business</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Reserve unique owner login &amp; encrypted Neon DB credentials, migrate schema cleanly, and set loan modules.
            </p>
          </div>
          <Button asChild size="sm" className="mt-4 w-fit">
            <Link href="/platform-admin/clients/new">
              <PlusCircle className="h-4 w-4" /> Create Client
            </Link>
          </Button>
        </Card>

        <Card className="flex flex-col justify-between p-4">
          <div>
            <p className="text-sm font-semibold">Manage Client Workspaces</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Inspect provisioning state, edit business branding, toggle loan categories, or suspend/activate accounts.
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="mt-4 w-fit">
            <Link href="/platform-admin/clients">
              View All Clients <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </Card>

        <Card className="flex flex-col justify-between p-4">
          <div>
            <p className="text-sm font-semibold">Platform Security &amp; Settings</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Rotate temporary Platform Admin password and inspect Control DB &amp; encryption readiness.
            </p>
          </div>
          <Button asChild variant="outline" size="sm" className="mt-4 w-fit">
            <Link href="/platform-admin/settings">
              <Settings className="h-4 w-4" /> Platform Settings
            </Link>
          </Button>
        </Card>
      </div>

      {/* Recent Clients & Recent Platform Activity */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader className="flex-row items-center justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="text-base">Recent Registered Clients</CardTitle>
              <p className="text-xs text-muted-foreground">Latest businesses in Control DB</p>
            </div>
            <Button asChild variant="ghost" size="sm" className="shrink-0">
              <Link href="/platform-admin/clients">See all</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {recentClients.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center">
                <p className="text-sm font-medium">No client businesses onboarded yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Create your first business workspace to verify isolated database provisioning and owner login.
                </p>
                <Button asChild size="sm" className="mt-4">
                  <Link href="/platform-admin/clients/new">
                    <PlusCircle className="h-4 w-4" /> Create First Client
                  </Link>
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {recentClients.map((client) => (
                  <Link
                    key={client.id}
                    href={`/platform-admin/clients/${client.id}`}
                    className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-muted/40"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{client.branding?.businessDisplayName || client.legalName}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        Owner: {client.ownerIndex?.emailNormalized ?? "Reservation released"} · Step: {client.provisioningStep}
                      </p>
                    </div>
                    <ClientStatusBadge status={client.status} />
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4 text-primary" /> Platform Audit Activity
              </CardTitle>
              <p className="text-xs text-muted-foreground">Latest onboarding, lifecycle, and login actions</p>
            </div>
          </CardHeader>
          <CardContent>
            {recentLogs.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">No platform audit logs recorded yet.</p>
            ) : (
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {recentLogs.map((log) => (
                  <div key={log.id} className="rounded-lg border border-border p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {log.action}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground">{formatDateTimeIndia(log.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 text-muted-foreground">
                      {log.targetClient ? (
                        <Link href={`/platform-admin/clients/${log.targetClient.id}`} className="font-medium text-foreground hover:underline">
                          {log.targetClient.legalName}
                        </Link>
                      ) : (
                        <span className="font-medium text-foreground">Platform System</span>
                      )}
                      {" · "}
                      {log.platformAdmin?.emailNormalized ?? "system"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
