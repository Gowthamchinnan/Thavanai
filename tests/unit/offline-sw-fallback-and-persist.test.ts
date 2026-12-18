// @vitest-environment jsdom
import "fake-indexeddb/auto";
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const refreshMock = vi.fn();
  const router = {
    refresh: refreshMock,
    push: vi.fn(),
    replace: vi.fn(),
  };
  return {
    refreshMock,
    router,
    validateSessionMock: vi.fn(),
    cachedLoansMock: vi.fn(),
    recordPaymentMock: vi.fn(),
    verifyPinSetupMock: vi.fn(),
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => mocks.router,
}));

vi.mock("@/app/actions/offline", () => ({
  validateOfflineSyncSessionAction: mocks.validateSessionMock,
  getOfflineCachedLoansAction: mocks.cachedLoansMock,
  verifyOfflinePinSetupAction: mocks.verifyPinSetupMock,
}));

vi.mock("@/app/actions/payments", () => ({
  recordPaymentAction: mocks.recordPaymentMock,
}));

import { OfflineProvider } from "@/components/offline/offline-provider";
import { formatDateTimeIndia } from "@/lib/dates";
import {
  closeAllOfflineDbs,
  deleteOfflineDb,
  getOfflineStoragePersistenceMeta,
} from "@/lib/offline/db";
import { resolveOfflineScope } from "@/lib/offline/scope";
import { setupOfflinePinSession } from "@/lib/offline/session";
import { ensurePersistentStorage } from "@/lib/offline/sw-client";
import {
  evaluateSwCacheFallbackMessage,
  SW_CLIENT_ACK_EVENT_TYPE,
  SW_CLIENT_READY_EVENT_TYPE,
  SW_SERVED_FROM_CACHE_EVENT_TYPE,
} from "@/lib/offline/sw-policy";

function createMockServiceWorkerContainer() {
  const listeners = new Map<string, Set<(event: MessageEvent) => void>>();
  const postedToSw: unknown[] = [];

  let nextAckFallback: unknown = null;

  const controller = {
    postMessage: vi.fn((data: unknown) => {
      postedToSw.push(data);
      const msg = data as { type?: string };
      if (msg?.type === SW_CLIENT_READY_EVENT_TYPE) {
        queueMicrotask(() => {
          dispatchMessage({
            type: SW_CLIENT_ACK_EVENT_TYPE,
            servedFromCache: nextAckFallback,
          });
        });
      }
    }),
  };

  function dispatchMessage(payload: unknown) {
    const set = listeners.get("message");
    if (!set) return;
    const event = { data: payload } as MessageEvent;
    for (const fn of Array.from(set)) {
      fn(event);
    }
  }

  const container = {
    controller,
    ready: Promise.resolve({ active: controller }),
    addEventListener: vi.fn((type: string, fn: (event: MessageEvent) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: (event: MessageEvent) => void) => {
      listeners.get(type)?.delete(fn);
    }),
  };

  return {
    container,
    postedToSw,
    dispatchMessage,
    setNextAckFallback: (val: unknown) => {
      nextAckFallback = val;
    },
  };
}

describe("SW fallback policy pure checks", () => {
  it("evaluates GS_SERVED_FROM_CACHE strictly against enabled flag, demo status, and matching scope", () => {
    const notice = {
      type: SW_SERVED_FROM_CACHE_EVENT_TYPE,
      scopeDbName: "gs_offline_v1_t1_u1",
      cachedAt: 1_766_000_000_000,
      url: "/collections",
    };

    expect(
      evaluateSwCacheFallbackMessage({
        payload: notice,
        activeScopeDbName: "gs_offline_v1_t1_u1",
        offlineEnabled: true,
        isDemo: false,
      }),
    ).toEqual({
      shouldLockOrFlagStale: true,
      cachedAt: 1_766_000_000_000,
      url: "/collections",
    });

    // Exempt when flag is off or DEMO_GUEST or scope differs
    expect(
      evaluateSwCacheFallbackMessage({
        payload: notice,
        activeScopeDbName: "gs_offline_v1_t1_u1",
        offlineEnabled: false,
        isDemo: false,
      }).shouldLockOrFlagStale,
    ).toBe(false);

    expect(
      evaluateSwCacheFallbackMessage({
        payload: notice,
        activeScopeDbName: "gs_offline_v1_t1_u1",
        offlineEnabled: true,
        isDemo: true,
      }).shouldLockOrFlagStale,
    ).toBe(false);

    expect(
      evaluateSwCacheFallbackMessage({
        payload: notice,
        activeScopeDbName: "gs_offline_v1_other_u2",
        offlineEnabled: true,
        isDemo: false,
      }).shouldLockOrFlagStale,
    ).toBe(false);
  });
});

