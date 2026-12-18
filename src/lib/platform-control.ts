import { createHash, randomUUID } from "node:crypto";
import { getControlPrisma, isControlDbConfigured } from "@/lib/control-db";
import { sanitizeLogMessage } from "@/lib/errors";
import { sanitizeText } from "@/lib/security";

export type BroadcastSeverity = "INFO" | "MAINTENANCE" | "FEATURE_UPDATE";
export type HealthStatus = "HEALTHY" | "SLOW" | "OFFLINE" | "UNKNOWN";
export type RunVatiFrequency = "DAILY" | "WEEKLY" | "MONTHLY";

export interface GlobalBroadcastBanner {
  active: boolean;
  severity: BroadcastSeverity;
  message: string;
  expiresAt: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface ClientControlConfig {
  displayNameOverride?: string | null;
  maintenanceMode: boolean;
  maintenanceNotice: string;
  billingHold: boolean;
  subscriptionExpiresAt: string | null;
  forceLogoutBefore: number | null;
  enableThavanai?: boolean;
  enableMonthlyVatti?: boolean;
  enableWeeklyRunVati?: boolean;
  smartVoiceEnabled?: boolean;
  enableCapitalLedger: boolean;
  /** Admin gate: expose per-day Run Vati rate + paid/pending day tracking. */
  runVatiFlexibleDays: boolean;
  /** Admin gate: display everyday spoken Tamil sub-labels beneath English UI terms. */
  tamilHelperLabels: boolean;
  /** Super-admin gate: allow field collection offline outbox queue for this client. */
  enableOfflineMode: boolean;
  allowedRunVatiFrequencies: RunVatiFrequency[];
  defaultInterestRate: string;
  quickFillAmounts: number[];
  lastDbRotatedAt: string | null;
}

export interface ClientHealthSnapshot {
  status: HealthStatus;
  latencyMs: number | null;
  checkedAt: string | null;
  usedBytes: number | null;
  customerCount: number | null;
  activeLoanCount: number | null;
  paymentCount: number | null;
  businessName?: string | null;
  errorSummary: string | null;
}

export interface ClientErrorLogEntry {
  id: string;
  timestamp: string;
  routeOrAction: string;
  message: string;
}

export interface PlatformAdminActivityEntry {
  id: string;
  actorEmail: string;
  actorName: string;
  targetClientId: string | null;
  targetClientName: string;
  action: string;
  summary: string;
  timestamp: string;
}

export interface DbConnectionTestProof {
  urlHash: string;
  testedAt: number;
  latencyMs: number;
  hostMasked: string;
}

export const NEON_STORAGE_LIMIT_MB = 512;
export const MAX_CLIENT_ERROR_LOGS = 5;
export const MAX_ADMIN_ACTIVITY_LOGS = 25;
export const DB_TEST_PROOF_TTL_MS = 10 * 60_000;
export const PRIMARY_VIRTUAL_CLIENT_ID = "__primary__";

export function resolveTenantControlScopeKey(ctx?: {
  clientId?: string | null;
  isDemo?: boolean;
}): string | null {
  if (ctx?.isDemo) return null;
  if (ctx?.clientId) return ctx.clientId;
  return PRIMARY_VIRTUAL_CLIENT_ID;
}

export const DEFAULT_BROADCAST_BANNER: GlobalBroadcastBanner = {
  active: false,
  severity: "INFO",
  message: "",
  expiresAt: null,
  updatedAt: null,
  updatedBy: null,
};

export const DEFAULT_CLIENT_CONTROL: ClientControlConfig = {
  displayNameOverride: null,
  maintenanceMode: false,
  maintenanceNotice: "Scheduled maintenance is in progress. Please check back in a few minutes.",
  billingHold: false,
  subscriptionExpiresAt: null,
  forceLogoutBefore: null,
  enableThavanai: true,
  enableMonthlyVatti: true,
  enableWeeklyRunVati: true,
  smartVoiceEnabled: false,
  enableCapitalLedger: false,
  runVatiFlexibleDays: false,
  tamilHelperLabels: false,
  enableOfflineMode: false,
  allowedRunVatiFrequencies: ["DAILY", "WEEKLY", "MONTHLY"],
  defaultInterestRate: "2.00",
  quickFillAmounts: [10000, 20000, 30000],
  lastDbRotatedAt: null,
};

export const DEFAULT_CLIENT_HEALTH: ClientHealthSnapshot = {
  status: "UNKNOWN",
  latencyMs: null,
  checkedAt: null,
  usedBytes: null,
  customerCount: null,
  activeLoanCount: null,
  paymentCount: null,
  businessName: null,
  errorSummary: null,
};

export const DEFAULT_PRIMARY_BUSINESS_NAME = "Siva Thul Finance";

export function resolvePrimaryDisplayName(
  override: string | null | undefined,
  dbBusinessName: string | null | undefined,
): string {
  const cleanOverride = override ? sanitizeText(override).trim() : "";
  if (cleanOverride) return cleanOverride;
  const cleanDbName = dbBusinessName ? sanitizeText(dbBusinessName).trim() : "";
  if (cleanDbName) return cleanDbName;
  return DEFAULT_PRIMARY_BUSINESS_NAME;
}

// --- Pure Helper Functions ---

export function classifyHealthLatency(latencyMs: number | null, ok: boolean): HealthStatus {
  if (!ok || latencyMs === null || !Number.isFinite(latencyMs)) return "OFFLINE";
  if (latencyMs >= 800) return "SLOW";
  return "HEALTHY";
}

export function formatNeonStorageMb(bytes: number | bigint | null | undefined): {
  usedMb: number;
  limitMb: number;
  percent: number;
  label: string;
} {
  const numericBytes = typeof bytes === "bigint" ? Number(bytes) : (bytes ?? 0);
  const safeBytes = Number.isFinite(numericBytes) && numericBytes > 0 ? numericBytes : 0;
  const usedMb = Math.round((safeBytes / (1024 * 1024)) * 10) / 10;
  const percent = Math.min(100, Math.max(0, Math.round((usedMb / NEON_STORAGE_LIMIT_MB) * 100)));
  return {
    usedMb,
    limitMb: NEON_STORAGE_LIMIT_MB,
    percent,
    label: `${usedMb.toFixed(1)} MB / ${NEON_STORAGE_LIMIT_MB} MB`,
  };
}

export function maskDatabaseHost(host: string | null | undefined): string {
  const trimmed = host?.trim() ?? "";
  if (!trimmed) return "ep-****.neon.tech";
  const parts = trimmed.split(".");
  if (parts.length <= 1) return `${trimmed.slice(0, 3)}****`;
  const prefix = parts[0].startsWith("ep-") ? "ep-****" : `${parts[0].slice(0, 3)}****`;
  const tail = parts.slice(-2).join(".");
  return `${prefix}.${tail}`;
}

export function maskDatabaseUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl) return "postgresql://****:****@ep-****.neon.tech/neondb?sslmode=require";
  try {
    const parsed = new URL(rawUrl);
    const maskedHost = maskDatabaseHost(parsed.hostname);
    const dbName = parsed.pathname.replace(/^\/+/, "") || "neondb";
    const schema = parsed.searchParams.get("schema")?.trim();
    return `postgresql://****:****@${maskedHost}/${dbName}${schema ? `?schema=${schema}&sslmode=require` : "?sslmode=require"}`;
  } catch {
    return "postgresql://****:****@ep-****.neon.tech/neondb?sslmode=require";
  }
}

