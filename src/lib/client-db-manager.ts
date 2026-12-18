import { PrismaClient } from "@prisma/client";
import { getControlPrisma } from "@/lib/control-db";
import { decryptClientDatabaseUrl } from "@/lib/crypto/client-credentials";
import { registerPrismaClientSchema } from "@/lib/db-context";
import { TenantUnavailableError, isTransientDbError, logServerError } from "@/lib/errors";
import { withDbRetry } from "@/lib/db";

interface PoolCacheEntry {
  client: PrismaClient;
  credentialVersionKey: string;
  lastUsedAt: number;
  verifiedAt: number;
}

interface ClientMetadataCacheEntry {
  value: ActiveClientContextInfo;
  cachedAt: number;
}

const MAX_POOLS = 20;
const IDLE_TTL_MS = 6 * 60_000;
const METADATA_TTL_MS = 15_000;
const CREDENTIAL_RECHECK_TTL_MS = 15_000;

const READ_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
]);

const globalForPools = globalThis as unknown as {
  tenantPools?: Map<string, PoolCacheEntry>;
  clientMetaCache?: Map<string, ClientMetadataCacheEntry>;
};

const tenantPools = globalForPools.tenantPools ?? new Map<string, PoolCacheEntry>();
globalForPools.tenantPools = tenantPools;

const clientMetaCache = globalForPools.clientMetaCache ?? new Map<string, ClientMetadataCacheEntry>();
globalForPools.clientMetaCache = clientMetaCache;

function isCacheEnabled(): boolean {
  return process.env.NODE_ENV !== "test";
}

async function createTenantPrismaClient(databaseUrl: string): Promise<PrismaClient> {
  const base = new PrismaClient({
    datasources: { db: { url: databaseUrl } },
    transactionOptions: { maxWait: 10_000, timeout: 20_000 },
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

  if (typeof base.$connect === "function") {
    await base.$connect();
  }

  const extended = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          if (!READ_OPERATIONS.has(operation)) {
            return query(args);
          }
          return withDbRetry(() => query(args), { attempts: 3, baseDelayMs: 250, context: `tenant.${operation}` });
        },
      },
    },
  });

  const wrapped = extended as unknown as PrismaClient;
  registerPrismaClientSchema(wrapped, databaseUrl);
  return wrapped;
}

function evictStaleAndOverflowPools(): void {
  const now = Date.now();
  for (const [id, entry] of tenantPools.entries()) {
    if (now - entry.lastUsedAt > IDLE_TTL_MS) {
      entry.client.$disconnect().catch(() => {});
      tenantPools.delete(id);
    }
  }
  while (tenantPools.size >= MAX_POOLS) {
    let oldestId: string | null = null;
    let oldestTime = Infinity;
    for (const [id, entry] of tenantPools.entries()) {
      if (entry.lastUsedAt < oldestTime) {
        oldestTime = entry.lastUsedAt;
        oldestId = id;
      }
    }
    if (!oldestId) break;
    const evicted = tenantPools.get(oldestId);
    evicted?.client.$disconnect().catch(() => {});
    tenantPools.delete(oldestId);
  }
}

export function evictClientPrismaPool(clientId: string): void {
  clientMetaCache.delete(clientId);
  const entry = tenantPools.get(clientId);
  if (entry) {
    entry.client.$disconnect().catch(() => {});
    tenantPools.delete(clientId);
  }
}

export interface ActiveClientContextInfo {
  id: string;
  slug: string;
  legalName: string;
  status: string;
  enableThavanai: boolean;
  enableMonthlyVatti: boolean;
  enableWeeklyRunVati: boolean;
  smartVoiceEnabled: boolean;
  branding: {
    businessDisplayName: string;
    primaryColor: string;
    secondaryColor: string;
    logoUrl: string | null;
    receiptHeader: string | null;
    receiptFooter: string | null;
    supportPhone: string | null;
    supportEmail: string | null;
    address: string | null;
  } | null;
}

/**
 * Fetches active status, feature flags, and branding for a client from Platform Control DB.
 * Throws TenantUnavailableError if client is not ACTIVE.
 */
