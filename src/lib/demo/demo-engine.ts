import { randomBytes } from "node:crypto";
import ws from "ws";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { PrismaClient } from "@prisma/client";
import { generateDemoSeedSQL } from "@/lib/demo/demo-seed";
import { getCompiledMigrationDDL } from "@/lib/demo/compiled-ddl";
import { registerPrismaClientSchema } from "@/lib/db-context";
import { logServerError, sanitizeLogMessage, isBenignConnectionCloseMessage, isDemoSchemaMissingError, isTransientDbError, DatabaseUnavailableError, DemoUnavailableError } from "@/lib/errors";
import { checkSlidingWindowRateLimit } from "@/lib/security";

if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

export const DEMO_SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour sliding window
export const DEMO_MAX_SESSION_MS = 8 * 60 * 60 * 1000; // absolute cap per demo session
export const DEMO_ADMIN_ID = "demo_admin_singleton";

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

async function retryTransient<T>(operation: () => Promise<T>, attempts = 3, baseDelayMs = 150): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1 || !isTransientDbError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2 ** attempt));
    }
  }
  throw lastError;
}

let demoPool: Pool | null = null;
let resettingDemoPool = false;
const demoPrismaCache = new Map<string, PrismaClient>();
let cachedDDL: string | null = null;
let demoRegistryTableReady: Promise<void> | null = null;

export function buildDemoPrismaUrl(sessionId: string): string {
  const demoUrl = validateDemoDatabaseUrl();
  const parsed = new URL(demoUrl);
  parsed.searchParams.set("schema", sessionId);

  if (
    (parsed.hostname.includes("-pooler.") || parsed.hostname.includes(".pooler.")) &&
    !parsed.searchParams.has("pgbouncer")
  ) {
    parsed.searchParams.set("pgbouncer", "true");
  }
  if (!parsed.searchParams.has("connect_timeout")) {
    parsed.searchParams.set("connect_timeout", "20");
  }
  if (!parsed.searchParams.has("pool_timeout")) {
    parsed.searchParams.set("pool_timeout", "20");
  }

  return parsed.toString();
}

interface ParsedPostgresTarget {
  hostname: string;
  databasePath: string;
  schema: string;
}

function parsePostgresTarget(rawUrl: string, label: string): ParsedPostgresTarget {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`[demo-isolation] Critical Violation: ${label} is not a valid URL.`);
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(`[demo-isolation] Critical Violation: ${label} must use postgresql:// or postgres://.`);
  }

  const hostname = parsed.hostname.trim().toLowerCase();
  const databasePath = parsed.pathname.replace(/^\/+|\/+$/g, "");
  if (!hostname || !databasePath) {
    throw new Error(`[demo-isolation] Critical Violation: ${label} must specify a valid hostname and database name.`);
  }

  const rawSchema = parsed.searchParams.get("schema")?.trim();
  const schema = (rawSchema && rawSchema.length > 0 ? rawSchema : "public").toLowerCase();

  return { hostname, databasePath, schema };
}

export function validateDemoDatabaseUrl(): string {
  let demoUrl = (
    process.env.DEMO_DATABASE_URL ||
    process.env.DEMO_URL ||
    process.env.DEMO_POSTGRES_URL ||
    process.env.POSTGRES_DEMO_URL
  )?.trim();

  if (demoUrl) {
    if (demoUrl.startsWith("DEMO_DATABASE_URL=")) {
      demoUrl = demoUrl.slice("DEMO_DATABASE_URL=".length).trim();
    }
    demoUrl = demoUrl.replace(/^["']|["']$/g, "").trim();
  }

  const prodUrl = process.env.DATABASE_URL?.trim();

  if (!demoUrl) {
    throw new Error("[demo-isolation] Fatal: DEMO_DATABASE_URL is not configured.");
  }

  if (prodUrl && demoUrl === prodUrl) {
    throw new Error(
      "[demo-isolation] Critical Violation: DEMO_DATABASE_URL cannot be identical to production DATABASE_URL.",
    );
  }

  const demoTarget = parsePostgresTarget(demoUrl, "DEMO_DATABASE_URL");
  if (demoTarget.schema !== "public") {
    throw new Error(
      "[demo-isolation] Critical Violation: DEMO_DATABASE_URL must target the Demo public schema.",
    );
  }

  if (prodUrl) {
    const prodTarget = parsePostgresTarget(prodUrl, "DATABASE_URL");
    const sameHostAndDb =
      demoTarget.hostname === prodTarget.hostname && demoTarget.databasePath === prodTarget.databasePath;

    if (sameHostAndDb) {
      if (prodTarget.schema === "public") {
        throw new Error(
          "[demo-isolation] Critical Violation: Non-demo DATABASE_URL cannot target the Demo public schema.",
        );
      }
      if (prodTarget.schema === demoTarget.schema) {
        throw new Error(
          "[demo-isolation] Critical Violation: DEMO_DATABASE_URL points to the same host/database/schema as production.",
        );
      }
    }
  }

  return demoUrl;
}

/** Ends and discards the shared demo pool so the next call reconnects cleanly. */
export function resetDemoPool(): void {
  const pool = demoPool;
  demoPool = null;
  if (!pool || resettingDemoPool) return;
  resettingDemoPool = true;
  void pool
    .end()
    .catch(() => {})
    .finally(() => {
      resettingDemoPool = false;
    });
}

export function getDemoPool(): Pool {
  if (!demoPool) {
    const url = validateDemoDatabaseUrl();
    const pool = new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 20_000,
      allowExitOnIdle: true,
    });
    // Idle WebSocket/client errors must never crash the process or poison the pool.
    pool.on("error", (error: unknown) => {
      logServerError("demo-engine.demoPool", error);
      resetDemoPool();
    });
    demoPool = pool;
  }
  return demoPool;
}

