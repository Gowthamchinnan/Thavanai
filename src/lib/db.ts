import { PrismaClient } from "@prisma/client";
import {
  DemoUnavailableError,
  TenantUnavailableError,
  isBenignConnectionCloseMessage,
  isDemoSchemaMissingError,
  isDemoUnavailableError,
  isDatabaseUnavailableError,
  isRetryableTransactionConflictError,
  isTenantUnavailableError,
  isTransientDbError,
  logServerError,
  sanitizeLogMessage,
} from "@/lib/errors";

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
  options: { attempts?: number; baseDelayMs?: number; context?: string; retryOnConflict?: boolean } = {},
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
      const shouldRetry =
        isTransientDbError(error) ||
        (Boolean(options.retryOnConflict) && isRetryableTransactionConflictError(error));
      if (attempt === attempts - 1 || !shouldRetry) throw error;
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
    await runWithDbContext({ isDemo: false }, () =>
      withDbRetry(() => productionPrisma.$queryRaw`SELECT 1`, { attempts: 2, baseDelayMs: 250, context: "healthcheck" }),
    );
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
      maxWait: 15_000,
      timeout: 35_000,
    },
    log: isTestEnv
      ? ["error"]
      : [
          { emit: "stdout", level: "warn" },
          { emit: "event", level: "error" },
        ],
  });

  // Neon closes idle sockets on its own; those closes are expected and retried,
  // so only surface genuine engine errors instead of "Error { kind: Closed }" spam.
  base.$on("error", (event) => {
    if (isBenignConnectionCloseMessage(event.message)) return;
    console.error(`[prisma:error] ${sanitizeLogMessage(event.message)}`);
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

import {
  getDbContext,
  getPrismaClientSchema,
  registerPrismaClientSchema,
  runWithDbContext,
} from "@/lib/db-context";
import { getDemoPrisma, getCachedDemoPrisma, evictDemoPrisma, isDemoSessionActive, isValidDemoSessionId } from "@/lib/demo/demo-engine";
import { getClientPrisma } from "@/lib/client-db-manager";

const globalForPrisma = globalThis as unknown as { productionPrisma?: PrismaClient; prisma?: PrismaClient };

export const productionPrisma: PrismaClient = globalForPrisma.productionPrisma ?? createPrismaClient();
globalForPrisma.productionPrisma = productionPrisma;
registerPrismaClientSchema(productionPrisma, resolvedDatabaseUrl);

/**
 * Resolves the active Prisma client strictly by explicit request context or verified NextAuth
 * session, failing closed whenever Demo or Client resolution fails.
 */
export async function resolveActivePrisma(): Promise<PrismaClient> {
  const context = getDbContext();
  if (context) {
    if (context.isDemo) {
      const demoSessionId = context.demoSessionId;
      if (!demoSessionId || !isValidDemoSessionId(demoSessionId)) {
        throw new DemoUnavailableError("Demo session context is invalid.");
      }
      try {
        return await getDemoPrisma(demoSessionId);
      } catch (err) {
        logServerError("db.resolveActivePrisma.demoContext", err);
        if (isDemoSchemaMissingError(err)) {
          await evictDemoPrisma(demoSessionId);
          throw new DemoUnavailableError("Demo session has expired. Start a new demo.", err);
        }
        throw new DemoUnavailableError("Demo database is unavailable.", err);
      }
    }
    if (context.clientId) {
      return getClientPrisma(context.clientId);
    }
    return productionPrisma;
  }

  try {
    const { auth } = await import("@/auth");
    const session = await auth();
    if (session?.user) {
      if (session.user.role === "PLATFORM_ADMIN") {
        throw new TenantUnavailableError("Platform Admin sessions cannot directly access tenant financial databases.");
      }
      if (session.user.role === "CLIENT_OWNER" && !session.user.clientId) {
        throw new TenantUnavailableError("Client session is missing tenant assignment.");
      }
      if (session.user.role === "DEMO_GUEST" && !session.user.isDemo) {
        throw new DemoUnavailableError("Demo session is invalid.");
      }
      if (session.user.isDemo) {
        const sessionId = session.user.demoSessionId;
        if (!sessionId || !isValidDemoSessionId(sessionId)) {
          throw new DemoUnavailableError("Demo session identifier is invalid.");
        }
        let active = false;
        try {
          active = await isDemoSessionActive(sessionId);
        } catch (err) {
          logServerError("db.resolveActivePrisma.demoStatus", err);
          await evictDemoPrisma(sessionId);
          if (isDatabaseUnavailableError(err)) {
            throw new DemoUnavailableError("Demo session is unavailable right now. Start a new demo.", err);
          }
          throw new DemoUnavailableError("Could not verify demo session status.", err);
        }
        if (!active) {
          await evictDemoPrisma(sessionId);
          throw new DemoUnavailableError("Demo session has expired.");
        }
        try {
          return await getDemoPrisma(sessionId);
        } catch (err) {
          logServerError("db.resolveActivePrisma.demoSession", err);
          if (isDemoSchemaMissingError(err)) {
            await evictDemoPrisma(sessionId);
            throw new DemoUnavailableError("Demo session has expired. Start a new demo.", err);
          }
          throw new DemoUnavailableError("Demo database is unavailable.", err);
        }
      }
      if (session.user.clientId) {
        return getClientPrisma(session.user.clientId);
      }
      return productionPrisma;
    }
  } catch (err) {
    if (isDemoUnavailableError(err) || isTenantUnavailableError(err) || isDatabaseUnavailableError(err)) {
      throw err;
    }
    // Session lookup is unavailable outside Next.js request scopes (CLI scripts, integration tests).
  }

  return productionPrisma;
}

export function getActivePrisma(): PrismaClient {
  const context = getDbContext();
  if (context?.isDemo) {
    if (!context.demoSessionId || !isValidDemoSessionId(context.demoSessionId)) {
      throw new DemoUnavailableError("Demo session context is invalid.");
    }
    const cached = getCachedDemoPrisma(context.demoSessionId);
    if (!cached) {
      throw new DemoUnavailableError("Demo database client is not initialized.");
    }
    return cached;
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
        const targetSchema = getPrismaClientSchema(client);
        if (targetSchema && targetSchema !== "public" && typeof arg === "function") {
          const userFn = arg as (tx: unknown) => Promise<unknown>;
          return txMethod.apply(client, [
            async (tx: unknown) => {
              await (tx as { $executeRawUnsafe: (q: string) => Promise<unknown> }).$executeRawUnsafe(
                `SET LOCAL search_path TO "${targetSchema}", public`,
              );
              return userFn(tx);
            },
            options,
          ]);
        }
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
