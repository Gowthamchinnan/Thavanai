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
  netDisbursed: "கையில் கொடுத்தது",
  principal: "அசல்",
  interest: "வட்டி",
  collected: "வசூல் ஆனது",
  balance: "பாக்கி",
  dueToday: "இன்று வசூல்",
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
  outsideBorrowings: "வெளிய வாங்கியது",
  totalBorrowed: "மொத்த வாங்கியது",
  returned: "திருப்பி கொடுத்தது",
  balanceToPay: "கொடுக்க வேண்டிய பாக்கி",
  interestPaid: "கட்டிய வட்டி",
  handLoan: "கைமாத்து",
  forInterest: "வட்டிக்கு",
  forInstallment: "தவணைக்கு",
  repaymentPrincipal: "அசல்",
  repaymentInterest: "வட்டி",
  fullSettlement: "முழு தீர்வு",
  addBorrowing: "புதிய பதிவு",
  recordReturn: "திருப்பி கொடு",
  borrowingActive: "நிலுவை",
  borrowingSettled: "முடிந்தது",
  borrowAgain: "மீண்டும் வாங்கு",
  totalEntries: "மொத்த பதிவுகள்",
  lenders: "கடன் கொடுத்தவர்கள்",
  statement: "கணக்கு அறிக்கை",
  last5Days: "கடந்த 5 நாட்கள்",
  paymentsOnly: "செலுத்தியது மட்டும்",
  borrowingsOnly: "வாங்கியது மட்டும்",
  offlineMode: "ஆஃப்லைன் நிலை",
  pendingSync: "இணையம் வந்ததும் சேரும்",
  syncNow: "இப்போது ஒத்திசை",
  failedEntries: "தோல்வி பதிவுகள்",
  prepareOffline: "ஆஃப்லைனுக்கு தயாராக்கு",
  retrySync: "மீண்டும் முயற்சி",
  savedDataNotice: "சேமித்த பழைய தகவல்",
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
