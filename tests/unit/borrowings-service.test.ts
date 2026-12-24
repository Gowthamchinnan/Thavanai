import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, any>;

const { state, context, prismaMock } = vi.hoisted(() => {
  const state: {
    lenders: Row[];
    borrowings: Row[];
    repayments: Row[];
  } = { lenders: [], borrowings: [], repayments: [] };

  const context: { current: { isDemo: boolean; clientId?: string; demoSessionId?: string } } = {
    current: { isDemo: false, clientId: "client_1" },
  };

  function matchesWhere(row: Row, where: Row | undefined): boolean {
    if (!where) return true;
    return Object.entries(where).every(([key, expected]) => {
      if (expected && typeof expected === "object" && !(expected instanceof Date)) {
        if ("in" in expected && Array.isArray((expected as Row).in)) {
          return (expected as Row).in.includes(row[key]);
        }
      }
      return row[key] === expected;
    });
  }

  function makeDelegate(collection: () => Row[]) {
    return {
      findMany: async (args?: { where?: Row }) => collection().filter((row) => matchesWhere(row, args?.where)).map((row) => ({ ...row })),
      findUnique: async (args: { where: { id: string } }) => {
        const row = collection().find((item) => item.id === args.where.id);
        return row ? { ...row } : null;
      },
      create: async (args: { data: Row }) => {
        const row = { ...args.data };
        collection().push(row);
        return { ...row };
      },
      createMany: async (args: { data: Row[]; skipDuplicates?: boolean }) => {
        for (const item of args.data) collection().push({ ...item });
        return { count: args.data.length };
      },
      update: async (args: { where: { id: string }; data: Row }) => {
        const row = collection().find((item) => item.id === args.where.id);
        if (!row) throw new Error("Record not found");
        Object.assign(row, args.data);
        return { ...row };
      },
      updateMany: async (args: { where?: Row; data: Row }) => {
        let count = 0;
        for (const row of collection()) {
          if (matchesWhere(row, args.where)) {
            Object.assign(row, args.data);
            count += 1;
          }
        }
        return { count };
      },
      delete: async (args: { where: { id: string } }) => {
        const rows = collection();
        const index = rows.findIndex((item) => item.id === args.where.id);
        if (index === -1) throw new Error("Record not found");
        return { ...rows.splice(index, 1)[0] };
      },
      deleteMany: async (args: { where?: Row }) => {
        const rows = collection();
        let count = 0;
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (matchesWhere(rows[i], args.where)) {
            rows.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
      count: async (args?: { where?: Row }) => collection().filter((row) => matchesWhere(row, args?.where)).length,
    };
  }

  const prismaMock: Row = {
    borrowingLender: makeDelegate(() => state.lenders),
    outsideBorrowing: makeDelegate(() => state.borrowings),
    borrowingRepayment: makeDelegate(() => state.repayments),
    $transaction: async (callback: (tx: Row) => Promise<unknown>) => callback(prismaMock),
  };

  return { state, context, prismaMock };
});

vi.mock("@/lib/effective-db-context", () => ({
  resolveEffectiveDbContext: async () => context.current,
}));

vi.mock("@/lib/services/feature-guard", () => ({
  assertFundPartnersEnabled: async () => {},
}));

vi.mock("@/lib/db", () => ({
  prisma: prismaMock,
  withDbRetry: async (operation: () => Promise<unknown>) => operation(),
}));

import {
  createBorrowing,
  deleteBorrowingRepayment,
  getBorrowingsDashboardData,
  recordBorrowingRepayment,
} from "@/lib/services/fund-partners";
import { computeBorrowingSummary } from "@/lib/borrowings-calc";

describe("borrowings loader", () => {
  beforeEach(() => {
    state.lenders.length = 0;
    state.borrowings.length = 0;
    state.repayments.length = 0;
    context.current = { isDemo: false, clientId: "client_1" };
  });

  it("returns an empty state for a tenant with no stored rows", async () => {
    const data = await getBorrowingsDashboardData();
    expect(data.isDemo).toBe(false);
    expect(data.borrowings).toEqual([]);
    expect(data.repayments).toEqual([]);
    expect(state.borrowings).toHaveLength(0);
  });

  it("seeds the demo workspace once and reads it back", async () => {
    context.current = { isDemo: true, demoSessionId: "demo_1234567890abcdef1234" };

    const first = await getBorrowingsDashboardData();
    expect(first.isDemo).toBe(true);
    expect(first.borrowings).toHaveLength(3);
    expect(first.repayments).toHaveLength(3);
    expect(state.borrowings).toHaveLength(3);

    const second = await getBorrowingsDashboardData();
    expect(second.borrowings).toHaveLength(3);
    expect(state.borrowings).toHaveLength(3);
  });

  it("persists new borrowings and repayments in the tenant database", async () => {
    const created = await createBorrowing({
      lenderName: "Senthil",
      amount: "20000",
      repaymentType: "HAND_LOAN",
    });
    expect(created.lenderName).toBe("Senthil");
    expect(state.lenders).toHaveLength(1);
    expect(state.borrowings).toHaveLength(1);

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

    await deleteBorrowingRepayment(repayment.id);
    const restored = await getBorrowingsDashboardData();
    expect(restored.repayments).toHaveLength(0);
    expect(restored.borrowings[0]!.status).toBe("ACTIVE");
  });
});