export function isBroadcastActive(banner: GlobalBroadcastBanner, now = new Date()): boolean {
  if (!banner.active || !banner.message.trim()) return false;
  if (banner.expiresAt) {
    const exp = new Date(banner.expiresAt);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() <= now.getTime()) {
      return false;
    }
  }
  return true;
}

export function computeSubscriptionStatus(
  control: Pick<ClientControlConfig, "billingHold" | "subscriptionExpiresAt">,
  now = new Date(),
): {
  status: "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "BILLING_HOLD";
  daysLeft: number | null;
  label: string;
} {
  if (control.billingHold) {
    return { status: "BILLING_HOLD", daysLeft: null, label: "Billing Hold" };
  }
  if (!control.subscriptionExpiresAt) {
    return { status: "ACTIVE", daysLeft: null, label: "Active" };
  }
  const exp = new Date(control.subscriptionExpiresAt);
  if (Number.isNaN(exp.getTime())) {
    return { status: "ACTIVE", daysLeft: null, label: "Active" };
  }
  const diffMs = exp.getTime() - now.getTime();
  const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (daysLeft <= 0) {
    return { status: "EXPIRED", daysLeft: 0, label: "Expired" };
  }
  if (daysLeft <= 7) {
    return { status: "EXPIRING_SOON", daysLeft, label: `Expiring • ${daysLeft}d left` };
  }
  return { status: "ACTIVE", daysLeft, label: `Active • ${daysLeft}d left` };
}

