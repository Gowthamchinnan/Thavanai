"use client";

import { setOfflineStoragePersistenceMeta } from "@/lib/offline/db";
import {
  OFFLINE_WARM_ROUTES,
  SW_CLIENT_ACK_EVENT_TYPE,
  SW_CLIENT_READY_EVENT_TYPE,
  listScopedCachesToPurge,
  type SwServedFromCacheNotice,
} from "@/lib/offline/sw-policy";
import type { OfflineScope } from "@/lib/offline/types";

export const SW_UPDATE_AVAILABLE_EVENT = "gs-sw-update-available";

let waitingServiceWorker: ServiceWorker | null = null;

export function setWaitingServiceWorker(worker: ServiceWorker | null): void {
  waitingServiceWorker = worker;
  if (typeof window !== "undefined" && worker) {
    window.dispatchEvent(new CustomEvent(SW_UPDATE_AVAILABLE_EVENT));
  }
}

export function getWaitingServiceWorker(): ServiceWorker | null {
  return waitingServiceWorker;
}

export function applyWaitingServiceWorkerUpdate(isSyncing: boolean): boolean {
  if (isSyncing || !waitingServiceWorker) return false;
  waitingServiceWorker.postMessage({ type: "SKIP_WAITING" });
  return true;
}

export function notifySwOfflineConfig(enabled: boolean, scopeDbName: string | null): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const payload = {
    type: "GS_OFFLINE_CONFIG",
    enabled: Boolean(enabled && scopeDbName),
    scopeDbName: enabled ? scopeDbName : null,
  };
  try {
    navigator.serviceWorker.controller?.postMessage(payload);
    void navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage(payload);
      })
      .catch(() => {});
  } catch {
    // Ignore restricted SW messaging environments
  }
}

/**
 * Handshakes with the active controlling Service Worker on document mount to discover
 * whether the current document navigation was served from the scoped offline cache
 * (even when `navigator.onLine === true`, e.g. 4s timeout fallback).
 */
export function probeSwServedFromCacheOnMount(timeoutMs = 150): Promise<SwServedFromCacheNotice | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve(null);
  }
  const controller = navigator.serviceWorker.controller;
  if (!controller) {
    return Promise.resolve(null);
  }

  return new Promise<SwServedFromCacheNotice | null>((resolve) => {
    let settled = false;
    const finish = (notice: SwServedFromCacheNotice | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("message", onMessage);
      resolve(notice);
    };

    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; servedFromCache?: SwServedFromCacheNotice | null }
        | undefined;
      if (!data) return;
      if (data.type === SW_CLIENT_ACK_EVENT_TYPE) {
        finish(data.servedFromCache ?? null);
      }
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    navigator.serviceWorker.addEventListener("message", onMessage);
    try {
      controller.postMessage({ type: SW_CLIENT_READY_EVENT_TYPE });
    } catch {
      finish(null);
    }
  });
}

export async function ensurePersistentStorage(
  scope: OfflineScope,
): Promise<{ supported: boolean; persisted: boolean }> {
  if (typeof navigator === "undefined" || !navigator.storage) {
    await setOfflineStoragePersistenceMeta(scope, false).catch(() => {});
    return { supported: false, persisted: false };
  }

  try {
    const alreadyPersisted =
      typeof navigator.storage.persisted === "function"
        ? await navigator.storage.persisted()
        : false;
    if (alreadyPersisted) {
      await setOfflineStoragePersistenceMeta(scope, true).catch(() => {});
      return { supported: true, persisted: true };
    }

    const granted =
      typeof navigator.storage.persist === "function" ? await navigator.storage.persist() : false;
    await setOfflineStoragePersistenceMeta(scope, Boolean(granted)).catch(() => {});
    return { supported: true, persisted: Boolean(granted) };
  } catch {
    await setOfflineStoragePersistenceMeta(scope, false).catch(() => {});
    return { supported: true, persisted: false };
  }
}

export function detectIosNonStandaloneBrowser(): boolean {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === "number" && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;

  const isStandaloneDisplay = Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches);
  const isNavigatorStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return !isStandaloneDisplay && !isNavigatorStandalone;
}

export async function purgeSwScopedCache(scopeDbName?: string | null): Promise<void> {
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    const payload = {
      type: "GS_PURGE_SCOPE_CACHE",
      scopeDbName: scopeDbName ?? null,
    };
    try {
      navigator.serviceWorker.controller?.postMessage(payload);
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      reg?.active?.postMessage(payload);
    } catch {
      // Ignore
    }
  }

  try {
    if (typeof globalThis !== "undefined" && "caches" in globalThis && globalThis.caches) {
      const keys = await globalThis.caches.keys();
      const targets = listScopedCachesToPurge(keys, scopeDbName);
      await Promise.all(targets.map((key) => globalThis.caches.delete(key)));
    }
  } catch {
    // Ignore Cache API unavailable
  }
}

export interface WarmRoutesProgress {
  completed: number;
  total: number;
  succeeded: number;
  failed: number;
  currentRoute: string;
}

/**
 * Best-effort warming of key app routes + RSC payloads while authenticated & online,
 * so the service worker stores scoped 200 responses before field agents lose signal.
 */
export async function warmOfflineRoutes(
  onProgress?: (progress: WarmRoutesProgress) => void,
): Promise<WarmRoutesProgress> {
  const routes = [...OFFLINE_WARM_ROUTES];
  const total = routes.length;
  let completed = 0;
  let succeeded = 0;
  let failed = 0;

  if (typeof window === "undefined" || !navigator.onLine) {
    return { completed: 0, total, succeeded: 0, failed: total, currentRoute: "" };
  }

  for (const route of routes) {
    onProgress?.({ completed, total, succeeded, failed, currentRoute: route });
    try {
      const [docRes, rscRes] = await Promise.all([
        fetch(route, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }),
        fetch(route, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: { RSC: "1" },
        }),
      ]);
      if (docRes.ok && !docRes.redirected && rscRes.ok && !rscRes.redirected) {
        succeeded += 1;
      } else {
        failed += 1;
      }
    } catch {
      failed += 1;
    }
    completed += 1;
    onProgress?.({ completed, total, succeeded, failed, currentRoute: route });
  }

  return { completed, total, succeeded, failed, currentRoute: "" };
}