async function waitForText(el: HTMLElement, needle: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (el.textContent?.includes(needle)) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
  }
  expect(el.textContent).toContain(needle);
}

describe("OfflineProvider lock on SW fallback with navigator.onLine === true & stale-data banner", () => {
  let containerEl: HTMLDivElement;
  let root: Root | null = null;
  let originalSw: ServiceWorkerContainer | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    containerEl = document.createElement("div");
    document.body.appendChild(containerEl);
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    originalSw = navigator.serviceWorker;
    mocks.validateSessionMock.mockResolvedValue({
      ok: true,
      reasonCode: "OK",
      offlineEnabled: true,
      invalidatePin: false,
      needsReauth: false,
      message: "OK",
      serverTime: new Date().toISOString(),
    });
    mocks.cachedLoansMock.mockResolvedValue({ ok: true, loans: [] });
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    containerEl.remove();
    Object.defineProperty(navigator, "serviceWorker", { value: originalSw, configurable: true });
    await closeAllOfflineDbs();
  });

  it("does not lock on normal online 200 ACK when navigator.onLine is true", async () => {
    const scopeInput = { userId: "u_online", tenantId: "t_online", isDemo: false };
    const scope = resolveOfflineScope(scopeInput);
    await deleteOfflineDb(scope).catch(() => {});
    await setupOfflinePinSession({
      scope,
      userId: "u_online",
      tenantId: "t_online",
      role: "CLIENT_OWNER",
      name: "Ravi",
      pin: "4829",
    });

    const swMock = createMockServiceWorkerContainer();
    swMock.setNextAckFallback(null);
    Object.defineProperty(navigator, "serviceWorker", { value: swMock.container, configurable: true });

    root = createRoot(containerEl);
    await act(async () => {
      root!.render(
        React.createElement(
          OfflineProvider,
          {
            scopeInput,
            offlineEnabled: true,
            userName: "Ravi",
          },
          React.createElement("div", { "data-testid": "secret-collections" }, "Secret Collections UI"),
        ),
      );
    });

    await waitForText(containerEl, "Secret Collections UI");
    expect(containerEl.textContent).not.toContain("Unlock · Ravi");
    expect(containerEl.textContent).not.toContain("Showing saved data from");
  });

  it("locks immediately on navigation fallback (even when onLine === true) before rendering children, then unlocks to show IST stale banner", async () => {
    const scopeInput = { userId: "u_fallback", tenantId: "t_fallback", isDemo: false };
    const scope = resolveOfflineScope(scopeInput);
    await deleteOfflineDb(scope).catch(() => {});
    await setupOfflinePinSession({
      scope,
      userId: "u_fallback",
      tenantId: "t_fallback",
      role: "CLIENT_OWNER",
      name: "Kumar",
      pin: "4829",
    });

    const cachedAtMs = Date.parse("2026-12-18T11:30:00.000Z");
    const expectedIst = formatDateTimeIndia(new Date(cachedAtMs));

    const swMock = createMockServiceWorkerContainer();
    swMock.setNextAckFallback({
      type: SW_SERVED_FROM_CACHE_EVENT_TYPE,
      scopeDbName: scope.dbName,
      cachedAt: cachedAtMs,
      url: "/collections",
    });
    Object.defineProperty(navigator, "serviceWorker", { value: swMock.container, configurable: true });

    root = createRoot(containerEl);
    await act(async () => {
      root!.render(
        React.createElement(
          OfflineProvider,
          {
            scopeInput,
            offlineEnabled: true,
            tamilHelperLabels: true,
            userName: "Kumar",
          },
          React.createElement("div", null, "Secret Collections UI"),
        ),
      );
      // Immediately after synchronous layout pass before async ACK resolves, children MUST NOT appear!
      expect(containerEl.textContent).not.toContain("Secret Collections UI");
    });

    // After ACK reports SW fallback -> PinUnlockGate mounted instead of children (even though navigator.onLine === true)
    await waitForText(containerEl, "Unlock · Kumar");
    expect(containerEl.textContent).not.toContain("Secret Collections UI");

    // Enter 4-digit PIN to unlock
    await act(async () => {
      for (const digit of ["4", "8", "2", "9"]) {
        const btn = Array.from(containerEl.querySelectorAll("button")).find(
          (b) => b.textContent?.trim() === digit,
        );
        expect(btn).toBeTruthy();
        btn!.click();
      }
    });

    // Now children render AND stale-data banner displays IST timestamp + Tamil label
    await waitForText(containerEl, "Secret Collections UI");
    expect(containerEl.textContent).toContain(`Showing saved data from ${expectedIst}`);
    expect(containerEl.textContent).toContain("சேமித்த பழைய தகவல்");
  });

  it("locks on RSC cache fallback message when tab is online and shows no-PIN prompt when no PIN was ever set", async () => {
    // 1. Live RSC fallback message locks an online tab
    const scopeInput = { userId: "u_rsc", tenantId: "t_rsc", isDemo: false };
    const scope = resolveOfflineScope(scopeInput);
    await deleteOfflineDb(scope).catch(() => {});
    await setupOfflinePinSession({
      scope,
      userId: "u_rsc",
      tenantId: "t_rsc",
      role: "CLIENT_OWNER",
      name: "Meena",
      pin: "4829",
    });

    const swMock = createMockServiceWorkerContainer();
    swMock.setNextAckFallback(null);
    Object.defineProperty(navigator, "serviceWorker", { value: swMock.container, configurable: true });

    root = createRoot(containerEl);
    await act(async () => {
      root!.render(
        React.createElement(
          OfflineProvider,
          {
            scopeInput,
            offlineEnabled: true,
            userName: "Meena",
          },
          React.createElement("div", null, "Secret Collections UI"),
        ),
      );
    });
    await waitForText(containerEl, "Secret Collections UI");

    // Simulate timeout fallback on RSC fetch via SW message while onLine === true
    await act(async () => {
      swMock.dispatchMessage({
        type: SW_SERVED_FROM_CACHE_EVENT_TYPE,
        scopeDbName: scope.dbName,
        cachedAt: Date.parse("2026-12-18T11:45:00.000Z"),
        url: "/collections/today",
      });
    });
    await waitForText(containerEl, "Unlock · Meena");
    expect(containerEl.textContent).not.toContain("Secret Collections UI");

    // Unmount and test No-PIN case: cached page must show setup/online-login gate instead of children
    await act(async () => {
      root?.unmount();
    });
    const noPinScopeInput = { userId: "u_nopin", tenantId: "t_nopin", isDemo: false };
    const noPinScope = resolveOfflineScope(noPinScopeInput);
    await deleteOfflineDb(noPinScope).catch(() => {});
    swMock.setNextAckFallback({
      type: SW_SERVED_FROM_CACHE_EVENT_TYPE,
      scopeDbName: noPinScope.dbName,
      cachedAt: Date.parse("2026-12-18T11:50:00.000Z"),
      url: "/collections",
    });

    root = createRoot(containerEl);
    await act(async () => {
      root!.render(
        React.createElement(
          OfflineProvider,
          {
            scopeInput: noPinScopeInput,
            offlineEnabled: true,
            userName: "NoPinUser",
          },
          React.createElement("div", null, "Secret Collections UI"),
        ),
      );
    });
    await waitForText(containerEl, "Offline PIN Not Configured");
    expect(containerEl.textContent).not.toContain("Secret Collections UI");
  });

  it("keeps DEMO_GUEST exempt from SW fallback lock", async () => {
    const scopeInput = { userId: "demo_guest", isDemo: true, demoSessionId: "demo_1234" };
    const swMock = createMockServiceWorkerContainer();
    swMock.setNextAckFallback({
      type: SW_SERVED_FROM_CACHE_EVENT_TYPE,
      scopeDbName: resolveOfflineScope(scopeInput).dbName,
      cachedAt: Date.now(),
      url: "/collections",
    });
    Object.defineProperty(navigator, "serviceWorker", { value: swMock.container, configurable: true });

    root = createRoot(containerEl);
    await act(async () => {
      root!.render(
        React.createElement(
          OfflineProvider,
          {
            scopeInput,
            offlineEnabled: true,
            userRole: "DEMO_GUEST",
            userName: "Demo",
          },
          React.createElement("div", null, "Demo Collections UI"),
        ),
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(containerEl.textContent).toContain("Demo Collections UI");
    expect(containerEl.textContent).not.toContain("Unlock");
  });
});

describe("Persistent storage request & meta recording", () => {
  afterEach(async () => {
    await closeAllOfflineDbs();
  });

  it("calls navigator.storage.persist() and records granted/denied/unsupported in offline meta store", async () => {
    const scope = resolveOfflineScope({ tenantId: "persist_t", userId: "u1" });
    await deleteOfflineDb(scope).catch(() => {});

    const originalStorage = navigator.storage;

    try {
      // 1. Not yet persisted, persist() grants true
      const persistAllowMock = vi.fn().mockResolvedValue(true);
      Object.defineProperty(navigator, "storage", {
        value: {
          persisted: vi.fn().mockResolvedValue(false),
          persist: persistAllowMock,
        },
        configurable: true,
      });
      const r1 = await ensurePersistentStorage(scope);
      expect(r1).toEqual({ supported: true, persisted: true });
      expect(persistAllowMock).toHaveBeenCalledTimes(1);
      expect((await getOfflineStoragePersistenceMeta(scope))?.persisted).toBe(true);

      // 2. Already persisted -> does not re-call persist()
      const persistSkipMock = vi.fn();
      Object.defineProperty(navigator, "storage", {
        value: {
          persisted: vi.fn().mockResolvedValue(true),
          persist: persistSkipMock,
        },
        configurable: true,
      });
      const r2 = await ensurePersistentStorage(scope);
      expect(r2).toEqual({ supported: true, persisted: true });
      expect(persistSkipMock).not.toHaveBeenCalled();

      // 3. Denied by browser -> records false
      Object.defineProperty(navigator, "storage", {
        value: {
          persisted: vi.fn().mockResolvedValue(false),
          persist: vi.fn().mockResolvedValue(false),
        },
        configurable: true,
      });
      const r3 = await ensurePersistentStorage(scope);
      expect(r3).toEqual({ supported: true, persisted: false });
      expect((await getOfflineStoragePersistenceMeta(scope))?.persisted).toBe(false);

      // 4. Unsupported environment -> records false cleanly
      Object.defineProperty(navigator, "storage", {
        value: undefined,
        configurable: true,
      });
      const r4 = await ensurePersistentStorage(scope);
      expect(r4).toEqual({ supported: false, persisted: false });
      expect((await getOfflineStoragePersistenceMeta(scope))?.persisted).toBe(false);
    } finally {
      Object.defineProperty(navigator, "storage", {
        value: originalStorage,
        configurable: true,
      });
    }
  });
});
