import {
  clearCachedLoans,
  deleteOfflineDb,
  deleteOfflineSessionRecord,
  encryptExistingCachedLoans,
  getOfflineSessionRecord,
  getOutboxCounts,
  hasExistingOfflineDb,
  putOfflineSessionRecord,
} from "@/lib/offline/db";
import { hashPinWithPbkdf2, validatePinStrength, verifyPinWithPbkdf2 } from "@/lib/offline/pin-crypto";
import { resolveOfflineScope } from "@/lib/offline/scope";
import type { OfflineScope, OfflineScopeInput, OfflineSessionRecord } from "@/lib/offline/types";

export const OFFLINE_MAX_AGE_DAYS = 7;
export const OFFLINE_MAX_AGE_MS = OFFLINE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
export const OFFLINE_INACTIVITY_LOCK_MS = 5 * 60 * 1000;
export const OFFLINE_BACKGROUND_LOCK_MS = 2 * 60 * 1000;
export const MAX_PIN_FAILED_ATTEMPTS = 10;

const ACTIVE_SCOPE_STORAGE_KEY = "gs_offline_active_scope_v1";

/**
 * Escalating brute-force lockout schedule:
 * - Attempts 1..4: immediate retry
 * - Attempt 5: 1 min
 * - Attempt 6: 5 min
 * - Attempt 7: 15 min
 * - Attempt 8: 30 min
 * - Attempt 9: 60 min
 * - Attempt 10+: requires online re-login (never deletes pending outbox rows)
 */
export function computePinLockoutMs(failedAttempts: number): number {
  if (failedAttempts < 5) return 0;
  if (failedAttempts === 5) return 60_000;
  if (failedAttempts === 6) return 5 * 60_000;
  if (failedAttempts === 7) return 15 * 60_000;
  if (failedAttempts === 8) return 30 * 60_000;
  return 60 * 60_000;
}

/**
 * Stores ONLY non-secret routing identifiers (userId, tenantId, isDemo) so `/offline`
 * can locate the last scoped IDB database on cold offline startup.
 * Never persists passwords, JWTs, cookies, or PIN hashes in localStorage.
 */
export function persistNonSecretScopePointer(scopeInput: OfflineScopeInput): void {
  try {
    if (typeof window === "undefined" || !window.localStorage || scopeInput.isDemo) return;
    window.localStorage.setItem(
      ACTIVE_SCOPE_STORAGE_KEY,
      JSON.stringify({
        userId: scopeInput.userId,
        tenantId: scopeInput.tenantId ?? null,
        isDemo: false,
      }),
    );
  } catch {
    // Ignore storage access errors
  }
}

export function readNonSecretScopePointer(): OfflineScopeInput | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const raw = window.localStorage.getItem(ACTIVE_SCOPE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineScopeInput>;
    if (!parsed.userId || typeof parsed.userId !== "string" || parsed.isDemo) return null;
    return {
      userId: parsed.userId,
      tenantId: typeof parsed.tenantId === "string" ? parsed.tenantId : null,
      isDemo: false,
    };
  } catch {
    return null;
  }
}

