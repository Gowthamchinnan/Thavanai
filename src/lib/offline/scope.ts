import type { OfflineScope, OfflineScopeInput } from "@/lib/offline/types";

const PRIMARY_VIRTUAL_TENANT_ID = "__primary__";

function toUtf8Hex(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Derives a collision-free IndexedDB database name scoped strictly by
 * tenant identity (or demo session id) and user id so two accounts on the
 * same device never share or read each other's offline outbox or loan cache.
 */
export function resolveOfflineScope(input: OfflineScopeInput): OfflineScope {
  const userId = input.userId?.trim();
  if (!userId) {
    throw new Error("Offline scope requires an authenticated userId.");
  }

  const isDemo = Boolean(input.isDemo);
  let tenantKey: string;
  if (isDemo) {
    const demoSessionId = input.demoSessionId?.trim();
    if (!demoSessionId) {
      throw new Error("Offline scope requires demoSessionId for demo sessions.");
    }
    tenantKey = `demo:${demoSessionId}`;
  } else {
    const cleanTenant = input.tenantId?.trim() || PRIMARY_VIRTUAL_TENANT_ID;
    tenantKey = `tenant:${cleanTenant}`;
  }

  return {
    dbName: `gs_offline_v1_${toUtf8Hex(tenantKey)}_${toUtf8Hex(userId)}`,
    tenantKey,
    userId,
    isDemo,
  };
}