export async function getActiveClientMetadata(clientId: string): Promise<ActiveClientContextInfo> {
  if (isCacheEnabled()) {
    const cachedMeta = clientMetaCache.get(clientId);
    if (cachedMeta && Date.now() - cachedMeta.cachedAt < METADATA_TTL_MS) {
      return cachedMeta.value;
    }
  }

  const control = getControlPrisma();
  const row = await control.client.findUnique({
    where: { id: clientId },
    select: {
      id: true,
      slug: true,
      legalName: true,
      status: true,
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      smartVoiceEnabled: true,
      branding: {
        select: {
          businessDisplayName: true,
          primaryColor: true,
          secondaryColor: true,
          logoUrl: true,
          receiptHeader: true,
          receiptFooter: true,
          supportPhone: true,
          supportEmail: true,
          address: true,
        },
      },
    },
  });

  if (!row || row.status !== "ACTIVE") {
    evictClientPrismaPool(clientId);
    throw new TenantUnavailableError(
      row ? `Business account is ${row.status.toLowerCase()}. Access disabled.` : "Business account not found.",
    );
  }

  if (isCacheEnabled()) {
    if (clientMetaCache.size >= MAX_POOLS && !clientMetaCache.has(clientId)) {
      const oldestKey = clientMetaCache.keys().next().value;
      if (oldestKey !== undefined) clientMetaCache.delete(oldestKey);
    }
    clientMetaCache.set(clientId, { value: row, cachedAt: Date.now() });
  }

  return row;
}

/**
 * Resolves the isolated PrismaClient for a specific clientId, enforcing ACTIVE client status
 * and AES-256-GCM decryption in memory. Never falls back to another DB.
 */
export async function getClientPrisma(clientId: string): Promise<PrismaClient> {
  if (!clientId.trim()) {
    throw new TenantUnavailableError("Missing client identifier.");
  }

  const existingPool = tenantPools.get(clientId);
  if (isCacheEnabled() && existingPool && Date.now() - existingPool.verifiedAt < CREDENTIAL_RECHECK_TTL_MS) {
    existingPool.lastUsedAt = Date.now();
    return existingPool.client;
  }

  let credentialRow: {
    updatedAt: Date;
    keyVersion: number;
    reservationStatus: string;
    encryptedUrl: string;
    iv: string;
    authTag: string;
    client: { status: string };
  } | null = null;

  try {
    const control = getControlPrisma();
    credentialRow = await control.clientDatabaseCredential.findUnique({
      where: { clientId },
      select: {
        updatedAt: true,
        keyVersion: true,
        reservationStatus: true,
        encryptedUrl: true,
        iv: true,
        authTag: true,
        client: { select: { status: true } },
      },
    });
  } catch (err) {
    logServerError("client-db-manager.lookup", err);
    if (isTransientDbError(err)) {
      throw new TenantUnavailableError("Platform control plane is temporarily unreachable.", err);
    }
    throw new TenantUnavailableError("Could not resolve client database configuration.", err);
  }

  if (
    !credentialRow ||
    credentialRow.client.status !== "ACTIVE" ||
    credentialRow.reservationStatus !== "ACTIVE"
  ) {
    evictClientPrismaPool(clientId);
    throw new TenantUnavailableError("Business workspace is not active.");
  }

  const now = Date.now();
  const versionKey = `${credentialRow.keyVersion}:${credentialRow.updatedAt.getTime()}`;
  const cached = tenantPools.get(clientId);
  if (cached && cached.credentialVersionKey === versionKey) {
    cached.lastUsedAt = now;
    cached.verifiedAt = now;
    return cached.client;
  }

  if (cached) {
    cached.client.$disconnect().catch(() => {});
    tenantPools.delete(clientId);
  }

  evictStaleAndOverflowPools();

  let decryptedUrl: string;
  try {
    decryptedUrl = decryptClientDatabaseUrl(credentialRow, clientId);
  } catch (err) {
    logServerError("client-db-manager.decrypt", err);
    throw new TenantUnavailableError("Client database credential verification failed.", err);
  }

  const client = await createTenantPrismaClient(decryptedUrl);
  tenantPools.set(clientId, {
    client,
    credentialVersionKey: versionKey,
    lastUsedAt: now,
    verifiedAt: now,
  });
  return client;
}
