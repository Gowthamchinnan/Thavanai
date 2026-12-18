"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import {
  deleteLoanSchema,
  loanInputSchema,
  loanUpdateSchema,
  writeOffSchema,
  type DeleteLoanInput,
  type LoanInput,
  type LoanUpdateInput,
} from "@/lib/validation";
import type { ActionResult } from "@/lib/action-result";
import { actionError, fieldErrorsFromZod } from "@/lib/action-result";
import {
  activateLoan,
  cancelDraftLoan,
  createLoan,
  deleteLoan,
  updateLoan,
  writeOffLoan,
} from "@/lib/services/loans";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import {
  assertTenantWritable,
  invalidateClientHealthCaches,
  resolveTenantControlScopeKey,
} from "@/lib/platform-control";
import { clearStatusSyncCache } from "@/lib/services/status-sync";

function revalidateLoanPaths(id?: string) {
  revalidatePath("/dashboard");
  revalidatePath("/loans");
  revalidatePath("/customers");
  revalidatePath("/collections");
  revalidatePath("/collections/today");
  revalidatePath("/collections/overdue");
  revalidatePath("/collections/upcoming");
  revalidatePath("/payments");
  revalidatePath("/reports");
  revalidatePath("/settings/entries");
  if (id) {
    revalidatePath(`/loans/${id}`);
  }
}

export async function createLoanAction(values: LoanInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = loanInputSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const loan = await createLoan(parsed.data, admin.id, ip);
    revalidateLoanPaths(loan.id);
    return {
      ok: true,
      id: loan.id,
      message: loan.status === "DRAFT" ? `Draft loan ${loan.reference} created.` : `Loan ${loan.reference} created and activated.`,
    };
  } catch (error) {
    return actionError("createLoanAction", error, "Could not create the loan. Please try again.");
  }
}

export async function activateLoanAction(id: string): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const loan = await activateLoan(id, admin.id, ip);
    revalidateLoanPaths(id);
    return { ok: true, id, message: `Loan ${loan.reference} activated.` };
  } catch (error) {
    return actionError("activateLoanAction", error, "Could not activate the loan. Please try again.");
  }
}

export async function cancelLoanAction(id: string): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    await cancelDraftLoan(id, admin.id, ip);
    revalidateLoanPaths(id);
    return { ok: true, id, message: "Draft loan cancelled." };
  } catch (error) {
    return actionError("cancelLoanAction", error, "Could not cancel the loan. Please try again.");
  }
}

export async function writeOffLoanAction(values: { loanId: string; reason: string }): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = writeOffSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const res = await writeOffLoan(parsed.data.loanId, parsed.data.reason, admin.id, ip);
    revalidateLoanPaths(parsed.data.loanId);
    revalidatePath(`/customers/${res.customerId}`);
    return {
      ok: true,
      id: parsed.data.loanId,
      message: `Loan ${res.reference} written off and removed from operational records.`,
    };
  } catch (error) {
    return actionError("writeOffLoanAction", error, "Could not write off the loan. Please try again.");
  }
}

export async function updateLoanAction(values: LoanUpdateInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = loanUpdateSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const updated = await updateLoan(parsed.data, admin.id, ip);
    revalidateLoanPaths(updated.id);
    return { ok: true, id: updated.id, message: `Loan ${updated.reference} updated.` };
  } catch (error) {
    return actionError("updateLoanAction", error, "Could not update the loan. Please try again.");
  }
}

export async function deleteLoanAction(values: DeleteLoanInput): Promise<ActionResult & { customerId?: string }> {
  try {
    const admin = await requireAdmin();
    if (
      admin.role &&
      admin.role !== "CLIENT_OWNER" &&
      admin.role !== "LEGACY_ADMIN" &&
      admin.role !== "DEMO_GUEST"
    ) {
      return { ok: false, message: "Only workspace owners/admins can delete loans." };
    }
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = deleteLoanSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const res = await deleteLoan(parsed.data.loanId, parsed.data.reason, admin.id, ip, {
      confirmReference: parsed.data.confirmReference,
    });
    clearStatusSyncCache();
    invalidateClientHealthCaches();
    revalidateLoanPaths(parsed.data.loanId);
    revalidatePath(`/customers/${res.customerId}`);
    return {
      ok: true,
      id: parsed.data.loanId,
      customerId: res.customerId,
      message: `Loan ${res.reference} permanently deleted.`,
    };
  } catch (error) {
    return actionError("deleteLoanAction", error, "Could not delete the loan. Please try again.");
  }
}
