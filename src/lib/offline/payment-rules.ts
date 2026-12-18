import { D } from "@/lib/money";
import type { PaymentInput } from "@/lib/validation";

export const OFFLINE_PAYMENT_TYPE_NOT_ALLOWED_MESSAGE =
  "Full Settlement, Principal-Only, and Combined payments with a principal portion require an active connection and cannot be queued offline. Submit when online.";

/**
 * Determines whether a payment type + principal split may be queued offline or
 * replayed via `source: "offline_sync"`.
 *
 * Allowed offline:
 * - `INSTALLMENT` (Thavanai)
 * - `INTEREST_ONLY` and default Vatti interest payments (`undefined`)
 * - `COMBINED` when principal portion is `0` (uses `D()` for comparison)
 *
 * Disallowed offline:
 * - `FULL_SETTLEMENT`
 * - `PRINCIPAL_ONLY`
 * - `COMBINED` whenever principal portion > 0
 */
export function isOfflineQueueAllowedPaymentType(
  paymentType?: PaymentInput["paymentType"],
  principalAmount?: string | number | null,
): boolean {
  if (!paymentType) return true;
  if (paymentType === "FULL_SETTLEMENT" || paymentType === "PRINCIPAL_ONLY") {
    return false;
  }
  if (paymentType === "COMBINED") {
    const raw = typeof principalAmount === "string" ? principalAmount.trim() : principalAmount;
    const normalized = raw === undefined || raw === null || raw === "" ? "0" : raw;
    try {
      return !D(normalized).gt(0);
    } catch {
      return false;
    }
  }
  return true;
}
