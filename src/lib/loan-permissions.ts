import { LOAN_CATEGORY_LABELS } from "@/lib/constants";

export interface LoanCategoryPermissions {
  enableThavanai: boolean;
  enableMonthlyVatti: boolean;
  enableWeeklyRunVati: boolean;
}

export const DEFAULT_LOAN_CATEGORY_PERMISSIONS: LoanCategoryPermissions = {
  enableThavanai: true,
  enableMonthlyVatti: true,
  enableWeeklyRunVati: true,
};

export type LoanCategoryCode = "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";

export function isLoanCategoryEnabled(
  category: LoanCategoryCode,
  permissions: LoanCategoryPermissions = DEFAULT_LOAN_CATEGORY_PERMISSIONS,
): boolean {
  if (category === "THAVANAI") return permissions.enableThavanai;
  if (category === "MONTHLY_VATTI") return permissions.enableMonthlyVatti;
  return permissions.enableWeeklyRunVati;
}

export function getEnabledLoanCategories(
  permissions: LoanCategoryPermissions = DEFAULT_LOAN_CATEGORY_PERMISSIONS,
): LoanCategoryCode[] {
  const list: LoanCategoryCode[] = [];
  if (permissions.enableThavanai) list.push("THAVANAI");
  if (permissions.enableMonthlyVatti) list.push("MONTHLY_VATTI");
  if (permissions.enableWeeklyRunVati) list.push("WEEKLY_RUN_VATI");
  return list;
}

export function formatEnabledCategoriesLabel(
  permissions: LoanCategoryPermissions = DEFAULT_LOAN_CATEGORY_PERMISSIONS,
  conjunction: "and" | "or" = "and",
): string {
  const names = getEnabledLoanCategories(permissions).map((cat) => LOAN_CATEGORY_LABELS[cat]);
  if (names.length === 0) return "loan";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} ${conjunction} ${names[1]}`;
  return `${names[0]}, ${names[1]}, ${conjunction} ${names[2]}`;
}
