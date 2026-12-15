import type { LoanCategory } from "@prisma/client";

/**
 * Everyday spoken Tamil helper labels shown beneath/beside English labels
 * only when `tamilHelperLabels` is enabled for a client in `/platform-admin`.
 */
export const TAMIL_HELPER_LABELS = {
  thavanai: "வாரத் தவணை",
  monthlyVatti: "மாத வட்டி",
  runVati: "நாள் வட்டி",
  loanAmount: "கடன் தொகை",
  deduction: "முன் கழிவு",
  netDisbursed: "கையில் கொடுத்த காசு",
  principal: "அசல்",
  interest: "வட்டி",
  collected: "வசூல் ஆனது",
  balance: "பாக்கி",
  dueToday: "இன்னைக்கு வர வேண்டியது",
  overdue: "தாமதம்",
  netProfit: "மொத்த லாபம்",
  customers: "வாடிக்கையாளர்கள்",
  loans: "கடன்கள்",
  principalBalance: "அசல் பாக்கி",
  interestBalance: "வட்டி பாக்கி",
  collect: "வசூல் செய்",
  allActive: "அனைத்தும்",
  cash: "ரொக்கம்",
  upi: "யுபிஐ",
  confirmCollect: "உறுதி செய்",
  sendReminder: "நினைவூட்டல் அனுப்பு",
  shareReceipt: "ரசீது அனுப்பு",
  undoPayment: "ரத்து செய்",
} as const;

export type TamilHelperKey = keyof typeof TAMIL_HELPER_LABELS;

export function getTamilCategoryLabel(category: LoanCategory | string): string {
  if (category === "MONTHLY_VATTI") return TAMIL_HELPER_LABELS.monthlyVatti;
  if (category === "WEEKLY_RUN_VATI") return TAMIL_HELPER_LABELS.runVati;
  return TAMIL_HELPER_LABELS.thavanai;
}

export function getTamilHelperLabel(enabled: boolean | undefined, key: TamilHelperKey): string | null {
  return enabled ? TAMIL_HELPER_LABELS[key] : null;
}
