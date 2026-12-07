"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import { passwordSchema, profileSchema, settingsSchema } from "@/lib/validation";
import type { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { actionError, fieldErrorsFromZod } from "@/lib/action-result";
import { changePassword, updateProfile, updateSettings } from "@/lib/services/settings";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import { assertTenantWritable, resolveTenantControlScopeKey } from "@/lib/platform-control";

export async function updateSettingsAction(values: z.infer<typeof settingsSchema>): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    if (admin.role === "CLIENT_OWNER" && !admin.isDemo) {
      return {
        ok: false,
        message: "Business branding is managed by your Platform Administrator and cannot be edited here.",
      };
    }
    const parsed = settingsSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const settings = await updateSettings(parsed.data, admin.id, ip);
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return { ok: true, message: `Settings saved for ${settings.businessName}.` };
  } catch (error) {
    return actionError("updateSettingsAction", error, "Could not save settings. Please try again.");
  }
}

export async function updateProfileAction(values: z.infer<typeof profileSchema>): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    if (admin.isDemo) {
      return { ok: false, message: "Modifying administrator profile is not permitted in demo mode." };
    }
    const parsed = profileSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    await updateProfile(parsed.data, admin.id, ip);
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return { ok: true, message: "Profile updated. New details apply on your next sign-in." };
  } catch (error) {
    return actionError("updateProfileAction", error, "Could not update the profile. Please try again.");
  }
}

export async function changePasswordAction(values: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    if (admin.isDemo) {
      return { ok: false, message: "Modifying administrator credentials is not permitted in demo mode." };
    }
    const parsed = passwordSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    await changePassword(admin.id, parsed.data.currentPassword, parsed.data.newPassword, ip);
    revalidatePath("/settings");
    return { ok: true, message: "Password updated. Use the new password next time you sign in." };
  } catch (error) {
    return actionError("changePasswordAction", error, "Could not update the password. Please try again.");
  }
}
