import { resolveEffectiveDbContext } from "@/lib/effective-db-context";
import { getActiveClientMetadata } from "@/lib/client-db-manager";
import { FeatureDisabledError } from "@/lib/errors";
import {
  DEFAULT_LOAN_CATEGORY_PERMISSIONS,
  type LoanCategoryPermissions,
} from "@/lib/loan-permissions";
import type { LoanCategory } from "@prisma/client";

export type { LoanCategoryPermissions };

export async function getActiveLoanCategoryPermissions(): Promise<LoanCategoryPermissions> {
  const ctx = await resolveEffectiveDbContext();
  if (!ctx?.clientId || ctx.isDemo) {
    return { ...DEFAULT_LOAN_CATEGORY_PERMISSIONS };
  }
  const meta = await getActiveClientMetadata(ctx.clientId);
  return {
    enableThavanai: meta.enableThavanai,
    enableMonthlyVatti: meta.enableMonthlyVatti,
    enableWeeklyRunVati: meta.enableWeeklyRunVati,
  };
}

export async function assertLoanCategoryEnabled(category: LoanCategory): Promise<void> {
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
}
