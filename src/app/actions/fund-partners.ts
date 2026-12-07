"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import { actionError, fieldErrorsFromZod, type ActionResult } from "@/lib/action-result";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import { assertTenantWritable, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { assertFundPartnersEnabled } from "@/lib/services/feature-guard";
import {
  createFundPartnerSchema,
  recordFundTransactionSchema,
  toggleFundPartnerStatusSchema,
  type CreateFundPartnerInput,
  type RecordFundTransactionInput,
} from "@/lib/validation";
import {
  createFundPartner,
  deleteFundCapitalTransaction,
  getFundPartnersDashboardData,
  recordFundCapitalTransaction,
  setFundPartnerStatus,
  type FundPartnersDashboardPayload,
} from "@/lib/services/fund-partners";
import type { PartnerStatus } from "@/lib/fund-partners-calc";

export async function loadFundPartnersMonthAction(
  month: string,
  customProfitOverride?: string | null,
): Promise<(ActionResult & { data?: FundPartnersDashboardPayload })> {
  try {
    await requireAdmin();
    await assertFundPartnersEnabled();
    const data = await getFundPartnersDashboardData({ month, customProfitOverride });
    return { ok: true, data };
  } catch (error) {
    return actionError("loadFundPartnersMonthAction", error, "Could not load profit split preview.");
  }
}

export async function createFundPartnerAction(
  values: CreateFundPartnerInput,
): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const parsed = createFundPartnerSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const { partner, openingTransaction } = await createFundPartner(parsed.data, admin.email);
    revalidatePath("/fund-partners");
    revalidatePath("/dashboard");

    return {
      ok: true,
      id: partner.id,
      message: openingTransaction
        ? `${partner.name} added with ₹${openingTransaction.amount} opening capital.`
        : `${partner.name} added to Fund & Partners.`,
    };
  } catch (error) {
    return actionError("createFundPartnerAction", error, "Could not add partner.");
  }
}

export async function toggleFundPartnerStatusAction(
  partnerId: string,
  status: PartnerStatus,
): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const parsed = toggleFundPartnerStatusSchema.safeParse({ partnerId, status });
    if (!parsed.success) {
      return { ok: false, message: "Invalid partner status update." };
    }

    const updated = await setFundPartnerStatus(parsed.data.partnerId, parsed.data.status);
    revalidatePath("/fund-partners");

    return {
      ok: true,
      id: updated.id,
      message: `${updated.name} marked as ${updated.status === "ACTIVE" ? "Active" : "Settled"}.`,
    };
  } catch (error) {
    return actionError("toggleFundPartnerStatusAction", error, "Could not update partner status.");
  }
}

export async function recordFundTransactionAction(
  values: RecordFundTransactionInput,
): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const parsed = recordFundTransactionSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const tx = await recordFundCapitalTransaction(parsed.data, admin.email);
    revalidatePath("/fund-partners");
    revalidatePath("/dashboard");

    const label =
      tx.type === "CAPITAL_IN"
        ? "Capital In"
        : tx.type === "CAPITAL_OUT"
          ? "Capital Out"
          : "Profit Payout";
    return { ok: true, id: tx.id, message: `${label} of ₹${tx.amount} recorded.` };
  } catch (error) {
    return actionError("recordFundTransactionAction", error, "Could not record capital transaction.");
  }
}

export async function deleteFundTransactionAction(transactionId: string): Promise<ActionResult> {
  try {
    const admin = await requireAdmin();
    await assertFundPartnersEnabled();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));

    const cleanId = transactionId.trim();
    if (!cleanId || cleanId.length > 80) {
      return { ok: false, message: "Invalid transaction identifier." };
    }

    await deleteFundCapitalTransaction(cleanId);
    revalidatePath("/fund-partners");
    revalidatePath("/dashboard");
    return { ok: true, id: cleanId, message: "Ledger entry removed." };
  } catch (error) {
    return actionError("deleteFundTransactionAction", error, "Could not remove ledger entry.");
  }
}
