/**
 * Service Worker cache policy for Phase 3.
 *
 * SECURITY NOTE: The browser Cache API holds plaintext authenticated HTML and RSC
 * payloads for allowlisted offline routes (scoped per tenant+user cache name and
 * purged on logout/flag-off). The 4-digit PIN is a local UI/access gate that keeps
 * cached routes unmounted until unlocked — it is NOT encryption at rest for Cache API entries.
 */
export const SW_BUILD_VERSION = "v3";
export const SW_STATIC_CACHE_NAME = `siva-thul-static-${SW_BUILD_VERSION}`;
export const SW_SCOPED_CACHE_PREFIX = `siva-thul-scoped-${SW_BUILD_VERSION}-`;
export const SW_OFFLINE_SHELL_URL = "/offline";
export const SW_NETWORK_TIMEOUT_MS = 4000;
export const SW_MAX_SCOPED_ENTRIES = 60;
export const SW_MAX_SCOPED_BYTES = 12 * 1024 * 1024;

export const OFFLINE_WARM_ROUTES = [
  "/dashboard",
  "/collections",
  "/collections/today",
  "/collections/overdue",
  "/collections/upcoming",
  "/loans",
  "/customers",
  "/settings/sync",
] as const;

export function getScopedCacheName(scopeDbName: string): string {
  const safeScope = scopeDbName.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${SW_SCOPED_CACHE_PREFIX}${safeScope}`;
}

export function buildScopedCacheKey(rawUrl: string, isRsc: boolean): string {
  const url = new URL(rawUrl);
  if (isRsc) {
    url.searchParams.delete("_rsc");
    url.searchParams.set("__gs_rsc", "1");
  }
  return url.toString();
}

export type SwRouteStrategy = "BYPASS" | "STATIC_CACHE_FIRST" | "SCOPED_NETWORK_FIRST" | "NAV_OFFLINE_FALLBACK";

export interface ClassifySwRequestInput {
  method: string;
  pathname: string;
  origin: string;
  selfOrigin: string;
  mode?: string;
  hasNextActionHeader?: boolean;
  isOfflineEnabled?: boolean;
  scopeDbName?: string | null;
}

const NEVER_CACHE_PREFIXES = [
  "/api/auth/",
  "/api/health",
  "/api/demo/",
  "/api/platform-admin",
  "/api/reports",
  "/platform-admin",
  "/track/",
  "/_next/data/",
  "/_next/image",
];

function isNeverCachePath(pathname: string): boolean {
  if (pathname === "/login" || pathname === "/sw.js") return true;
  if (NEVER_CACHE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
  if (/^\/api\/loans\/[^/]+\/statement/.test(pathname)) return true;
  if (/^\/api\/payments\/[^/]+\/receipt/.test(pathname)) return true;
  if (pathname.startsWith("/api/")) return true;
  return false;
}

function isOfflineRouteAllowlisted(pathname: string): boolean {
  if (pathname === "/dashboard" || pathname === "/customers" || pathname === "/settings/sync") {
    return true;
  }
  if (pathname === "/collections" || pathname.startsWith("/collections/")) {
    return true;
  }
  if (pathname === "/loans" || /^\/loans\/[^/]+$/.test(pathname)) {
    return pathname !== "/loans/new";
  }
  return false;
}

export function classifySwRequest(input: ClassifySwRequestInput): SwRouteStrategy {
  if (input.method !== "GET") return "BYPASS";
  if (input.origin !== input.selfOrigin) return "BYPASS";
  if (input.hasNextActionHeader) return "BYPASS";
  if (isNeverCachePath(input.pathname)) return "BYPASS";

  if (
    input.pathname.startsWith("/_next/static/") ||
    input.pathname.startsWith("/icons/") ||
    input.pathname === "/manifest.webmanifest" ||
    input.pathname === SW_OFFLINE_SHELL_URL
  ) {
    return "STATIC_CACHE_FIRST";
  }

  if (input.isOfflineEnabled && input.scopeDbName && isOfflineRouteAllowlisted(input.pathname)) {
    return "SCOPED_NETWORK_FIRST";
  }

  if (input.mode === "navigate") {
    return "NAV_OFFLINE_FALLBACK";
  }

  return "BYPASS";
}

export function shouldCacheNetworkResponse(res: {
  ok: boolean;
  status: number;
  redirected?: boolean;
  type?: string;
}): boolean {
  if (!res.ok || res.status !== 200) return false;
  if (res.redirected) return false;
  if (res.type && res.type !== "basic") return false;
  return true;
}

/**
 * Auth failures and server redirects (e.g. 307 to /login, 401, 403) MUST be returned
 * directly to the browser and NEVER replaced by a stale cached page.
 */
export function isAuthOrRedirectResponse(res: {
  status: number;
  redirected?: boolean;
  type?: string;
}): boolean {
  if (res.type === "opaqueredirect" || res.redirected) return true;
  if (res.status === 401 || res.status === 403) return true;
  if (res.status >= 300 && res.status < 400) return true;
  return false;
}

export function listScopedCachesToPurge(
  allCacheKeys: string[],
  targetScopeDbName?: string | null,
): string[] {
  if (targetScopeDbName) {
    const exact = getScopedCacheName(targetScopeDbName);
    return allCacheKeys.filter((k) => k === exact);
  }
  return allCacheKeys.filter((k) => k.startsWith(SW_SCOPED_CACHE_PREFIX));
}

export const SW_SERVED_FROM_CACHE_EVENT_TYPE = "GS_SERVED_FROM_CACHE";
export const SW_CLIENT_READY_EVENT_TYPE = "GS_CLIENT_READY";
export const SW_CLIENT_ACK_EVENT_TYPE = "GS_CLIENT_ACK";

export interface SwServedFromCacheNotice {
  type: typeof SW_SERVED_FROM_CACHE_EVENT_TYPE;
  scopeDbName: string;
  cachedAt: number;
  url: string;
}

/**
 * Pure helper describing whether a SW fallback event applies to the active non-demo
 * scope and should engage the offline lock gate + stale-data banner.
 */
export function evaluateSwCacheFallbackMessage(params: {
  payload: unknown;
  activeScopeDbName: string | null;
  offlineEnabled: boolean;
  isDemo: boolean;
}): { shouldLockOrFlagStale: boolean; cachedAt: number | null; url: string | null } {
  if (!params.offlineEnabled || params.isDemo || !params.activeScopeDbName) {
    return { shouldLockOrFlagStale: false, cachedAt: null, url: null };
  }
  if (!params.payload || typeof params.payload !== "object") {
    return { shouldLockOrFlagStale: false, cachedAt: null, url: null };
  }
  const msg = params.payload as Partial<SwServedFromCacheNotice>;
  if (msg.type !== SW_SERVED_FROM_CACHE_EVENT_TYPE) {
    return { shouldLockOrFlagStale: false, cachedAt: null, url: null };
  }
  if (msg.scopeDbName && msg.scopeDbName !== params.activeScopeDbName) {
    return { shouldLockOrFlagStale: false, cachedAt: null, url: null };
  }
  const cachedAt = typeof msg.cachedAt === "number" && Number.isFinite(msg.cachedAt) && msg.cachedAt > 0
    ? msg.cachedAt
    : Date.now();
  return {
    shouldLockOrFlagStale: true,
    cachedAt,
    url: typeof msg.url === "string" ? msg.url : null,
  };
}
