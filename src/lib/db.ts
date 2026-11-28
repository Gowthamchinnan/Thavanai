import { PrismaClient } from "@prisma/client";
import { isTransientDbError } from "@/lib/errors";

const DATABASE_ENV_KEYS = [
  "DATABASE_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL",
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING",
] as const;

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

function normalizeDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "postgres:" || parsed.protocol === "postgresql:") {
      if (!parsed.searchParams.has("connect_timeout")) {
        parsed.searchParams.set("connect_timeout", "20");
      }
      if (!parsed.searchParams.has("pool_timeout")) {
        parsed.searchParams.set("pool_timeout", "20");
      }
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

function resolveRawDatabaseUrl(): { url: string | null; source: string } {
  for (const key of DATABASE_ENV_KEYS) {
    const value = process.env[key];
    if (value && value.trim()) return { url: value.trim(), source: key };
  }
  return { url: null, source: "missing" };
}

const resolved = resolveRawDatabaseUrl();
const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";
const isTestEnv = process.env.NODE_ENV === "test";

const resolvedDatabaseUrl = resolved.url
  ? normalizeDatabaseUrl(resolved.url)
  : isTestEnv
    ? "postgresql://postgres:postgres@127.0.0.1:5432/test"
    : null;

if (resolvedDatabaseUrl && !process.env.DATABASE_URL) {
  process.env.DATABASE_URL = resolvedDatabaseUrl;
}

if (!resolvedDatabaseUrl && !isBuildPhase) {
  console.error(
    "[db] DATABASE_URL is not set. Configure DATABASE_URL (or POSTGRES_PRISMA_URL) in the environment.",
  );
}

export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: { attempts?: number; baseDelayMs?: number; context?: string } = {},
): Promise<T> {
  const attempts = Math.max(1, options.attempts ?? 4);
  const baseDelayMs = Math.max(1, options.baseDelayMs ?? 300);
  const context = options.context ?? "database operation";
  let lastError: unknown;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1 || !isTransientDbError(error)) throw error;
      const delay = baseDelayMs * 2 ** attempt;
      console.warn(
        `[db] transient connection error during ${context}; retrying in ${delay}ms (attempt ${attempt + 2}/${attempts})`,
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}

export async function checkDatabaseHealth(): Promise<{ ok: true } | { ok: false }> {
  try {
    await withDbRetry(() => prisma.$queryRaw`SELECT 1`, { attempts: 2, baseDelayMs: 250, context: "healthcheck" });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

function createPrismaClient(): PrismaClient {
  if (!resolvedDatabaseUrl && !isBuildPhase && !isTestEnv) {
    throw new Error("Database configuration error: DATABASE_URL is not configured.");
  }

  const base = new PrismaClient({
    ...(resolvedDatabaseUrl ? { datasources: { db: { url: resolvedDatabaseUrl } } } : {}),
    transactionOptions: {
      maxWait: 10_000,
      timeout: 20_000,
    },
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

  const extended = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          if (!READ_OPERATIONS.has(operation)) {
            return query(args);
          }
          return withDbRetry(() => query(args), { attempts: 4, baseDelayMs: 250, context: operation });
        },
      },
    },
  });

  return extended as unknown as PrismaClient;
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();

globalForPrisma.prisma = prisma;
