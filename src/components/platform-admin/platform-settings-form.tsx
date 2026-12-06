"use client";

import * as React from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import type { z } from "zod";
import { changePlatformPasswordSchema } from "@/lib/validation";
import { changePlatformPasswordAction } from "@/app/actions/platform-clients";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";

type Values = z.infer<typeof changePlatformPasswordSchema>;

export function PlatformPasswordForm() {
  const [showNew, setShowNew] = React.useState(false);
  const form = useForm<Values>({
    resolver: zodResolver(changePlatformPasswordSchema) as Resolver<Values>,
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const { register, handleSubmit, setError, reset, formState } = form;

  return (
    <form
      onSubmit={handleSubmit(async (values) => {
        const res = await changePlatformPasswordAction(values);
        if (!res.ok) {
          toast.error(res.message);
          if (res.fieldErrors) {
            for (const [k, msg] of Object.entries(res.fieldErrors)) {
              setError(k as keyof Values, { message: msg });
            }
          }
          return;
        }
        toast.success(res.message ?? "Password updated.");
        reset();
      })}
      className="space-y-4"
    >
      <FormField label="Current password" htmlFor="currentPlatformPass" error={formState.errors.currentPassword?.message} required>
        <Input id="currentPlatformPass" type="password" autoComplete="current-password" {...register("currentPassword")} />
      </FormField>
      <FormField
        label="New password"
        htmlFor="newPlatformPass"
        error={formState.errors.newPassword?.message}
        hint="At least 10 characters with a letter and a number."
        required
      >
        <div className="relative">
          <Input
            id="newPlatformPass"
            type={showNew ? "text" : "password"}
            autoComplete="new-password"
            className="pr-10"
            {...register("newPassword")}
          />
          <button
            type="button"
            onClick={() => setShowNew((v) => !v)}
            aria-label={showNew ? "Hide new password" : "Show new password"}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
          >
            {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </FormField>
      <FormField label="Confirm new password" htmlFor="confirmPlatformPass" error={formState.errors.confirmPassword?.message} required>
        <Input id="confirmPlatformPass" type="password" autoComplete="new-password" {...register("confirmPassword")} />
      </FormField>
      <Button type="submit" size="sm" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        Update Platform Password
      </Button>
    </form>
  );
}
