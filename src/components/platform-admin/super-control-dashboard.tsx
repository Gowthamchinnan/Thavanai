"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  History,
  KeyRound,
  Lock,
  LogOut,
  Megaphone,
  PauseCircle,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ClientUsersResetSection } from "@/components/platform-admin/client-users-reset-section";
import { SmartVoiceSwitch } from "@/components/platform-admin/smart-voice-switch";
import { formatDateTimeIndia } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type {
  BroadcastSeverity,
  ClientControlConfig,
  GlobalBroadcastBanner,
  RunVatiFrequency,
} from "@/lib/platform-control";
import type {
  FleetClientCardData,
  PlatformSuperControlPayload,
} from "@/lib/services/platform-fleet";
import {
  clearClientErrorLogsAction,
  forceLogoutClientSessionsAction,
  refreshClientHealthAction,
  saveGlobalBroadcastAction,
  saveRotatedClientDbUrlAction,
  testClientDbUrlAction,
  updateClientAccessControlsAction,
  updateClientDisplayNameAction,
  updateClientModulePresetsAction,
} from "@/app/actions/platform-super-control";

function HealthBadge({ health }: { health: FleetClientCardData["health"] }) {
  if (health.status === "HEALTHY") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Healthy · {health.latencyMs ?? 0}ms
      </span>
    );
  }
  if (health.status === "SLOW") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        Slow / Waking · {health.latencyMs ?? 0}ms
      </span>
    );
  }
  if (health.status === "OFFLINE") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
        Offline / Error
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#C7D8D5]/20 px-2.5 py-1 text-xs font-semibold text-[#004643] dark:text-[#F0EDE5]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#004643] dark:bg-[#F0EDE5]" />
      Tap Ping
    </span>
  );
}

function SubscriptionPill({ sub }: { sub: FleetClientCardData["subscription"] }) {
  if (sub.status === "BILLING_HOLD") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
        <Lock className="h-3 w-3" /> {sub.label}
      </span>
    );
  }
  if (sub.status === "EXPIRED" || sub.status === "EXPIRING_SOON") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
        {sub.label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#D6E4E1] px-2.5 py-1 text-[11px] font-semibold text-[#003634] dark:bg-[#282A2C] dark:text-[#F0EDE5]">
      {sub.label}
    </span>
  );
}

function ToggleButton({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors",
        checked
          ? "border-[#004643] bg-[#D6E4E1]/65 text-[#072422] dark:border-[#333537]/50 dark:bg-[#282A2C] dark:text-[#F0EDE5]"
          : "border-border bg-background text-foreground",
      )}
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold">{label}</p>
        {description ? <p className="mt-0.5 text-[11px] text-muted-foreground">{description}</p> : null}
      </div>
      <span
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-[#004643] dark:bg-[#F0EDE5]" : "bg-muted-foreground/30",
        )}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform dark:bg-[#131314]",
            checked ? "translate-x-6" : "translate-x-1",
          )}
        />
      </span>
    </button>
  );
}