export function clearNonSecretScopePointer(expectedDbName?: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (expectedDbName) {
      const current = readNonSecretScopePointer();
      if (current && resolveOfflineScope(current).dbName !== expectedDbName) {
        return;
      }
    }
    window.localStorage.removeItem(ACTIVE_SCOPE_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export interface SetupOfflinePinParams {
  scope: OfflineScope;
  userId: string;
  tenantId: string | null;
  role: "CLIENT_OWNER" | "LEGACY_ADMIN";
  name: string;
  pin: string;
  now?: Date;
}

export type SetupOfflinePinResult =
  | { ok: true; session: OfflineSessionRecord; dek: CryptoKey }
  | { ok: false; message: string };

export async function setupOfflinePinSession(
  params: SetupOfflinePinParams,
): Promise<SetupOfflinePinResult> {
  const strength = validatePinStrength(params.pin);
  if (!strength.valid) {
    return { ok: false, message: strength.message };
  }

  const now = params.now ?? new Date();
  const { pinSalt, pinHash, pinParams, dek } = await hashPinWithPbkdf2(params.pin);

  const record: OfflineSessionRecord = {
    key: "current",
    userId: params.userId,
    tenantId: params.tenantId,
    role: params.role,
    name: params.name,
    cachedAt: now.toISOString(),
    lastOnlineVerifiedAt: now.toISOString(),
    offlineExpiresAt: new Date(now.getTime() + OFFLINE_MAX_AGE_MS).toISOString(),
    pinSalt,
    pinHash,
    pinParams,
    failedAttempts: 0,
    lockedUntil: null,
  };

  await putOfflineSessionRecord(params.scope, record);
  await encryptExistingCachedLoans(params.scope, dek).catch(() => 0);
  persistNonSecretScopePointer({
    userId: params.userId,
    tenantId: params.tenantId,
    isDemo: false,
  });

  return { ok: true, session: record, dek };
}

export async function refreshOfflineSessionOnlineVerification(
  scope: OfflineScope,
  now = new Date(),
): Promise<OfflineSessionRecord | null> {
  if (!(await hasExistingOfflineDb(scope))) return null;
  const current = await getOfflineSessionRecord(scope);
  if (!current) return null;

  const updated: OfflineSessionRecord = {
    ...current,
    lastOnlineVerifiedAt: now.toISOString(),
    offlineExpiresAt: new Date(now.getTime() + OFFLINE_MAX_AGE_MS).toISOString(),
    failedAttempts: 0,
    lockedUntil: null,
  };
  await putOfflineSessionRecord(scope, updated);
  persistNonSecretScopePointer({
    userId: updated.userId,
    tenantId: updated.tenantId,
    isDemo: false,
  });
  return updated;
}

export type OfflinePinUnlockResult =
  | { ok: true; session: OfflineSessionRecord; dek: CryptoKey }
  | {
      ok: false;
      reason:
        | "NO_SESSION"
        | "SCOPE_MISMATCH"
        | "OFFLINE_EXPIRED"
        | "REAUTH_REQUIRED"
        | "LOCKED_OUT"
        | "WRONG_PIN";
      message: string;
      failedAttempts: number;
      remainingAttempts: number;
      lockedUntil: number | null;
      retryAfterSeconds: number;
    };

export async function attemptOfflinePinUnlock(
  scope: OfflineScope,
  pin: string,
  now = new Date(),
): Promise<OfflinePinUnlockResult> {
  if (!(await hasExistingOfflineDb(scope))) {
    return {
      ok: false,
      reason: "NO_SESSION",
      message: "No offline PIN is set on this device. Please sign in online.",
      failedAttempts: 0,
      remainingAttempts: MAX_PIN_FAILED_ATTEMPTS,
      lockedUntil: null,
      retryAfterSeconds: 0,
    };
  }

  const session = await getOfflineSessionRecord(scope);
  if (!session) {
    return {
      ok: false,
      reason: "NO_SESSION",
      message: "No offline PIN is set on this device. Please sign in online.",
      failedAttempts: 0,
      remainingAttempts: MAX_PIN_FAILED_ATTEMPTS,
      lockedUntil: null,
      retryAfterSeconds: 0,
    };
  }

  if (session.userId !== scope.userId || (session.tenantId ?? "legacy") !== scope.tenantKey.replace(/^t_/, "")) {
    // Also verify tenant equality explicitly via resolved scope
    const expectedScope = resolveOfflineScope({
      userId: session.userId,
      tenantId: session.tenantId,
      isDemo: false,
    });
    if (expectedScope.dbName !== scope.dbName) {
      return {
        ok: false,
        reason: "SCOPE_MISMATCH",
        message: "Offline session belongs to a different account. Please sign in online.",
        failedAttempts: session.failedAttempts,
        remainingAttempts: 0,
        lockedUntil: null,
        retryAfterSeconds: 0,
      };
    }
  }

  const nowMs = now.getTime();
  const expiresMs = Date.parse(session.offlineExpiresAt);
  if (Number.isNaN(expiresMs) || nowMs > expiresMs) {
    return {
      ok: false,
      reason: "OFFLINE_EXPIRED",
      message: "Offline access expired after 7 days. Please sign in online.",
      failedAttempts: session.failedAttempts,
      remainingAttempts: 0,
      lockedUntil: null,
      retryAfterSeconds: 0,
    };
  }

  if (session.failedAttempts >= MAX_PIN_FAILED_ATTEMPTS) {
    return {
      ok: false,
      reason: "REAUTH_REQUIRED",
      message:
        "Too many failed PIN attempts. Please sign in online to unlock — your pending offline collections are safely preserved.",
      failedAttempts: session.failedAttempts,
      remainingAttempts: 0,
      lockedUntil: session.lockedUntil,
      retryAfterSeconds: 0,
    };
  }

  if (session.lockedUntil && nowMs < session.lockedUntil) {
    const retryAfterSeconds = Math.max(1, Math.ceil((session.lockedUntil - nowMs) / 1000));
    return {
      ok: false,
      reason: "LOCKED_OUT",
      message: `Too many incorrect attempts. Try again in ${retryAfterSeconds}s.`,
      failedAttempts: session.failedAttempts,
      remainingAttempts: Math.max(0, MAX_PIN_FAILED_ATTEMPTS - session.failedAttempts),
      lockedUntil: session.lockedUntil,
      retryAfterSeconds,
    };
  }

  const verified = await verifyPinWithPbkdf2(pin.trim(), session);
  if (verified.ok && verified.dek) {
    const unlockedSession: OfflineSessionRecord = {
      ...session,
      failedAttempts: 0,
      lockedUntil: null,
    };
    await putOfflineSessionRecord(scope, unlockedSession);
    await encryptExistingCachedLoans(scope, verified.dek).catch(() => 0);
    return { ok: true, session: unlockedSession, dek: verified.dek };
  }

  const nextFailures = session.failedAttempts + 1;
  const lockoutMs = computePinLockoutMs(nextFailures);
  const nextLockedUntil = lockoutMs > 0 ? nowMs + lockoutMs : null;

  await putOfflineSessionRecord(scope, {
    ...session,
    failedAttempts: nextFailures,
    lockedUntil: nextLockedUntil,
  });

  if (nextFailures >= MAX_PIN_FAILED_ATTEMPTS) {
    return {
      ok: false,
      reason: "REAUTH_REQUIRED",
      message:
        "Too many failed PIN attempts. Please sign in online to unlock — your pending offline collections are safely preserved.",
      failedAttempts: nextFailures,
      remainingAttempts: 0,
      lockedUntil: nextLockedUntil,
      retryAfterSeconds: 0,
    };
  }

  if (nextLockedUntil) {
    const retryAfterSeconds = Math.max(1, Math.ceil(lockoutMs / 1000));
    return {
      ok: false,
      reason: "LOCKED_OUT",
      message: `Incorrect PIN. Locked for ${Math.ceil(lockoutMs / 60_000)} minute(s).`,
      failedAttempts: nextFailures,
      remainingAttempts: MAX_PIN_FAILED_ATTEMPTS - nextFailures,
      lockedUntil: nextLockedUntil,
      retryAfterSeconds,
    };
  }

  return {
    ok: false,
    reason: "WRONG_PIN",
    message: `Incorrect PIN. ${MAX_PIN_FAILED_ATTEMPTS - nextFailures} attempts remaining before online sign-in is required.`,
    failedAttempts: nextFailures,
    remainingAttempts: MAX_PIN_FAILED_ATTEMPTS - nextFailures,
    lockedUntil: null,
    retryAfterSeconds: 0,
  };
}

/**
 * Explicit sign-out cleanup:
 * - Wipes offline_session, PIN salt/hash, cached_loans, and scope SW caches.
 * - Deliberately preserves PENDING/SYNCING/FAILED outbox rows inside this user's
 *   scoped DB when unsynced/failed items remain so no field collection money is lost.
 * - If zero unsynced/failed entries remain, deletes the entire scoped DB.
 */
export async function wipeOfflineOnLogout(scope: OfflineScope): Promise<{
  keptUnsyncedOutbox: boolean;
  preservedCount: number;
}> {
  clearNonSecretScopePointer(scope.dbName);

  // Clear non-static SW caches or offline dynamic entries if Cache API is available
  try {
    if (typeof globalThis !== "undefined" && "caches" in globalThis && globalThis.caches) {
      const keys = await globalThis.caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.includes(scope.dbName) || key.includes("offline-data"))
          .map((key) => globalThis.caches.delete(key)),
      );
    }
  } catch {
    // Ignore cache API errors
  }

  if (!(await hasExistingOfflineDb(scope))) {
    return { keptUnsyncedOutbox: false, preservedCount: 0 };
  }

  const counts = await getOutboxCounts(scope);
  const preservedCount = counts.totalUnsynced + counts.failed;

  if (preservedCount > 0) {
    await deleteOfflineSessionRecord(scope).catch(() => {});
    await clearCachedLoans(scope).catch(() => {});
    return { keptUnsyncedOutbox: true, preservedCount };
  }

  await deleteOfflineDb(scope);
  return { keptUnsyncedOutbox: false, preservedCount: 0 };
}
