import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  FileEdit,
  FileSpreadsheet,
  History,
  Info,
  KeyRound,
  Settings2,
  UserRound,
} from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { getRecentAuditLogs, getSettings } from "@/lib/services/settings";
import { formatDateTimeIndia } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { BusinessSettingsForm, PasswordForm, ProfileForm } from "@/components/forms/settings-forms";
import { OfflinePinSettingsCard } from "@/components/offline/offline-pin-settings-card";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const admin = await requireAdmin();
  const isDemo = Boolean(admin.isDemo);
  const [settings, logs] = await Promise.all([
    getSettings(),
    isDemo ? Promise.resolve([]) : getRecentAuditLogs(30),
  ]);

  return (
    <div>
      <PageHeader
        title="Settings"
        description={
          isDemo
            ? "Demo workspace settings. Correct entries and preview how records can be fixed safely."
            : "Business identity, entry corrections, administrator access, audit history and backup guidance."
        }
      />

      {isDemo ? (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-300/60 bg-amber-50/60 px-3.5 py-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p>
            Demo settings are limited to entry corrections. Business identity, administrator profile, password,
            backup guidance, and audit history are available in a real workspace.
          </p>
        </div>
      ) : null}

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileEdit className="h-4 w-4 text-primary" /> Entry Management (Fix Wrong Entries)
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Safely edit customer details, correct loan entries, or reverse/correct payment records with full audit history.
              </p>
            </div>
            <Button asChild size="sm">
              <Link href="/settings/entries">
                Open Entry Management <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileSpreadsheet className="h-4 w-4 text-primary" /> Bulk Import (Excel / CSV)
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Migrate historical notebook customers, loans, and backdated payments in one validated transaction.
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/loans/import">
                Open Bulk Import <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </CardHeader>
        </Card>
      </div>

      {!isDemo ? (
        <>
          <OfflinePinSettingsCard />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="flex items-center gap-2">
                  <Settings2 className="h-4 w-4 text-primary" /> Business &amp; receipt identity
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  {admin.role === "CLIENT_OWNER"
                    ? "Authoritative business branding managed by your Platform Administrator (read-only)."
                    : "The business name appears on receipts, statements and Excel exports. Receipt header and footer are printed on PDFs."}
                </p>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                {admin.role === "CLIENT_OWNER" ? (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 p-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={settings.logoUrl || "/logo.png"}
                        alt={`${settings.businessName} logo`}
                        className="h-11 w-11 shrink-0 rounded-lg border border-border bg-background object-contain p-1"
                      />
                      <div>
                        <p className="text-muted-foreground">Business Display Name</p>
                        <p className="mt-0.5 text-sm font-semibold text-foreground">{settings.businessName}</p>
                      </div>
                    </div>
                    <div className="rounded-lg border border-border bg-muted/30 p-3">
                      <p className="text-muted-foreground">Receipt Header</p>
                      <p className="mt-0.5 text-foreground">{settings.receiptHeader || "—"}</p>
                    </div>
                    <div className="rounded-lg border border-border bg-muted/30 p-3">
                      <p className="text-muted-foreground">Receipt / Statement Footer</p>
                      <p className="mt-0.5 text-foreground">{settings.receiptFooter || "—"}</p>
                    </div>
                  </div>
                ) : (
                  <BusinessSettingsForm
                    businessName={settings.businessName}
                    receiptHeader={settings.receiptHeader ?? ""}
                    receiptFooter={settings.receiptFooter ?? ""}
                  />
                )}
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="flex items-center gap-2">
                    <UserRound className="h-4 w-4 text-primary" /> Administrator profile
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">Contact identity for this installation. Email changes apply on next sign-in.</p>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <ProfileForm name={admin.name} email={admin.email} />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="p-4 pb-2">
                  <CardTitle className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-primary" /> Change password
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">Passwords are hashed with Argon2id. Use a long, unique passphrase.</p>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <PasswordForm />
                </CardContent>
              </Card>
            </div>
          </div>

          <div className="mt-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between p-4">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <History className="h-4 w-4 text-primary" /> Recent audit history
                  </CardTitle>
                  <p className="text-xs text-muted-foreground">Last 30 recorded actions. Audit entries are append-only.</p>
                </div>
                <Badge variant="outline">{logs.length} entries</Badge>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                {logs.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">No audit entries yet.</p>
                ) : (
                  <div className="max-h-130 space-y-2 overflow-y-auto pr-1">
                    {logs.map((log) => (
                      <div key={log.id} className="rounded-lg border border-border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Badge variant="secondary" className="font-mono text-xs">
                            {log.action}
                          </Badge>
                          <span className="text-xs text-muted-foreground">{formatDateTimeIndia(log.createdAt)}</span>
                        </div>
                        <p className="mt-1.5 text-xs">{log.summary}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {log.actor?.name ?? "System"} · {log.entityType}
                          {log.ipAddress ? ` · ${log.ipAddress}` : ""}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
