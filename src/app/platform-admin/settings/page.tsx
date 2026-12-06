import type { Metadata } from "next";
import { KeyRound, Server, ShieldAlert, UserRound } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/auth-guard";
import { isControlDbConfigured } from "@/lib/control-db";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PlatformPasswordForm } from "@/components/platform-admin/platform-settings-form";

export const metadata: Metadata = { title: "Platform Settings" };
export const dynamic = "force-dynamic";

export default async function PlatformSettingsPage() {
  const admin = await requirePlatformAdmin();

  const envFlags = [
    { label: "Control Database (CONTROL_DATABASE_URL)", ready: isControlDbConfigured() },
    { label: "Client Credential AES Key (CLIENT_DB_ENCRYPTION_KEY)", ready: Boolean(process.env.CLIENT_DB_ENCRYPTION_KEY?.trim()) },
    { label: "DB Fingerprint Key (CONTROL_FINGERPRINT_KEY)", ready: Boolean(process.env.CONTROL_FINGERPRINT_KEY?.trim()) },
    { label: "Demo Cleanup Secret (CRON_SECRET)", ready: Boolean(process.env.CRON_SECRET?.trim()) },
    { label: "Vercel Blob Storage (BLOB_READ_WRITE_TOKEN — Phase F)", ready: Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim()) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform Settings"
        description="Manage Platform Administrator credentials and inspect control-plane readiness (no secrets exposed)."
      />

      <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <span className="font-semibold">Security Reminder:</span> If you signed in with the temporary local-development
          credentials, replace the password below immediately before deploying or connecting live databases.
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserRound className="h-4 w-4 text-primary" /> Platform Admin Identity
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p><span className="text-muted-foreground">Name:</span> <span className="font-medium">{admin.name}</span></p>
              <p><span className="text-muted-foreground">Identifier:</span> <span className="font-mono font-medium">{admin.email}</span></p>
              <div className="flex flex-wrap items-center gap-1.5"><span className="text-muted-foreground">Role:</span> <Badge>PLATFORM_ADMIN</Badge></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Server className="h-4 w-4 text-primary" /> Control Plane Readiness
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {envFlags.map((flag) => (
                <div key={flag.label} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5">
                  <span>{flag.label}</span>
                  <Badge variant={flag.ready ? "default" : "secondary"}>
                    {flag.ready ? "Configured" : "Not Set"}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="h-4 w-4 text-primary" /> Change Platform Admin Password
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Hashed with Argon2id. Changing password immediately invalidates all prior sessions.
            </p>
          </CardHeader>
          <CardContent>
            <PlatformPasswordForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
