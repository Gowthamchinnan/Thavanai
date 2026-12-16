"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import { customerInputSchema, type CustomerInput } from "@/lib/validation";
import type { ActionResult } from "@/lib/action-result";
import { actionError, fieldErrorsFromZod } from "@/lib/action-result";
import { createCustomer, findActiveCustomerNameMatches, setCustomerArchived, updateCustomer } from "@/lib/services/customers";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import { assertTenantWritable, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { toSafeErrorMessage } from "@/lib/errors";

export interface CustomerNameCheckResult {
  ok: boolean;
  matches: { id: string; fullName: string; maskedMobile: string; area: string }[];
  message?: string;
}

/** Read-only lookup used by the customer form to warn about duplicate names. */
export async function checkCustomerNameAction(
  name: string,
  excludeCustomerId?: string,
): Promise<CustomerNameCheckResult> {
  try {
    await requireAdmin();
    const matches = await findActiveCustomerNameMatches(name, excludeCustomerId);
    return { ok: true, matches };
  } catch (error) {
    return { ok: false, matches: [], message: toSafeErrorMessage(error, "Could not check the customer name.") };
  }
}

export async function createCustomerAction(values: CustomerInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = customerInputSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const customer = await createCustomer(parsed.data, admin.id, ip);
    revalidatePath("/customers");
    revalidatePath("/dashboard");
    return { ok: true, id: customer.id, message: `Customer ${customer.code} created.` };
  } catch (error) {
    return actionError("createCustomerAction", error, "Could not create the customer. Please try again.");
  }
}

export async function updateCustomerAction(id: string, values: CustomerInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = customerInputSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    await updateCustomer(id, parsed.data, admin.id, ip);
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    revalidatePath("/dashboard");
    revalidatePath("/settings/entries");
    return { ok: true, id, message: "Customer updated." };
  } catch (error) {
    return actionError("updateCustomerAction", error, "Could not update the customer. Please try again.");
  }
}

export async function setCustomerArchivedAction(id: string, archived: boolean): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    await setCustomerArchived(id, archived, admin.id, ip);
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    revalidatePath("/dashboard");
    revalidatePath("/settings/entries");
    return { ok: true, id, message: archived ? "Customer archived." : "Customer restored." };
  } catch (error) {
    return actionError("setCustomerArchivedAction", error, "Could not update the customer. Please try again.");
  }
}
