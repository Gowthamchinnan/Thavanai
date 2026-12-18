"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Archive, CheckCircle2, ImagePlus, Loader2, PauseCircle, RefreshCw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { updateClientBrandingSchema, updateClientFeaturesSchema } from "@/lib/validation";
import {
  cancelClientProvisioningAction,
  deleteClientAction,
  removeClientLogoAction,
  retryClientProvisioningAction,
  updateClientBrandingAction,
  updateClientFeaturesAction,
  updateClientStatusAction,
  uploadClientLogoAction,
} from "@/app/actions/platform-clients";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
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
import type { ClientStatus } from "@prisma/control-client";

type BrandingValues = z.infer<typeof updateClientBrandingSchema>;
type FeatureValues = z.infer<typeof updateClientFeaturesSchema>;

export function ClientLogoUploader({
  clientId,
  businessName,
  initialLogoUrl,
}: {
  clientId: string;
  businessName: string;
  initialLogoUrl: string | null;
}) {
  const router = useRouter();
  const [logoUrl, setLogoUrl] = React.useState<string | null>(initialLogoUrl);
  const [busy, setBusy] = React.useState(false);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== "image/png") {
      toast.error("Only PNG images (.png) are permitted.");
      e.target.value = "";
      return;
    }
    if (file.size > 300 * 1024) {
      toast.error("Logo PNG must be 300 KB or smaller.");
      e.target.value = "";
      return;
    }

    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("logo", file);
      const res = await uploadClientLogoAction(clientId, fd);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setLogoUrl(res.logoUrl ?? null);
      toast.success(res.message ?? "Client logo uploaded.");
      router.refresh();
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  async function handleRemove() {
    setBusy(true);
    try {
      const res = await removeClientLogoAction(clientId);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      setLogoUrl(null);
      toast.success(res.message ?? "Custom logo removed.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs space-y-2">
      <p className="flex items-center gap-1.5 font-medium text-foreground">
        <ImagePlus className="h-3.5 w-3.5 text-primary" /> Business Logo (.PNG, max 300 KB)
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl || "/logo.png"}
          alt={`${businessName} logo`}
          className="h-12 w-12 shrink-0 rounded-lg border border-border bg-background object-contain p-1"
        />
        <div className="flex flex-1 flex-wrap items-center gap-2 min-w-50">
          <Input
            type="file"
            accept="image/png"
            disabled={busy}
            onChange={handleFileChange}
            className="max-w-xs cursor-pointer text-xs file:mr-2 file:rounded file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-primary"
          />
          {logoUrl ? (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={handleRemove}>
              Remove Custom Logo
            </Button>
          ) : null}
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Displayed inside {businessName}&apos;s workspace navigation bar, settings, and customer tracking pages.
      </p>
    </div>
  );
}

export function ClientBrandingForm({
  clientId,
  initial,
}: {
  clientId: string;
  initial: BrandingValues;
}) {
  const router = useRouter();
  const form = useForm<BrandingValues>({
    resolver: zodResolver(updateClientBrandingSchema) as Resolver<BrandingValues>,
    defaultValues: initial,
  });
  const { register, handleSubmit, formState } = form;

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        const res = await updateClientBrandingAction(clientId, values);
        if (!res.ok) {
          toast.error(res.message);
          return;
        }
        toast.success(res.message ?? "Branding updated.");
        router.refresh();
      })}
      className="space-y-4"
    >
      <FormField label="Business display name" htmlFor="businessDisplayName" error={formState.errors.businessDisplayName?.message} required>
        <Input id="businessDisplayName" {...register("businessDisplayName")} />
      </FormField>
      <FormField label="Tagline" htmlFor="tagline" error={formState.errors.tagline?.message}>
        <Input id="tagline" placeholder="Short subtitle" {...register("tagline")} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Primary colour" htmlFor="primaryColor" error={formState.errors.primaryColor?.message}>
          <Input id="primaryColor" type="color" className="h-10 cursor-pointer p-1" {...register("primaryColor")} />
        </FormField>
        <FormField label="Secondary colour" htmlFor="secondaryColor" error={formState.errors.secondaryColor?.message}>
          <Input id="secondaryColor" type="color" className="h-10 cursor-pointer p-1" {...register("secondaryColor")} />
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Support phone" htmlFor="supportPhone" error={formState.errors.supportPhone?.message}>
          <Input id="supportPhone" {...register("supportPhone")} />
        </FormField>
        <FormField label="Support email" htmlFor="supportEmail" error={formState.errors.supportEmail?.message}>
          <Input id="supportEmail" type="email" {...register("supportEmail")} />
        </FormField>
      </div>
      <FormField label="Business address" htmlFor="address" error={formState.errors.address?.message}>
        <Textarea id="address" rows={2} {...register("address")} />
      </FormField>
      <FormField label="Receipt header" htmlFor="receiptHeader" error={formState.errors.receiptHeader?.message}>
        <Textarea id="receiptHeader" rows={2} {...register("receiptHeader")} />
      </FormField>
      <FormField label="Receipt footer" htmlFor="receiptFooter" error={formState.errors.receiptFooter?.message}>
        <Textarea id="receiptFooter" rows={2} {...register("receiptFooter")} />
      </FormField>
      <Button type="submit" size="sm" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Save Business &amp; Branding
      </Button>
    </form>
  );
}

