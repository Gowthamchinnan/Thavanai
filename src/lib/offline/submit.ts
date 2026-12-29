import type { PaymentActionResult } from "@/app/actions/payments";
import { indiaLocalInputToDate } from "@/lib/dates";
import type { PaymentInput } from "@/lib/validation";
import { enqueueOfflinePayment } from "@/lib/offline/db";
import {
  isOfflineQueueAllowedPaymentType,
  OFFLINE_PAYMENT_TYPE_NOT_ALLOWED_MESSAGE,
} from "@/lib/offline/payment-rules";
import type {
  OfflinePaymentMode,
  OfflinePaymentType,
  OfflineScope,
  SubmitWithOutboxResult,
} from "@/lib/offline/types";

export { isOfflineQueueAllowedPaymentType, OFFLINE_PAYMENT_TYPE_NOT_ALLOWED_MESSAGE };

export const OFFLINE_OUTBOX_EVENT = "gs-offline-outbox-changed";

export function notifyOfflineOutboxChanged(scopeDbName?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OFFLINE_OUTBOX_EVENT, { detail: { dbName: scopeDbName } }));
}

export function createClientMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mut-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

const NETWORK_ERROR_MESSAGE_RE =
  /failed to fetch|load failed|networkerror|network request failed|unexpected response was received from the server|err_internet_disconnected|err_network|socket hang up|econnrefused|econnreset|etimedout|enotfound|eai_again|fetch failed|the internet connection appears to be offline/i;

const NETWORK_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ERR_INTERNET_DISCONNECTED",
  "ERR_NETWORK",
]);

/**
 * Classifies transport-level errors thrown by Next.js Server Actions / fetch when
 * connectivity is lost or the request aborts/times out. Application errors returned
 * as `{ ok: false }` are never passed here.
 */
export function isNetworkError(error: unknown): boolean {
  if (error === null || error === undefined) return false;
  if (typeof error !== "object") return false;

  const candidate = error as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const message = typeof candidate.message === "string" ? candidate.message : "";
  const code = typeof candidate.code === "string" ? candidate.code : "";

  if (name === "AbortError" || name === "TimeoutError") return true;
  if (code && NETWORK_ERROR_CODES.has(code)) return true;
  if (NETWORK_ERROR_MESSAGE_RE.test(message)) return true;

  if (
    typeof navigator !== "undefined" &&
    navigator.onLine === false &&
    (error instanceof Error || name === "TypeError")
  ) {
    return true;
  }

  if (candidate.cause !== undefined && candidate.cause !== error) {
    return isNetworkError(candidate.cause);
  }

  return false;
}

export interface SubmitPaymentWithOutboxOptions {
  scope: OfflineScope | null;
  input: PaymentInput;
  submitOnline: (payload: PaymentInput) => Promise<PaymentActionResult>;
  isOnline?: boolean;
  /**
   * Authoritative server flag (`ClientControlConfig.enableOfflineMode`).
   * Defaults to `true` for standalone callers/tests when omitted; UI callers
   * MUST pass the server-verified flag from `<OfflineProvider>`.
   */
  offlineEnabled?: boolean;
}

export const OFFLINE_DISALLOWED_PAYMENT_TYPES: ReadonlySet<OfflinePaymentType> = new Set([
  "FULL_SETTLEMENT",
  "PRINCIPAL_ONLY",
]);

function toOfflineMode(mode: PaymentInput["mode"]): OfflinePaymentMode {
  if (mode === "BANK_TRANSFER" || mode === "UPI" || mode === "OTHER") return mode;
  return "CASH";
}

function toOfflineType(paymentType: PaymentInput["paymentType"]): OfflinePaymentType {
  if (
    paymentType === "INTEREST_ONLY" ||
    paymentType === "PRINCIPAL_ONLY" ||
    paymentType === "COMBINED" ||
    paymentType === "FULL_SETTLEMENT"
  ) {
    return paymentType;
  }
  return "INSTALLMENT";
}

/**
 * Offline-aware submission wrapper:
 * 1) Reuses/generates one `clientMutationId` per user intent.
 * 2) When offline or on a thrown network error, persists into the scoped IndexedDB outbox.
 * 3) When the server returns an application error, never enqueues and returns the error.
 */
export async function submitPaymentWithOutbox({
  scope,
  input,
  submitOnline,
  isOnline,
  offlineEnabled = true,
}: SubmitPaymentWithOutboxOptions): Promise<SubmitWithOutboxResult> {
  const clientMutationId =
    input.clientMutationId?.trim() || input.idempotencyKey?.trim() || createClientMutationId();
  const explicitCollectedAt = input.collectedAt?.trim() || undefined;
  const offlineCollectedAt =
    explicitCollectedAt ||
    (input.paidAt ? indiaLocalInputToDate(input.paidAt)?.toISOString() : undefined) ||
    new Date().toISOString();

  const payload: PaymentInput = {
    ...input,
    idempotencyKey: clientMutationId,
    clientMutationId,
    ...(explicitCollectedAt ? { collectedAt: explicitCollectedAt } : {}),
  };

  const online = isOnline ?? (typeof navigator === "undefined" ? true : navigator.onLine);

  async function enqueuePending(fromNetworkError = false): Promise<SubmitWithOutboxResult> {
    if (!offlineEnabled) {
      return {
        ok: false,
        code: "TRANSIENT_DB_ERROR",
        message: fromNetworkError
          ? "Network connection was lost before the payment could be confirmed. Please check your connection and try again."
          : "No internet connection. Offline Mode is disabled for this workspace — connect to the internet and try again.",
      };
    }
    if (!isOfflineQueueAllowedPaymentType(payload.paymentType, payload.principalAmount)) {
      return {
        ok: false,
        code: "OFFLINE_PAYMENT_TYPE_NOT_ALLOWED",
        message: OFFLINE_PAYMENT_TYPE_NOT_ALLOWED_MESSAGE,
      };
    }
    if (!scope) {
      return {
        ok: false,
        code: "SESSION_INVALID",
        message: "Offline queue is unavailable until your workspace session loads.",
      };
    }
    await enqueueOfflinePayment(scope, {
      clientMutationId,
      loanId: payload.loanId,
      amount: payload.amount,
      paymentMode: toOfflineMode(payload.mode),
      paymentType: toOfflineType(payload.paymentType),
      ...(payload.interestAmount !== undefined ? { interestAmount: payload.interestAmount } : {}),
      ...(payload.principalAmount !== undefined ? { principalAmount: payload.principalAmount } : {}),
      notes: payload.notes ?? "",
      collectedAt: offlineCollectedAt,
    });
    notifyOfflineOutboxChanged(scope.dbName);
    return {
      ok: true,
      mode: "offline",
      provisional: true,
      clientMutationId,
      message: "Saved offline — will sync automatically when online",
    };
  }

  if (!online) {
    return enqueuePending(false);
  }

  try {
    const res = await submitOnline(payload);
    if (!res.ok) {
      return {
        ok: false,
        code: res.code,
        message: res.message,
        fieldErrors: res.fieldErrors,
      };
    }
    return {
      ok: true,
      mode: "online",
      provisional: false,
      clientMutationId,
      paymentId: res.paymentId,
      receiptNumber: res.receiptNumber,
      duplicate: res.duplicate,
      alreadyProcessed: res.alreadyProcessed ?? res.duplicate,
      completed: res.completed,
      outstandingAfter: res.outstandingAfter,
      message: res.message,
    };
  } catch (error) {
    if (isNetworkError(error)) {
      return enqueuePending(true);
    }
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      message: error instanceof Error ? error.message : "Could not record the payment. Please try again.",
    };
  }
}
