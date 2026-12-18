// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createLoanActionMock: vi.fn(),
  loanFindUniqueMock: vi.fn(),
  installmentUpdateManyMock: vi.fn(),
  interestPeriodUpdateManyMock: vi.fn(),
  router: {
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mocks.router,
}));

vi.mock("@/app/actions/loans", () => ({
  createLoanAction: mocks.createLoanActionMock,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    loan: {
      findUnique: mocks.loanFindUniqueMock,
      update: vi.fn(),
    },
    installment: {
      updateMany: mocks.installmentUpdateManyMock,
    },
    interestPeriod: {
      updateMany: mocks.interestPeriodUpdateManyMock,
      createMany: vi.fn(),
      findMany: vi.fn(),
    },
  },
  withDbRetry: async <T>(fn: () => Promise<T>) => fn(),
}));

vi.mock("@/lib/services/status-sync", () => ({
  syncInstallmentStatuses: vi.fn(async () => undefined),
}));

vi.mock("@/lib/services/feature-guard", () => ({
  assertLoanCategoryEnabled: vi.fn(async () => undefined),
  isRunVatiFlexibleDaysEnabled: vi.fn(async () => false),
}));

import { LoanForm } from "@/components/forms/loan-form";
import { LoanDisbursementSummary } from "@/components/shared/loan-disbursement-summary";
import { mapLoanDisbursementFields } from "@/lib/loan-disbursement";
import { getLoanDetail } from "@/lib/services/loans";

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Run Vatti upfront deduction mapping & UI", () => {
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

  it("maps saved upfront deduction and net disbursed fields cleanly across existing and legacy loans", () => {
    expect(
      mapLoanDisbursementFields({
        nominalAmount: "50000.00",
        deductionAmount: "2500.00",
        netDisbursed: "47500.00",
      }),
    ).toEqual({
      originalPrincipal: "50000.00",
      deductionAmount: "2500.00",
      netDisbursed: "47500.00",
      hasUpfrontDeduction: true,
    });

    expect(
      mapLoanDisbursementFields({
        nominalAmount: "25000.00",
        deductionAmount: "0.00",
        netDisbursed: "25000.00",
      }),
    ).toEqual({
      originalPrincipal: "25000.00",
      deductionAmount: "0.00",
      netDisbursed: "25000.00",
      hasUpfrontDeduction: false,
    });

    // Legacy fallback if netDisbursed was missing or left equal to nominal despite deduction > 0
    expect(
      mapLoanDisbursementFields({
        nominalAmount: "30000.00",
        deductionAmount: "3000.00",
        netDisbursed: "30000.00",
      }),
    ).toEqual({
      originalPrincipal: "30000.00",
      deductionAmount: "3000.00",
      netDisbursed: "27000.00",
      hasUpfrontDeduction: true,
    });
  });

  it("renders Upfront Deduction directly in the main Run Vatti form (outside collapsed Advanced Options) with live Net Disbursed preview", async () => {
    root = createRoot(containerEl);
    await act(async () => {
      root!.render(
        React.createElement(LoanForm, {
          customers: [{ id: "cust_1", code: "C001", fullName: "Siva", mobile: "9876543210" }],
          today: "2026-12-18",
          initialCategory: "WEEKLY_RUN_VATI",
          permissions: {
            enableThavanai: true,
            enableMonthlyVatti: true,
            enableWeeklyRunVati: true,
          },
        }),
      );
    });

    const detailsEl = containerEl.querySelector("details");
    expect(detailsEl).toBeTruthy();
    expect(detailsEl?.open).toBe(false);

    const deductionInputs = containerEl.querySelectorAll<HTMLInputElement>("input#deductionAmount");
    expect(deductionInputs.length).toBe(1);
    const deductionInput = deductionInputs[0]!;
    expect(detailsEl?.contains(deductionInput)).toBe(false);

    const nominalInput = containerEl.querySelector<HTMLInputElement>("input#nominalAmount");
    expect(nominalInput).toBeTruthy();

    await act(async () => {
      setInputValue(nominalInput!, "50000");
      setInputValue(deductionInput, "2500");
    });

    expect(containerEl.textContent).toContain("Net disbursed amount");
    expect(containerEl.textContent).toContain("₹47,500.00");
    expect(containerEl.textContent).toContain("Principal (₹50,000.00) − Upfront deduction (₹2,500.00) = ₹47,500.00");
  });

  it("renders Upfront Deduction and Net Disbursed Amount in LoanDisbursementSummary when positive and hides cleanly when zero", async () => {
    root = createRoot(containerEl);

    await act(async () => {
      root!.render(
        React.createElement(LoanDisbursementSummary, {
          nominalAmount: "50000.00",
          deductionAmount: "3000.00",
          netDisbursed: "47000.00",
          isRunVati: true,
          firstInterestPeriod: {
            dueDateISO: "2026-12-25",
            scheduledAmount: "1000.00",
            status: "UPCOMING",
          },
          upfrontPeriodsCovered: "3.00",
        }),
      );
    });

    expect(containerEl.textContent).toContain("Disbursement & upfront deduction");
    expect(containerEl.textContent).toContain("Upfront deduction");
    expect(containerEl.textContent).toContain("₹3,000");
    expect(containerEl.textContent).toContain("Net disbursed amount");
    expect(containerEl.textContent).toContain("₹47,000");
    expect(containerEl.textContent).toContain("Upfront deduction covers 3.00 period(s)");

    await act(async () => {
      root!.render(
        React.createElement(LoanDisbursementSummary, {
          nominalAmount: "50000.00",
          deductionAmount: "0.00",
          netDisbursed: "50000.00",
          isRunVati: true,
        }),
      );
    });

    expect(containerEl.textContent).toBe("");
  });

  it("preserves stored deductionAmount and netDisbursed for existing saved Run Vatti loans in getLoanDetail", async () => {
    const start = new Date("2026-12-01T00:00:00.000Z");
    const periodEnd = new Date("2026-12-08T00:00:00.000Z");
    mocks.loanFindUniqueMock.mockResolvedValue({
      id: "loan_rv_1",
      reference: "LN-2026-0009",
      customerId: "cust_1",
      category: "WEEKLY_RUN_VATI",
      nominalAmount: "50000.00",
      deductionAmount: "3000.00",
      netDisbursed: "47000.00",
      totalRepayment: "50000.00",
      installmentAmount: "0.00",
      installmentCount: 1,
      frequency: "WEEKLY",
      startDate: start,
      firstDueDate: null,
      disbursementDate: start,
      interestRate: "2.000",
      interestType: "FLAT_SIMPLE",
      collectionDay: null,
      maturityDate: null,
      status: "COMPLETED",
      customer: { id: "cust_1", code: "C001", fullName: "Siva", mobile: "9876543210" },
      createdBy: { name: "Owner" },
      installments: [],
      interestPeriods: [
        {
          id: "ip_1",
          loanId: "loan_rv_1",
          sequence: 1,
          fromDate: start,
          dueDate: periodEnd,
          principalBase: "50000.00",
          interestRate: "2.000",
          scheduledAmount: "1000.00",
          paidAmount: "1000.00",
          status: "PAID",
        },
      ],
      payments: [],
    });

    const detail = await getLoanDetail("loan_rv_1");
    expect(detail).not.toBeNull();
    expect(detail!.stats.originalPrincipal).toBe("50000.00");
    expect(detail!.stats.deductionAmount).toBe("3000.00");
    expect(detail!.stats.netDisbursed).toBe("47000.00");
  });
});
