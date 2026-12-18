"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/auth-guard";
import { actionError, fieldErrorsFromZod, type ActionResult } from "@/lib/action-result";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import {
  attachExistingClientSchema,
  changePlatformPasswordSchema,
  createClientSchema,
  resetClientUserPasswordSchema,
  updateClientBrandingSchema,
  updateClientFeaturesSchema,
} from "@/lib/validation";
import {
  attachExistingClient,
  cancelClientProvisioning,
  onboardNewClient,
  retryClientProvisioning,
} from "@/lib/provisioning/state-machine";
import {
  changePlatformAdminPassword,
  deleteClientRegistration,
  evictLatestClientIdCache,
  listPlatformClientUsers,
  resetClientUserPassword,
  updateClientBranding,
  updateClientFeatureFlags,
  updateClientLogo,
  updateClientStatus,
  type PlatformClientUsersResult,
} from "@/lib/services/platform-clients";
import { MAX_CLIENT_LOGO_BYTES, validateClientLogoPngBuffer } from "@/lib/branding-logo";
import type { z } from "zod";

export async function createClientAction(values: z.infer<typeof createClientSchema>): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    const parsed = createClientSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const result = await onboardNewClient({
      ...parsed.data,
      platformAdminId: admin.id,
      ipAddress: ip,
    });

    evictLatestClientIdCache();
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");

    if (!result.ok) {
      return { ok: false, message: result.message };
    }

    return {
      ok: true,
      id: result.clientId,
      message: `Client "${parsed.data.businessName.trim()}" provisioned (${result.status}).`,
    };
  } catch (error) {
    return actionError("createClientAction", error, "Could not provision client business. Please verify connection settings.");
  }
}

export async function updateClientBrandingAction(
  clientId: string,
  values: z.infer<typeof updateClientBrandingSchema>,
): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    const parsed = updateClientBrandingSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }
    await updateClientBranding(clientId, parsed.data, admin.id, ip);
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${clientId}`);
    return { ok: true, message: "Client business & branding updated." };
  } catch (error) {
    return actionError("updateClientBrandingAction", error, "Could not update client branding.");
  }
}

export async function updateClientFeaturesAction(
  clientId: string,
  values: z.infer<typeof updateClientFeaturesSchema>,
): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    const parsed = updateClientFeaturesSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "At least one loan category must remain enabled.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }
    await updateClientFeatureFlags(clientId, parsed.data, admin.id, ip);
    if (
      parsed.data.enableCapitalLedger !== undefined ||
      parsed.data.tamilHelperLabels !== undefined ||
      parsed.data.enableOfflineMode !== undefined
    ) {
      const { getClientControlConfig, recordOfflineModeAudit, updateClientControlConfig } = await import(
        "@/lib/platform-control"
      );
      const previousControl =
        parsed.data.enableOfflineMode !== undefined ? await getClientControlConfig(clientId) : null;
      const updatedControl = await updateClientControlConfig(clientId, {
        ...(parsed.data.enableCapitalLedger !== undefined
          ? { enableCapitalLedger: parsed.data.enableCapitalLedger }
          : {}),
        ...(parsed.data.tamilHelperLabels !== undefined
          ? { tamilHelperLabels: parsed.data.tamilHelperLabels }
          : {}),
        ...(parsed.data.enableOfflineMode !== undefined
          ? { enableOfflineMode: parsed.data.enableOfflineMode }
          : {}),
      });
      if (parsed.data.enableOfflineMode !== undefined && previousControl) {
        await recordOfflineModeAudit({
          clientId,
          actorId: admin.id,
          actorEmail: admin.email,
          actorName: admin.name,
          previousValue: previousControl.enableOfflineMode,
          nextValue: updatedControl.enableOfflineMode,
          ipAddress: ip,
        });
      }
    }
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${clientId}`);
    revalidatePath("/fund-partners");
    revalidatePath("/dashboard");
    revalidatePath("/collections");
    revalidatePath("/loans");
    revalidatePath("/loans/new");
    revalidatePath("/customers");
    revalidatePath("/customers/new");
    return { ok: true, message: "Workspace module permissions updated." };
  } catch (error) {
    return actionError("updateClientFeaturesAction", error, "Could not update loan permissions.");
  }
}

export async function updateClientStatusAction(
  clientId: string,
  nextStatus: "ACTIVE" | "SUSPENDED" | "ARCHIVED",
  reason?: string,
): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    const res = await updateClientStatus(clientId, nextStatus, admin.id, reason, ip);
    if (!res.ok) return { ok: false, message: res.message };
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${clientId}`);
    return { ok: true, message: `Client status updated to ${nextStatus}.` };
  } catch (error) {
    return actionError("updateClientStatusAction", error, "Could not update client status.");
  }
}

export async function retryClientProvisioningAction(
  clientId: string,
  ownerPassword: string,
  newDatabaseUrl?: string,
): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    if (!ownerPassword || ownerPassword.length < 8) {
      return { ok: false, message: "Provide an initial owner password (at least 8 characters) to complete retry." };
    }
    const res = await retryClientProvisioning(clientId, admin.id, ownerPassword, newDatabaseUrl, ip);
    evictLatestClientIdCache();
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${clientId}`);
    if (!res.ok) return { ok: false, message: res.message };
    return { ok: true, message: `Provisioning completed (${res.status}).` };
  } catch (error) {
    return actionError("retryClientProvisioningAction", error, "Provisioning retry failed.");
  }
}