export function appendToErrorRingBuffer(
  existing: ClientErrorLogEntry[],
  entry: Omit<ClientErrorLogEntry, "id" | "timestamp">,
  now = new Date(),
): ClientErrorLogEntry[] {
  const next: ClientErrorLogEntry = {
    id: randomUUID().slice(0, 12),
    timestamp: now.toISOString(),
    routeOrAction: sanitizeText(entry.routeOrAction).slice(0, 80) || "server",
    message: sanitizeText(sanitizeLogMessage(entry.message)).slice(0, 240) || "Unexpected error",
  };
  return [next, ...existing].slice(0, MAX_CLIENT_ERROR_LOGS);
}

export function appendToAdminAuditTrail(
  existing: PlatformAdminActivityEntry[],
  entry: Omit<PlatformAdminActivityEntry, "id" | "timestamp">,
  now = new Date(),
): PlatformAdminActivityEntry[] {
  const next: PlatformAdminActivityEntry = {
    id: randomUUID().slice(0, 12),
    timestamp: now.toISOString(),
    actorEmail: sanitizeText(entry.actorEmail).slice(0, 160),
    actorName: sanitizeText(entry.actorName).slice(0, 120),
    targetClientId: entry.targetClientId,
    targetClientName: sanitizeText(entry.targetClientName).slice(0, 120),
    action: sanitizeText(entry.action).slice(0, 60),
    summary: sanitizeText(entry.summary).slice(0, 260),
  };
  return [next, ...existing].slice(0, MAX_ADMIN_ACTIVITY_LOGS);
}

export function hashDbUrlForProof(normalizedUrl: string): string {
  return createHash("sha256").update(normalizedUrl).digest("hex");
}

// --- Control DB / Memory Store ---

const STORE_TTL_MS = 10_000;

interface CacheItem {
  value: unknown;
  cachedAt: number;
}

const globalForPlatformControl = globalThis as unknown as {
  platformControlMemory?: Map<string, unknown>;
  platformControlCache?: Map<string, CacheItem>;
  platformControlTableReady?: Promise<void>;
};

function getMemoryStore(): Map<string, unknown> {
  if (!globalForPlatformControl.platformControlMemory) {
    globalForPlatformControl.platformControlMemory = new Map<string, unknown>();
  }
  return globalForPlatformControl.platformControlMemory;
}

function getCacheStore(): Map<string, CacheItem> {
  if (!globalForPlatformControl.platformControlCache) {
    globalForPlatformControl.platformControlCache = new Map<string, CacheItem>();
  }
  return globalForPlatformControl.platformControlCache;
}

export function resetPlatformControlMemoryStore(): void {
  getMemoryStore().clear();
  getCacheStore().clear();
  globalForPlatformControl.platformControlTableReady = undefined;
}

function canUseControlDbPersistence(): boolean {
  return process.env.NODE_ENV !== "test" && isControlDbConfigured();
}

