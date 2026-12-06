import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Building2, PlusCircle, Search } from "lucide-react";
import { listPlatformClients } from "@/lib/services/platform-clients";
import { formatDateTimeIndia } from "@/lib/dates";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, SelectNative } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ClientStatusBadge } from "@/components/platform-admin/client-status-badge";

export const metadata: Metadata = { title: "Clients" };
export const dynamic = "force-dynamic";

export default async function PlatformClientsPage({
  searchParams,
}: {
  searchParams?: Promise<{ q?: string; status?: string }>;
}) {
  const sp = searchParams ? await searchParams : {};
  const clients = await listPlatformClients({ q: sp.q, status: sp.status });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Onboarded Clients"
        description="Search businesses, review single owner accounts, inspect loan category permissions, and manage lifecycle status."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/platform-admin/clients/attach">
                <Building2 className="h-4 w-4" /> Attach Existing Client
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

      <Card className="p-4">
        <form method="GET" className="grid gap-3 sm:grid-cols-[1fr_200px_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              name="q"
              defaultValue={sp.q ?? ""}
              placeholder="Search business name, slug, owner name, or owner email…"
              className="pl-9"
            />
          </div>
          <SelectNative name="status" defaultValue={sp.status ?? ""}>
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
            <option value="PROVISIONING">Provisioning</option>
            <option value="FAILED">Failed</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="ARCHIVED">Archived</option>
          </SelectNative>
          <div className="flex gap-2">
            <Button type="submit" variant="secondary">
              Filter
            </Button>
            {sp.q || sp.status ? (
              <Button asChild variant="ghost">
                <Link href="/platform-admin/clients">Reset</Link>
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      {clients.length === 0 ? (
        <Card className="p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-muted">
            <Building2 className="h-6 w-6 text-muted-foreground" />
          </div>
          <h2 className="mt-4 text-base font-semibold">
            {sp.q || sp.status ? "No matching clients found" : "No clients registered yet"}
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            {sp.q || sp.status
              ? "Try clearing your search or status filter."
              : "Every client receives an isolated database, single owner account, and custom permissions."}
          </p>
          <div className="mt-5">
            <Button asChild size="sm">
              <Link href="/platform-admin/clients/new">
                <PlusCircle className="h-4 w-4" /> Create Client
              </Link>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-3">
          {clients.map((client) => (
            <Card key={client.id} className="transition-colors hover:border-primary/40">
              <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-block h-3 w-3 rounded-full border border-border"
                      style={{ backgroundColor: client.branding?.primaryColor || "#0f766e" }}
                      aria-hidden
                    />
                    <Link
                      href={`/platform-admin/clients/${client.id}`}
                      className="text-base font-semibold hover:text-primary hover:underline"
                    >
                      {client.branding?.businessDisplayName || client.legalName}
                    </Link>
                    <ClientStatusBadge status={client.status} />
                    <span className="font-mono text-xs text-muted-foreground">/{client.slug}</span>
                  </div>

                  <p className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Owner:</span>{" "}
                    {client.ownerIndex ? (
                      <>
                        {client.ownerIndex.ownerName} ({client.ownerIndex.emailNormalized})
                      </>
                    ) : (
                      "Reservation released"
                    )}
                    {" · "}
                    <span className="font-medium text-foreground">Onboarded:</span>{" "}
                    {formatDateTimeIndia(client.provisionedAt ?? client.createdAt)}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {client.enableThavanai ? <Badge variant="secondary">Thavanai</Badge> : null}
                    {client.enableMonthlyVatti ? <Badge variant="secondary">Monthly Vatti</Badge> : null}
                    {client.enableWeeklyRunVati ? <Badge variant="secondary">Weekly Run Vati</Badge> : null}
                    {client.databaseCredential ? (
                      <span className="ml-1 font-mono text-[11px] text-muted-foreground">
                        DB: {client.databaseCredential.databaseNameSanitized} ({client.databaseCredential.schemaSanitized})
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/platform-admin/clients/${client.id}`}>
                      Client Details <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
