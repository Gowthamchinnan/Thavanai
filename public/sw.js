/**
 * GS Finance Service Worker (Phase 3)
 *
 * SECURITY NOTE: The browser Cache API stores plaintext authenticated HTML and RSC
 * payloads inside per-scope caches (`siva-thul-scoped-v3-<scope>`). The 4-digit PIN
 * is a UI access gate enforced by OfflineProvider before mounting cached UI — it is
 * NOT encryption at rest. Caches are purged on logout, flag-off drain, and scope switch.
 */
const BUILD_VERSION = "v3";
const STATIC_CACHE_NAME = `siva-thul-static-${BUILD_VERSION}`;
const SCOPED_CACHE_PREFIX = `siva-thul-scoped-${BUILD_VERSION}-`;
const OFFLINE_SHELL_URL = "/offline";
const NETWORK_TIMEOUT_MS = 4000;
const MAX_SCOPED_ENTRIES = 60;
const MAX_SCOPED_BYTES = 12 * 1024 * 1024;

const PRECACHE_URLS = [
  OFFLINE_SHELL_URL,
  "/manifest.webmanifest",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/apple-touch-icon.png",
];

// Origin-wide SW keeps authenticated dynamic cache isolated per active scope.
// Caching is disabled by default until the authenticated page sends GS_OFFLINE_CONFIG.
let activeOfflineState = {
  enabled: false,
  scopeDbName: null,
};

// Maps resultingClientId / clientId -> pending cache-fallback metadata so cold/reload
// navigations receive GS_SERVED_FROM_CACHE deterministically before first paint.
const pendingCacheNotices = new Map();

function recordPendingNotice(clientId, notice) {
  if (!clientId) return;
  const now = Date.now();
  for (const [key, value] of pendingCacheNotices.entries()) {
    if (now - value.recordedAt > 60_000) {
      pendingCacheNotices.delete(key);
    }
  }
  pendingCacheNotices.set(clientId, { ...notice, recordedAt: now });
}

