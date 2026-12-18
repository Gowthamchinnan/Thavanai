import { formatDateTimeIndia } from "@/lib/dates";
import { money } from "@/lib/money";
import type { CachedLoanRecord, OfflinePaymentRecord, PaymentErrorCode } from "@/lib/offline/types";

const RETRYABLE_ERROR_CODES = new Set<PaymentErrorCode>([
  "TRANSIENT_DB_ERROR",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "SESSION_INVALID",
  "TENANT_NOT_WRITABLE",
  "FEATURE_DISABLED",
  "OFFLINE_MODE_DISABLED",
]);

export function isRetryablePaymentErrorCode(code: PaymentErrorCode | null | undefined): boolean {
  if (!code) return false;
  return RETRYABLE_ERROR_CODES.has(code);
}

export function mapPaymentErrorCodeToReason(
  code: PaymentErrorCode | "LOAN_DELETED" | null | undefined,
  fallbackMessage?: string | null,
): string {
  switch (code) {
    case "LOAN_NOT_FOUND":
    case "LOAN_DELETED":
      return "Loan no longer exists";
    case "LOAN_WRITTEN_OFF":
    case "LOAN_NOT_ACTIVE":
      return "Loan was completed/closed/written off";
    case "OVERPAYMENT":
      return fallbackMessage || "Amount exceeds remaining loan balance";
    case "PAYMENT_BEFORE_LOAN_START":
      return fallbackMessage || "Collection date is earlier than loan start date";
    case "PAYMENT_IN_FUTURE":
      return fallbackMessage || "Collection timestamp is in the future";
    case "IDEMPOTENCY_KEY_REUSED":
      return "Submission key conflicted with another loan or amount";
    case "OFFLINE_PAYMENT_TYPE_NOT_ALLOWED":
      return "Full Settlement, Principal-Only, and Combined principal payments must be recorded online";
    case "SESSION_INVALID":
      return "Session expired or reset — sign in again to sync";
    case "TENANT_NOT_WRITABLE":
      return fallbackMessage || "Workspace is in maintenance mode or billing hold";
    case "FEATURE_DISABLED":
      return "Loan category is disabled for this workspace";
    case "OFFLINE_MODE_DISABLED":
      return "Offline Mode was turned off by Platform Admin";
    case "RATE_LIMITED":
      return "Server rate limit reached — will retry automatically";
    case "TRANSIENT_DB_ERROR":
    case "INTERNAL_ERROR":
      return fallbackMessage || "Temporary connection or server error — retryable";
    case "VALIDATION_ERROR":
      return fallbackMessage || "Payment details failed validation";
    default:
      return fallbackMessage || "Unknown error";
  }
}

export function formatCollectedAtIST(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return formatDateTimeIndia(dt);
}

export interface ExportableOfflineEntry {
  clientMutationId: string;
  loanId: string;
  loanReference: string;
  customerName: string;
  amount: string;
  paymentMode: string;
  paymentType: string;
  interestAmount: string;
  principalAmount: string;
  notes: string;
  collectedAt: string;
  collectedAtIST: string;
  status: string;
  retryCount: number;
  errorCode: string;
  reason: string;
  dismissedAt: string;
  dismissReason: string;
  supersededByMutationId: string;
  replacesMutationId: string;
  createdAt: string;
  updatedAt: string;
}

export function prepareOutboxExportRows(
  entries: OfflinePaymentRecord[],
  cachedLoansById?: Map<string, CachedLoanRecord>,
): ExportableOfflineEntry[] {
  return entries.map((entry) => {
    const loan = cachedLoansById?.get(entry.loanId);
    const reason = entry.errorCode
      ? mapPaymentErrorCodeToReason(entry.errorCode, entry.errorMessage)
      : entry.errorMessage ?? "";
    return {
      clientMutationId: entry.clientMutationId,
      loanId: entry.loanId,
      loanReference: loan?.loanReference ?? "",
      customerName: loan?.customerName ?? "",
      amount: money(entry.amount),
      paymentMode: entry.paymentMode,
      paymentType: entry.paymentType,
      interestAmount: money(entry.interestAmount ?? "0"),
      principalAmount: money(entry.principalAmount ?? "0"),
      notes: entry.notes,
      collectedAt: entry.collectedAt,
      collectedAtIST: formatCollectedAtIST(entry.collectedAt),
      status: entry.status,
      retryCount: entry.retryCount,
      errorCode: entry.errorCode ?? "",
      reason,
      dismissedAt: entry.dismissedAt ?? "",
      dismissReason: entry.dismissReason ?? "",
      supersededByMutationId: entry.supersededByMutationId ?? "",
      replacesMutationId: entry.replacesMutationId ?? "",
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    };
  });
}

export function buildOutboxExportJson(
  entries: OfflinePaymentRecord[],
  cachedLoansById?: Map<string, CachedLoanRecord>,
  now = new Date(),
): string {
  const rows = prepareOutboxExportRows(entries, cachedLoansById);
  return JSON.stringify(
    {
      exportedAt: now.toISOString(),
      exportedAtIST: formatDateTimeIndia(now),
      count: rows.length,
      entries: rows,
    },
    null,
    2,
  );
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildOutboxExportCsv(
  entries: OfflinePaymentRecord[],
  cachedLoansById?: Map<string, CachedLoanRecord>,
): string {
  const rows = prepareOutboxExportRows(entries, cachedLoansById);
  const headers = [
    "clientMutationId",
    "loanId",
    "loanReference",
    "customerName",
    "amount",
    "paymentMode",
    "paymentType",
    "interestAmount",
    "principalAmount",
    "notes",
    "collectedAtIST",
    "collectedAtISO",
    "status",
    "retryCount",
    "errorCode",
    "reason",
    "dismissedAt",
    "dismissReason",
    "supersededByMutationId",
    "replacesMutationId",
  ];
  const lines = [headers.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.clientMutationId,
        row.loanId,
        row.loanReference,
        row.customerName,
        row.amount,
        row.paymentMode,
        row.paymentType,
        row.interestAmount,
        row.principalAmount,
        row.notes,
        row.collectedAtIST,
        row.collectedAt,
        row.status,
        row.retryCount,
        row.errorCode,
        row.reason,
        row.dismissedAt,
        row.dismissReason,
        row.supersededByMutationId,
        row.replacesMutationId,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}
