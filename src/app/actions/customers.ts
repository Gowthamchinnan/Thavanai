"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import { customerInputSchema, type CustomerInput } from "@/lib/validation";
import type { ActionResult } from "@/lib/action-result";
import { actionError, fieldErrorsFromZod } from "@/lib/action-result";
import { createCustomer, setCustomerArchived, updateCustomer } from "@/lib/services/customers";
import { getActionIp } from "@/lib/request-ip";

export async function createCustomerAction(values: CustomerInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const parsed = customerInputSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const customer = await createCustomer(parsed.data, admin.id, await getActionIp());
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
    const parsed = customerInputSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    await updateCustomer(id, parsed.data, admin.id, await getActionIp());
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
    await setCustomerArchived(id, archived, admin.id, await getActionIp());
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    revalidatePath("/dashboard");
    revalidatePath("/settings/entries");
    return { ok: true, id, message: archived ? "Customer archived." : "Customer restored." };
  } catch (error) {
    return actionError("setCustomerArchivedAction", error, "Could not update the customer. Please try again.");
  }
}