function getScopedCacheName(scopeDbName) {
  const safe = String(scopeDbName).replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${SCOPED_CACHE_PREFIX}${safe}`;
}

function buildScopedCacheKey(rawUrl, isRsc) {
  const url = new URL(rawUrl);
  if (isRsc) {
    url.searchParams.delete("_rsc");
    url.searchParams.set("__gs_rsc", "1");
  }
  return url.toString();
}

function isNeverCachePath(pathname) {
  if (pathname === "/login" || pathname === "/sw.js") return true;
  if (pathname.startsWith("/api/")) return true;
  if (pathname.startsWith("/platform-admin")) return true;
  if (pathname.startsWith("/track/")) return true;
  if (pathname.startsWith("/_next/data/")) return true;
  if (pathname.startsWith("/_next/image")) return true;
  return false;
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === OFFLINE_SHELL_URL
  );
}

function isOfflineRouteAllowlisted(pathname) {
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

function isAuthOrRedirect(response) {
  if (response.type === "opaqueredirect" || response.redirected) return true;
  if (response.status === 401 || response.status === 403) return true;
  if (response.status >= 300 && response.status < 400) return true;
  return false;
}

function shouldCacheResponse(response) {
  return (
    response &&
    response.ok &&
    response.status === 200 &&
    !response.redirected &&
    response.type === "basic"
  );
}

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function putScopedEntryWithEviction(cacheName, cacheKey, response) {
  const cache = await caches.open(cacheName);
  const clone = response.clone();
  const headers = new Headers(clone.headers);
  const bodyBuffer = await clone.arrayBuffer();
  headers.set("x-gs-cached-at", String(Date.now()));
  headers.set("x-gs-size-bytes", String(bodyBuffer.byteLength));

  const storable = new Response(bodyBuffer, {
    status: clone.status,
    statusText: clone.statusText,
    headers,
  });

  await cache.delete(cacheKey).catch(() => {});
  await cache.put(cacheKey, storable);

  const keys = await cache.keys();
  let totalBytes = 0;
  const meta = [];
  for (const req of keys) {
    const item = await cache.match(req);
    const sizeHeader = Number(item?.headers.get("x-gs-size-bytes") || "0");
    const size = Number.isFinite(sizeHeader) ? sizeHeader : 0;
    totalBytes += size;
    meta.push({ req, size });
  }

  while (meta.length > MAX_SCOPED_ENTRIES || totalBytes > MAX_SCOPED_BYTES) {
    const oldest = meta.shift();
    if (!oldest) break;
    totalBytes -= oldest.size;
    await cache.delete(oldest.req).catch(() => {});
  }
}

async function purgeScopedCaches(targetScopeDbName) {
  const keys = await caches.keys();
  if (targetScopeDbName) {
    const exact = getScopedCacheName(targetScopeDbName);
    await Promise.all(keys.filter((k) => k === exact).map((k) => caches.delete(k)));
    return;
  }
  await Promise.all(keys.filter((k) => k.startsWith(SCOPED_CACHE_PREFIX)).map((k) => caches.delete(k)));
}

function cloneWithFallbackHeader(cachedResponse) {
  const headers = new Headers(cachedResponse.headers);
  headers.set("x-gs-served-from-cache", "1");
  return new Response(cachedResponse.body, {
    status: cachedResponse.status,
    statusText: cachedResponse.statusText,
    headers,
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => undefined),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => {
              if (key.startsWith("siva-thul-static-") && key !== STATIC_CACHE_NAME) return true;
              if (key.startsWith("siva-thul-scoped-") && !key.startsWith(SCOPED_CACHE_PREFIX)) return true;
              return false;
            })
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "GS_CLIENT_READY") {
    const sourceId = event.source && "id" in event.source ? event.source.id : null;
    const pending = sourceId ? pendingCacheNotices.get(sourceId) : null;
    if (sourceId && pending) {
      pendingCacheNotices.delete(sourceId);
    }
    const cleanNotice = pending
      ? {
          type: pending.type,
          scopeDbName: pending.scopeDbName,
          cachedAt: pending.cachedAt,
          url: pending.url,
        }
      : null;
    event.source?.postMessage({ type: "GS_CLIENT_ACK", servedFromCache: cleanNotice });
    return;
  }

  if (data.type === "GS_OFFLINE_CONFIG") {
    const prevScope = activeOfflineState.scopeDbName;
    const nextEnabled = Boolean(data.enabled && data.scopeDbName);
    const nextScope = nextEnabled ? String(data.scopeDbName) : null;
    activeOfflineState = { enabled: nextEnabled, scopeDbName: nextScope };
    if (prevScope && prevScope !== nextScope) {
      event.waitUntil(purgeScopedCaches(prevScope).catch(() => {}));
    }
    return;
  }

  if (data.type === "GS_PURGE_SCOPE_CACHE") {
    if (!data.scopeDbName || data.scopeDbName === activeOfflineState.scopeDbName) {
      activeOfflineState = { enabled: false, scopeDbName: null };
    }
    event.waitUntil(purgeScopedCaches(data.scopeDbName || null).catch(() => {}));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET") return;
  if (url.origin !== self.location.origin) return;
  if (request.headers.has("next-action")) return;
  if (isNeverCachePath(url.pathname)) return;

  // 1. Immutable static assets + manifest + /offline shell -> Cache First
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (shouldCacheResponse(response)) {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      }),
    );
    return;
  }

  // 2. Allowlisted authenticated routes & RSC payloads (ONLY when enableOfflineMode is ON for active scope)
  if (
    activeOfflineState.enabled &&
    activeOfflineState.scopeDbName &&
    isOfflineRouteAllowlisted(url.pathname)
  ) {
    const scopeDbName = activeOfflineState.scopeDbName;
    const scopeCacheName = getScopedCacheName(scopeDbName);
    const isRsc = request.headers.has("rsc") || url.searchParams.has("_rsc");
    const cacheKey = buildScopedCacheKey(request.url, isRsc);

    event.respondWith(
      (async () => {
        try {
          const networkRes = await fetchWithTimeout(request, NETWORK_TIMEOUT_MS);
          if (isAuthOrRedirect(networkRes)) {
            return networkRes;
          }
          if (shouldCacheResponse(networkRes)) {
            await putScopedEntryWithEviction(scopeCacheName, cacheKey, networkRes).catch(() => {});
          }
          return networkRes;
        } catch {
          const cache = await caches.open(scopeCacheName);
          const cached = await cache.match(cacheKey, { ignoreVary: true });
          if (cached) {
            const cachedAtHeader = Number(cached.headers.get("x-gs-cached-at") || "0");
            const notice = {
              type: "GS_SERVED_FROM_CACHE",
              scopeDbName,
              cachedAt: Number.isFinite(cachedAtHeader) && cachedAtHeader > 0 ? cachedAtHeader : Date.now(),
              url: url.pathname,
            };

            if (request.mode === "navigate") {
              recordPendingNotice(event.resultingClientId || event.clientId, notice);
            } else if (event.clientId) {
              const client = await self.clients.get(event.clientId).catch(() => null);
              client?.postMessage(notice);
            }

            return cloneWithFallbackHeader(cached);
          }
          if (request.mode === "navigate") {
            const staticCache = await caches.open(STATIC_CACHE_NAME);
            const offlineShell = await staticCache.match(OFFLINE_SHELL_URL);
            if (offlineShell) return offlineShell;
          }
          return new Response("Offline", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      })(),
    );
    return;
  }

  // 3. Uncached navigations -> network first; on failure serve /offline shell
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const staticCache = await caches.open(STATIC_CACHE_NAME);
        const shell = await staticCache.match(OFFLINE_SHELL_URL);
        if (shell) return shell;
        return new Response("Offline", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }),
    );
  }
});
