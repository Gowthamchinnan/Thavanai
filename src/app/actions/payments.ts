"use server";

import { revalidatePath } from "next/cache";
import { getApiAdmin, requireAdmin, type AdminUser } from "@/lib/auth-guard";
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
import {
  assertTenantWritable,
  resolveTenantControlScopeKey,
  TenantWriteBlockedError,
} from "@/lib/platform-control";
import { assertSmartVoiceEnabled } from "@/lib/services/feature-guard";
import {
  FeatureDisabledError,
  isDatabaseUnavailableError,
  isDemoUnavailableError,
  isNextRedirectError,
  isTenantUnavailableError,
  logServerError,
  toSafeErrorMessage,
} from "@/lib/errors";
import type { PaymentErrorCode } from "@/lib/offline/types";

export type PaymentActionResult =
  | {
      ok: true;
      paymentId: string;
      receiptNumber: string;
      duplicate: boolean;
      alreadyProcessed?: boolean;
      completed: boolean;
      outstandingAfter: string;
      message: string;
    }
  | { ok: false; code?: PaymentErrorCode; message: string; fieldErrors?: Record<string, string> };

function refresh() {
  revalidatePath("/dashboard");
  revalidatePath("/payments");
  revalidatePath("/loans");
  revalidatePath("/customers");
  revalidatePath("/collections");
  revalidatePath("/collections/today");
  revalidatePath("/collections/overdue");
  revalidatePath("/collections/upcoming");
  revalidatePath("/settings/entries");
}

export async function recordPaymentAction(values: PaymentInput): Promise<PaymentActionResult> {
  const isBackgroundSync = values?.source === "offline_sync";
  try {
    let admin: AdminUser | null = null;
    if (isBackgroundSync) {
      try {
        admin = await getApiAdmin();
      } catch (authError) {
        if (isDemoUnavailableError(authError) || isTenantUnavailableError(authError)) {
          return {
            ok: false,
            code: "SESSION_INVALID",
            message: toSafeErrorMessage(authError, "Your session is unavailable. Sign in again to sync."),
          };
        }
        if (isDatabaseUnavailableError(authError)) {
          return {
            ok: false,
            code: "TRANSIENT_DB_ERROR",
            message: "Database is temporarily unavailable. Will retry automatically.",
          };
        }
        throw authError;
      }
      if (!admin) {
        return {
          ok: false,
          code: "SESSION_INVALID",
          message: "Your session has expired. Sign in again to sync pending collections.",
        };
      }
    } else {
      admin = await requireAdmin();
    }

    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return {
        ok: false,
        code: "RATE_LIMITED",
        message: "Too many requests. Please wait a moment and try again.",
      };
    }

    try {
      await assertTenantWritable(resolveTenantControlScopeKey(admin));
    } catch (writeBlockErr) {
      if (writeBlockErr instanceof TenantWriteBlockedError) {
        return {
          ok: false,
          code: "TENANT_NOT_WRITABLE",
          message: writeBlockErr.message,
        };
      }
      throw writeBlockErr;
    }

    const parsed = paymentInputSchema.safeParse(values);
    if (!parsed.success) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: "Check the payment details.",
        fieldErrors: fieldErrorsFromZod(parsed.error),
      };
    }
    if (parsed.data.source === "smart_voice") {
      await assertSmartVoiceEnabled();
    }

    const result = await recordPayment(parsed.data, admin.id, ip);
    if (!result.ok) {
      return {
        ok: false,
        code: result.code ?? "VALIDATION_ERROR",
        message: result.message,
      };
    }
    refresh();
    revalidatePath(`/loans/${parsed.data.loanId}`);
    return {
      ok: true,
      paymentId: result.paymentId,
      receiptNumber: result.receiptNumber,
      duplicate: result.duplicate,
      alreadyProcessed: result.alreadyProcessed ?? result.duplicate,
      completed: result.completed,
      outstandingAfter: result.outstandingAfter,
      message: result.duplicate
        ? `This payment was already recorded as ${result.receiptNumber}.`
        : result.completed
          ? `Payment recorded. Loan is now fully repaid. Receipt ${result.receiptNumber}.`
          : `Payment recorded. Receipt ${result.receiptNumber}.`,
    };
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    if (error instanceof FeatureDisabledError) {
      return { ok: false, code: "FEATURE_DISABLED", message: error.message };
    }
    if (isDatabaseUnavailableError(error)) {
      logServerError("recordPaymentAction", error);
      return {
        ok: false,
        code: "TRANSIENT_DB_ERROR",
        message: toSafeErrorMessage(error, "Database is temporarily unavailable. Please try again."),
      };
    }
    const base = actionError("recordPaymentAction", error, "Could not record the payment. Please try again.");
    return { ...base, code: "INTERNAL_ERROR" };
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
