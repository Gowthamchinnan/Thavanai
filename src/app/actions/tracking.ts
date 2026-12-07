"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import { actionError } from "@/lib/action-result";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import { assertTenantWritable, resolveTenantControlScopeKey } from "@/lib/platform-control";
import {
  getOrCreateCustomerTrackingLink,
  regenerateCustomerTrackingLink,
  revokeCustomerTrackingLink,
  type AdminTrackingState,
} from "@/lib/services/tracking";

export type TrackingActionResponse =
  | { ok: true; state: AdminTrackingState; message: string }
  | { ok: false; message: string };

export async function generateTrackingLinkAction(customerId: string): Promise<TrackingActionResponse> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    if (!customerId?.trim()) return { ok: false, message: "Customer is required." };
    const state = await getOrCreateCustomerTrackingLink(customerId.trim(), admin.id, ip);
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, state, message: "Customer tracking link ready." };
  } catch (error) {
    return actionError("generateTrackingLinkAction", error, "Could not generate the tracking link. Please try again.");
  }
}

export async function regenerateTrackingLinkAction(customerId: string): Promise<TrackingActionResponse> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    if (!customerId?.trim()) return { ok: false, message: "Customer is required." };
    const state = await regenerateCustomerTrackingLink(customerId.trim(), admin.id, ip);
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, state, message: "New tracking link generated. Previous link has been revoked." };
  } catch (error) {
    return actionError("regenerateTrackingLinkAction", error, "Could not regenerate the tracking link. Please try again.");
  }
}

export async function revokeTrackingLinkAction(customerId: string): Promise<TrackingActionResponse> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    if (!customerId?.trim()) return { ok: false, message: "Customer is required." };
    const state = await revokeCustomerTrackingLink(customerId.trim(), admin.id, ip);
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, state, message: "Tracking link revoked." };
  } catch (error) {
    return actionError("revokeTrackingLinkAction", error, "Could not revoke the tracking link. Please try again.");
  }
}
