export const APP_NAME = "THAINOVA Technologies";
export const PAGE_SIZE = 20;

export const LOAN_CATEGORIES = ["THAVANAI", "MONTHLY_VATTI", "WEEKLY_RUN_VATI"] as const;
export const LOAN_FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY"] as const;
export const LOAN_STATUSES = ["DRAFT", "ACTIVE", "COMPLETED", "CANCELLED", "WRITTEN_OFF"] as const;
export const PAYMENT_MODES = ["CASH", "BANK_TRANSFER", "UPI", "OTHER"] as const;
export const INSTALLMENT_STATUSES = ["UPCOMING", "DUE_TODAY", "PARTIALLY_PAID", "PAID", "OVERDUE"] as const;

export const LOAN_CATEGORY_LABELS: Record<string, string> = {
  THAVANAI: "Thavanai",
  MONTHLY_VATTI: "Vatti",
  WEEKLY_RUN_VATI: "Run Vati",
};

export const LOAN_CATEGORY_DESCRIPTIONS: Record<string, string> = {
  THAVANAI: "Installment-based fixed repayment loan (daily, weekly, or monthly installments).",
  MONTHLY_VATTI: "Monthly interest-based loan with flexible interest & principal repayments.",
  WEEKLY_RUN_VATI: "Weekly interest-based loan with flexible interest & principal repayments.",
};

export const LOAN_CATEGORY_TONES: Record<string, string> = {
  THAVANAI: "bg-[#DAF1DE] text-[#235347] border-[#8EB69B]/60 dark:bg-[#163832] dark:text-[#DAF1DE] dark:border-[#235347]",
  MONTHLY_VATTI: "bg-[#EEF7F0] text-[#163832] border-[#8EB69B]/55 dark:bg-[#0B2B26] dark:text-[#8EB69B] dark:border-[#235347]",
  WEEKLY_RUN_VATI: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] dark:bg-amber-950/50 dark:text-amber-400 dark:border-amber-800/70",
};

export const INTEREST_CALCULATION_METHOD_LABELS: Record<string, string> = {
  FLAT_SIMPLE: "Fixed Vatti (on original principal)",
  REDUCING_BALANCE: "Reducing Vatti (on remaining principal)",
};

export const INTEREST_METHOD_FORM_OPTIONS: Record<"FLAT_SIMPLE" | "REDUCING_BALANCE", string> = {
  FLAT_SIMPLE: "Fixed Vatti (Interest stays same on original loan amount)",
  REDUCING_BALANCE: "Reducing Vatti (Interest reduces when principal is repaid)",
};

export const INTEREST_METHOD_EXPLANATIONS: Record<"FLAT_SIMPLE" | "REDUCING_BALANCE", string> = {
  FLAT_SIMPLE: "Interest always stays calculated on the original loan amount, even if partial principal is repaid.",
  REDUCING_BALANCE: "Future unpaid interest periods automatically recalculate lower whenever principal is partially repaid.",
};

export const VATTI_RATE_HELPER_TEXT =
  "e.g., 0.5 = 50 paise (₹500 per ₹1L), 1 = ₹1 vatti (₹1,000 per ₹1L), 1.5 = ₹1.50 vatti, 2 = ₹2 vatti, 2.5 = ₹2.50 vatti";

export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const RUN_VATI_FREQUENCY_OPTIONS: Record<"DAILY" | "WEEKLY" | "MONTHLY", string> = {
  DAILY: "Daily (நாள் கணக்கு)",
  WEEKLY: "Weekly (வாரக் கணக்கு)",
  MONTHLY: "Monthly (மாதக் கணக்கு)",
};

export const RUN_VATI_DEFAULT_RATES: Record<"DAILY" | "WEEKLY" | "MONTHLY", string> = {
  DAILY: "0.5",
  WEEKLY: "2.0",
  MONTHLY: "3.0",
};

export const RUN_VATI_RATE_LABELS: Record<"DAILY" | "WEEKLY" | "MONTHLY", string> = {
  DAILY: "Daily interest rate (% / ₹ per ₹100)",
  WEEKLY: "Weekly interest rate (% / ₹ per ₹100)",
  MONTHLY: "Monthly interest rate (% / ₹ per ₹100)",
};

