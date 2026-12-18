export type PaymentErrorCode =
  | "VALIDATION_ERROR"
  | "LOAN_NOT_FOUND"
  | "LOAN_WRITTEN_OFF"
  | "LOAN_NOT_ACTIVE"
  | "OVERPAYMENT"
  | "PAYMENT_BEFORE_LOAN_START"
  | "PAYMENT_IN_FUTURE"
  | "IDEMPOTENCY_KEY_REUSED"
  | "TENANT_NOT_WRITABLE"
  | "SESSION_INVALID"
  | "FEATURE_DISABLED"
  | "OFFLINE_MODE_DISABLED"
  | "OFFLINE_PAYMENT_TYPE_NOT_ALLOWED"
  | "RATE_LIMITED"
  | "TRANSIENT_DB_ERROR"
  | "INTERNAL_ERROR";

export type OfflinePaymentStatus = "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "DISMISSED";

export type OfflinePaymentMode = "CASH" | "BANK_TRANSFER" | "UPI" | "OTHER";

export type OfflinePaymentType =
  | "INSTALLMENT"
  | "INTEREST_ONLY"
  | "PRINCIPAL_ONLY"
  | "COMBINED"
  | "FULL_SETTLEMENT";

export interface OfflineScopeInput {
  userId: string;
  tenantId?: string | null;
  isDemo?: boolean;
  demoSessionId?: string | null;
}

export interface OfflineScope {
  dbName: string;
  tenantKey: string;
  userId: string;
  isDemo: boolean;
}

export interface CachedLoanRecord {
  loanId: string;
  loanReference: string;
  customerName: string;
  customerCode: string;
  category: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  outstandingBalance: string;
  installmentAmount: string;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  status: string;
  lastSyncedAt: string;
}

export interface EncryptedCachedLoanRecord {
  loanId: string;
  encrypted: true;
  iv: string;
  ciphertext: string;
  lastSyncedAt: string;
}

export type StoredCachedLoanRecord = CachedLoanRecord | EncryptedCachedLoanRecord;

export interface OfflineSessionRecord {
  key: "current";
  userId: string;
  tenantId: string | null;
  role: "CLIENT_OWNER" | "LEGACY_ADMIN";
  name: string;
  cachedAt: string;
  lastOnlineVerifiedAt: string;
  offlineExpiresAt: string;
  pinSalt: string;
  pinHash: string;
  pinParams: {
    algorithm: "PBKDF2-SHA256";
    iterations: number;
  };
  failedAttempts: number;
  lockedUntil: number | null;
}

export type OfflineSessionValidationCode =
  | "OK"
  | "EXPIRED_JWT"
  | "PASSWORD_RESET"
  | "FORCE_LOGOUT"
  | "CLIENT_SUSPENDED"
  | "MAINTENANCE_MODE"
  | "BILLING_HOLD"
  | "FLAG_DISABLED"
  | "TRANSIENT_DB_ERROR";

export interface OfflineSessionValidationResult {
  ok: boolean;
  reasonCode: OfflineSessionValidationCode;
  errorCode?: PaymentErrorCode;
  offlineEnabled: boolean;
  invalidatePin: boolean;
  needsReauth: boolean;
  message: string;
  serverTime: string;
}

export interface OfflinePaymentRecord {
  clientMutationId: string;
  loanId: string;
  amount: string;
  paymentMode: OfflinePaymentMode;
  paymentType: OfflinePaymentType;
  interestAmount?: string;
  principalAmount?: string;
  notes: string;
  collectedAt: string;
  status: OfflinePaymentStatus;
  retryCount: number;
  nextRetryAt?: number;
  errorMessage: string | null;
  errorCode: PaymentErrorCode | null;
  dismissedAt?: string | null;
  dismissReason?: string | null;
  supersededByMutationId?: string | null;
  replacesMutationId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OutboxCounts {
  pending: number;
  syncing: number;
  failed: number;
  synced: number;
  dismissed: number;
  totalUnsynced: number;
}

export type SubmitWithOutboxResult =
  | {
      ok: true;
      mode: "online";
      provisional: false;
      clientMutationId: string;
      paymentId: string;
      receiptNumber: string;
      duplicate: boolean;
      alreadyProcessed?: boolean;
      completed: boolean;
      outstandingAfter: string;
      message: string;
    }
  | {
      ok: true;
      mode: "offline";
      provisional: true;
      clientMutationId: string;
      message: string;
    }
  | {
      ok: false;
      code?: PaymentErrorCode;
      message: string;
      fieldErrors?: Record<string, string>;
    };