export function ClientFeaturesForm({
  clientId,
  initial,
}: {
  clientId: string;
  initial: FeatureValues;
}) {
  const router = useRouter();
  const [confirmDisableOffline, setConfirmDisableOffline] = React.useState(false);
  const [pendingValues, setPendingValues] = React.useState<FeatureValues | null>(null);
  const [submittingConfirmed, setSubmittingConfirmed] = React.useState(false);
  const form = useForm<FeatureValues>({
    resolver: zodResolver(updateClientFeaturesSchema) as Resolver<FeatureValues>,
    defaultValues: initial,
  });
  const { register, handleSubmit, formState } = form;

  async function submitValues(values: FeatureValues) {
    setSubmittingConfirmed(true);
    try {
      const res = await updateClientFeaturesAction(clientId, values);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Permissions saved.");
      setConfirmDisableOffline(false);
      setPendingValues(null);
      router.refresh();
    } finally {
      setSubmittingConfirmed(false);
    }
  }

  return (
    <>
      <form
        onSubmit={handleSubmit(async (values) => {
          if (initial.enableOfflineMode && !values.enableOfflineMode) {
            setPendingValues(values);
            setConfirmDisableOffline(true);
            return;
          }
          await submitValues(values);
        })}
        className="space-y-3"
      >
        {formState.errors.enableThavanai?.message ? (
          <p className="text-xs text-destructive">{formState.errors.enableThavanai.message}</p>
        ) : null}
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          <input type="checkbox" {...register("enableThavanai")} className="h-4 w-4 rounded border-border" />
          <span>Enable Thavanai (Installments)</span>
        </label>
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          <input type="checkbox" {...register("enableMonthlyVatti")} className="h-4 w-4 rounded border-border" />
          <span>Enable Monthly Vatti</span>
        </label>
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          <input type="checkbox" {...register("enableWeeklyRunVati")} className="h-4 w-4 rounded border-border" />
          <span>Enable Weekly Run Vati</span>
        </label>
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          <input type="checkbox" {...register("smartVoiceEnabled")} className="h-4 w-4 rounded border-border" />
          <span>Enable Smart Voice (Smart Entry)</span>
        </label>
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          <input type="checkbox" {...register("enableCapitalLedger")} className="h-4 w-4 rounded border-border" />
          <span>Enable Fund &amp; Partners</span>
        </label>
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          <input type="checkbox" {...register("tamilHelperLabels")} className="h-4 w-4 rounded border-border" />
          <span>Spoken Tamil Helper Labels (தமிழ் துணை வார்த்தைகள்)</span>
        </label>
        <div className="rounded-xl border border-border/80 bg-muted/30 p-3">
          <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium">
            <input type="checkbox" {...register("enableOfflineMode")} className="h-4 w-4 rounded border-border" />
            <span>Offline Mode (field collection)</span>
          </label>
          <p className="mt-1 pl-6 text-xs text-muted-foreground">
            Lets agents queue payments without signal; synced later. Enable only for clients who need it.
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          Disabling a loan category blocks new loan creation for that category while keeping existing collections, receipts, and reports intact. Fund &amp; Partners controls the partner equity, capital cashbook, and profit-split ledger.
        </p>
        <Button type="submit" size="sm" className="min-h-11" disabled={formState.isSubmitting || submittingConfirmed}>
          {formState.isSubmitting || submittingConfirmed ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Save Module Permissions
        </Button>
      </form>

      <AlertDialog
        open={confirmDisableOffline}
        onOpenChange={(open) => {
          setConfirmDisableOffline(open);
          if (!open) setPendingValues(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn off Offline Mode?</AlertDialogTitle>
            <AlertDialogDescription>
              Field devices that still have pending offline payments will finish draining and syncing their existing queue, but no new offline entries can be created after saving.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={submittingConfirmed}>
              Keep Enabled
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11"
              disabled={submittingConfirmed}
              onClick={async (e) => {
                e.preventDefault();
                if (pendingValues) {
                  await submitValues(pendingValues);
                }
              }}
            >
              {submittingConfirmed ? "Saving..." : "Turn Off Offline Mode"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function ClientLifecycleActions({
  clientId,
  clientSlug,
  businessName,
  status,
}: {
  clientId: string;
  clientSlug: string;
  businessName: string;
  status: ClientStatus;
}) {
  const router = useRouter();
  const [confirmAction, setConfirmAction] = React.useState<"ACTIVE" | "SUSPENDED" | "ARCHIVED" | "CANCEL" | "DELETE" | null>(null);
  const [reason, setReason] = React.useState("");
  const [deleteSlugInput, setDeleteSlugInput] = React.useState("");
  const [retryPassword, setRetryPassword] = React.useState("");
  const [retryDbUrl, setRetryDbUrl] = React.useState("");
  const [showRetryPanel, setShowRetryPanel] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const runStatusChange = async (next: "ACTIVE" | "SUSPENDED" | "ARCHIVED") => {
    setBusy(true);
    try {
      const res = await updateClientStatusAction(clientId, next, reason);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Status updated.");
      setReason("");
      router.refresh();
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  const runDeleteClient = async () => {
    if (deleteSlugInput.trim() !== clientSlug) {
      toast.error(`Type "${clientSlug}" to confirm removal.`);
      return;
    }
    setBusy(true);
    try {
      const res = await deleteClientAction(clientId);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Client removed from platform.");
      setConfirmAction(null);
      router.push("/platform-admin/clients");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  const runCancelProvisioning = async () => {
    setBusy(true);
    try {
      const res = await cancelClientProvisioningAction(clientId, reason || "Cancelled by Platform Admin");
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Reservation cancelled.");
      setReason("");
      router.refresh();
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  const runRetry = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await retryClientProvisioningAction(clientId, retryPassword, retryDbUrl || undefined);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Provisioning recovered.");
      setShowRetryPanel(false);
      setRetryPassword("");
      setRetryDbUrl("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {status === "ACTIVE" ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirmAction("SUSPENDED")}>
            <PauseCircle className="h-4 w-4 text-amber-600" /> Suspend Business
          </Button>
        ) : null}

        {(status === "SUSPENDED" || status === "ARCHIVED") ? (
          <Button type="button" size="sm" onClick={() => setConfirmAction("ACTIVE")}>
            <CheckCircle2 className="h-4 w-4" /> Activate Business
          </Button>
        ) : null}

        {(status === "ACTIVE" || status === "SUSPENDED") ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirmAction("ARCHIVED")}>
            <Archive className="h-4 w-4 text-muted-foreground" /> Archive Business
          </Button>
        ) : null}

        {(status === "FAILED" || status === "PROVISIONING") ? (
          <>
            <Button type="button" size="sm" onClick={() => setShowRetryPanel((v) => !v)}>
              <RefreshCw className="h-4 w-4" /> Retry Provisioning
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirmAction("CANCEL")}>
              <Trash2 className="h-4 w-4" /> Cancel &amp; Release Reservation
            </Button>
          </>
        ) : null}

        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => {
            setDeleteSlugInput("");
            setConfirmAction("DELETE");
          }}
        >
          <Trash2 className="h-4 w-4" /> Delete from Platform
        </Button>
      </div>

      {showRetryPanel ? (
        <form onSubmit={runRetry} className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
          <p className="text-xs font-semibold">Resume / Retry Client Provisioning</p>
          <FormField label="Initial owner password" htmlFor="retryPassword" required>
            <Input
              id="retryPassword"
              type="password"
              value={retryPassword}
              onChange={(e) => setRetryPassword(e.target.value)}
              placeholder="Re-enter initial owner password (8+ chars)"
              required
            />
          </FormField>
          <FormField
            label="Replacement PostgreSQL URL (optional)"
            htmlFor="retryDbUrl"
            hint="Leave empty to retry using the encrypted reserved URL."
          >
            <Input
              id="retryDbUrl"
              type="password"
              value={retryDbUrl}
              onChange={(e) => setRetryDbUrl(e.target.value)}
              placeholder="postgresql://..."
              className="font-mono text-xs"
            />
          </FormField>
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Run Provisioning Check
          </Button>
        </form>
      ) : null}

      <AlertDialog open={confirmAction !== null} onOpenChange={(open) => !open && !busy && setConfirmAction(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction === "SUSPENDED"
                ? `Suspend "${businessName}"?`
                : confirmAction === "ARCHIVED"
                  ? `Archive "${businessName}"?`
                  : confirmAction === "ACTIVE"
                    ? `Activate "${businessName}"?`
                    : confirmAction === "DELETE"
                      ? `Delete "${businessName}" from Platform?`
                      : `Cancel onboarding for "${businessName}"?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction === "SUSPENDED"
                ? "Suspending immediately blocks the owner from signing in or viewing customer/loan pages, without deleting any financial data."
                : confirmAction === "ARCHIVED"
                  ? "Archiving blocks owner login and keeps audit history intact in Control DB. You can reactivate it later."
                  : confirmAction === "ACTIVE"
                    ? "Activating allows the owner account to sign in and manage its isolated business workspace."
                    : confirmAction === "DELETE"
                      ? `Permanently removes "${businessName}" from Control DB and frees its owner email and database connection for reuse. The external Neon database itself is NEVER deleted.`
                      : "Cancelling transitions this attempt to CANCELLED and releases its email/database reservations. Your Neon database itself is NEVER auto-deleted."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirmAction === "SUSPENDED" || confirmAction === "ARCHIVED" || confirmAction === "CANCEL" ? (
            <div className="py-1">
              <FormField label="Reason (stored in audit log)" htmlFor="lifecycleReason">
                <Input
                  id="lifecycleReason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Enter reason"
                />
              </FormField>
            </div>
          ) : null}
          {confirmAction === "DELETE" ? (
            <div className="py-1">
              <FormField label={`Type "${clientSlug}" to confirm removal`} htmlFor="deleteSlugConfirm" required>
                <Input
                  id="deleteSlugConfirm"
                  value={deleteSlugInput}
                  onChange={(e) => setDeleteSlugInput(e.target.value)}
                  placeholder={clientSlug}
                  className="font-mono text-xs"
                />
              </FormField>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Back</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy || (confirmAction === "DELETE" && deleteSlugInput.trim() !== clientSlug)}
              className={confirmAction === "DELETE" ? "bg-rose-600 text-white hover:bg-rose-700" : undefined}
              onClick={(e) => {
                e.preventDefault();
                if (confirmAction === "ACTIVE" || confirmAction === "SUSPENDED" || confirmAction === "ARCHIVED") {
                  void runStatusChange(confirmAction);
                } else if (confirmAction === "CANCEL") {
                  void runCancelProvisioning();
                } else if (confirmAction === "DELETE") {
                  void runDeleteClient();
                }
              }}
            >
              {busy ? "Processing…" : confirmAction === "DELETE" ? "Delete Registration" : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
