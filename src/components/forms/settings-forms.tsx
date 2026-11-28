"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Save, ShieldAlert, UserCheck } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input, SelectNative, Textarea } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { consolidateAdminsSchema, passwordSchema, profileSchema, settingsSchema } from "@/lib/validation";
import {
  changePasswordAction,
  consolidateAdminsAction,
  updateProfileAction,
  updateSettingsAction,
} from "@/app/actions/settings";
import type { AdminAccountSummary } from "@/lib/services/settings";

export function BusinessSettingsForm({
  businessName,
  receiptHeader,
  receiptFooter,
}: {
  businessName: string;
  receiptHeader: string;
  receiptFooter: string;
}) {
  const router = useRouter();
  const form = useForm<z.infer<typeof settingsSchema>>({
    resolver: zodResolver(settingsSchema) as Resolver<z.infer<typeof settingsSchema>>,
    defaultValues: { businessName, receiptHeader, receiptFooter },
  });
  const { register, handleSubmit, setError, formState } = form;

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        try {
          const result = await updateSettingsAction(values);
          if (!result.ok) {
            toast.error(result.message);
            if (result.fieldErrors) {
              for (const [key, message] of Object.entries(result.fieldErrors)) {
                setError(key as keyof typeof values, { message });
              }
            }
            return;
          }
          toast.success(result.message ?? "Settings saved.");
          router.refresh();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not save business settings.");
        }
      })}
      className="space-y-4"
    >
      <FormField label="Business display name" htmlFor="businessName" error={formState.errors.businessName?.message} required hint="Shown on receipts, statements and exports.">
        <Input id="businessName" {...register("businessName")} />
      </FormField>
      <FormField label="Receipt header" htmlFor="receiptHeader" error={formState.errors.receiptHeader?.message}>
        <Textarea id="receiptHeader" rows={2} placeholder="Short message at the top of receipts" {...register("receiptHeader")} />
      </FormField>
      <FormField label="Receipt / statement footer" htmlFor="receiptFooter" error={formState.errors.receiptFooter?.message}>
        <Textarea id="receiptFooter" rows={2} placeholder="Disclosure text at the bottom" {...register("receiptFooter")} />
      </FormField>
      <Button type="submit" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Save business settings
      </Button>
    </form>
  );
}

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const router = useRouter();
  const form = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema) as Resolver<z.infer<typeof profileSchema>>,
    defaultValues: { name, email },
  });
  const { register, handleSubmit, setError, formState } = form;

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        try {
          const result = await updateProfileAction(values);
          if (!result.ok) {
            toast.error(result.message);
            if (result.fieldErrors) {
              for (const [key, message] of Object.entries(result.fieldErrors)) {
                setError(key as keyof typeof values, { message });
              }
            }
            return;
          }
          toast.success(result.message ?? "Profile updated.");
          router.refresh();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not update the profile.");
        }
      })}
      className="space-y-4"
    >
      <FormField label="Administrator name" htmlFor="adminName" error={formState.errors.name?.message} required>
        <Input id="adminName" autoComplete="name" {...register("name")} />
      </FormField>
      <FormField label="Email address" htmlFor="adminEmail" error={formState.errors.email?.message} required hint="Changes apply to future sign-ins.">
        <Input id="adminEmail" type="email" autoComplete="email" {...register("email")} />
      </FormField>
      <Button type="submit" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Save profile
      </Button>
    </form>
  );
}

export function PasswordForm() {
  const form = useForm<z.infer<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema) as Resolver<z.infer<typeof passwordSchema>>,
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const { register, handleSubmit, setError, reset, formState } = form;

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        try {
          const result = await changePasswordAction(values);
          if (!result.ok) {
            toast.error(result.message);
            if (result.fieldErrors) {
              for (const [key, message] of Object.entries(result.fieldErrors)) {
                setError(key as keyof typeof values, { message });
              }
            }
            return;
          }
          toast.success(result.message ?? "Password updated.");
          reset();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not update the password.");
        }
      })}
      className="space-y-4"
    >
      <FormField label="Current password" htmlFor="currentPassword" error={formState.errors.currentPassword?.message} required>
        <Input id="currentPassword" type="password" autoComplete="current-password" {...register("currentPassword")} />
      </FormField>
      <FormField
        label="New password"
        htmlFor="newPassword"
        error={formState.errors.newPassword?.message}
        hint="At least 10 characters with a letter and a number."
        required
      >
        <Input id="newPassword" type="password" autoComplete="new-password" {...register("newPassword")} />
      </FormField>
      <FormField label="Confirm new password" htmlFor="confirmPassword" error={formState.errors.confirmPassword?.message} required>
        <Input id="confirmPassword" type="password" autoComplete="new-password" {...register("confirmPassword")} />
      </FormField>
      <Button type="submit" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Update password
      </Button>
    </form>
  );
}

