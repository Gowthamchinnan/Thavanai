import { AsyncLocalStorage } from "node:async_hooks";

export interface DbSessionContext {
  isDemo: boolean;
  demoSessionId?: string;
}

export const dbContextStorage = new AsyncLocalStorage<DbSessionContext>();

export function setDbContext(context: DbSessionContext): void {
  dbContextStorage.enterWith(context);
}

export function getDbContext(): DbSessionContext | undefined {
  return dbContextStorage.getStore();
}
