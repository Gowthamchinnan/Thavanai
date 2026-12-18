import { resolveEffectiveDbContext } from "@/lib/effective-db-context";
import { getActiveClientMetadata } from "@/lib/client-db-manager";
import { getClientControlConfig, PRIMARY_VIRTUAL_CLIENT_ID } from "@/lib/platform-control";
import { FeatureDisabledError } from "@/lib/errors";
import {
  DEFAULT_LOAN_CATEGORY_PERMISSIONS,
  type LoanCategoryPermissions,
} from "@/lib/loan-permissions";
import type { LoanCategory, LoanFrequency } from "@prisma/client";

export type { LoanCategoryPermissions };

export async function isFundPartnersEnabled(): Promise<boolean> {
  const ctx = await resolveEffectiveDbContext();
  if (ctx?.isDemo) {
    return true;
  }
  const scopeId = ctx?.clientId || PRIMARY_VIRTUAL_CLIENT_ID;
  const control = await getClientControlConfig(scopeId);
  return Boolean(control.enableCapitalLedger);
}

export async function assertFundPartnersEnabled(): Promise<void> {
  const enabled = await isFundPartnersEnabled();
  if (!enabled) {
    throw new FeatureDisabledError(
      "Fund & Partners is disabled for this business workspace. Contact your Platform Administrator.",
    );
  }
}

/**
 * Admin-controlled gate for Run Vati per-day rate + paid/pending day tracking.
 * Disabled by default; toggled per client in /platform-admin.
 */
export async function isRunVatiFlexibleDaysEnabled(): Promise<boolean> {
  const ctx = await resolveEffectiveDbContext();
  if (ctx?.isDemo) return true;
  const scopeId = ctx?.clientId || PRIMARY_VIRTUAL_CLIENT_ID;
  const control = await getClientControlConfig(scopeId);
  return Boolean(control.runVatiFlexibleDays);
}

/**
 * Admin-controlled gate for everyday spoken Tamil helper sub-labels.
 * Disabled (`false`) by default so the default English UI remains unchanged.
 */
export async function isTamilHelperLabelsEnabled(): Promise<boolean> {
  const ctx = await resolveEffectiveDbContext();
  if (ctx?.isDemo) {
    // Demo workspaces default ON; the demo header toggle persists an override in
    // a cookie so it updates live without a database write (demo settings are read-only).
    const { cookies } = await import("next/headers");
    const preference = (await cookies()).get("demo_tamil_labels")?.value;
    return preference !== "off";
  }
  const scopeId = ctx?.clientId || PRIMARY_VIRTUAL_CLIENT_ID;
  const control = await getClientControlConfig(scopeId);
  return Boolean(control.tamilHelperLabels);
}

/**
 * Admin-controlled gate for Smart Voice / Smart Entry quick collection launcher & endpoints.
 * Disabled (`false`) by default; toggled per tenant in /platform-admin.
 */
export async function isSmartVoiceEnabled(): Promise<boolean> {
  const ctx = await resolveEffectiveDbContext();
  if (ctx?.isDemo) {
    return true;
  }
  if (!ctx?.clientId) {
    const primary = await getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID);
    return Boolean(primary.smartVoiceEnabled);
  }
  const meta = await getActiveClientMetadata(ctx.clientId);
  return Boolean(meta?.smartVoiceEnabled);
}

export async function assertSmartVoiceEnabled(): Promise<void> {
  const enabled = await isSmartVoiceEnabled();
  if (!enabled) {
    throw new FeatureDisabledError(
      "Smart Voice is disabled for this business workspace. Contact your Platform Administrator.",
    );
  }
}

/**
 * Super-admin-controlled gate for Offline Mode (field collection outbox queue).
 * Disabled (`false`) by default for all existing and new clients; Demo defaults ON.
 */
export async function isOfflineModeEnabled(): Promise<boolean> {
  const ctx = await resolveEffectiveDbContext();
  if (ctx?.isDemo) {
    return true;
  }
  const scopeId = ctx?.clientId || PRIMARY_VIRTUAL_CLIENT_ID;
  const control = await getClientControlConfig(scopeId);
  return Boolean(control.enableOfflineMode);
}

export async function assertOfflineModeEnabled(): Promise<void> {
  const enabled = await isOfflineModeEnabled();
  if (!enabled) {
    throw new FeatureDisabledError(
      "Offline Mode is disabled for this business workspace. Contact your Platform Administrator.",
    );
  }
}

export async function getActiveLoanCategoryPermissions(): Promise<LoanCategoryPermissions> {
  const ctx = await resolveEffectiveDbContext();
  if (ctx?.isDemo) {
    return { ...DEFAULT_LOAN_CATEGORY_PERMISSIONS };
  }
  if (!ctx?.clientId) {
    const primary = await getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID);
    return {
      enableThavanai: primary.enableThavanai ?? true,
      enableMonthlyVatti: primary.enableMonthlyVatti ?? true,
      enableWeeklyRunVati: primary.enableWeeklyRunVati ?? true,
    };
  }
  const meta = await getActiveClientMetadata(ctx.clientId);
  return {
    enableThavanai: meta.enableThavanai,
    enableMonthlyVatti: meta.enableMonthlyVatti,
    enableWeeklyRunVati: meta.enableWeeklyRunVati,
  };
}

export async function assertLoanCategoryEnabled(category: LoanCategory, frequency?: LoanFrequency): Promise<void> {
  const perms = await getActiveLoanCategoryPermissions();
  if (category === "THAVANAI" && !perms.enableThavanai) {
    throw new FeatureDisabledError("Thavanai loans are disabled for this business. Contact your Platform Administrator.");
  }
  if (category === "MONTHLY_VATTI" && !perms.enableMonthlyVatti) {
    throw new FeatureDisabledError("Monthly Vatti loans are disabled for this business. Contact your Platform Administrator.");
  }
  if (category === "WEEKLY_RUN_VATI" && !perms.enableWeeklyRunVati) {
    throw new FeatureDisabledError("Weekly Run Vati loans are disabled for this business. Contact your Platform Administrator.");
  }
  if (category === "WEEKLY_RUN_VATI" && frequency) {
    const ctx = await resolveEffectiveDbContext();
    if (!ctx?.isDemo) {
      const scopeId = ctx?.clientId || PRIMARY_VIRTUAL_CLIENT_ID;
      const control = await getClientControlConfig(scopeId);
      if (!control.allowedRunVatiFrequencies.includes(frequency)) {
        throw new FeatureDisabledError(
          `${frequency} frequency is disabled for Run Vati loans by your Platform Administrator.`,
        );
      }
    }
  }
}
