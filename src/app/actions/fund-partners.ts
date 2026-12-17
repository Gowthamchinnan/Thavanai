"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import { actionError, type ActionResult } from "@/lib/action-result";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import { assertTenantWritable, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { assertFundPartnersEnabled } from "@/lib/services/feature-guard";
import {
  createBorrowing,
  createBorrowingLender,
  deleteBorrowing,
  deleteBorrowingRepayment,
  recordBorrowingRepayment,
  setBorrowingStatus,
  updateBorrowing,
  updateBorrowingLender,
  type BorrowingInput,
  type BorrowingLenderInput,
  type BorrowingRepaymentInput,
} from "@/lib/services/fund-partners";
import type { BorrowingStatus } from "@/lib/borrowings-calc";

export async function createBorrowingAction(values: BorrowingInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const record = await createBorrowing(values);
    revalidatePath("/fund-partners");
    return { ok: true, id: record.id, message: `${record.lenderName} borrowing added.` };
  } catch (error) {
    return actionError("createBorrowingAction", error, "Could not add the borrowing.");
  }
}

export async function updateBorrowingAction(id: string, values: BorrowingInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const record = await updateBorrowing(id, values);
    revalidatePath("/fund-partners");
    return { ok: true, id: record.id, message: `${record.lenderName} borrowing updated.` };
  } catch (error) {
    return actionError("updateBorrowingAction", error, "Could not update the borrowing.");
  }
}

export async function createBorrowingLenderAction(values: BorrowingLenderInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const lender = await createBorrowingLender(values);
    revalidatePath("/fund-partners");
    return { ok: true, id: lender.id, message: `${lender.name} saved as a lender.` };
  } catch (error) {
    return actionError("createBorrowingLenderAction", error, "Could not add the lender.");
  }
}

export async function updateBorrowingLenderAction(id: string, values: BorrowingLenderInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const lender = await updateBorrowingLender(id, values);
    revalidatePath("/fund-partners");
    return { ok: true, id: lender.id, message: `${lender.name} updated.` };
  } catch (error) {
    return actionError("updateBorrowingLenderAction", error, "Could not update the lender.");
  }
}

export async function deleteBorrowingAction(id: string, confirmCascade = false): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const { deletedRepayments } = await deleteBorrowing(id, { confirmCascade });
    revalidatePath("/fund-partners");
    return {
      ok: true,
      id,
      message: deletedRepayments > 0 ? `Borrowing and ${deletedRepayments} repayment(s) deleted.` : "Borrowing deleted.",
    };
  } catch (error) {
    return actionError("deleteBorrowingAction", error, "Could not delete the borrowing.");
  }
}

export async function toggleBorrowingStatusAction(id: string, status: BorrowingStatus): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const record = await setBorrowingStatus(id, status);
    revalidatePath("/fund-partners");
    return {
      ok: true,
      id: record.id,
      message: `${record.lenderName} marked ${record.status === "ACTIVE" ? "active" : "settled"}.`,
    };
  } catch (error) {
    return actionError("toggleBorrowingStatusAction", error, "Could not update the borrowing status.");
  }
}

export async function recordBorrowingRepaymentAction(values: BorrowingRepaymentInput): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const repayment = await recordBorrowingRepayment(values);
    revalidatePath("/fund-partners");
    return { ok: true, id: repayment.id, message: "Return recorded." };
  } catch (error) {
    return actionError("recordBorrowingRepaymentAction", error, "Could not record the return.");
  }
}

export async function deleteBorrowingRepaymentAction(id: string): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    await deleteBorrowingRepayment(id);
    revalidatePath("/fund-partners");
    return { ok: true, id, message: "Repayment deleted." };
  } catch (error) {
    return actionError("deleteBorrowingRepaymentAction", error, "Could not delete the repayment.");
  }
}
