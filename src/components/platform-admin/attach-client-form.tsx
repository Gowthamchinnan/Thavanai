"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Database, Eye, EyeOff, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { attachExistingClientSchema } from "@/lib/validation";
import { attachExistingClientAction } from "@/app/actions/platform-clients";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

type AttachValues = z.infer<typeof attachExistingClientSchema>;

export function AttachClientForm() {
  const router = useRouter();
  const [showDbUrl, setShowDbUrl] = React.useState(false);
  const [logoPreview, setLogoPreview] = React.useState("");
  const [pendingValues, setPendingValues] = React.useState<AttachValues | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const form = useForm<AttachValues>({
    resolver: zodResolver(attachExistingClientSchema) as Resolver<AttachValues>,
    defaultValues: {
      businessName: "",
      slug: "",
      ownerEmail: "",
      databaseUrl: "",
      supportPhone: "",
      supportEmail: "",
      address: "",
      primaryColor: "#0f766e",
      secondaryColor: "#0b1f26",
      receiptHeader: "",
      receiptFooter: "",
      logoDataUrl: "",
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
    },
  });

  const { register, handleSubmit, setValue, setError, formState } = form;

  const executeAttach = async (values: AttachValues) => {
    setSubmitting(true);
    try {
      const res = await attachExistingClientAction(values);
      if (!res.ok) {
        toast.error(res.message);
        if (res.fieldErrors) {
          for (const [k, msg] of Object.entries(res.fieldErrors)) {
            setError(k as keyof AttachValues, { message: msg });
          }
        }
        return;
      }
      toast.success(res.message ?? "Existing client attached cleanly.");
      router.push(res.id ? `/platform-admin/clients/${res.id}` : "/platform-admin/clients");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not attach existing client.");
    } finally {
      setSubmitting(false);
      setPendingValues(null);
    }
  };

  return (
    <>
      <form onSubmit={handleSubmit((values) => setPendingValues(values))} className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">1. Existing Business Identity &amp; Logo</CardTitle>
              <p className="text-xs text-muted-foreground">
                Sets the authoritative business name, colors, and PNG logo shown inside this client&apos;s workspace.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField label="Business name" htmlFor="attachBusinessName" error={formState.errors.businessName?.message} required>
                <Input id="attachBusinessName" placeholder="e.g. Siva Thul Finance" {...register("businessName")} />
              </FormField>
              <FormField label="Workspace slug (optional)" htmlFor="attachSlug" error={formState.errors.slug?.message}>
                <Input id="attachSlug" placeholder="siva-thul-finance" {...register("slug")} />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Support phone" htmlFor="attachPhone" error={formState.errors.supportPhone?.message}>
                  <Input id="attachPhone" placeholder="+91 98765 43210" {...register("supportPhone")} />
                </FormField>
                <FormField label="Support email" htmlFor="attachSupportEmail" error={formState.errors.supportEmail?.message}>
                  <Input id="attachSupportEmail" type="email" placeholder="support@business.com" {...register("supportEmail")} />
                </FormField>
              </div>
              <FormField label="Business address" htmlFor="attachAddress" error={formState.errors.address?.message}>
                <Textarea id="attachAddress" rows={2} placeholder="Optional office address" {...register("address")} />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Primary colour" htmlFor="attachPrimaryColor">
                  <Input id="attachPrimaryColor" type="color" className="h-10 cursor-pointer p-1" {...register("primaryColor")} />
                </FormField>
                <FormField label="Secondary colour" htmlFor="attachSecondaryColor">
                  <Input id="attachSecondaryColor" type="color" className="h-10 cursor-pointer p-1" {...register("secondaryColor")} />
                </FormField>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs space-y-2">
                <p className="font-medium text-foreground">Business Logo (.PNG, optional, max 300 KB)</p>
                <div className="flex flex-wrap items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logoPreview || "/logo.png"}
                    alt="Client logo preview"
                    className="h-12 w-12 shrink-0 rounded-lg border border-border bg-background object-contain p-1"
                  />
                  <div className="flex-1 min-w-[180px] space-y-1">
                    <Input
                      type="file"
                      accept="image/png"
                      className="cursor-pointer text-xs file:mr-2 file:rounded file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-primary"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.type !== "image/png" || file.size > 300 * 1024) {
                          toast.error("Please select a PNG image up to 300 KB.");
                          e.target.value = "";
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          const dataUrl = typeof reader.result === "string" ? reader.result : "";
                          setLogoPreview(dataUrl);
                          setValue("logoDataUrl", dataUrl);
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                    {logoPreview ? (
                      <button
                        type="button"
                        onClick={() => {
                          setLogoPreview("");
                          setValue("logoDataUrl", "");
                        }}
                        className="text-[11px] text-rose-600 hover:underline"
                      >
                        Remove logo
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">2. Existing Database &amp; Loan Permissions</CardTitle>
              <p className="text-xs text-muted-foreground">
                Inspects the target database read-only and preserves 100% of existing customers, loans, payments, and passwords.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField
                label="Existing PostgreSQL connection URL"
                htmlFor="attachDbUrl"
                error={formState.errors.databaseUrl?.message}
                hint="Read-only check verifies schema tables & existing Admin row. Encrypted with AES-256-GCM."
                required
              >
                <div className="relative">
                  <Input
                    id="attachDbUrl"
                    type={showDbUrl ? "text" : "password"}
                    placeholder="postgresql://user:password@host/db?sslmode=require"
                    className="pr-10 font-mono text-xs"
                    {...register("databaseUrl")}
                  />
                  <button
                    type="button"
                    onClick={() => setShowDbUrl((v) => !v)}
                    aria-label={showDbUrl ? "Hide database URL" : "Show database URL"}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                  >
                    {showDbUrl ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </FormField>

              <FormField
                label="Existing Owner Login Email (optional if single Admin in DB)"
                htmlFor="attachOwnerEmail"
                error={formState.errors.ownerEmail?.message}
                hint="Leave blank to automatically adopt the single Admin row already inside that database."
              >
                <Input id="attachOwnerEmail" type="email" placeholder="owner@existingclient.com" {...register("ownerEmail")} />
              </FormField>

              <div className="space-y-2 rounded-lg border border-border p-3">
                <p className="text-xs font-semibold">Enabled Loan Categories</p>
                {formState.errors.enableThavanai?.message ? (
                  <p className="text-xs text-destructive">{formState.errors.enableThavanai.message}</p>
                ) : null}
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" {...register("enableThavanai")} className="h-4 w-4 rounded border-border" />
                  <span>Thavanai (Fixed-installment loans)</span>
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" {...register("enableMonthlyVatti")} className="h-4 w-4 rounded border-border" />
                  <span>Monthly Vatti</span>
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" {...register("enableWeeklyRunVati")} className="h-4 w-4 rounded border-border" />
                  <span>Weekly Run Vati</span>
                </label>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Read-only schema &amp; admin check only: never drops, resets, or alters existing client tables or data.
          </p>
          <Button type="submit" disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
            {submitting ? "Attaching Existing Client…" : "Attach Existing Client"}
          </Button>
        </div>
      </form>

      <AlertDialog open={Boolean(pendingValues)} onOpenChange={(open) => !open && !submitting && setPendingValues(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Attaching Existing Client Database</AlertDialogTitle>
            <AlertDialogDescription>
              This verifies the existing database read-only, adopts the client&apos;s existing admin login into Control DB, and marks{" "}
              <span className="font-semibold text-foreground">{pendingValues?.businessName}</span> ACTIVE without modifying any customer, loan, or payment records.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Review Form</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={(e) => {
                e.preventDefault();
                if (pendingValues) void executeAttach(pendingValues);
              }}
            >
              {submitting ? "Attaching…" : "Confirm & Attach"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
