import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";
import { decryptCachedLoan, encryptCachedLoan, isEncryptedCachedLoanRecord } from "@/lib/offline/pin-crypto";
import { isRetryablePaymentErrorCode } from "@/lib/offline/sync-screen";
import type {
  CachedLoanRecord,
  OfflinePaymentMode,
  OfflinePaymentRecord,
  OfflinePaymentStatus,
  OfflinePaymentType,
  OfflineScope,
  OfflineSessionRecord,
  OutboxCounts,
  PaymentErrorCode,
  StoredCachedLoanRecord,
} from "@/lib/offline/types";

export const OFFLINE_DB_VERSION = 4;

export interface OfflineFeatureFlagMeta {
  key: "feature_flag";
  offlineEnabled: boolean;
  updatedAt: string;
}

export interface OfflineStoragePersistenceMeta {
  key: "storage_persistence";
  persisted: boolean;
  checkedAt: string;
}

export type OfflineMetaRecord = OfflineFeatureFlagMeta | OfflineStoragePersistenceMeta;

interface OfflineDbSchema extends DBSchema {
  cached_loans: {
    key: string;
    value: StoredCachedLoanRecord;
  };
  offline_payments: {
    key: string;
    value: OfflinePaymentRecord;
    indexes: {
      status: OfflinePaymentStatus;
      loanId: string;
      collectedAt: string;
    };
  };
  meta: {
    key: string;
    value: OfflineMetaRecord;
  };
  offline_session: {
    key: string;
    value: OfflineSessionRecord;
  };
}

const dbConnections = new Map<string, Promise<IDBPDatabase<OfflineDbSchema>>>();

function hasIndexedDb(): boolean {
  return typeof globalThis !== "undefined" && typeof globalThis.indexedDB !== "undefined";
}

function dbPresenceStorageKey(dbName: string): string {
  return `gs_offline_db_exists:${dbName}`;
}

function markDbPresenceHint(dbName: string, present: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (present) {
      window.localStorage.setItem(dbPresenceStorageKey(dbName), "1");
    } else {
      window.localStorage.removeItem(dbPresenceStorageKey(dbName));
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

/**
 * Safe non-creating IndexedDB existence probe for browsers where `indexedDB.databases()`
 * is unavailable and the localStorage hint is missing.
 *
 * Calls `indexedDB.open(dbName)` without a version number:
 * - If the DB does NOT exist (`onupgradeneeded` fires with `oldVersion === 0`), we abort
 *   the `versionchange` transaction immediately (`tx.abort()`), which per IndexedDB spec
 *   cancels DB creation without leaving an empty orphan database.
 * - If the DB DOES exist (`oldVersion >= 1`), `onupgradeneeded` does not fire; `onsuccess`
 *   closes the handle without mutating schema/data and returns `true`.
 */
async function probeOfflineDbExistsWithoutCreate(dbName: string): Promise<boolean> {
  if (!hasIndexedDb()) return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let abortedBecauseMissing = false;
    const finish = (exists: boolean) => {
      if (settled) return;
      settled = true;
      resolve(exists);
    };

    try {
      const req = globalThis.indexedDB.open(dbName);
      req.onupgradeneeded = (event) => {
        if (event.oldVersion === 0) {
          abortedBecauseMissing = true;
          try {
            req.transaction?.abort();
          } catch {
            // Ignore abort errors
          }
          finish(false);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          db.close();
        } catch {
          // Ignore close errors
        }
        if (abortedBecauseMissing) {
          finish(false);
          return;
        }
        markDbPresenceHint(dbName, true);
        finish(true);
      };
      req.onerror = () => {
        finish(false);
      };
      req.onblocked = () => {
        // An active connection already exists in another tab/context -> DB exists.
        finish(!abortedBecauseMissing);
      };
    } catch {
      finish(false);
    }
  });
}

/**
 * Checks whether a scoped IndexedDB database already exists WITHOUT creating an orphan DB.
 * Used to guarantee we never create an IndexedDB database for tenants that have never had Offline Mode enabled.
 */
