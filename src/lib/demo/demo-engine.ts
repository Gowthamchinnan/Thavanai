import { randomBytes } from "node:crypto";
import ws from "ws";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { PrismaClient } from "@prisma/client";
import { seedDemoSessionData } from "@/lib/demo/demo-seed";
import { getCompiledMigrationDDL } from "@/lib/demo/compiled-ddl";

if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

export const DEMO_SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour
export const DEMO_ADMIN_ID = "demo_admin_singleton";

let demoPool: Pool | null = null;
const demoPrismaCache = new Map<string, PrismaClient>();
const demoCreationRateLimitMap = new Map<string, number[]>();
let cachedDDL: string | null = null;
let cachedResolvedDemoHost: { ip: string; endpointId: string } | null = null;

export async function warmDemoHostResolution(): Promise<void> {
  if (cachedResolvedDemoHost) return;
  try {
    const demoUrl = validateDemoDatabaseUrl();
    const parsed = new URL(demoUrl);
    const hostname = parsed.hostname;
    if (hostname.includes("neon.tech") && !/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
      const { lookup } = await import("node:dns/promises");
      const { address } = await lookup(hostname, { family: 4 });
      const endpointId = hostname.split(".")[0].replace("-pooler", "");
      cachedResolvedDemoHost = { ip: address, endpointId };
    }
  } catch (err) {
    console.warn("[demo] Failed to resolve IPv4 for Neon host; using hostname directly:", err);
  }
}

// Warm up host resolution in the background on module import
warmDemoHostResolution().catch(() => {});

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

  if (cachedResolvedDemoHost) {
    parsed.hostname = cachedResolvedDemoHost.ip;
    const currentOptions = parsed.searchParams.get("options") || "";
    const projectOpt = `project=${cachedResolvedDemoHost.endpointId}`;
    if (!currentOptions.includes("project=")) {
      parsed.searchParams.set("options", currentOptions ? `${currentOptions} ${projectOpt}` : projectOpt);
    }
  }

  return parsed.toString();
}

export function validateDemoDatabaseUrl(): string {
  const demoUrl = process.env.DEMO_DATABASE_URL?.trim();
  const prodUrl = process.env.DATABASE_URL?.trim();

  if (!demoUrl) {
    throw new Error("[demo-isolation] Fatal: DEMO_DATABASE_URL is not configured.");
  }

  if (prodUrl && demoUrl === prodUrl) {
    throw new Error(
      "[demo-isolation] Critical Violation: DEMO_DATABASE_URL cannot be identical to production DATABASE_URL.",
    );
  }

  try {
    const demoParsed = new URL(demoUrl);
    if (prodUrl) {
      const prodParsed = new URL(prodUrl);
      if (
        demoParsed.hostname.toLowerCase() === prodParsed.hostname.toLowerCase() &&
        demoParsed.pathname === prodParsed.pathname
      ) {
        throw new Error(
          "[demo-isolation] Critical Violation: DEMO_DATABASE_URL points to the same host/database as production.",
        );
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("[demo-isolation]")) {
      throw error;
    }
  }

  return demoUrl;
}

export function getDemoPool(): Pool {
  if (!demoPool) {
    const url = validateDemoDatabaseUrl();
    demoPool = new Pool({ connectionString: url });
  }
  return demoPool;
}

export function isDemoRateLimited(ipAddress: string | null): boolean {
  if (!ipAddress) return false;
  const now = Date.now();
  const windowMs = 10 * 60 * 1000; // 10 minutes
  const maxAttempts = 10;

  const timestamps = demoCreationRateLimitMap.get(ipAddress) ?? [];
  const valid = timestamps.filter((t) => now - t < windowMs);

  if (valid.length >= maxAttempts) {
    return true;
  }

  valid.push(now);
  demoCreationRateLimitMap.set(ipAddress, valid);
  return false;
}

export function isValidDemoSessionId(sessionId: string): boolean {
  return /^demo_[a-f0-9]{16,64}$/.test(sessionId);
}

export async function ensureDemoRegistryTable(): Promise<void> {
  const pool = getDemoPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public._demo_session_registry (
      session_id TEXT PRIMARY KEY,
      created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMP(3) NOT NULL
    );
    CREATE INDEX IF NOT EXISTS _demo_session_registry_expires_at_idx ON public._demo_session_registry (expires_at);
  `);
}

export async function getDemoPrisma(sessionId: string): Promise<PrismaClient> {
  if (!isValidDemoSessionId(sessionId)) {
    throw new Error(`[demo] Invalid demo session ID: ${sessionId}`);
  }

  const existing = demoPrismaCache.get(sessionId);
  if (existing) return existing;

  await warmDemoHostResolution();
  const url = buildDemoPrismaUrl(sessionId);

  const client = new PrismaClient({
    datasources: { db: { url } },
    transactionOptions: {
      maxWait: 10_000,
      timeout: 20_000,
    },
    log: ["error"],
  });

  demoPrismaCache.set(sessionId, client);
  return client;
}

export function getCachedDemoPrisma(sessionId: string): PrismaClient | undefined {
  return demoPrismaCache.get(sessionId);
}

export async function isDemoSessionActive(sessionId: string): Promise<boolean> {
  if (!isValidDemoSessionId(sessionId)) return false;
  try {
    const pool = getDemoPool();
    const res = await pool.query(
      "SELECT 1 FROM public._demo_session_registry WHERE session_id = $1 AND expires_at > NOW()",
      [sessionId],
    );
    return res.rowCount !== null && res.rowCount > 0;
  } catch (error) {
    console.error("[demo] Error checking demo session status:", error);
    return false;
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
    console.warn("[demo] Background cleanup of expired sessions failed:", err?.message);
  });

  await Promise.all([ensureDemoRegistryTable(), warmDemoHostResolution()]);

  const sessionId = `demo_${randomBytes(12).toString("hex")}`;
  const expiresAt = new Date(Date.now() + DEMO_SESSION_TTL_MS);
  const pool = getDemoPool();

  // 1. Register session
  await pool.query(
    "INSERT INTO public._demo_session_registry (session_id, expires_at) VALUES ($1, $2)",
    [sessionId, expiresAt],
  );

  // 2. Provision isolated schema tables using compiled migrations
  cachedDDL ??= getCompiledMigrationDDL();
  await pool.query(`
    CREATE SCHEMA "${sessionId}";
    SET search_path = "${sessionId}", public;
    ${cachedDDL}
  `);

  // 3. Seed sample data into schema
  const prisma = await getDemoPrisma(sessionId);
  await seedDemoSessionData(prisma, DEMO_ADMIN_ID);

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

    const cachedPrisma = demoPrismaCache.get(sessionId);
    if (cachedPrisma) {
      await cachedPrisma.$disconnect().catch(() => {});
      demoPrismaCache.delete(sessionId);
    }
  } catch (error) {
    console.error(`[demo] Failed to clean up session ${sessionId}:`, error);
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
        const cached = demoPrismaCache.get(sessionId);
        if (cached) {
          cached.$disconnect().catch(() => {});
          demoPrismaCache.delete(sessionId);
        }
        count++;
      }
    }

    const sessionIds = res.rows.map((r: { session_id: string }) => r.session_id);
    await pool.query("DELETE FROM public._demo_session_registry WHERE session_id = ANY($1)", [sessionIds]);

    return count;
  } catch (error) {
    console.error("[demo] Failed to clean up expired sessions:", error);
    return 0;
  }
}