export async function cancelClientProvisioningAction(clientId: string, reason: string): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    if (!reason || reason.trim().length < 3) {
      return { ok: false, message: "Enter a short cancellation reason (at least 3 characters)." };
    }
    const res = await cancelClientProvisioning(clientId, admin.id, reason, ip);
    if (!res.ok) return { ok: false, message: res.message };
    evictLatestClientIdCache();
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${clientId}`);
    return { ok: true, message: "Onboarding cancelled and email/database reservations released cleanly." };
  } catch (error) {
    return actionError("cancelClientProvisioningAction", error, "Could not cancel onboarding.");
  }
}

export async function changePlatformPasswordAction(
  values: z.infer<typeof changePlatformPasswordSchema>,
): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    const parsed = changePlatformPasswordSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }
    const res = await changePlatformAdminPassword(
      admin.id,
      parsed.data.currentPassword,
      parsed.data.newPassword,
      ip,
    );
    if (!res.ok) return { ok: false, message: res.message };
    revalidatePath("/platform-admin/settings");
    return { ok: true, message: "Platform Admin password updated. Old sessions are now revoked." };
  } catch (error) {
    return actionError("changePlatformPasswordAction", error, "Could not update password.");
  }
}

export async function attachExistingClientAction(
  values: z.infer<typeof attachExistingClientSchema>,
): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    const parsed = attachExistingClientSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const result = await attachExistingClient({
      ...parsed.data,
      platformAdminId: admin.id,
      ipAddress: ip,
    });

    evictLatestClientIdCache();
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");

    if (!result.ok) {
      return { ok: false, message: result.message };
    }

    return {
      ok: true,
      id: result.clientId,
      message: `Existing client attached (${result.ownerEmail}). Existing data preserved untouched.`,
    };
  } catch (error) {
    return actionError("attachExistingClientAction", error, "Could not attach existing client database.");
  }
}

export async function uploadClientLogoAction(
  clientId: string,
  formData: FormData,
): Promise<ActionResult & { logoUrl?: string | null }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    const file = formData.get("logo");
    if (!(file instanceof File)) {
      return { ok: false, message: "Select a PNG logo file to upload." };
    }
    if (file.size > MAX_CLIENT_LOGO_BYTES) {
      return { ok: false, message: "Logo PNG must be 300 KB or smaller." };
    }
    const buf = Buffer.from(await file.arrayBuffer());
    const validated = validateClientLogoPngBuffer(buf);
    await updateClientLogo(clientId, validated, admin.id, ip);
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${clientId}`);
    return { ok: true, logoUrl: validated.dataUrl, message: "Client PNG logo uploaded." };
  } catch (error) {
    return actionError("uploadClientLogoAction", error, "Could not upload client logo.");
  }
}

export async function removeClientLogoAction(clientId: string): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    await updateClientLogo(clientId, null, admin.id, ip);
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${clientId}`);
    return { ok: true, message: "Custom logo removed; client reverted to default crest." };
  } catch (error) {
    return actionError("removeClientLogoAction", error, "Could not remove client logo.");
  }
}

export async function deleteClientAction(clientId: string): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }
    const res = await deleteClientRegistration(clientId, admin.id, ip);
    if (!res.ok) return { ok: false, message: res.message };
    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    return {
      ok: true,
      message: `Client "/${res.slug}" removed from Platform Control DB cleanly (external Neon DB untouched).`,
    };
  } catch (error) {
    return actionError("deleteClientAction", error, "Could not delete client from Platform Control DB.");
  }
}

export async function listClientUsersAction(
  clientId: string,
): Promise<({ ok: true } & PlatformClientUsersResult) | { ok: false; message: string }> {
  try {
    const admin = await requirePlatformAdmin();
    if (!admin?.id) {
      return { ok: false, message: "Unauthorized: Super-admin access required." };
    }
    const trimmedId = clientId?.trim();
    if (!trimmedId) {
      return { ok: false, message: "Client ID is required." };
    }
    const result = await listPlatformClientUsers(trimmedId);
    return { ok: true, ...result };
  } catch (error) {
    return actionError("listClientUsersAction", error, "Could not load client users.");
  }
}

export async function resetClientUserPasswordAction(
  values: z.infer<typeof resetClientUserPasswordSchema>,
): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    if (!admin?.id) {
      return { ok: false, message: "Unauthorized: Super-admin access required." };
    }
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many platform requests. Please wait a moment and try again." };
    }

    const parsed = resetClientUserPasswordSchema.safeParse(values);
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Check the highlighted fields.",
        fieldErrors: fieldErrorsFromZod(parsed.error),
      };
    }

    const res = await resetClientUserPassword({
      clientId: parsed.data.clientId,
      userId: parsed.data.userId,
      newPassword: parsed.data.newPassword,
      actor: admin,
      ipAddress: ip,
    });
    if (!res.ok) {
      return { ok: false, message: res.message };
    }

    revalidatePath("/platform-admin");
    revalidatePath(`/platform-admin/clients/${parsed.data.clientId}`);
    return {
      ok: true,
      message: `Password updated for ${res.userEmail}. Existing sessions for this user are now invalidated.`,
    };
  } catch (error) {
    return actionError("resetClientUserPasswordAction", error, "Could not reset user password.");
  }
}