type ConsolidateAdminsValues = {
  retainAdminId: string;
  newPassword: string;
  confirmPassword: string;
  confirmationText: string;
};

export function AdminGovernanceForm({
  accounts,
  currentAdminId,
}: {
  accounts: AdminAccountSummary[];
  currentAdminId: string;
}) {
  const router = useRouter();
  const defaultRetainId = accounts.find((a) => a.email === "gowtham@gmail.com")?.id ?? currentAdminId;
  const form = useForm<ConsolidateAdminsValues>({
    resolver: zodResolver(consolidateAdminsSchema) as Resolver<ConsolidateAdminsValues>,
    defaultValues: {
      retainAdminId: defaultRetainId,
      newPassword: "",
      confirmPassword: "",
      confirmationText: "",
    },
  });
  const { register, handleSubmit, setError, reset, watch, formState } = form;
  const selectedId = watch("retainAdminId");
  const unwantedAccounts = accounts.filter((a) => a.id !== selectedId);

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        try {
          const result = await consolidateAdminsAction(values);
          if (!result.ok) {
            toast.error(result.message);
            if (result.fieldErrors) {
              for (const [key, message] of Object.entries(result.fieldErrors)) {
                setError(key as keyof typeof values, { message });
              }
            }
            return;
          }
          toast.success(result.message ?? "Administrator accounts updated.");
          reset({
            retainAdminId: values.retainAdminId,
            newPassword: "",
            confirmPassword: "",
            confirmationText: "",
          });
          router.refresh();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not update administrator accounts.");
        }
      })}
      className="space-y-4"
    >
      <FormField
        label="Administrator account to retain"
        htmlFor="retainAdminId"
        error={formState.errors.retainAdminId?.message}
        required
      >
        <SelectNative id="retainAdminId" disabled={formState.isSubmitting} {...register("retainAdminId")}>
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.email} ({account.name})
            </option>
          ))}
        </SelectNative>
      </FormField>

      {unwantedAccounts.length > 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
          <p className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="h-3.5 w-3.5" /> Accounts queued for removal ({unwantedAccounts.length})
          </p>
          <p className="mt-1">
            {unwantedAccounts.map((a) => a.email).join(", ")} will be deleted. All linked loans, payments and audit entries are preserved under the retained administrator.
          </p>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="New password for retained account"
          htmlFor="governanceNewPassword"
          error={formState.errors.newPassword?.message}
          hint="At least 10 characters with a letter and a number."
          required
        >
          <Input
            id="governanceNewPassword"
            type="password"
            autoComplete="new-password"
            disabled={formState.isSubmitting}
            {...register("newPassword")}
          />
        </FormField>
        <FormField
          label="Confirm new password"
          htmlFor="governanceConfirmPassword"
          error={formState.errors.confirmPassword?.message}
          required
        >
          <Input
            id="governanceConfirmPassword"
            type="password"
            autoComplete="new-password"
            disabled={formState.isSubmitting}
            {...register("confirmPassword")}
          />
        </FormField>
      </div>

      <FormField
        label='Type "RETAIN ONE ADMIN" to confirm'
        htmlFor="confirmationText"
        error={formState.errors.confirmationText?.message}
        hint="Existing sessions will be invalidated immediately upon saving."
        required
      >
        <Input
          id="confirmationText"
          placeholder="RETAIN ONE ADMIN"
          disabled={formState.isSubmitting}
          {...register("confirmationText")}
        />
      </FormField>

      <Button type="submit" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserCheck className="h-4 w-4" />}
        {unwantedAccounts.length > 0 ? "Set password & remove other accounts" : "Set new password & revoke old sessions"}
      </Button>
    </form>
  );
}
