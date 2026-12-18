"use server";

import { getApiAdmin } from "@/lib/auth-guard";
import {
  FeatureDisabledError,
  isDatabaseUnavailableError,
  isDemoUnavailableError,
  isTenantUnavailableError,
  logServerError,
  toSafeErrorMessage,
} from "@/lib/errors";
import { getActiveLoansForOfflineCache } from "@/lib/services/offline-cache";
import {
  validateOfflineSyncSession,
  verifyOnlinePinSetupAuth,
} from "@/lib/services/offline-session";
import type {
  CachedLoanRecord,
  OfflineSessionValidationResult,
  PaymentErrorCode,
} from "@/lib/offline/types";

export type CachedLoansActionResult =
  | { ok: true; loans: CachedLoanRecord[] }
  | { ok: false; code: PaymentErrorCode; message: string };

/**
 * Authenticated, tenant-isolated read for refreshing the browser's
 * `cached_loans` IndexedDB store. Never redirects on expired session so
 * background sync can preserve offline data and trigger `needsReauth`.
 */
export async function getOfflineCachedLoansAction(): Promise<CachedLoansActionResult> {
  try {
    const admin = await getApiAdmin();
    if (!admin) {
      return {
        ok: false,
        code: "SESSION_INVALID",
        message: "Your session has expired. Sign in again to refresh cached loans.",
      };
    }

    const loans = await getActiveLoansForOfflineCache();
    return { ok: true, loans };
  } catch (error) {
    if (error instanceof FeatureDisabledError) {
      return {
        ok: false,
        code: "OFFLINE_MODE_DISABLED",
        message: error.message,
      };
    }
    if (isDemoUnavailableError(error) || isTenantUnavailableError(error)) {
      return {
        ok: false,
        code: "SESSION_INVALID",
        message: toSafeErrorMessage(error, "Workspace session is unavailable."),
      };
    }
    if (isDatabaseUnavailableError(error)) {
      return {
        ok: false,
        code: "TRANSIENT_DB_ERROR",
        message: "Database is temporarily unavailable.",
      };
    }
    logServerError("getOfflineCachedLoansAction", error);
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      message: toSafeErrorMessage(error, "Could not refresh cached loans."),
    };
  }
}

export async function validateOfflineSyncSessionAction(input?: {
  lastPinCachedAt?: string;
}): Promise<OfflineSessionValidationResult> {
  return validateOfflineSyncSession(input);
}

export async function verifyOfflinePinSetupAction(input?: {
  currentPassword?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    return await verifyOnlinePinSetupAuth(input);
  } catch (error) {
    logServerError("verifyOfflinePinSetupAction", error);
    return { ok: false, message: "Could not verify your online session. Try again." };
  }
}