export function SuperControlDashboard({ initialData }: { initialData: PlatformSuperControlPayload }) {
  const [clients, setClients] = React.useState<FleetClientCardData[]>(initialData.clients);
  const [demoSandbox, setDemoSandbox] = React.useState<FleetClientCardData | null>(initialData.demoSandbox);
  const [broadcast, setBroadcast] = React.useState<GlobalBroadcastBanner>(initialData.broadcast);
  const [broadcastOpen, setBroadcastOpen] = React.useState(initialData.broadcast.active);
  const [broadcastSaving, setBroadcastSaving] = React.useState(false);

  const [broadcastActive, setBroadcastActive] = React.useState(initialData.broadcast.active);
  const [broadcastSeverity, setBroadcastSeverity] = React.useState<BroadcastSeverity>(initialData.broadcast.severity);
  const [broadcastMessage, setBroadcastMessage] = React.useState(initialData.broadcast.message);
  const [broadcastExpiry, setBroadcastExpiry] = React.useState(
    initialData.broadcast.expiresAt ? initialData.broadcast.expiresAt.slice(0, 16) : "",
  );

  const [pingingId, setPingingId] = React.useState<string | null>(null);
  const [expandedErrors, setExpandedErrors] = React.useState<Record<string, boolean>>({});
  const [selectedClientId, setSelectedClientId] = React.useState<string | null>(null);

  const selectedClient = React.useMemo(
    () =>
      clients.find((c) => c.id === selectedClientId) ??
      (demoSandbox?.id === selectedClientId ? demoSandbox : null),
    [clients, demoSandbox, selectedClientId],
  );

  // Fleet Summary counts ONLY real production clients (excludes Demo Sandbox)
  const summary = React.useMemo(() => {
    const totalClients = clients.length;
    const healthyDbs = clients.filter((c) => c.health.status === "HEALTHY").length;
    const activeAlerts = clients.filter(
      (c) => c.health.status === "OFFLINE" || c.errorLogs.length > 0 || c.controls.maintenanceMode,
    ).length;
    const billingHolds = clients.filter((c) => c.controls.billingHold).length;
    return { totalClients, healthyDbs, activeAlerts, billingHolds };
  }, [clients]);

  function patchClientState(clientId: string, updater: (prev: FleetClientCardData) => FleetClientCardData) {
    if (demoSandbox?.id === clientId) {
      setDemoSandbox((prev) => (prev ? updater(prev) : prev));
      return;
    }
    setClients((prev) => prev.map((c) => (c.id === clientId ? updater(c) : c)));
  }

  async function handleSaveBroadcast(e: React.FormEvent) {
    e.preventDefault();
    setBroadcastSaving(true);
    try {
      const res = await saveGlobalBroadcastAction({
        active: broadcastActive,
        severity: broadcastSeverity,
        message: broadcastMessage,
        expiresAt: broadcastExpiry ? new Date(broadcastExpiry).toISOString() : null,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      if (res.banner) setBroadcast(res.banner);
      toast.success(res.message ?? "Broadcast saved.");
    } catch {
      toast.error("Could not update global announcement.");
    } finally {
      setBroadcastSaving(false);
    }
  }

  async function handleRefreshPing(clientId: string) {
    setPingingId(clientId);
    try {
      const res = await refreshClientHealthAction(clientId);
      if (res.ok) {
        patchClientState(clientId, (c) => ({
          ...c,
          name: res.resolvedName ?? c.name,
          health: res.health,
          storage: res.storage,
          errorLogs: res.errorLogs,
        }));
        toast.success(res.message);
      } else {
        if (res.health) {
          patchClientState(clientId, (c) => ({
            ...c,
            health: res.health!,
            errorLogs: res.errorLogs ?? c.errorLogs,
          }));
        }
        toast.error(res.message);
      }
    } catch {
      toast.error("Failed to ping client database.");
    } finally {
      setPingingId(null);
    }
  }

  async function handleClearErrors(clientId: string) {
    const res = await clearClientErrorLogsAction(clientId);
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    patchClientState(clientId, (c) => ({ ...c, errorLogs: [] }));
    toast.success("Error logs cleared.");
  }

  return (
    <div className="space-y-5 overflow-x-hidden">
      {/* Mobile-First Forest Emerald Executive Header */}
      <section className="rounded-3xl border border-[#D5CFC2]/30 bg-linear-to-br from-[#004643] via-[#003634] to-[#041E1D] p-4 text-[#F0EDE5] shadow-lg dark:from-[#1E1F20] dark:via-[#1E1F20] dark:to-[#131314] sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#D5CFC2]/30 bg-[#003634] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#C7D8D5]">
              <ShieldCheck className="h-3 w-3" /> Read-Only Client Isolation
            </div>
            <h1 className="mt-2 text-lg font-bold tracking-tight text-white sm:text-2xl">
              Platform Super-Control
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[#C7D8D5]">
              Live Neon compute health, storage telemetry, access locks, and safe DB governance across all workspaces.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
            <Button
              asChild
              variant="outline"
              className="min-h-11 border-[#D5CFC2]/35 bg-[#003634]/80 text-xs font-semibold text-[#F0EDE5] hover:bg-[#004643] hover:text-white"
            >
              <Link href="/platform-admin/clients/attach">
                <Building2 className="h-4 w-4" /> Attach DB
              </Link>
            </Button>
            <Button
              asChild
              className="min-h-11 bg-[#D6E4E1] text-xs font-bold text-[#072422] hover:bg-white"
            >
              <Link href="/platform-admin/clients/new">
                <PlusCircle className="h-4 w-4" /> Create Client
              </Link>
            </Button>
          </div>
        </div>

        {/* Live Fleet Summary Pills (2x2 on 360px phones, 4-col on sm+, zero horizontal scroll) */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl border border-[#D5CFC2]/20 bg-[#072422]/55 p-3">
            <div className="flex items-center justify-between text-[11px] text-[#C7D8D5]">
              <span>Total Clients</span>
              <Building2 className="h-3.5 w-3.5" />
            </div>
            <p className="num mt-1.5 text-xl font-bold text-white">{summary.totalClients}</p>
          </div>
          <div className="rounded-2xl border border-emerald-400/25 bg-[#072422]/55 p-3">
            <div className="flex items-center justify-between text-[11px] text-emerald-300">
              <span>Healthy DBs</span>
              <CheckCircle2 className="h-3.5 w-3.5" />
            </div>
            <p className="num mt-1.5 text-xl font-bold text-emerald-300">{summary.healthyDbs}</p>
          </div>
          <div className="rounded-2xl border border-amber-400/25 bg-[#072422]/55 p-3">
            <div className="flex items-center justify-between text-[11px] text-amber-300">
              <span>Alerts / Errors</span>
              <AlertTriangle className="h-3.5 w-3.5" />
            </div>
            <p className="num mt-1.5 text-xl font-bold text-amber-300">{summary.activeAlerts}</p>
          </div>
          <div className="rounded-2xl border border-rose-400/25 bg-[#072422]/55 p-3">
            <div className="flex items-center justify-between text-[11px] text-rose-300">
              <span>Billing Holds</span>
              <PauseCircle className="h-3.5 w-3.5" />
            </div>
            <p className="num mt-1.5 text-xl font-bold text-rose-300">{summary.billingHolds}</p>
          </div>
        </div>
      </section>

      {/* Collapsible Global Broadcast / Announcement Banner Control */}
      <Card className="border-[#D5CFC2]/35 bg-[#F0EDE5] dark:border-[#333537] dark:bg-[#1E1F20]">
        <button
          type="button"
          onClick={() => setBroadcastOpen((v) => !v)}
          className="flex min-h-13 w-full items-center justify-between gap-3 px-4 py-3 text-left"
          aria-expanded={broadcastOpen}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#004643] text-[#F0EDE5]">
              <Megaphone className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-[#072422] dark:text-[#F0EDE5]">Global Broadcast Banner</p>
                <Badge
                  variant={broadcast.active ? "default" : "secondary"}
                  className={cn(
                    "text-[10px]",
                    broadcast.active ? "bg-[#004643] text-white" : "",
                  )}
                >
                  {broadcast.active ? `Live · ${broadcast.severity}` : "Off"}
                </Badge>
              </div>
              <p className="truncate text-[11px] text-muted-foreground">
                {broadcast.active && broadcast.message
                  ? broadcast.message
                  : "Publish a platform-wide notice across all client workspaces"}
              </p>
            </div>
          </div>
          {broadcastOpen ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
        </button>

        {broadcastOpen ? (
          <CardContent className="border-t border-[#D5CFC2]/25 pt-4">
            <form onSubmit={handleSaveBroadcast} className="space-y-3.5">
              <ToggleButton
                checked={broadcastActive}
                onChange={setBroadcastActive}
                label="Show Announcement Banner to All Tenants"
                description="Renders cleanly at the top of every client workspace while active and unexpired."
              />

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Severity Style</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: "INFO", label: "Info" },
                      { key: "MAINTENANCE", label: "Maintenance" },
                      { key: "FEATURE_UPDATE", label: "Feature Update" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setBroadcastSeverity(item.key)}
                      className={cn(
                        "min-h-11 rounded-xl border px-2 text-xs font-semibold transition-colors",
                        broadcastSeverity === item.key
                          ? "border-[#004643] bg-[#004643] text-white"
                          : "border-border bg-background text-foreground hover:bg-muted",
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="broadcast-message" className="text-xs font-semibold">
                  Announcement Message
                </Label>
                <Textarea
                  id="broadcast-message"
                  rows={2}
                  maxLength={300}
                  value={broadcastMessage}
                  onChange={(e) => setBroadcastMessage(e.target.value)}
                  placeholder="e.g. Scheduled Neon maintenance tonight 11:30 PM – 11:45 PM IST."
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="broadcast-expiry" className="text-xs font-semibold">
                    Optional Auto-Expiry (Local Time)
                  </Label>
                  <Input
                    id="broadcast-expiry"
                    type="datetime-local"
                    value={broadcastExpiry}
                    onChange={(e) => setBroadcastExpiry(e.target.value)}
                    className="min-h-11"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={broadcastSaving}
                  className="min-h-11 bg-[#004643] px-5 text-white hover:bg-[#003634]"
                >
                  {broadcastSaving ? "Saving…" : "Save Broadcast"}
                </Button>
              </div>
            </form>
          </CardContent>
        ) : null}
      </Card>

      {/* Per-Client Health, Storage & Controls Cards (Production Fleet Only) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#003634] dark:text-[#C4C7C5]">
            Client Fleet ({clients.length})
          </h2>
          <Link href="/platform-admin/clients" className="text-xs font-semibold text-[#004643] hover:underline dark:text-[#F0EDE5]">
            Directory View →
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {clients.map((client) => (
            <FleetClientCard
              key={client.id}
              client={client}
              isPinging={pingingId === client.id}
              errorsOpen={Boolean(expandedErrors[client.id])}
              onToggleErrors={() =>
                setExpandedErrors((prev) => ({ ...prev, [client.id]: !prev[client.id] }))
              }
              onRefreshPing={() => handleRefreshPing(client.id)}
              onManageControls={() => setSelectedClientId(client.id)}
              onClearErrors={() => handleClearErrors(client.id)}
              onSmartVoiceChanged={(next) =>
                patchClientState(client.id, (prev) => ({
                  ...prev,
                  smartVoiceEnabled: next,
                  controls: { ...prev.controls, smartVoiceEnabled: next },
                }))
              }
            />
          ))}
        </div>
      </section>

      {/* Isolated Demo Sandbox Section (Separated from Production Fleet & Counts) */}
      {demoSandbox ? (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#003634] dark:text-[#C4C7C5]">
              Demo Sandbox
            </h2>
            <Badge variant="outline" className="border-[#D5CFC2]/40 text-[10px]">
              Isolated Environment · Excluded from Fleet Count
            </Badge>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FleetClientCard
              client={demoSandbox}
              isPinging={pingingId === demoSandbox.id}
              errorsOpen={Boolean(expandedErrors[demoSandbox.id])}
              onToggleErrors={() =>
                setExpandedErrors((prev) => ({ ...prev, [demoSandbox.id]: !prev[demoSandbox.id] }))
              }
              onRefreshPing={() => handleRefreshPing(demoSandbox.id)}
              onManageControls={() => setSelectedClientId(demoSandbox.id)}
              onClearErrors={() => handleClearErrors(demoSandbox.id)}
            />
          </div>
        </section>
      ) : null}

      {/* Recent Admin Activity Timeline (Last 25 Actions) */}
      <Card className="border-[#D5CFC2]/35 dark:border-[#333537]">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-[#004643] dark:text-[#C4C7C5]" />
            Recent Admin Activity
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Last 25 Super-Control governance, health, access, and rotation actions
          </p>
        </CardHeader>
        <CardContent>
          {initialData.recentActivity.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No Platform Admin control actions recorded yet.
            </p>
          ) : (
            <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
              {initialData.recentActivity.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col gap-1 rounded-xl border border-border bg-muted/20 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {entry.action}
                      </Badge>
                      <span className="font-semibold text-foreground">{entry.targetClientName}</span>
                    </div>
                    <p className="wrap-break-word text-muted-foreground">{entry.summary}</p>
                    <p className="text-[11px] text-muted-foreground">By {entry.actorEmail}</p>
                  </div>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {formatDateTimeIndia(new Date(entry.timestamp))}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Thumb-Friendly Client Controls Sheet / Modal */}
      {selectedClient ? (
        <ManageControlsSheet
          client={selectedClient}
          onClose={() => setSelectedClientId(null)}
          onUpdated={(updater) => patchClientState(selectedClient.id, updater)}
        />
      ) : null}
    </div>
  );
}

function FleetClientCard({
  client,
  isPinging,
  errorsOpen,
  onToggleErrors,
  onRefreshPing,
  onManageControls,
  onClearErrors,
  onSmartVoiceChanged,
}: {
  client: FleetClientCardData;
  isPinging: boolean;
  errorsOpen: boolean;
  onToggleErrors: () => void;
  onRefreshPing: () => void;
  onManageControls: () => void;
  onClearErrors: () => void;
  onSmartVoiceChanged?: (next: boolean) => void;
}) {
  const hasErrors = client.errorLogs.length > 0;
  return (
    <Card className="min-w-0 overflow-hidden border-[#D5CFC2]/35 bg-white shadow-sm dark:border-[#333537] dark:bg-[#1E1F20]">
      <CardHeader className="space-y-2.5 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <CardTitle className="truncate text-base font-bold text-[#072422] dark:text-white">
                {client.name}
              </CardTitle>
              <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                /{client.slug}
              </span>
            </div>
            <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
              <Database className="mr-1 inline h-3 w-3 text-[#004643] dark:text-[#C4C7C5]" />
              {client.maskedHost} · {client.schemaName}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <HealthBadge health={client.health} />
            <SubscriptionPill sub={client.subscription} />
          </div>
        </div>

        {client.status !== "ACTIVE" ||
        client.isPrimaryEnvClient ||
        client.controls.maintenanceMode ||
        client.isDemoSandbox ||
        client.controls.enableCapitalLedger ||
        client.controls.enableOfflineMode ||
        client.smartVoiceEnabled ? (
          <div className="flex flex-wrap gap-1.5">
            {client.status !== "ACTIVE" ? (
              <Badge variant="outline" className="border-rose-400/50 text-[10px] text-rose-700 dark:text-rose-300">
                Status: {client.status}
              </Badge>
            ) : null}
            {client.isPrimaryEnvClient ? (
              <Badge
                variant="outline"
                className="border-[#004643]/40 text-[10px] text-[#003634] dark:border-[#333537]/40 dark:text-[#F0EDE5]"
              >
                Primary Workspace
              </Badge>
            ) : null}
            {client.controls.maintenanceMode ? (
              <Badge className="gap-1 bg-amber-500/20 text-amber-800 hover:bg-amber-500/20 dark:text-amber-200">
                <Wrench className="h-3 w-3" /> Maintenance Mode
              </Badge>
            ) : null}
            {client.isDemoSandbox ? (
              <Badge variant="outline" className="border-[#D5CFC2]/40 text-[10px]">
                Ephemeral Demo Sandbox
              </Badge>
            ) : null}
            {client.controls.enableCapitalLedger ? (
              <Badge variant="secondary" className="text-[10px]">
                Fund &amp; Partners
              </Badge>
            ) : null}
            {client.controls.enableOfflineMode ? (
              <Badge variant="secondary" className="text-[10px]">
                Offline Mode ON
              </Badge>
            ) : null}
            {client.smartVoiceEnabled ? (
              <Badge variant="secondary" className="text-[10px]">
                Smart Voice ON
              </Badge>
            ) : null}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-3.5 pt-0">
        {/* Neon Storage Usage Meter */}
        <div className="rounded-2xl border border-[#D5CFC2]/25 bg-[#F0EDE5] p-3 dark:border-[#333537] dark:bg-[#131314]/70">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-[#003634] dark:text-[#F0EDE5]">Neon Storage</span>
            <span className="num font-mono text-muted-foreground">{client.storage.label}</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#D6E4E1] dark:bg-[#282A2C]">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                client.storage.percent >= 85
                  ? "bg-rose-500"
                  : client.storage.percent >= 65
                    ? "bg-amber-500"
                    : "bg-[#004643] dark:bg-[#F0EDE5]",
              )}
              style={{ width: `${Math.max(client.storage.usedMb > 0 ? 4 : 0, client.storage.percent)}%` }}
            />
          </div>

          {/* Live Row Usage Stats */}
          <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
            {client.isDemoSandbox ? (
              <>
                <div className="rounded-xl bg-white/80 px-2 py-1.5 dark:bg-[#1E1F20]">
                  <p className="text-[10px] text-muted-foreground">Active Demos</p>
                  <p className="num text-xs font-bold">{client.health.activeLoanCount ?? "—"}</p>
                </div>
                <div className="rounded-xl bg-white/80 px-2 py-1.5 dark:bg-[#1E1F20]">
                  <p className="text-[10px] text-muted-foreground">Schema</p>
                  <p className="truncate font-mono text-[11px] font-semibold">public</p>
                </div>
                <div className="rounded-xl bg-white/80 px-2 py-1.5 dark:bg-[#1E1F20]">
                  <p className="text-[10px] text-muted-foreground">Checked</p>
                  <p className="text-[11px] font-semibold">{client.health.checkedAt ? "Live" : "—"}</p>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-xl bg-white/80 px-2 py-1.5 dark:bg-[#1E1F20]">
                  <p className="text-[10px] text-muted-foreground">Customers</p>
                  <p className="num text-xs font-bold">{client.health.customerCount ?? "—"}</p>
                </div>
                <div className="rounded-xl bg-white/80 px-2 py-1.5 dark:bg-[#1E1F20]">
                  <p className="text-[10px] text-muted-foreground">Active Loans</p>
                  <p className="num text-xs font-bold">{client.health.activeLoanCount ?? "—"}</p>
                </div>
                <div className="rounded-xl bg-white/80 px-2 py-1.5 dark:bg-[#1E1F20]">
                  <p className="text-[10px] text-muted-foreground">Payments</p>
                  <p className="num text-xs font-bold">{client.health.paymentCount ?? "—"}</p>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Per-tenant Smart Voice quick toggle */}
        {!client.isDemoSandbox ? (
          <SmartVoiceSwitch
            clientId={client.id}
            clientName={client.name}
            enabled={Boolean(client.smartVoiceEnabled)}
            onChanged={onSmartVoiceChanged}
          />
        ) : null}

        {/* Action Buttons (min 44px tap targets) */}
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isPinging}
            onClick={onRefreshPing}
            className="min-h-11 border-[#D5CFC2]/40 text-xs font-semibold hover:bg-[#D6E4E1]/60 dark:hover:bg-[#003634]"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", isPinging && "animate-spin")} />
            {isPinging ? "Waking…" : "Refresh & Wake DB"}
          </Button>
          <Button
            type="button"
            onClick={onManageControls}
            className="min-h-11 bg-[#004643] text-xs font-semibold text-white hover:bg-[#003634]"
          >
            <Sliders className="h-3.5 w-3.5" />
            Manage Controls
          </Button>
        </div>

        {/* Last 5 Error Logs Accordion */}
        <div className="rounded-xl border border-border">
          <button
            type="button"
            onClick={onToggleErrors}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium"
          >
            <span className="flex items-center gap-1.5">
              <AlertTriangle className={cn("h-3.5 w-3.5", hasErrors ? "text-rose-500" : "text-muted-foreground")} />
              <span>Last 5 Error Logs</span>
              <Badge variant={hasErrors ? "destructive" : "secondary"} className="text-[10px]">
                {client.errorLogs.length}
              </Badge>
            </span>
            {errorsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {errorsOpen ? (
            <div className="space-y-2 border-t border-border p-3 text-xs">
              {client.errorLogs.length === 0 ? (
                <p className="text-center text-[11px] text-muted-foreground">
                  No recent errors recorded for this workspace.
                </p>
              ) : (
                <>
                  <div className="space-y-1.5">
                    {client.errorLogs.map((err) => (
                      <div key={err.id} className="rounded-lg bg-rose-50/70 p-2 text-[11px] dark:bg-rose-950/30">
                        <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[10px] text-rose-700 dark:text-rose-300">
                          <span>{err.routeOrAction}</span>
                          <span>{formatDateTimeIndia(new Date(err.timestamp))}</span>
                        </div>
                        <p className="mt-1 wrap-break-word text-foreground">{err.message}</p>
                      </div>
                    ))}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={onClearErrors}
                    className="min-h-11 w-full text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear Logs
                  </Button>
                </>
              )}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function ManageControlsSheet({
  client,
  onClose,
  onUpdated,
}: {
  client: FleetClientCardData;
  onClose: () => void;
  onUpdated: (updater: (prev: FleetClientCardData) => FleetClientCardData) => void;
}) {
  const [displayLabel, setDisplayLabel] = React.useState(client.controls.displayNameOverride ?? client.name);
  const [savingLabel, setSavingLabel] = React.useState(false);

  const [maintenanceMode, setMaintenanceMode] = React.useState(client.controls.maintenanceMode);
  const [maintenanceNotice, setMaintenanceNotice] = React.useState(client.controls.maintenanceNotice);
  const [billingHold, setBillingHold] = React.useState(client.controls.billingHold);
  const [expiryDate, setExpiryDate] = React.useState(client.controls.subscriptionExpiresAt ?? "");
  const [savingAccess, setSavingAccess] = React.useState(false);

  const [confirmLogout, setConfirmLogout] = React.useState(false);
  const [loggingOut, setLoggingOut] = React.useState(false);

  const [enableThavanai, setEnableThavanai] = React.useState(client.enableThavanai);
  const [enableMonthlyVatti, setEnableMonthlyVatti] = React.useState(client.enableMonthlyVatti);
  const [enableWeeklyRunVati, setEnableWeeklyRunVati] = React.useState(client.enableWeeklyRunVati);
  const [smartVoiceEnabled, setSmartVoiceEnabled] = React.useState(Boolean(client.smartVoiceEnabled));
  const [enableCapitalLedger, setEnableCapitalLedger] = React.useState(client.controls.enableCapitalLedger);
  const [runVatiFlexibleDays, setRunVatiFlexibleDays] = React.useState(client.controls.runVatiFlexibleDays);
  const [tamilHelperLabels, setTamilHelperLabels] = React.useState(Boolean(client.controls.tamilHelperLabels));
  const [enableOfflineMode, setEnableOfflineMode] = React.useState(Boolean(client.controls.enableOfflineMode));
  const [confirmDisableOffline, setConfirmDisableOffline] = React.useState(false);
  const [runVatiFreqs, setRunVatiFreqs] = React.useState<RunVatiFrequency[]>(
    client.controls.allowedRunVatiFrequencies,
  );
  const [defaultInterest, setDefaultInterest] = React.useState(client.controls.defaultInterestRate);
  const [quickFillText, setQuickFillText] = React.useState(client.controls.quickFillAmounts.join(", "));
  const [savingModules, setSavingModules] = React.useState(false);

  const [newDbUrl, setNewDbUrl] = React.useState("");
  const [testedUrl, setTestedUrl] = React.useState<string | null>(null);
  const [testingDb, setTestingDb] = React.useState(false);
  const [rotatingDb, setRotatingDb] = React.useState(false);

  function toggleFreq(freq: RunVatiFrequency) {
    setRunVatiFreqs((prev) => {
      if (prev.includes(freq)) {
        return prev.length > 1 ? prev.filter((f) => f !== freq) : prev;
      }
      return [...prev, freq];
    });
  }

  async function handleSaveDisplayLabel() {
    setSavingLabel(true);
    try {
      const res = await updateClientDisplayNameAction(client.id, displayLabel);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      onUpdated((prev) => ({
        ...prev,
        name: res.resolvedName ?? prev.name,
        controls: res.controls ?? prev.controls,
      }));
      if (res.resolvedName) setDisplayLabel(res.resolvedName);
      toast.success(res.message ?? "Display label updated.");
    } catch {
      toast.error("Could not update display label.");
    } finally {
      setSavingLabel(false);
    }
  }

  async function handleSaveAccess() {
    setSavingAccess(true);
    try {
      const res = await updateClientAccessControlsAction(client.id, {
        maintenanceMode,
        maintenanceNotice,
        billingHold,
        subscriptionExpiresAt: expiryDate || null,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      if (res.controls) {
        onUpdated((prev) => ({ ...prev, controls: res.controls! }));
      }
      toast.success(res.message ?? "Access & billing settings saved.");
    } catch {
      toast.error("Could not update access controls.");
    } finally {
      setSavingAccess(false);
    }
  }

  async function handleForceLogout() {
    setLoggingOut(true);
    try {
      const res = await forceLogoutClientSessionsAction(client.id);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      if (res.controls) {
        onUpdated((prev) => ({ ...prev, controls: res.controls! }));
      }
      setConfirmLogout(false);
      toast.success(res.message ?? "Sessions invalidated.");
    } catch {
      toast.error("Could not force logout active sessions.");
    } finally {
      setLoggingOut(false);
    }
  }

  async function executeSaveModules(chips: number[]) {
    setSavingModules(true);
    try {
      const res = await updateClientModulePresetsAction(client.id, {
        enableThavanai,
        enableMonthlyVatti,
        enableWeeklyRunVati,
        smartVoiceEnabled,
        enableCapitalLedger,
        runVatiFlexibleDays,
        tamilHelperLabels,
        enableOfflineMode,
        allowedRunVatiFrequencies: runVatiFreqs,
        defaultInterestRate: defaultInterest,
        quickFillAmounts: chips,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      onUpdated((prev) => ({
        ...prev,
        enableThavanai,
        enableMonthlyVatti,
        enableWeeklyRunVati,
        smartVoiceEnabled,
        controls: res.controls ?? prev.controls,
      }));
      setConfirmDisableOffline(false);
      toast.success(res.message ?? "Modules & presets updated.");
    } catch {
      toast.error("Could not save modules.");
    } finally {
      setSavingModules(false);
    }
  }

  async function handleSaveModules() {
    const chips = quickFillText
      .split(",")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);

    if (chips.length === 0) {
      toast.error("Enter valid positive quick-fill loan amounts (e.g. 10000, 20000, 30000).");
      return;
    }

    if (client.controls.enableOfflineMode && !enableOfflineMode) {
      setConfirmDisableOffline(true);
      return;
    }

    await executeSaveModules(chips);
  }

  async function handleTestDb() {
    setTestingDb(true);
    setTestedUrl(null);
    try {
      const res = await testClientDbUrlAction(client.id, newDbUrl);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setTestedUrl(newDbUrl.trim());
      toast.success(res.message);
    } catch {
      toast.error("Database connection test failed.");
    } finally {
      setTestingDb(false);
    }
  }

  async function handleSaveNewDb() {
    setRotatingDb(true);
    try {
      const res = await saveRotatedClientDbUrlAction(client.id, newDbUrl);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      onUpdated((prev) => ({
        ...prev,
        maskedUrl: res.maskedUrl ?? prev.maskedUrl,
        controls: {
          ...prev.controls,
          lastDbRotatedAt: res.lastDbRotatedAt ?? prev.controls.lastDbRotatedAt,
        } satisfies ClientControlConfig,
      }));
      setNewDbUrl("");
      setTestedUrl(null);
      toast.success(res.message);
    } catch {
      toast.error("Could not save new DB URL.");
    } finally {
      setRotatingDb(false);
    }
  }

  const canSaveRotatedUrl = Boolean(testedUrl && testedUrl === newDbUrl.trim() && !rotatingDb);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl p-4 sm:rounded-2xl sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base sm:text-lg">
            <span>{client.name}</span>
            <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-normal text-muted-foreground">
              /{client.slug}
            </span>
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            Manage access locks, module presets, DB URL rotation, and read-only snapshots.
          </p>
        </DialogHeader>

        {client.isDemoSandbox ? (
          <div className="rounded-2xl border border-[#D5CFC2]/35 bg-[#F0EDE5] p-4 text-xs text-[#003634] dark:bg-[#1E1F20] dark:text-[#F0EDE5]">
            Demo Workspace runs in isolated ephemeral schemas under <span className="font-mono">DEMO_DATABASE_URL</span>.
            Use the card&apos;s <strong>Refresh &amp; Wake DB</strong> button to monitor compute health and active demo
            sessions.
          </div>
        ) : (
          <div className="space-y-5 pt-2">
            {/* Rename Display Label (Control Store Only — Zero Live Client DB Write) */}
            <div className="space-y-2.5 rounded-2xl border border-border p-3.5">
              <Label htmlFor="rename-display-label" className="text-xs font-bold uppercase tracking-wider text-[#004643] dark:text-[#C4C7C5]">
                Rename Display Label
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="rename-display-label"
                  maxLength={120}
                  value={displayLabel}
                  onChange={(e) => setDisplayLabel(e.target.value)}
                  placeholder="Enter display label (clear to reset to DB name)"
                  className="min-h-11 flex-1"
                />
                <Button
                  type="button"
                  disabled={savingLabel}
                  onClick={handleSaveDisplayLabel}
                  className="min-h-11 shrink-0 bg-[#004643] px-4 text-xs font-semibold text-white hover:bg-[#003634]"
                >
                  {savingLabel ? "Saving…" : "Save Label"}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Stored safely in Platform Control config; leaves live client database untouched.
              </p>
            </div>

            {/* Tenant Users & Password Reset (Super-Admin Only) */}
            <div className="space-y-3 rounded-2xl border border-border p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#004643] dark:text-[#C4C7C5]">
                <KeyRound className="h-3.5 w-3.5" /> Tenant Users &amp; Password Reset
              </p>
              <ClientUsersResetSection
                key={client.id}
                clientId={client.id}
                clientName={client.name}
                enabledFeatures={{
                  thavanai: enableThavanai,
                  vatti: enableMonthlyVatti,
                  runVati: enableWeeklyRunVati,
                  fundPartners: enableCapitalLedger,
                }}
                loadOnMount
              />
            </div>

            {/* Section 1: Access & Billing Locks */}
            <div className="space-y-3 rounded-2xl border border-border p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#004643] dark:text-[#C4C7C5]">
                <Lock className="h-3.5 w-3.5" /> Access &amp; Billing Locks
              </p>

              <ToggleButton
                checked={maintenanceMode}
                onChange={setMaintenanceMode}
                label="Maintenance Mode"
                description="Blocks non-admin tenant access with a branded Forest Emerald screen."
              />

              <div className="space-y-1.5">
                <Label htmlFor="maint-notice" className="text-xs font-medium">
                  Maintenance Notice
                </Label>
                <Input
                  id="maint-notice"
                  maxLength={240}
                  value={maintenanceNotice}
                  onChange={(e) => setMaintenanceNotice(e.target.value)}
                  className="min-h-11"
                />
              </div>

              <ToggleButton
                checked={billingHold}
                onChange={setBillingHold}
                label="Billing Hold (Read-Only Mode)"
                description="Allows viewing records & PDFs while blocking all create/edit/delete mutations."
              />

              <div className="space-y-1.5">
                <Label htmlFor="sub-expiry" className="text-xs font-medium">
                  Subscription Expiry Date (Optional)
                </Label>
                <Input
                  id="sub-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="min-h-11"
                />
              </div>

              <Button
                type="button"
                disabled={savingAccess}
                onClick={handleSaveAccess}
                className="min-h-11 w-full bg-[#004643] text-xs font-semibold text-white hover:bg-[#003634]"
              >
                {savingAccess ? "Saving Locks…" : "Save Access & Billing Locks"}
              </Button>

              <div className="border-t border-border pt-3">
                {!confirmLogout ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setConfirmLogout(true)}
                    className="min-h-11 w-full border-rose-300 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/30"
                  >
                    <LogOut className="h-4 w-4" /> Force Logout All Active Sessions
                  </Button>
                ) : (
                  <div className="space-y-2 rounded-xl border border-rose-300 bg-rose-50/70 p-3 dark:border-rose-900 dark:bg-rose-950/30">
                    <p className="text-xs font-medium text-rose-800 dark:text-rose-200">
                      Confirm forcing immediate logout on all active devices for {client.name}?
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setConfirmLogout(false)}
                        className="min-h-11 text-xs"
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        disabled={loggingOut}
                        onClick={handleForceLogout}
                        className="min-h-11 bg-rose-600 text-xs text-white hover:bg-rose-700"
                      >
                        {loggingOut ? "Invalidating…" : "Confirm Force Logout"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Section 2: Feature & Run Vati Frequency Toggles */}
            <div className="space-y-3 rounded-2xl border border-border p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#004643] dark:text-[#C4C7C5]">
                <Sliders className="h-3.5 w-3.5" /> Loan Modules &amp; Presets
              </p>

              <div className="grid gap-2">
                <ToggleButton checked={enableThavanai} onChange={setEnableThavanai} label="Thavanai Loans" />
                <ToggleButton checked={enableMonthlyVatti} onChange={setEnableMonthlyVatti} label="Monthly Vatti Loans" />
                <ToggleButton checked={enableWeeklyRunVati} onChange={setEnableWeeklyRunVati} label="Run Vati Loans" />
                <ToggleButton
                  checked={smartVoiceEnabled}
                  onChange={setSmartVoiceEnabled}
                  label="Smart Voice (Smart Entry)"
                  description="Enable the Smart Voice / Smart Entry launcher and endpoints for this workspace."
                />
                <ToggleButton
                  checked={enableCapitalLedger}
                  onChange={setEnableCapitalLedger}
                  label="Fund &amp; Partners"
                  description="Enable partner equity, capital cashbook, and monthly profit-split ledger."
                />
                <ToggleButton
                  checked={runVatiFlexibleDays}
                  onChange={setRunVatiFlexibleDays}
                  label="Run Vati Per-Day Rate &amp; Partial Days Tracking"
                  description="Expose a daily interest rate preview, collection frequency, and paid/pending day tracking for Run Vati loans."
                />
                <ToggleButton
                  checked={tamilHelperLabels}
                  onChange={setTamilHelperLabels}
                  label="Spoken Tamil Helper Labels (தமிழ் துணை வார்த்தைகள்)"
                  description="Display everyday spoken Tamil sub-labels beneath key English fields, summaries, and tracking views."
                />
                <ToggleButton
                  checked={enableOfflineMode}
                  onChange={setEnableOfflineMode}
                  label="Offline Mode (field collection)"
                  description="Lets agents queue payments without signal; synced later. Enable only for clients who need it."
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Allowed Run Vati Frequencies</Label>
                <div className="grid grid-cols-3 gap-2">
                  {(["DAILY", "WEEKLY", "MONTHLY"] as const).map((freq) => {
                    const active = runVatiFreqs.includes(freq);
                    return (
                      <button
                        key={freq}
                        type="button"
                        onClick={() => toggleFreq(freq)}
                        className={cn(
                          "min-h-11 rounded-xl border text-xs font-semibold transition-colors",
                          active
                            ? "border-[#004643] bg-[#004643] text-white"
                            : "border-border bg-background text-muted-foreground",
                        )}
                      >
                        {freq}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="def-rate" className="text-xs font-medium">
                    Default Interest / Paise (%)
                  </Label>
                  <Input
                    id="def-rate"
                    value={defaultInterest}
                    onChange={(e) => setDefaultInterest(e.target.value)}
                    placeholder="2.00"
                    className="min-h-11"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="quick-fill" className="text-xs font-medium">
                    Quick-Fill Chips (INR)
                  </Label>
                  <Input
                    id="quick-fill"
                    value={quickFillText}
                    onChange={(e) => setQuickFillText(e.target.value)}
                    placeholder="10000, 20000, 30000"
                    className="min-h-11"
                  />
                </div>
              </div>

              <Button
                type="button"
                disabled={savingModules}
                onClick={handleSaveModules}
                className="min-h-11 w-full bg-[#004643] text-xs font-semibold text-white hover:bg-[#003634]"
              >
                {savingModules ? "Saving Modules…" : "Save Loan Modules & Presets"}
              </Button>
            </div>

            {/* Section 3: Safe DB Rotation (Test & Save) + Snapshot Export */}
            <div className="space-y-3 rounded-2xl border border-border p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#004643] dark:text-[#C4C7C5]">
                <KeyRound className="h-3.5 w-3.5" /> Safe Neon DB Rotation &amp; Snapshot
              </p>

              <div className="rounded-xl bg-muted/40 p-2.5 text-[11px]">
                <p className="font-semibold text-foreground">Current Connection (Masked)</p>
                <p className="mt-0.5 break-all font-mono text-muted-foreground">{client.maskedUrl}</p>
                <p className="mt-1 text-muted-foreground">
                  Last Rotated:{" "}
                  {client.controls.lastDbRotatedAt
                    ? formatDateTimeIndia(new Date(client.controls.lastDbRotatedAt))
                    : "Initial onboarding"}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rotate-db-url" className="text-xs font-medium">
                  New PostgreSQL Connection URL
                </Label>
                <Input
                  id="rotate-db-url"
                  type="password"
                  autoComplete="off"
                  value={newDbUrl}
                  onChange={(e) => {
                    setNewDbUrl(e.target.value);
                    setTestedUrl(null);
                  }}
                  placeholder="postgresql://user:password@ep-host.neon.tech/neondb?sslmode=require"
                  className="min-h-11 font-mono text-xs"
                />
              </div>

              {client.id === "__primary__" ? (
                <p className="rounded-xl border border-amber-400/40 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  SIVA_Client 1 reads its connection from the host <span className="font-mono">DATABASE_URL</span>{" "}
                  environment variable. You can still test candidate URLs here or attach it to the Control DB vault via{" "}
                  <Link href="/platform-admin/clients/attach" className="font-semibold underline">
                    Attach Existing DB
                  </Link>
                  .
                </p>
              ) : null}

              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={testingDb || !newDbUrl.trim()}
                  onClick={handleTestDb}
                  className="min-h-11 text-xs font-semibold"
                >
                  <Activity className="h-3.5 w-3.5" />
                  {testingDb ? "Testing…" : "Test Connection"}
                </Button>
                <Button
                  type="button"
                  disabled={!canSaveRotatedUrl || client.id === "__primary__"}
                  onClick={handleSaveNewDb}
                  className="min-h-11 bg-[#004643] text-xs font-semibold text-white hover:bg-[#003634]"
                >
                  {rotatingDb ? "Saving…" : "Save New DB URL"}
                </Button>
              </div>

              <div className="border-t border-border pt-3">
                <Button asChild variant="outline" className="min-h-11 w-full text-xs font-semibold">
                  <a href={`/api/platform-admin/clients/${client.id}/snapshot`} download>
                    <Download className="h-4 w-4" /> Download Safe Snapshot (JSON)
                  </a>
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
      <AlertDialog open={confirmDisableOffline} onOpenChange={setConfirmDisableOffline}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn off Offline Mode?</AlertDialogTitle>
            <AlertDialogDescription>
              Field devices that still have pending offline payments will finish draining and syncing their existing queue, but no new offline entries can be created after saving.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={savingModules}>
              Keep Enabled
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11"
              disabled={savingModules}
              onClick={async (e) => {
                e.preventDefault();
                const chips = quickFillText
                  .split(",")
                  .map((s) => Number.parseInt(s.trim(), 10))
                  .filter((n) => Number.isFinite(n) && n > 0);
                if (chips.length > 0) {
                  await executeSaveModules(chips);
                }
              }}
            >
              {savingModules ? "Saving..." : "Turn Off Offline Mode"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