export const RUN_VATI_RATE_HELPERS: Record<"DAILY" | "WEEKLY" | "MONTHLY", string> = {
  DAILY: "e.g., 0.5 = 50 paise/day (₹500/day per ₹1L), 1 = ₹1/day (₹1,000/day per ₹1L)",
  WEEKLY: "e.g., 0.5 = 50 paise (₹500 per ₹1L), 1 = ₹1 vatti (₹1,000 per ₹1L), 2 = ₹2 vatti (₹2,000 per ₹1L)",
  MONTHLY: "e.g., 1 = ₹1 vatti (₹1,000/mo per ₹1L), 2 = ₹2 vatti, 3 = ₹3 vatti",
};

export const FREQUENCY_LABELS: Record<string, string> = {
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
};

export const LOAN_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  WRITTEN_OFF: "Written off",
};

export const PAYMENT_MODE_LABELS: Record<string, string> = {
  CASH: "Cash",
  BANK_TRANSFER: "Bank transfer",
  UPI: "UPI (recorded offline)",
  OTHER: "Other",
};

export const INSTALLMENT_STATUS_LABELS: Record<string, string> = {
  UPCOMING: "Upcoming",
  DUE_TODAY: "Due today",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  OVERDUE: "Overdue",
};

export const LOAN_STATUS_TONES: Record<string, string> = {
  DRAFT: "bg-[#EEF7F0] text-[#4A6B5D] dark:bg-[#163832] dark:text-[#8EB69B]",
  ACTIVE: "bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#DAF1DE]",
  COMPLETED: "bg-[#051F20]/10 text-[#051F20] dark:bg-[#235347] dark:text-[#DAF1DE]",
  CANCELLED: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
  WRITTEN_OFF: "bg-[#FFFBEB] text-[#B45309] dark:bg-amber-950/50 dark:text-amber-400",
};

export const INSTALLMENT_STATUS_TONES: Record<string, string> = {
  UPCOMING: "bg-[#EEF7F0] text-[#4A6B5D] dark:bg-[#163832] dark:text-[#8EB69B]",
  DUE_TODAY: "bg-[#051F20]/10 text-[#051F20] dark:bg-[#235347] dark:text-[#DAF1DE]",
  PARTIALLY_PAID: "bg-[#FFFBEB] text-[#B45309] dark:bg-amber-950/50 dark:text-amber-400",
  PAID: "bg-[#DAF1DE] text-[#235347] dark:bg-[#163832] dark:text-[#8EB69B]",
  OVERDUE: "bg-[#FFF1F2] text-[#BE123C] dark:bg-rose-950/50 dark:text-rose-400",
};

export const REPORT_TYPE_OPTIONS = [
  { value: "full-workbook", label: "Complete 6-Sheet Workbook", description: "Comprehensive Excel workbook with Overall Summary, Thavanai, Vatti, Run Vati, Collections, and Balances." },
  { value: "thavanai", label: "Thavanai report", description: "All installment loans with repayment schedules, margins, and collection status." },
  { value: "monthly-vatti", label: "Vatti report", description: "Monthly interest loans with principal, rate, accrued & collected interest, and pending interest." },
  { value: "run-vati", label: "Run Vati report", description: "Weekly interest loans with principal, weekly rate, accrued & collected interest, and pending interest." },
  { value: "collections", label: "Collection report", description: "Payments received across all categories with breakdowns and daily summaries." },
  { value: "ledger", label: "Combined customer ledger", description: "Chronological transaction ledger across all 3 loan categories." },
  { value: "outstanding", label: "Outstanding balances", description: "Customer-wise exposure across Thavanai, Vatti, and Run Vati." },
  { value: "customers", label: "Customer directory", description: "All registered customers with contact information and portfolio summary." },
] as const;

export const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: "LayoutDashboard" },
  { href: "/customers", label: "Customers", icon: "Users" },
  { href: "/loans", label: "Loans", icon: "Wallet" },
  { href: "/fund-partners", label: "Fund & Partners", icon: "Landmark" },
  { href: "/collections", label: "Collect", icon: "CalendarClock" },
  { href: "/collections/today", label: "Due today", icon: "CalendarClock" },
  { href: "/collections/overdue", label: "Overdue", icon: "TriangleAlert" },
  { href: "/collections/upcoming", label: "Upcoming", icon: "CalendarDays" },
  { href: "/payments", label: "Payments", icon: "ReceiptIndianRupee" },
  { href: "/reports", label: "Reports", icon: "FileSpreadsheet" },
  { href: "/settings", label: "Settings", icon: "Settings" },
] as const;
