import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/app/actions/fund-partners", () => ({
  createBorrowingAction: vi.fn(),
  deleteBorrowingAction: vi.fn(),
  deleteBorrowingRepaymentAction: vi.fn(),
  recordBorrowingRepaymentAction: vi.fn(),
  toggleBorrowingStatusAction: vi.fn(),
  updateBorrowingAction: vi.fn(),
}));

import { BorrowingsDashboard } from "@/components/fund-partners/borrowings-dashboard";
import { createDemoBorrowingsState } from "@/lib/borrowings-calc";

describe("BorrowingsDashboard render", () => {
  it("renders the demo workspace without crashing", () => {
    const seed = createDemoBorrowingsState("2026-12-17");
    const html = renderToString(
      React.createElement(BorrowingsDashboard, {
        initialData: {
          isDemo: true,
          today: "2026-12-17",
          lenders: seed.lenders,
          borrowings: seed.borrowings,
          repayments: seed.repayments,
        },
        isReadOnly: false,
        tamilHelperLabels: true,
      }),
    );
    expect(html).toContain("Outside Borrowings");
    expect(html).toContain("Senthil");
    expect(html).toContain("Balance to Pay");
  });

  it("renders the empty state", () => {
    const html = renderToString(
      React.createElement(BorrowingsDashboard, {
        initialData: { isDemo: false, today: "2026-12-17", lenders: [], borrowings: [], repayments: [] },
      }),
    );
    expect(html).toContain("No lenders match");
  });
});