/**
 * Runs the control-table DDL at most once per process. Caching the promise (not
 * a boolean set after the await) also collapses concurrent first requests into a
 * single CREATE TABLE instead of racing several of them. A failed attempt is
 * cleared so the next request can retry.
 */
async function ensureControlConfigTable(): Promise<void> {
  if (!globalForPlatformControl.platformControlTableReady) {
    const attempt = (async () => {
      const control = getControlPrisma();
      await control.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS public."_platform_control_config" (
          "key" TEXT PRIMARY KEY,
          "value_json" JSONB NOT NULL,
          "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `);
    })().catch((error: unknown) => {
      globalForPlatformControl.platformControlTableReady = undefined;
      throw error;
    });
    globalForPlatformControl.platformControlTableReady = attempt;
  }
  await globalForPlatformControl.platformControlTableReady;
}

async function readControlValue<T>(key: string, fallback: T, options?: { bypassCache?: boolean }): Promise<T> {
  const mem = getMemoryStore();
  const cache = getCacheStore();

  if (!canUseControlDbPersistence()) {
    return (mem.get(key) as T | undefined) ?? fallback;
  }

  if (!options?.bypassCache) {
    const cached = cache.get(key);
    if (cached && Date.now() - cached.cachedAt < STORE_TTL_MS) {
      return cached.value as T;
    }
  }

  try {
    const control = getControlPrisma();
    const rows = await control.$queryRawUnsafe<{ value_json: unknown }[]>(
      `SELECT "value_json" FROM public."_platform_control_config" WHERE "key" = $1 LIMIT 1`,
      key,
    );
    const val = (rows?.[0]?.value_json as T | undefined) ?? fallback;
    cache.set(key, { value: val, cachedAt: Date.now() });
    mem.set(key, val);
    return val;
  } catch {
    return (mem.get(key) as T | undefined) ?? fallback;
  }
}

export class ConcurrentModificationError extends Error {
  constructor(message = "Another update was saved at the same time. Please refresh and try again.") {
    super(message);
    this.name = "ServiceError";
  }
}

async function writeControlValue<T>(key: string, value: T): Promise<void> {
  const mem = getMemoryStore();
  const cache = getCacheStore();
  mem.set(key, value);
  cache.set(key, { value, cachedAt: Date.now() });

  if (!canUseControlDbPersistence()) return;

  try {
    await ensureControlConfigTable();
    const control = getControlPrisma();
    await control.$executeRawUnsafe(
      `INSERT INTO public."_platform_control_config" ("key", "value_json", "updated_at")
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT ("key") DO UPDATE SET "value_json" = EXCLUDED."value_json", "updated_at" = now()`,
      key,
      JSON.stringify(value),
    );
  } catch (err) {
    console.warn("[platform-control] Could not persist control config to Control DB:", sanitizeLogMessage(String(err)));
  }
}

export function invalidatePlatformControlCache(key?: string): void {
  const cache = getCacheStore();
  if (key) cache.delete(key);
  else cache.clear();
}

export function invalidateClientHealthCaches(): void {
  const cache = getCacheStore();
  for (const key of cache.keys()) {
    if (key.startsWith("client_health:")) {
      cache.delete(key);
    }
  }
  const mem = getMemoryStore();
  for (const key of mem.keys()) {
    if (key.startsWith("client_health:")) {
      mem.delete(key);
    }
  }
}

export async function readTenantScopedValue<T>(namespace: string, tenantScopeKey: string, fallback: T): Promise<T> {
  const safeScope = sanitizeText(tenantScopeKey).slice(0, 120);
  if (!safeScope) return fallback;
  return readControlValue<T>(`${namespace}:${safeScope}`, fallback);
}

export async function readTenantScopedValueFresh<T>(namespace: string, tenantScopeKey: string, fallback: T): Promise<T> {
  const safeScope = sanitizeText(tenantScopeKey).slice(0, 120);
  if (!safeScope) return fallback;
  return readControlValue<T>(`${namespace}:${safeScope}`, fallback, { bypassCache: true });
}

export async function writeTenantScopedValue<T>(namespace: string, tenantScopeKey: string, value: T): Promise<void> {
  const safeScope = sanitizeText(tenantScopeKey).slice(0, 120);
  if (!safeScope) {
    throw new Error("Missing tenant scope key.");
  }
  await writeControlValue<T>(`${namespace}:${safeScope}`, value);
}

/**
 * Atomically writes a versioned JSON payload using compare-and-swap on `version`.
 * Throws `ConcurrentModificationError` if another writer updated the key first.
 */
export async function writeTenantScopedValueCas<T extends { version?: number }>(
  namespace: string,
  tenantScopeKey: string,
  expectedVersion: number,
  value: T,
): Promise<T & { version: number }> {
  const safeScope = sanitizeText(tenantScopeKey).slice(0, 120);
  if (!safeScope) {
    throw new Error("Missing tenant scope key.");
  }
  const key = `${namespace}:${safeScope}`;
  const nextValue: T & { version: number } = {
    ...value,
    version: expectedVersion + 1,
  };
  const mem = getMemoryStore();
  const cache = getCacheStore();

  if (!canUseControlDbPersistence()) {
    const current = mem.get(key) as { version?: number } | undefined;
    const currentVersion = typeof current?.version === "number" ? current.version : 0;
    if (currentVersion !== expectedVersion) {
      throw new ConcurrentModificationError();
    }
    mem.set(key, nextValue);
    cache.set(key, { value: nextValue, cachedAt: Date.now() });
    return nextValue;
  }

  await ensureControlConfigTable();
  const control = getControlPrisma();
  const jsonPayload = JSON.stringify(nextValue);
  let affected = 0;

  if (expectedVersion === 0) {
    affected = await control.$executeRawUnsafe(
      `INSERT INTO public."_platform_control_config" AS cfg ("key", "value_json", "updated_at")
       VALUES ($1, $2::jsonb, now())
       ON CONFLICT ("key") DO UPDATE
       SET "value_json" = EXCLUDED."value_json", "updated_at" = now()
       WHERE COALESCE((cfg."value_json"->>'version')::int, 0) = $3`,
      key,
      jsonPayload,
      expectedVersion,
    );
  } else {
    affected = await control.$executeRawUnsafe(
      `UPDATE public."_platform_control_config"
       SET "value_json" = $2::jsonb, "updated_at" = now()
       WHERE "key" = $1 AND COALESCE(("value_json"->>'version')::int, 0) = $3`,
      key,
      jsonPayload,
      expectedVersion,
    );
  }

  if (Number(affected) === 0) {
    cache.delete(key);
    throw new ConcurrentModificationError();
  }

  mem.set(key, nextValue);
  cache.set(key, { value: nextValue, cachedAt: Date.now() });
  return nextValue;
}

// --- High-Level Control Readers & Writers ---

export async function getGlobalBroadcastBanner(): Promise<GlobalBroadcastBanner> {
  const raw = await readControlValue<Partial<GlobalBroadcastBanner>>("global_broadcast", DEFAULT_BROADCAST_BANNER);
  return { ...DEFAULT_BROADCAST_BANNER, ...raw };
}

export async function saveGlobalBroadcastBanner(
  input: Omit<GlobalBroadcastBanner, "updatedAt" | "updatedBy">,
  updatedBy: string,
): Promise<GlobalBroadcastBanner> {
  const next: GlobalBroadcastBanner = {
    active: Boolean(input.active),
    severity: input.severity,
    message: sanitizeText(input.message).slice(0, 300),
    expiresAt: input.expiresAt?.trim() || null,
    updatedAt: new Date().toISOString(),
    updatedBy: sanitizeText(updatedBy).slice(0, 120),
  };
  await writeControlValue("global_broadcast", next);
  return next;
}

export async function getClientControlConfig(clientId?: string | null): Promise<ClientControlConfig> {
  if (!clientId) return { ...DEFAULT_CLIENT_CONTROL };
  const raw = await readControlValue<Partial<ClientControlConfig>>(`client_control:${clientId}`, DEFAULT_CLIENT_CONTROL);
  return {
    ...DEFAULT_CLIENT_CONTROL,
    ...raw,
    enableOfflineMode: Boolean(raw.enableOfflineMode),
    allowedRunVatiFrequencies:
      Array.isArray(raw.allowedRunVatiFrequencies) && raw.allowedRunVatiFrequencies.length > 0
        ? raw.allowedRunVatiFrequencies
        : [...DEFAULT_CLIENT_CONTROL.allowedRunVatiFrequencies],
    quickFillAmounts:
      Array.isArray(raw.quickFillAmounts) && raw.quickFillAmounts.length > 0
        ? raw.quickFillAmounts
        : [...DEFAULT_CLIENT_CONTROL.quickFillAmounts],
  };
}

export async function updateClientControlConfig(
  clientId: string,
  patch: Partial<ClientControlConfig>,
): Promise<ClientControlConfig> {
  const current = await getClientControlConfig(clientId);
  const next: ClientControlConfig = {
    ...current,
    ...patch,
    displayNameOverride:
      patch.displayNameOverride !== undefined
        ? patch.displayNameOverride
          ? sanitizeText(patch.displayNameOverride).slice(0, 120) || null
          : null
        : current.displayNameOverride ?? null,
    maintenanceNotice:
      patch.maintenanceNotice !== undefined
        ? sanitizeText(patch.maintenanceNotice).slice(0, 240) || DEFAULT_CLIENT_CONTROL.maintenanceNotice
        : current.maintenanceNotice,
  };
  await writeControlValue(`client_control:${clientId}`, next);
  return next;
}

export async function getClientHealthSnapshot(clientId: string): Promise<ClientHealthSnapshot> {
  const raw = await readControlValue<Partial<ClientHealthSnapshot>>(`client_health:${clientId}`, DEFAULT_CLIENT_HEALTH);
  return { ...DEFAULT_CLIENT_HEALTH, ...raw };
}

export async function saveClientHealthSnapshot(
  clientId: string,
  snapshot: ClientHealthSnapshot,
): Promise<void> {
  await writeControlValue(`client_health:${clientId}`, snapshot);
}

export async function getClientErrorLogs(clientId: string): Promise<ClientErrorLogEntry[]> {
  const raw = await readControlValue<ClientErrorLogEntry[]>(`client_errors:${clientId}`, []);
  return Array.isArray(raw) ? raw : [];
}

export async function recordClientErrorSafe(
  clientId: string | null | undefined,
  routeOrAction: string,
  message: string,
): Promise<void> {
  if (!clientId) return;
  try {
    const existing = await getClientErrorLogs(clientId);
    const updated = appendToErrorRingBuffer(existing, { routeOrAction, message });
    await writeControlValue(`client_errors:${clientId}`, updated);
  } catch {
    // Never throw from observability logging
  }
}

export async function clearClientErrorLogs(clientId: string): Promise<void> {
  await writeControlValue(`client_errors:${clientId}`, []);
}

export async function getPlatformAdminActivityTrail(): Promise<PlatformAdminActivityEntry[]> {
  const raw = await readControlValue<PlatformAdminActivityEntry[]>("admin_activity", []);
  return Array.isArray(raw) ? raw : [];
}

export async function recordPlatformAdminActivity(
  entry: Omit<PlatformAdminActivityEntry, "id" | "timestamp">,
): Promise<PlatformAdminActivityEntry[]> {
  const existing = await getPlatformAdminActivityTrail();
  const updated = appendToAdminAuditTrail(existing, entry);
  await writeControlValue("admin_activity", updated);
  return updated;
}

export async function saveDbConnectionTestProof(
  clientId: string,
  normalizedUrl: string,
  latencyMs: number,
  hostMasked: string,
): Promise<DbConnectionTestProof> {
  const proof: DbConnectionTestProof = {
    urlHash: hashDbUrlForProof(normalizedUrl),
    testedAt: Date.now(),
    latencyMs,
    hostMasked,
  };
  await writeControlValue(`db_test_pass:${clientId}`, proof);
  return proof;
}

export async function verifyDbConnectionTestProof(
  clientId: string,
  normalizedUrl: string,
  now = Date.now(),
): Promise<boolean> {
  const proof = await readControlValue<DbConnectionTestProof | null>(`db_test_pass:${clientId}`, null);
  if (!proof) return false;
  if (now - proof.testedAt > DB_TEST_PROOF_TTL_MS) return false;
  return proof.urlHash === hashDbUrlForProof(normalizedUrl);
}

// --- Tenant Enforcement Guards ---

export class TenantWriteBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServiceError"; // Surfaced cleanly to UI via toSafeErrorMessage
  }
}