export async function hasExistingOfflineDb(scope: OfflineScope): Promise<boolean> {
  if (!hasIndexedDb()) return false;
  if (dbConnections.has(scope.dbName)) return true;

  try {
    if (typeof globalThis.indexedDB.databases === "function") {
      const dbs = await globalThis.indexedDB.databases();
      if (dbs.some((entry) => entry.name === scope.dbName)) {
        return true;
      }
      return false;
    }
  } catch {
    // Fall back when indexedDB.databases() is unavailable or blocked.
  }

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      if (window.localStorage.getItem(dbPresenceStorageKey(scope.dbName)) === "1") {
        return true;
      }
    }
  } catch {
    // Ignore storage errors and fall through to safe IDB abort-on-create probe.
  }

  return probeOfflineDbExistsWithoutCreate(scope.dbName);
}

export async function openOfflineDb(scope: OfflineScope): Promise<IDBPDatabase<OfflineDbSchema>> {
  if (!hasIndexedDb()) {
    throw new Error("IndexedDB is unavailable in this environment.");
  }

  const existing = dbConnections.get(scope.dbName);
  if (existing) {
    return existing;
  }

  const opening = openDB<OfflineDbSchema>(scope.dbName, OFFLINE_DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        if (!db.objectStoreNames.contains("cached_loans")) {
          db.createObjectStore("cached_loans", { keyPath: "loanId" });
        }
        if (!db.objectStoreNames.contains("offline_payments")) {
          const store = db.createObjectStore("offline_payments", { keyPath: "clientMutationId" });
          store.createIndex("status", "status", { unique: false });
          store.createIndex("loanId", "loanId", { unique: false });
          store.createIndex("collectedAt", "collectedAt", { unique: false });
        }
      }
      if (oldVersion < 2) {
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "key" });
        }
      }
      if (oldVersion < 3) {
        if (!db.objectStoreNames.contains("offline_session")) {
          db.createObjectStore("offline_session", { keyPath: "key" });
        }
      }
      if (oldVersion < 4) {
        // Phase 3 supports DISMISSED status + supersededByMutationId links on offline_payments.
        // Existing v1-v3 records (outbox, meta, offline_session, encrypted cached_loans) are preserved intact.
        if (!db.objectStoreNames.contains("offline_payments")) {
          const store = db.createObjectStore("offline_payments", { keyPath: "clientMutationId" });
          store.createIndex("status", "status", { unique: false });
          store.createIndex("loanId", "loanId", { unique: false });
          store.createIndex("collectedAt", "collectedAt", { unique: false });
        }
      }
    },
    terminated() {
      dbConnections.delete(scope.dbName);
    },
  })
    .then((db) => {
      markDbPresenceHint(scope.dbName, true);
      return db;
    })
    .catch((err) => {
      dbConnections.delete(scope.dbName);
      throw err;
    });

  dbConnections.set(scope.dbName, opening);
  return opening;
}

export async function deleteOfflineDb(scope: OfflineScope): Promise<void> {
  await closeOfflineDb(scope);
  markDbPresenceHint(scope.dbName, false);
  if (!hasIndexedDb()) return;
  await deleteDB(scope.dbName);
}

export async function closeOfflineDb(scope: OfflineScope): Promise<void> {
  const pending = dbConnections.get(scope.dbName);
  if (!pending) return;
  dbConnections.delete(scope.dbName);
  try {
    const db = await pending;
    db.close();
  } catch {
    // Ignore close errors if opening failed
  }
}

export async function closeAllOfflineDbs(): Promise<void> {
  const entries = Array.from(dbConnections.entries());
  dbConnections.clear();
  for (const [, pending] of entries) {
    try {
      const db = await pending;
      db.close();
    } catch {
      // Ignore
    }
  }
}

export interface EnqueueOfflinePaymentInput {
  clientMutationId: string;
  loanId: string;
  amount: string;
  paymentMode: OfflinePaymentMode;
  paymentType: OfflinePaymentType;
  interestAmount?: string;
  principalAmount?: string;
  notes?: string;
  collectedAt: string;
}