export function isDemoRateLimited(ipAddress: string | null): boolean {
  const windowMs = 10 * 60 * 1000; // 10 minutes
  const maxAttempts = 10;
  return checkSlidingWindowRateLimit("demo-entry", ipAddress, maxAttempts, windowMs, { consume: true }).limited;
}

export function isValidDemoSessionId(sessionId: string): boolean {
  return /^demo_[a-f0-9]{16,64}$/.test(sessionId);
}

/**
 * Registry DDL runs at most once per process; the promise is shared so
 * concurrent demo launches don't issue the same CREATE TABLE twice.
 */
export async function ensureDemoRegistryTable(): Promise<void> {
  if (!demoRegistryTableReady) {
    demoRegistryTableReady = (async () => {
      const pool = getDemoPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public._demo_session_registry (
          session_id TEXT PRIMARY KEY,
          created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          expires_at TIMESTAMP(3) NOT NULL
        );
        CREATE INDEX IF NOT EXISTS _demo_session_registry_expires_at_idx ON public._demo_session_registry (expires_at);
      `);
    })().catch((error: unknown) => {
      demoRegistryTableReady = null;
      throw error;
    });
  }
  await demoRegistryTableReady;
}

export async function getDemoPrisma(sessionId: string): Promise<PrismaClient> {
  if (!isValidDemoSessionId(sessionId)) {
    throw new Error(`[demo] Invalid demo session ID: ${sessionId}`);
  }

  const existing = demoPrismaCache.get(sessionId);
  if (existing) return existing;

  const url = buildDemoPrismaUrl(sessionId);

  const client = new PrismaClient({
    datasources: { db: { url } },
    transactionOptions: {
      maxWait: 10_000,
      timeout: 20_000,
    },
    log: [{ emit: "event", level: "error" }],
  });

  // Neon idle sockets close on their own; keep those out of the console.
  client.$on("error", (event) => {
    if (isBenignConnectionCloseMessage(event.message)) return;
    logServerError("demo-engine.prisma", new Error(event.message));
  });

  // Same read-retry parity as the production client, plus a clear demo-expired
  // error when the schema was dropped after the session expired.
  const extended = client.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          try {
            if (!READ_OPERATIONS.has(operation)) return await query(args);
            return await retryTransient(() => query(args));
          } catch (error) {
            if (isDemoSchemaMissingError(error)) {
              void evictDemoPrisma(sessionId);
              throw new DemoUnavailableError("Demo session has expired. Start a new demo.", error);
            }
            throw error;
          }
        },
      },
    },
  });

  // Register the client callers actually receive: db.ts resolves the schema by
  // object identity to scope raw SQL inside interactive transactions.
  registerPrismaClientSchema(extended, url);
  demoPrismaCache.set(sessionId, extended as unknown as PrismaClient);
  return extended as unknown as PrismaClient;
}

/** Drops a cached demo Prisma client (e.g. after its schema was cleaned up). */
export async function evictDemoPrisma(sessionId: string): Promise<void> {
  const cached = demoPrismaCache.get(sessionId);
  if (!cached) return;
  demoPrismaCache.delete(sessionId);
  await cached.$disconnect().catch(() => {});
}

export function getCachedDemoPrisma(sessionId: string): PrismaClient | undefined {
  return demoPrismaCache.get(sessionId);
}

export async function isDemoSessionActive(sessionId: string): Promise<boolean> {
  if (!isValidDemoSessionId(sessionId)) return false;

  const runCheck = async (): Promise<boolean> => {
    const pool = getDemoPool();
    // Sliding expiry + schema health in one round-trip: an active demo renews its
    // TTL, and a registry row whose schema was dropped is treated as stale.
    const res = await pool.query(
      `WITH renewed AS (
         UPDATE public._demo_session_registry
         SET expires_at = LEAST(
           NOW() + ($2::int * INTERVAL '1 millisecond'),
           created_at + ($3::int * INTERVAL '1 millisecond')
         )
         WHERE session_id = $1 AND expires_at > NOW()
         RETURNING session_id
       )
       SELECT renewed.session_id AS "sessionId",
              to_regclass(format('%I.%I', renewed.session_id, 'Loan')) IS NOT NULL AS "schemaReady"
       FROM renewed`,
      [sessionId, DEMO_SESSION_TTL_MS, DEMO_MAX_SESSION_MS],
    );
    const row = res.rows[0] as { sessionId: string; schemaReady: boolean } | undefined;
    if (!row) return false;
    if (!row.schemaReady) {
      // Expired or incomplete schema (e.g. only the registry row survived):
      // mark the session stale so callers clear the cookie instead of hitting P2021.
      await pool
        .query("DELETE FROM public._demo_session_registry WHERE session_id = $1", [sessionId])
        .catch(() => {});
      void evictDemoPrisma(sessionId);
      return false;
    }
    return true;
  };

  try {
    return await runCheck();
  } catch (error) {
    if (isDemoSchemaMissingError(error)) {
      // The demo schema was cleaned up after expiry: the session is genuinely gone.
      logServerError("demo-engine.isDemoSessionActive", error);
      return false;
    }
    if (!isTransientDbError(error)) {
      logServerError("demo-engine.isDemoSessionActive", error);
      throw new DatabaseUnavailableError("Demo database is unavailable.", error);
    }
    // A dropped idle WebSocket connection: reset the stale pool and retry once.
    resetDemoPool();
    try {
      return await runCheck();
    } catch (retryError) {
      logServerError("demo-engine.isDemoSessionActive", retryError);
      throw new DatabaseUnavailableError("Demo database is unavailable.", retryError);
    }
  }
}

export async function createDemoSession(ipAddress?: string | null): Promise<{
  sessionId: string;
  expiresAt: Date;
  adminId: string;
}> {
  if (isDemoRateLimited(ipAddress ?? null)) {
    throw new Error("Too many demo sessions created from your IP. Please try again in a few minutes.");
  }

  // Lazy cleanup of any expired sessions in background
  cleanupExpiredSessions().catch((err) => {
    const message = err instanceof Error ? sanitizeLogMessage(err.message) : "unknown error";
    console.warn("[demo] Background cleanup of expired sessions failed:", message);
  });

  await ensureDemoRegistryTable();

  const sessionId = `demo_${randomBytes(12).toString("hex")}`;
  const expiresAt = new Date(Date.now() + DEMO_SESSION_TTL_MS);
  const pool = getDemoPool();

  // 1. Register session
  await pool.query(
    "INSERT INTO public._demo_session_registry (session_id, expires_at) VALUES ($1, $2)",
    [sessionId, expiresAt],
  );

  // 2. Provision isolated schema tables and seed sample data atomically
  cachedDDL ??= getCompiledMigrationDDL();
  const seedSQL = generateDemoSeedSQL(DEMO_ADMIN_ID);
  await pool.query(`
    CREATE SCHEMA "${sessionId}";
    SET search_path = "${sessionId}", public;
    ${cachedDDL}
    ${seedSQL}
  `);

  return {
    sessionId,
    expiresAt,
    adminId: DEMO_ADMIN_ID,
  };
}

export async function cleanupDemoSession(sessionId: string): Promise<void> {
  if (
    !isValidDemoSessionId(sessionId) ||
    sessionId === "public" ||
    sessionId.startsWith("pg_") ||
    sessionId.startsWith("information_schema")
  ) {
    return;
  }

  try {
    const pool = getDemoPool();
    await pool.query(`DROP SCHEMA IF EXISTS "${sessionId}" CASCADE`);
    await pool.query("DELETE FROM public._demo_session_registry WHERE session_id = $1", [sessionId]);

    await evictDemoPrisma(sessionId);
  } catch (error) {
    logServerError(`demo-engine.cleanupDemoSession.${sessionId}`, error);
  }
}

export async function cleanupExpiredSessions(): Promise<number> {
  try {
    const pool = getDemoPool();
    await ensureDemoRegistryTable();

    const res = await pool.query(
      "SELECT session_id FROM public._demo_session_registry WHERE expires_at <= NOW() LIMIT 20",
    );

    if (!res.rows.length) return 0;

    let count = 0;
    for (const row of res.rows) {
      const sessionId = row.session_id;
      if (
        isValidDemoSessionId(sessionId) &&
        sessionId !== "public" &&
        !sessionId.startsWith("pg_") &&
        !sessionId.startsWith("information_schema")
      ) {
        await pool.query(`DROP SCHEMA IF EXISTS "${sessionId}" CASCADE`).catch(() => {});
        void evictDemoPrisma(sessionId);
        count++;
      }
    }

    const sessionIds = res.rows.map((r: { session_id: string }) => r.session_id);
    await pool.query("DELETE FROM public._demo_session_registry WHERE session_id = ANY($1)", [sessionIds]);

    return count;
  } catch (error) {
    logServerError("demo-engine.cleanupExpiredSessions", error);
    return 0;
  }
}
