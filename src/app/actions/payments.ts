"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import {
  correctPaymentSchema,
  paymentInputSchema,
  voidPaymentSchema,
  type CorrectPaymentInput,
  type PaymentInput,
} from "@/lib/validation";
import { actionError, fieldErrorsFromZod } from "@/lib/action-result";
import { correctPayment, recordPayment, voidPayment } from "@/lib/services/payments";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import { assertTenantWritable, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { assertSmartVoiceEnabled } from "@/lib/services/feature-guard";

export type PaymentActionResult =
  | {
      ok: true;
      paymentId: string;
      receiptNumber: string;
      duplicate: boolean;
      completed: boolean;
      outstandingAfter: string;
      message: string;
    }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

function refresh() {
  revalidatePath("/dashboard");
  revalidatePath("/payments");
  revalidatePath("/loans");
  revalidatePath("/customers");
  revalidatePath("/collections/today");
  revalidatePath("/collections/overdue");
  revalidatePath("/collections/upcoming");
  revalidatePath("/settings/entries");
}

export async function recordPaymentAction(values: PaymentInput): Promise<PaymentActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = paymentInputSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the payment details.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }
    if (parsed.data.source === "smart_voice") {
      await assertSmartVoiceEnabled();
    }

    const result = await recordPayment(parsed.data, admin.id, ip);
    if (!result.ok) return result;
    refresh();
    revalidatePath(`/loans/${parsed.data.loanId}`);
    return {
      ok: true,
      paymentId: result.paymentId,
      receiptNumber: result.receiptNumber,
      duplicate: result.duplicate,
      completed: result.completed,
      outstandingAfter: result.outstandingAfter,
      message: result.duplicate
        ? `This payment was already recorded as ${result.receiptNumber}.`
        : result.completed
          ? `Payment recorded. Loan is now fully repaid. Receipt ${result.receiptNumber}.`
          : `Payment recorded. Receipt ${result.receiptNumber}.`,
    };
  } catch (error) {
    return actionError("recordPaymentAction", error, "Could not record the payment. Please try again.");
  }
}

export async function voidPaymentAction(values: { paymentId: string; reason: string }): Promise<PaymentActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = voidPaymentSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "A clear void reason is required.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const result = await voidPayment(parsed.data.paymentId, parsed.data.reason, admin.id, ip);
    if (!result.ok) return result;
    refresh();
    revalidatePath(`/payments/${parsed.data.paymentId}`);
    return {
      ok: true,
      paymentId: parsed.data.paymentId,
      receiptNumber: "",
      duplicate: false,
      completed: false,
      outstandingAfter: "",
      message: "Payment voided. Record a replacement payment if required.",
    };
  } catch (error) {
    return actionError("voidPaymentAction", error, "Could not void the payment. Please try again.");
  }
}

export async function correctPaymentAction(values: CorrectPaymentInput): Promise<PaymentActionResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    await assertTenantWritable(resolveTenantControlScopeKey(admin));
    const parsed = correctPaymentSchema.safeParse(values);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const result = await correctPayment(parsed.data, admin.id, ip);
    if (!result.ok) return result;
    refresh();
    revalidatePath(`/payments/${result.originalPaymentId}`);
    revalidatePath(`/payments/${result.newPaymentId}`);
    return {
      ok: true,
      paymentId: result.newPaymentId,
      receiptNumber: result.newReceiptNumber,
      duplicate: false,
      completed: Number(result.outstandingAfter) <= 0,
      outstandingAfter: result.outstandingAfter,
      message: `Payment corrected. Original receipt voided and new receipt ${result.newReceiptNumber} issued.`,
    };
  } catch (error) {
    return actionError("correctPaymentAction", error, "Could not correct the payment. Please try again.");
  }
}
