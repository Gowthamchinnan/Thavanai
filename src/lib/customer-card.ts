import type { LoanCategory, LoanFrequency } from "@prisma/client";
import { D, formatINR, type MoneyInput } from "@/lib/money";

const FREQUENCY_PREFIX: Record<LoanFrequency, string> = {
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
};

/**
 * Short human label for one active loan on a customer card.
 * THAVANAI + WEEKLY -> "Weekly Thavanai"; MONTHLY_VATTI -> "Monthly Vatti";
 * WEEKLY_RUN_VATI + DAILY -> "Daily Run Vatti".
 */
export function activeLoanLabel(category: LoanCategory, frequency: LoanFrequency): string {
  if (category === "MONTHLY_VATTI") return "Monthly Vatti";
  const prefix = FREQUENCY_PREFIX[frequency];
  const suffix = category === "WEEKLY_RUN_VATI" ? "Run Vatti" : "Thavanai";
  return `${prefix} ${suffix}`;
}

/** Indian currency text that hides the ".00" tail when the amount has no paise. */
export function formatCompactINR(value: MoneyInput): string {
  const hasPaise = !D(value).toFixed(2).endsWith(".00");
  return formatINR(value, { decimals: hasPaise });
}