export async function assertTenantWritable(clientId?: string | null): Promise<void> {
  if (!clientId) return;
  const control = await getClientControlConfig(clientId);
  if (control.maintenanceMode) {
    throw new TenantWriteBlockedError(control.maintenanceNotice || "Workspace is currently in maintenance mode.");
  }
  if (control.billingHold) {
    throw new TenantWriteBlockedError(
      "Workspace is on Billing Hold (Read-Only Mode). Viewing records is enabled; contact your Platform Administrator to renew.",
    );
  }
}

export async function isClientInMaintenanceMode(clientId?: string | null): Promise<{
  maintenanceMode: boolean;
  maintenanceNotice: string;
}> {
  if (!clientId) return { maintenanceMode: false, maintenanceNotice: "" };
  const control = await getClientControlConfig(clientId);
  return {
    maintenanceMode: control.maintenanceMode,
    maintenanceNotice: control.maintenanceNotice,
  };
}

/**
 * Records audit logs when Platform Admin toggles Offline Mode (enableOfflineMode) for a client.
 * Never swallows unexpected errors on non-virtual control DB audit logs when control DB is configured.
 */
export async function recordOfflineModeAudit(params: {
  clientId: string;
  actorId: string;
  actorEmail: string;
  actorName: string;
  previousValue: boolean;
  nextValue: boolean;
  ipAddress: string | null;
}): Promise<void> {
  if (params.previousValue === params.nextValue) return;
  const isVirtualPrimary = params.clientId === PRIMARY_VIRTUAL_CLIENT_ID;
  let targetClientName = params.clientId;
  if (isVirtualPrimary) {
    const primaryControl = await getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID).catch(() => null);
    targetClientName = resolvePrimaryDisplayName(primaryControl?.displayNameOverride, null);
  } else if (isControlDbConfigured()) {
    const control = getControlPrisma();
    const client = await control.client
      .findUnique({
        where: { id: params.clientId },
        select: { legalName: true, branding: true },
      })
      .catch(() => null);
    const brandingName =
      client?.branding && typeof client.branding === "object" && !Array.isArray(client.branding)
        ? (client.branding as { businessDisplayName?: unknown }).businessDisplayName
        : null;
    if (typeof brandingName === "string" && brandingName.trim()) {
      targetClientName = brandingName.trim();
    } else if (client?.legalName) {
      targetClientName = client.legalName;
    }
    await control.platformAuditLog.create({
      data: {
        platformAdminId: params.actorId,
        targetClientId: params.clientId,
        action: "CLIENT_FEATURES_UPDATED",
        metadata: {
          event: "OFFLINE_MODE_UPDATED",
          clientId: params.clientId,
          actorId: params.actorId,
          actorEmail: params.actorEmail,
          previousValue: params.previousValue,
          nextValue: params.nextValue,
        },
        ipAddress: params.ipAddress,
      },
    });
  }

  await recordPlatformAdminActivity({
    actorEmail: params.actorEmail,
    actorName: params.actorName,
    targetClientId: isVirtualPrimary ? null : params.clientId,
    targetClientName,
    action: "CLIENT_OFFLINE_MODE_UPDATED",
    summary: `Offline Mode toggled ${params.previousValue ? "ON" : "OFF"} -> ${params.nextValue ? "ON" : "OFF"}`,
  });
}
