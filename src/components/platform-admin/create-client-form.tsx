"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, KeyRound, Loader2, PlusCircle, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { createClientSchema } from "@/lib/validation";
import { createClientAction } from "@/app/actions/platform-clients";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/components/forms/form-field";
import {
  OnboardingCredentialsDialog,
  type OnboardingCredentialsData,
} from "@/components/platform-admin/whatsapp-onboarding-card";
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

type FormValues = z.infer<typeof createClientSchema>;

function generateStrongInitialPassword(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  let out = "";
  for (const b of bytes) out += chars[b % chars.length];
  return `${out}!9a`;
}

export function CreateClientForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = React.useState(false);
  const [showDbUrl, setShowDbUrl] = React.useState(false);
  const [pendingConfirmValues, setPendingConfirmValues] = React.useState<FormValues | null>(null);
  const [createdCredentials, setCreatedCredentials] = React.useState<{
    clientId?: string;
    data: OnboardingCredentialsData;
  } | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [logoPreview, setLogoPreview] = React.useState<string>("");
  const [idempotencyKey] = React.useState(() => crypto.randomUUID());

  const form = useForm<FormValues>({
    resolver: zodResolver(createClientSchema) as Resolver<FormValues>,
    defaultValues: {
      businessName: "",
      slug: "",
      ownerName: "",
      ownerEmail: "",
      ownerPassword: "",
      databaseUrl: "",
      supportPhone: "",
      supportEmail: "",
      address: "",
      primaryColor: "#0f766e",
      secondaryColor: "#0b1f26",
      receiptHeader: "Thank you for your payment.",
      receiptFooter: "This is a manually recorded payment receipt. No automatic payment was collected.",
      logoDataUrl: "",
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      activateOnCompletion: true,
      idempotencyKey,
    },
  });

  const { register, handleSubmit, setValue, setError, formState } = form;

  const executeProvision = async (values: FormValues) => {
    setSubmitting(true);
    try {
      const result = await createClientAction({ ...values, idempotencyKey });
      if (!result.ok) {
        toast.error(result.message);
        if (result.fieldErrors) {
          for (const [k, msg] of Object.entries(result.fieldErrors)) {
            setError(k as keyof FormValues, { message: msg });
          }
        }
        return;
      }
      toast.success(result.message ?? "Client onboarded successfully.");
      const loginUrl = typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";
      setCreatedCredentials({
        clientId: result.id,
        data: {
          clientName: values.businessName.trim(),
          phone: values.supportPhone?.trim() || null,
          loginUrl,
          userId: values.ownerEmail.trim().toLowerCase(),
          password: values.ownerPassword,
          enabledFeatures: {
            thavanai: values.enableThavanai,
            vatti: values.enableMonthlyVatti,
            runVati: values.enableWeeklyRunVati,
            fundPartners: false,
          },
        },
      });
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create client.");
    } finally {
      setSubmitting(false);
      setPendingConfirmValues(null);
    }
  };

  return (
    <>
      <form
        onSubmit={handleSubmit((values) => setPendingConfirmValues(values))}
        className="space-y-6"
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">1. Business Identity &amp; Branding</CardTitle>
              <p className="text-xs text-muted-foreground">
                Authoritative branding controlled solely by Platform Admin. Client owners view branding in read-only mode.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField label="Business name" htmlFor="businessName" error={formState.errors.businessName?.message} required>
                <Input id="businessName" placeholder="e.g. Maha Lakshmi Finance" {...register("businessName")} />
              </FormField>
              <FormField label="Workspace slug (optional)" htmlFor="slug" error={formState.errors.slug?.message} hint="Auto-generated if left blank.">
                <Input id="slug" placeholder="maha-lakshmi-finance" {...register("slug")} />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Business phone" htmlFor="supportPhone" error={formState.errors.supportPhone?.message}>
                  <Input id="supportPhone" placeholder="+91 98765 43210" {...register("supportPhone")} />
                </FormField>
                <FormField label="Support email" htmlFor="supportEmail" error={formState.errors.supportEmail?.message}>
                  <Input id="supportEmail" type="email" placeholder="support@business.com" {...register("supportEmail")} />
                </FormField>
              </div>
              <FormField label="Business address" htmlFor="address" error={formState.errors.address?.message}>
                <Textarea id="address" rows={2} placeholder="Office address printed on statements/receipts" {...register("address")} />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Primary brand colour" htmlFor="primaryColor" error={formState.errors.primaryColor?.message}>
                  <Input id="primaryColor" type="color" className="h-10 cursor-pointer p-1" {...register("primaryColor")} />
                </FormField>
                <FormField label="Secondary colour" htmlFor="secondaryColor" error={formState.errors.secondaryColor?.message}>
                  <Input id="secondaryColor" type="color" className="h-10 cursor-pointer p-1" {...register("secondaryColor")} />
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
                  <div className="flex-1 min-w-45 space-y-1">
                    <Input
                      id="logoFile"
                      type="file"
                      accept="image/png"
                      className="cursor-pointer text-xs file:mr-2 file:rounded file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-primary"
                      onChange={(e) => {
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
                        const reader = new FileReader();
                        reader.onload = () => {
                          const dataUrl = typeof reader.result === "string" ? reader.result : "";
                          setLogoPreview(dataUrl);
                          setValue("logoDataUrl", dataUrl);
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Shown in the client&apos;s workspace sidebar and header.</span>
                      {logoPreview ? (
                        <button
                          type="button"
                          onClick={() => {
                            setLogoPreview("");
                            setValue("logoDataUrl", "");
                          }}
                          className="text-rose-600 hover:underline"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">2. Single Client Owner Login</CardTitle>
                <p className="text-xs text-muted-foreground">
                  One owner login per business only (no staff accounts). Owner emails must be globally unique across all clients.
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField label="Owner full name" htmlFor="ownerName" error={formState.errors.ownerName?.message} required>
                  <Input id="ownerName" placeholder="Owner full name" {...register("ownerName")} />
                </FormField>
                <FormField label="Owner login email" htmlFor="ownerEmail" error={formState.errors.ownerEmail?.message} required>
                  <Input id="ownerEmail" type="email" placeholder="owner@business.com" {...register("ownerEmail")} />
                </FormField>
                <FormField
                  label="Initial owner password"
                  htmlFor="ownerPassword"
                  error={formState.errors.ownerPassword?.message}
                  hint="Hashed immediately with Argon2id; never stored in plaintext."
                  required
                >
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input
                        id="ownerPassword"
                        type={showPassword ? "text" : "password"}
                        placeholder="Min 8 chars with letter + number"
                        className="pr-10"
                        {...register("ownerPassword")}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setValue("ownerPassword", generateStrongInitialPassword(), { shouldValidate: true });
                        setShowPassword(true);
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Generate
                    </Button>
                  </div>
                </FormField>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">3. Isolated Database &amp; Feature Permissions</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Connection URL is validated (TLS + DNS/IP check), reserved atomically, and encrypted with AES-256-GCM.
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <FormField
                  label="Dedicated PostgreSQL connection URL"
                  htmlFor="databaseUrl"
                  error={formState.errors.databaseUrl?.message}
                  hint="Use a fresh empty database or isolated test schema (?schema=...). Never enter Client 1 / Demo public schema."
                  required
                >
                  <div className="relative">
                    <Input
                      id="databaseUrl"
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
                    <span>Monthly Vatti (Monthly interest-only loans)</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" {...register("enableWeeklyRunVati")} className="h-4 w-4 rounded border-border" />
                    <span>Weekly Run Vati (Weekly interest-only loans)</span>
                  </label>
                </div>

                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" {...register("activateOnCompletion")} className="h-4 w-4 rounded border-border" />
                  <span>Activate business immediately after schema verification passes</span>
                </label>
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Reservation-first 8-step provisioning: rejects duplicate owner emails and duplicate databases before schema creation.
          </p>
          <Button type="submit" disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlusCircle className="h-4 w-4" />}
            {submitting ? "Provisioning Client…" : "Provision & Create Client"}
          </Button>
        </div>
      </form>

      <AlertDialog open={Boolean(pendingConfirmValues)} onOpenChange={(open) => !open && !submitting && setPendingConfirmValues(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Client Database Provisioning</AlertDialogTitle>
            <AlertDialogDescription>
              This will reserve owner login <span className="font-semibold text-foreground">{pendingConfirmValues?.ownerEmail}</span>,
              initialize loan management tables on the supplied PostgreSQL target, and create an{" "}
              {pendingConfirmValues?.activateOnCompletion ? "ACTIVE" : "INACTIVE (Suspended)"} workspace for{" "}
              <span className="font-semibold text-foreground">{pendingConfirmValues?.businessName}</span>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Review Form</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={(e) => {
                e.preventDefault();
                if (pendingConfirmValues) void executeProvision(pendingConfirmValues);
              }}
            >
              {submitting ? "Provisioning…" : "Confirm & Provision"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <OnboardingCredentialsDialog
        open={createdCredentials !== null}
        credentials={createdCredentials?.data ?? null}
        onDone={() => {
          const targetId = createdCredentials?.clientId;
          setCreatedCredentials(null);
          if (targetId) {
            router.push(`/platform-admin/clients/${targetId}`);
          } else {
            router.push("/platform-admin/clients");
          }
          router.refresh();
        }}
      />
    </>
  );
}
