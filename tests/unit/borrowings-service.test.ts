import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, context, ConcurrentModificationError } = vi.hoisted(() => ({
  store: new Map<string, { value: unknown; version: number }>(),
  context: { current: { isDemo: false, clientId: "client_1" } as { isDemo: boolean; clientId?: string; demoSessionId?: string } },
  ConcurrentModificationError: class ConcurrentModificationError extends Error {},
}));

vi.mock("@/lib/effective-db-context", () => ({
  resolveEffectiveDbContext: async () => context.current,
}));

vi.mock("@/lib/services/feature-guard", () => ({
  assertFundPartnersEnabled: async () => {},
}));

vi.mock("@/lib/platform-control", () => ({
  PRIMARY_VIRTUAL_CLIENT_ID: "primary-virtual",
  ConcurrentModificationError,
  readTenantScopedValue: async (namespace: string, scope: string, fallback: unknown) =>
    store.get(`${namespace}:${scope}`)?.value ?? fallback,
  readTenantScopedValueFresh: async (namespace: string, scope: string, fallback: unknown) =>
    store.get(`${namespace}:${scope}`)?.value ?? fallback,
  writeTenantScopedValueCas: async (namespace: string, scope: string, expectedVersion: number, value: object) => {
    const key = `${namespace}:${scope}`;
    const current = store.get(key);
    const version = current?.version ?? 0;
    if (version !== expectedVersion) throw new ConcurrentModificationError("stale version");
    const next = { ...value, version: version + 1 };
    store.set(key, { value: next, version: version + 1 });
    return next;
  },
}));

import {
  createBorrowing,
  getBorrowingsDashboardData,
  recordBorrowingRepayment,
} from "@/lib/services/fund-partners";
import { computeBorrowingSummary } from "@/lib/borrowings-calc";

describe("borrowings loader", () => {
  beforeEach(() => {
    store.clear();
    context.current = { isDemo: false, clientId: "client_1" };
  });

  it("returns an empty state for a tenant with no stored rows", async () => {
    const data = await getBorrowingsDashboardData();
    expect(data.isDemo).toBe(false);
    expect(data.borrowings).toEqual([]);
    expect(data.repayments).toEqual([]);
    expect(store.size).toBe(0);
  });

  it("seeds the demo workspace once and reads it back", async () => {
    context.current = { isDemo: true, demoSessionId: "demo_1234567890abcdef1234" };

    const first = await getBorrowingsDashboardData();
    expect(first.isDemo).toBe(true);
    expect(first.borrowings).toHaveLength(3);
    expect(first.repayments).toHaveLength(3);
    expect(store.size).toBe(1);

    const second = await getBorrowingsDashboardData();
    expect(second.borrowings).toHaveLength(3);
    expect(store.size).toBe(1);
  });

  it("reads pre-existing tenant rows and persists new borrowings with CAS versions", async () => {
    const created = await createBorrowing({
      lenderName: "Senthil",
      amount: "20000",
      repaymentType: "HAND_LOAN",
    });
    expect(created.lenderName).toBe("Senthil");

    const data = await getBorrowingsDashboardData();
    expect(data.borrowings).toHaveLength(1);
    expect(data.borrowings[0]!.id).toBe(created.id);

    const repayment = await recordBorrowingRepayment({
      borrowingId: created.id,
      amount: "20000",
      type: "FULL_SETTLEMENT",
      mode: "CASH",
    });
    expect(repayment.borrowingId).toBe(created.id);

    const after = await getBorrowingsDashboardData();
    const summary = computeBorrowingSummary(after.borrowings[0]!, after.repayments);
    expect(summary.balanceRemaining).toBe("0.00");
    // Auto-settled by the repayment write.
    expect(after.borrowings[0]!.status).toBe("SETTLED");
  });
});
