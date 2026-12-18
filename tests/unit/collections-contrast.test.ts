// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  router: {
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mocks.router,
}));

vi.mock("@/app/actions/payments", () => ({
  recordPaymentAction: vi.fn(),
  voidPaymentAction: vi.fn(),
}));

vi.mock("@/app/actions/offline", () => ({
  validateOfflineSyncSessionAction: vi.fn(),
  getOfflineCachedLoansAction: vi.fn(),
  verifyOfflinePinSetupAction: vi.fn(),
}));

import { CollectQueueClient } from "@/components/collections/collect-queue-client";
import type { UnifiedCollectQueueData } from "@/lib/services/collections";

describe("Collections summary header & filter tabs contrast", () => {
  let containerEl: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    containerEl = document.createElement("div");
    document.body.appendChild(containerEl);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    containerEl.remove();
  });

  it("wraps .card-surface inside @layer components in globals.css so Card background utilities are never clobbered", () => {
    const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toMatch(/@layer\s+components\s*\{[\s\S]*?\.card-surface\s*\{/);
  });

  it("renders high-contrast summary card and Today / Overdue / All filter tabs with readable count pills in light and dark modes", async () => {
    const data: UnifiedCollectQueueData = {
      today: "2026-12-18",
      nowInput: "2026-12-18T18:55",
      businessName: "GS Finance",
      tamilHelperLabels: true,
      runVatiFlexibleDays: false,
      permissions: {
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
      },
      todayProgress: {
        collected: "0.00",
        target: "4500.00",
        remainingDueToday: "4500.00",
        percent: 0,
        todayCount: 6,
        overdueCount: 3,
        allCount: 7,
      },
      recentCustomers: [],
      items: [],
    };

    root = createRoot(containerEl);
    await act(async () => {
      root!.render(
        React.createElement(CollectQueueClient, {
          data,
          initialTab: "today",
        }),
      );
    });

    const summaryCard = containerEl.querySelector<HTMLElement>("[aria-label=\"Today's collection summary\"]");
    expect(summaryCard).toBeTruthy();
    expect(summaryCard!.className).toContain("bg-[#004643]");
    expect(summaryCard!.className).toContain("text-white");
    expect(summaryCard!.className).toContain("dark:bg-[#1E1F20]");
    expect(summaryCard!.className).toContain("dark:text-[#F0EDE5]");
    expect(summaryCard!.textContent).toContain("₹0 / ₹4,500");
    expect(summaryCard!.textContent).toContain("0% collected");
    expect(summaryCard!.textContent).toContain("3 overdue · 6 due today");

    const tabs = Array.from(containerEl.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs).toHaveLength(3);

    const activeTab = tabs[0]!;
    expect(activeTab.getAttribute("aria-selected")).toBe("true");
    expect(activeTab.className).toContain("bg-[#004643]");
    expect(activeTab.className).toContain("text-white");
    expect(activeTab.className).not.toContain("bg-primary");
    expect(activeTab.textContent).toContain("Today");
    expect(activeTab.textContent).toContain("6");

    const inactiveTab = tabs[1]!;
    expect(inactiveTab.getAttribute("aria-selected")).toBe("false");
    expect(inactiveTab.className).toContain("bg-white");
    expect(inactiveTab.className).toContain("text-slate-900");
    expect(inactiveTab.className).toContain("dark:bg-[#1E1F20]");
    expect(inactiveTab.className).toContain("dark:text-slate-100");
    expect(inactiveTab.textContent).toContain("Overdue");
    expect(inactiveTab.textContent).toContain("3");

    const allTab = tabs[2]!;
    expect(allTab.textContent).toContain("All");
    expect(allTab.textContent).toContain("7");
  });
});
