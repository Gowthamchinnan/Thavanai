import { AsyncLocalStorage } from "node:async_hooks";

export interface DbSessionContext {
  isDemo: boolean;
  demoSessionId?: string;
  clientId?: string;
}

export const dbContextStorage = new AsyncLocalStorage<DbSessionContext>();

export function setDbContext(context: DbSessionContext): void {
  dbContextStorage.enterWith(context);
}

export function getDbContext(): DbSessionContext | undefined {
  return dbContextStorage.getStore();
}

export function runWithDbContext<T>(context: DbSessionContext, fn: () => Promise<T>): Promise<T> {
  return dbContextStorage.run(context, fn);
}

export function getScopeKeyFromContext(context?: DbSessionContext): string {
  if (context?.isDemo) {
    return `demo:${context.demoSessionId || "invalid"}`;
  }
  if (context?.clientId) {
    return `client:${context.clientId}`;
  }
  return "prod";
}

export function getDbScopeKey(): string {
  return getScopeKeyFromContext(getDbContext());
}

const globalForSchemas = globalThis as unknown as {
  prismaClientSchemas?: WeakMap<object, string>;
};

const prismaClientSchemas = globalForSchemas.prismaClientSchemas ?? new WeakMap<object, string>();
globalForSchemas.prismaClientSchemas = prismaClientSchemas;

export function extractSafeSchemaFromUrl(databaseUrl?: string | null): string {
  if (!databaseUrl) return "public";
  try {
    const parsed = new URL(databaseUrl);
    const schema = parsed.searchParams.get("schema")?.trim();
    if (schema && /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(schema)) {
      return schema;
    }
  } catch {}
  return "public";
}

export function registerPrismaClientSchema(client: object, databaseUrl?: string | null): void {
  const schema = extractSafeSchemaFromUrl(databaseUrl);
  if (schema && schema !== "public") {
    prismaClientSchemas.set(client, schema);
  }
}

export function getPrismaClientSchema(client: object): string | undefined {
  return prismaClientSchemas.get(client);
}