export async function enqueueOfflinePayment(
  scope: OfflineScope,
  input: EnqueueOfflinePaymentInput,
): Promise<OfflinePaymentRecord> {
  const db = await openOfflineDb(scope);
  const existing = await db.get("offline_payments", input.clientMutationId);
  if (existing) {
    return existing;
  }

  const nowIso = new Date().toISOString();
  const record: OfflinePaymentRecord = {
    clientMutationId: input.clientMutationId,
    loanId: input.loanId,
    amount: input.amount,
    paymentMode: input.paymentMode,
    paymentType: input.paymentType,
    ...(input.interestAmount !== undefined ? { interestAmount: input.interestAmount } : {}),
    ...(input.principalAmount !== undefined ? { principalAmount: input.principalAmount } : {}),
    notes: input.notes ?? "",
    collectedAt: input.collectedAt,
    status: "PENDING",
    retryCount: 0,
    errorMessage: null,
    errorCode: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await db.put("offline_payments", record);
  return record;
}

export async function getOfflinePayment(
  scope: OfflineScope,
  clientMutationId: string,
): Promise<OfflinePaymentRecord | undefined> {
  const db = await openOfflineDb(scope);
  return db.get("offline_payments", clientMutationId);
}

export async function listOfflinePaymentsByStatus(
  scope: OfflineScope,
  statuses: OfflinePaymentStatus | OfflinePaymentStatus[],
): Promise<OfflinePaymentRecord[]> {
  const db = await openOfflineDb(scope);
  const wanted = Array.isArray(statuses) ? statuses : [statuses];
  const results: OfflinePaymentRecord[] = [];
  for (const st of wanted) {
    const rows = await db.getAllFromIndex("offline_payments", "status", st);
    results.push(...rows);
  }
  return results.sort((a, b) => {
    const c = a.collectedAt.localeCompare(b.collectedAt);
    return c !== 0 ? c : a.createdAt.localeCompare(b.createdAt);
  });
}

export async function listAllOfflinePayments(scope: OfflineScope): Promise<OfflinePaymentRecord[]> {
  const db = await openOfflineDb(scope);
  const all = await db.getAll("offline_payments");
  return all.sort((a, b) => {
    const c = a.collectedAt.localeCompare(b.collectedAt);
    return c !== 0 ? c : a.createdAt.localeCompare(b.createdAt);
  });
}

export async function listPendingOfflinePaymentsForLoan(
  scope: OfflineScope,
  loanId: string,
): Promise<OfflinePaymentRecord[]> {
  const db = await openOfflineDb(scope);
  const rows = await db.getAllFromIndex("offline_payments", "loanId", loanId);
  return rows.filter((r) => r.status === "PENDING" || r.status === "SYNCING");
}

export async function markOfflinePaymentSyncing(
  scope: OfflineScope,
  clientMutationId: string,
): Promise<OfflinePaymentRecord | null> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const current = await tx.store.get(clientMutationId);
  if (!current) {
    await tx.done;
    return null;
  }
  const updated: OfflinePaymentRecord = {
    ...current,
    status: "SYNCING",
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function markOfflinePaymentSynced(
  scope: OfflineScope,
  clientMutationId: string,
): Promise<OfflinePaymentRecord | null> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const current = await tx.store.get(clientMutationId);
  if (!current) {
    await tx.done;
    return null;
  }
  const updated: OfflinePaymentRecord = {
    ...current,
    status: "SYNCED",
    errorMessage: null,
    errorCode: null,
    nextRetryAt: undefined,
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function markOfflinePaymentFailed(
  scope: OfflineScope,
  clientMutationId: string,
  opts: {
    errorCode: PaymentErrorCode | null;
    errorMessage: string;
    retryable?: boolean;
    nextRetryAt?: number;
  },
): Promise<OfflinePaymentRecord | null> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const current = await tx.store.get(clientMutationId);
  if (!current) {
    await tx.done;
    return null;
  }
  const retryable = Boolean(opts.retryable);
  const updated: OfflinePaymentRecord = {
    ...current,
    status: retryable ? "PENDING" : "FAILED",
    retryCount: retryable ? current.retryCount + 1 : current.retryCount,
    nextRetryAt: retryable ? opts.nextRetryAt : undefined,
    errorCode: opts.errorCode,
    errorMessage: opts.errorMessage,
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function incrementOfflinePaymentRetry(
  scope: OfflineScope,
  clientMutationId: string,
  opts: {
    errorCode?: PaymentErrorCode | null;
    errorMessage?: string | null;
    nextRetryAt?: number;
  } = {},
): Promise<OfflinePaymentRecord | null> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const current = await tx.store.get(clientMutationId);
  if (!current) {
    await tx.done;
    return null;
  }
  const updated: OfflinePaymentRecord = {
    ...current,
    status: "PENDING",
    retryCount: current.retryCount + 1,
    nextRetryAt: opts.nextRetryAt,
    errorCode: opts.errorCode ?? current.errorCode,
    errorMessage: opts.errorMessage ?? current.errorMessage,
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

/**
 * Startup recovery: any entry left in `SYNCING` (e.g. tab closed mid-request)
 * is reset to `PENDING` so it will be re-attempted safely via idempotency.
 */
export async function resetStuckSyncingPayments(scope: OfflineScope): Promise<number> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const stuck = await tx.store.index("status").getAll("SYNCING");
  if (stuck.length === 0) {
    await tx.done;
    return 0;
  }
  const nowIso = new Date().toISOString();
  for (const row of stuck) {
    await tx.store.put({
      ...row,
      status: "PENDING",
      updatedAt: nowIso,
    });
  }
  await tx.done;
  return stuck.length;
}

export async function getOutboxCounts(scope: OfflineScope): Promise<OutboxCounts> {
  const db = await openOfflineDb(scope);
  const all = await db.getAll("offline_payments");
  let pending = 0;
  let syncing = 0;
  let failed = 0;
  let synced = 0;
  let dismissed = 0;
  for (const row of all) {
    if (row.status === "PENDING") pending += 1;
    else if (row.status === "SYNCING") syncing += 1;
    else if (row.status === "FAILED") failed += 1;
    else if (row.status === "SYNCED") synced += 1;
    else if (row.status === "DISMISSED") dismissed += 1;
  }
  return {
    pending,
    syncing,
    failed,
    synced,
    dismissed,
    totalUnsynced: pending + syncing,
  };
}

export async function countPendingOfflinePayments(scope: OfflineScope): Promise<number> {
  const counts = await getOutboxCounts(scope);
  return counts.totalUnsynced;
}

export async function pruneOldSyncedPayments(
  scope: OfflineScope,
  keepDays = 7,
  now = new Date(),
): Promise<number> {
  const db = await openOfflineDb(scope);
  const cutoffMs = now.getTime() - keepDays * 24 * 60 * 60 * 1000;
  const tx = db.transaction("offline_payments", "readwrite");
  const synced = await tx.store.index("status").getAll("SYNCED");
  let pruned = 0;
  for (const row of synced) {
    if (keepDays <= 0) {
      await tx.store.delete(row.clientMutationId);
      pruned += 1;
      continue;
    }
    const updatedMs = Date.parse(row.updatedAt);
    if (!Number.isNaN(updatedMs) && updatedMs < cutoffMs) {
      await tx.store.delete(row.clientMutationId);
      pruned += 1;
    }
  }
  await tx.done;
  return pruned;
}

export async function clearCachedLoans(scope: OfflineScope): Promise<void> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("cached_loans", "readwrite");
  await tx.store.clear();
  await tx.done;
}

export async function getOfflineFeatureFlagMeta(
  scope: OfflineScope,
): Promise<OfflineFeatureFlagMeta | undefined> {
  const db = await openOfflineDb(scope);
  const rec = await db.get("meta", "feature_flag");
  return rec && rec.key === "feature_flag" ? rec : undefined;
}

export async function setOfflineFeatureFlagMeta(
  scope: OfflineScope,
  offlineEnabled: boolean,
  updatedAt = new Date().toISOString(),
): Promise<OfflineFeatureFlagMeta> {
  const db = await openOfflineDb(scope);
  const record: OfflineFeatureFlagMeta = {
    key: "feature_flag",
    offlineEnabled,
    updatedAt,
  };
  await db.put("meta", record);
  return record;
}

export async function getOfflineStoragePersistenceMeta(
  scope: OfflineScope,
): Promise<OfflineStoragePersistenceMeta | undefined> {
  const db = await openOfflineDb(scope);
  const rec = await db.get("meta", "storage_persistence");
  return rec && rec.key === "storage_persistence" ? rec : undefined;
}

export async function setOfflineStoragePersistenceMeta(
  scope: OfflineScope,
  persisted: boolean,
  checkedAt = new Date().toISOString(),
): Promise<OfflineStoragePersistenceMeta> {
  const db = await openOfflineDb(scope);
  const record: OfflineStoragePersistenceMeta = {
    key: "storage_persistence",
    persisted,
    checkedAt,
  };
  await db.put("meta", record);
  return record;
}

/**
 * Drain-only cleanup: when Offline Mode is disabled, purge cached_loans and prune
 * SYNCED records ONLY once no PENDING, SYNCING, FAILED, or DISMISSED rows remain.
 */
export async function purgeDrainedOfflineScope(scope: OfflineScope): Promise<{
  purged: boolean;
  counts: OutboxCounts;
}> {
  if (!(await hasExistingOfflineDb(scope))) {
    return {
      purged: false,
      counts: { pending: 0, syncing: 0, failed: 0, synced: 0, dismissed: 0, totalUnsynced: 0 },
    };
  }
  const counts = await getOutboxCounts(scope);
  if (counts.pending > 0 || counts.syncing > 0 || counts.failed > 0 || counts.dismissed > 0) {
    return { purged: false, counts };
  }
  await clearCachedLoans(scope);
  await pruneOldSyncedPayments(scope, 0);
  await deleteOfflineDb(scope);
  return {
    purged: true,
    counts: { pending: 0, syncing: 0, failed: 0, synced: 0, dismissed: 0, totalUnsynced: 0 },
  };
}

export async function retrySingleOfflinePayment(
  scope: OfflineScope,
  clientMutationId: string,
): Promise<OfflinePaymentRecord | null> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const current = await tx.store.get(clientMutationId);
  if (!current || (current.status !== "FAILED" && current.status !== "PENDING")) {
    await tx.done;
    return null;
  }
  const updated: OfflinePaymentRecord = {
    ...current,
    status: "PENDING",
    retryCount: 0,
    nextRetryAt: undefined,
    errorCode: null,
    errorMessage: null,
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function retryAllRetryableOfflinePayments(scope: OfflineScope): Promise<number> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const all = await tx.store.getAll();
  const nowIso = new Date().toISOString();
  let count = 0;
  for (const row of all) {
    const isRetryableFailed = row.status === "FAILED" && isRetryablePaymentErrorCode(row.errorCode);
    const isBackoffPending = row.status === "PENDING" && Boolean(row.nextRetryAt);
    if (isRetryableFailed || isBackoffPending) {
      await tx.store.put({
        ...row,
        status: "PENDING",
        nextRetryAt: undefined,
        errorCode: null,
        errorMessage: null,
        updatedAt: nowIso,
      });
      count += 1;
    }
  }
  await tx.done;
  return count;
}

export async function dismissOfflinePayment(
  scope: OfflineScope,
  clientMutationId: string,
  reason = "Manually reconciled offline collection",
): Promise<OfflinePaymentRecord | null> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const current = await tx.store.get(clientMutationId);
  if (!current || current.status !== "FAILED") {
    await tx.done;
    return null;
  }
  const nowIso = new Date().toISOString();
  const updated: OfflinePaymentRecord = {
    ...current,
    status: "DISMISSED",
    dismissedAt: nowIso,
    dismissReason: reason.trim() || "Manually reconciled offline collection",
    updatedAt: nowIso,
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export async function editAndResubmitOfflinePayment(
  scope: OfflineScope,
  originalMutationId: string,
  patch: {
    amount: string;
    paymentMode: OfflinePaymentMode;
    paymentType?: OfflinePaymentType;
    interestAmount?: string;
    principalAmount?: string;
    notes?: string;
  },
  newMutationId?: string,
): Promise<{ ok: true; original: OfflinePaymentRecord; replacement: OfflinePaymentRecord } | { ok: false; message: string }> {
  const db = await openOfflineDb(scope);
  const tx = db.transaction("offline_payments", "readwrite");
  const original = await tx.store.get(originalMutationId);
  if (!original) {
    await tx.done;
    return { ok: false, message: "Original entry not found." };
  }
  if (original.status !== "FAILED") {
    await tx.done;
    return { ok: false, message: "Only failed entries can be edited and resubmitted." };
  }

  const nextId =
    newMutationId?.trim() ||
    (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `mut-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

  const nowIso = new Date().toISOString();
  const nextPaymentType = patch.paymentType ?? original.paymentType;
  const replacement: OfflinePaymentRecord = {
    clientMutationId: nextId,
    loanId: original.loanId,
    amount: patch.amount,
    paymentMode: patch.paymentMode,
    paymentType: nextPaymentType,
    ...(patch.interestAmount !== undefined
      ? { interestAmount: patch.interestAmount }
      : original.interestAmount !== undefined
        ? { interestAmount: original.interestAmount }
        : {}),
    ...(patch.principalAmount !== undefined
      ? { principalAmount: patch.principalAmount }
      : original.principalAmount !== undefined
        ? { principalAmount: original.principalAmount }
        : {}),
    notes: patch.notes ?? original.notes,
    collectedAt: original.collectedAt,
    status: "PENDING",
    retryCount: 0,
    errorCode: null,
    errorMessage: null,
    replacesMutationId: original.clientMutationId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const dismissedOriginal: OfflinePaymentRecord = {
    ...original,
    status: "DISMISSED",
    dismissedAt: nowIso,
    dismissReason: `Edited and resubmitted as ${nextId}`,
    supersededByMutationId: nextId,
    updatedAt: nowIso,
  };

  await tx.store.put(replacement);
  await tx.store.put(dismissedOriginal);
  await tx.done;

  return { ok: true, original: dismissedOriginal, replacement };
}

export async function replaceCachedLoans(
  scope: OfflineScope,
  loans: CachedLoanRecord[],
  dek: CryptoKey | null = null,
): Promise<void> {
  const prepared: StoredCachedLoanRecord[] = dek
    ? await Promise.all(loans.map((loan) => encryptCachedLoan(loan, dek)))
    : loans;
  const db = await openOfflineDb(scope);
  const tx = db.transaction("cached_loans", "readwrite");
  await tx.store.clear();
  for (const row of prepared) {
    await tx.store.put(row);
  }
  await tx.done;
}

export async function encryptExistingCachedLoans(
  scope: OfflineScope,
  dek: CryptoKey,
): Promise<number> {
  const db = await openOfflineDb(scope);
  const all = await db.getAll("cached_loans");
  const plaintextRows = all.filter((row): row is CachedLoanRecord => !isEncryptedCachedLoanRecord(row));
  if (plaintextRows.length === 0) return 0;
  const encryptedRows = await Promise.all(plaintextRows.map((row) => encryptCachedLoan(row, dek)));
  const tx = db.transaction("cached_loans", "readwrite");
  for (const row of encryptedRows) {
    await tx.store.put(row);
  }
  await tx.done;
  return encryptedRows.length;
}

export async function listRawCachedLoans(scope: OfflineScope): Promise<StoredCachedLoanRecord[]> {
  const db = await openOfflineDb(scope);
  return db.getAll("cached_loans");
}

export async function listCachedLoans(
  scope: OfflineScope,
  dek: CryptoKey | null = null,
): Promise<CachedLoanRecord[]> {
  const rows = await listRawCachedLoans(scope);
  const out: CachedLoanRecord[] = [];
  for (const row of rows) {
    const decrypted = await decryptCachedLoan(row, dek);
    if (decrypted) out.push(decrypted);
  }
  return out;
}

export async function getCachedLoan(
  scope: OfflineScope,
  loanId: string,
  dek: CryptoKey | null = null,
): Promise<CachedLoanRecord | undefined> {
  const db = await openOfflineDb(scope);
  const row = await db.get("cached_loans", loanId);
  if (!row) return undefined;
  return (await decryptCachedLoan(row, dek)) ?? undefined;
}

export async function refreshCachedLoans(
  scope: OfflineScope,
  fetcher: () => Promise<{ ok: true; loans: CachedLoanRecord[] } | { ok: false; message?: string }>,
  dek: CryptoKey | null = null,
): Promise<CachedLoanRecord[] | null> {
  const res = await fetcher();
  if (!res.ok) return null;
  await replaceCachedLoans(scope, res.loans, dek);
  return res.loans;
}

export async function getOfflineSessionRecord(
  scope: OfflineScope,
): Promise<OfflineSessionRecord | undefined> {
  const db = await openOfflineDb(scope);
  return db.get("offline_session", "current");
}

export async function putOfflineSessionRecord(
  scope: OfflineScope,
  record: OfflineSessionRecord,
): Promise<OfflineSessionRecord> {
  const db = await openOfflineDb(scope);
  await db.put("offline_session", record);
  return record;
}

export async function deleteOfflineSessionRecord(scope: OfflineScope): Promise<void> {
  const db = await openOfflineDb(scope);
  await db.delete("offline_session", "current");
}
