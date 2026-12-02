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

import { getDbContext } from "@/lib/db-context";
import { getDemoPrisma, getCachedDemoPrisma, isDemoSessionActive, isValidDemoSessionId } from "@/lib/demo/demo-engine";

const globalForPrisma = globalThis as unknown as { productionPrisma?: PrismaClient; prisma?: PrismaClient };

export const productionPrisma: PrismaClient = globalForPrisma.productionPrisma ?? createPrismaClient();
globalForPrisma.productionPrisma = productionPrisma;

export async function resolveActivePrisma(): Promise<PrismaClient> {
  const context = getDbContext();
  if (context?.isDemo && context?.demoSessionId) {
    try {
      return await getDemoPrisma(context.demoSessionId);
    } catch (err) {
      console.warn("[db] Could not initialize demo prisma client for context; falling back to production:", err);
      return productionPrisma;
    }
  }
  if (context && !context.isDemo) {
    return productionPrisma;
  }

  try {
    const { auth } = await import("@/auth");
    const session = await auth();
    if (session?.user) {
      if (session.user.isDemo && session.user.demoSessionId && isValidDemoSessionId(session.user.demoSessionId)) {
        try {
          if (await isDemoSessionActive(session.user.demoSessionId)) {
            return await getDemoPrisma(session.user.demoSessionId);
          }
        } catch (err) {
          console.warn("[db] Demo prisma resolution failed for session; falling back to production:", err);
        }
      }
      return productionPrisma;
    }
  } catch {
    // Session lookup failed or outside request
  }

  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    const demoId = cookieStore.get("siva_demo_session")?.value;
    if (demoId && isValidDemoSessionId(demoId)) {
      try {
        if (await isDemoSessionActive(demoId)) {
          return await getDemoPrisma(demoId);
        }
      } catch (err) {
        console.warn("[db] Demo prisma resolution failed for cookie; falling back to production:", err);
      }
    }
  } catch {
    // Outside request context (e.g. scripts, background jobs, unit tests)
  }

  return productionPrisma;
}

export function getActivePrisma(): PrismaClient {
  const context = getDbContext();
  if (context?.isDemo && context?.demoSessionId) {
    return getCachedDemoPrisma(context.demoSessionId) ?? productionPrisma;
  }
  return productionPrisma;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    if (prop === "then") return undefined;

    if (prop === "$transaction") {
      return async function (arg: unknown, options?: unknown) {
        const client = await resolveActivePrisma();
        const txMethod = client.$transaction as (a: unknown, b?: unknown) => Promise<unknown>;
        return txMethod.apply(client, [arg, options]);
      };
    }

    if (
      prop === "$queryRaw" ||
      prop === "$executeRaw" ||
      prop === "$queryRawUnsafe" ||
      prop === "$executeRawUnsafe"
    ) {
      return async function (...args: unknown[]) {
        const client = await resolveActivePrisma();
        const rawMethod = (client as unknown as Record<string | symbol, (...a: unknown[]) => unknown>)[prop];
        return rawMethod.apply(client, args);
      };
    }

    if (typeof prop === "string" && prop.startsWith("$")) {
      return async function (...args: unknown[]) {
        const client = await resolveActivePrisma();
        const fn = (client as unknown as Record<string | symbol, unknown>)[prop];
        return typeof fn === "function" ? fn.apply(client, args) : fn;
      };
    }

    return new Proxy({}, {
      get(_modelTarget, methodProp) {
        if (methodProp === "then") return undefined;

        return async function (...args: unknown[]) {
          const client = await resolveActivePrisma();
          const delegate = (client as unknown as Record<string | symbol, unknown>)[prop] as Record<string | symbol, unknown> | undefined;
          if (!delegate) {
            throw new Error(`Prisma model '${String(prop)}' not found.`);
          }
          const fn = delegate[methodProp];
          if (typeof fn !== "function") {
            return fn;
          }
          return fn.apply(delegate, args);
        };
      },
    });
  },
});

globalForPrisma.prisma = prisma;
