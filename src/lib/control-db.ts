import { ControlDatabaseUnavailableError, isTransientDbError } from "@/lib/errors";
import { withDbRetry } from "@/lib/db";
import { PrismaClient as ControlPrismaClient } from "@prisma/control-client";

function normalizeControlDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "postgres:" || parsed.protocol === "postgresql:") {
      if (!parsed.searchParams.has("connect_timeout")) parsed.searchParams.set("connect_timeout", "20");
      if (!parsed.searchParams.has("pool_timeout")) parsed.searchParams.set("pool_timeout", "20");
      if (!parsed.searchParams.has("connection_limit")) {
        const isServerless = process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
        parsed.searchParams.set("connection_limit", isServerless ? "3" : "5");
      }
      if (
        (parsed.hostname.includes("-pooler.") || parsed.hostname.includes(".pooler.")) &&
        !parsed.searchParams.has("pgbouncer")
      ) {
        parsed.searchParams.set("pgbouncer", "true");
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function getControlDatabaseUrl(): string | null {
  const raw = process.env.CONTROL_DATABASE_URL?.trim();
  return raw ? normalizeControlDatabaseUrl(raw) : null;
}

export function isControlDbConfigured(): boolean {
  return Boolean(getControlDatabaseUrl());
}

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

const globalForControl = globalThis as unknown as {
  controlPrisma?: ControlPrismaClient;
  controlPrismaUrl?: string;
};

function createControlPrismaClient(url: string): ControlPrismaClient {
  const base = new ControlPrismaClient({
    datasources: { db: { url } },
    transactionOptions: { maxWait: 10_000, timeout: 20_000 },
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

  const extended = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          if (!READ_OPERATIONS.has(operation)) {
            return query(args);
          }
          return withDbRetry(() => query(args), { attempts: 3, baseDelayMs: 250, context: `control.${operation}` });
        },
      },
    },
  });

  return extended as unknown as ControlPrismaClient;
}

export function getControlPrisma(): ControlPrismaClient {
  const url = getControlDatabaseUrl();
  if (!url) {
    throw new ControlDatabaseUnavailableError(
      "CONTROL_DATABASE_URL is not configured. Configure it to use Platform Control Plane features.",
    );
  }
  if (!globalForControl.controlPrisma || globalForControl.controlPrismaUrl !== url) {
    globalForControl.controlPrisma = createControlPrismaClient(url);
    globalForControl.controlPrismaUrl = url;
  }
  return globalForControl.controlPrisma;
}

export async function checkControlDatabaseHealth(): Promise<{ configured: boolean; ok: boolean }> {
  const url = getControlDatabaseUrl();
  if (!url) return { configured: false, ok: false };
  try {
    const client = getControlPrisma();
    await client.$queryRaw`SELECT 1`;
    return { configured: true, ok: true };
  } catch (err) {
    if (isTransientDbError(err)) {
      return { configured: true, ok: false };
    }
    return { configured: true, ok: false };
  }
}
