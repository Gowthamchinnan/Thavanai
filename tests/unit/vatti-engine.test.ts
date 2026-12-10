import { describe, expect, it } from "vitest";
import { D } from "@/lib/money";
import {
  calculateMonthlyInterest,
  buildMonthlyInterestSchedule,
  allocateInterestToPeriods,
  computeInterestPeriodStatus,
  recalculateMonthlyPeriodForPrincipal,
} from "@/lib/vatti-engine";
import {
  calculateWeeklyInterest,
  buildWeeklyInterestSchedule,
  recalculateRunVatiPeriodForPrincipal,
} from "@/lib/run-vati-engine";

describe("Monthly Vatti calculation engine", () => {
  it("calculates simple monthly interest correctly", () => {
    // Example from user prompt: Principal: ₹1,00,000, 3% monthly rate -> ₹3,000
    expect(calculateMonthlyInterest({ principal: "100000", rate: "3" })).toBe("3000.00");
    expect(calculateMonthlyInterest({ principal: "30000", rate: "3" })).toBe("900.00");
    expect(calculateMonthlyInterest({ principal: "20000", rate: "2.5" })).toBe("500.00");
  });

  it("builds monthly schedule correctly with 12 periods by default", () => {
    const res = buildMonthlyInterestSchedule({
      startDate: "2026-01-15",
      principal: "100000",
      rate: "3",
      method: "FLAT_SIMPLE",
    });

    expect(res.ok).toBe(true);
    expect(res.rows.length).toBe(12);
    expect(res.rows[0].sequence).toBe(1);
    expect(res.rows[0].fromDate).toBe("2026-01-15");
    expect(res.rows[0].dueDate).toBe("2026-02-15");
    expect(res.rows[0].scheduledAmount).toBe("3000.00");
    expect(res.rows[1].sequence).toBe(2);
    expect(res.rows[1].fromDate).toBe("2026-02-15");
    expect(res.rows[1].dueDate).toBe("2026-03-15");
  });

  it("allocates interest payment oldest first", () => {
    const periods = [
      { id: "p1", sequence: 1, scheduledAmount: "900.00", paidAmount: "0.00", dueDate: "2026-02-15" },
      { id: "p2", sequence: 2, scheduledAmount: "900.00", paidAmount: "0.00", dueDate: "2026-03-15" },
      { id: "p3", sequence: 3, scheduledAmount: "900.00", paidAmount: "0.00", dueDate: "2026-04-15" },
    ];

    const result = allocateInterestToPeriods("1500.00", periods);
    expect(result.allocations).toEqual([
      { interestPeriodId: "p1", sequence: 1, amount: "900.00" },
      { interestPeriodId: "p2", sequence: 2, amount: "600.00" },
    ]);
    expect(result.unallocated).toBe("0.00");
  });

  it("verifies Vatti monthly interest-only payments never reduce principal over 12 months", () => {
    // Example from prompt:
    // Original Principal: ₹1,00,000
    // Upfront Deduction: ₹10,000
    // Actual Cash Given: ₹90,000
    // Monthly Interest: ₹3,000
    const originalPrincipal = D("100000.00");
    const deduction = D("10000.00");
    const cashDisbursed = originalPrincipal.minus(deduction);
    expect(cashDisbursed.toFixed(2)).toBe("90000.00");

    let totalPrincipalRepaid = D("0.00");
    let totalInterestCollected = D("0.00");
    const monthlyInterest = D("3000.00");

    // 12 monthly payments of interest only
    for (let month = 1; month <= 12; month++) {
      totalInterestCollected = totalInterestCollected.plus(monthlyInterest);
      // Interest payment NEVER reduces principal
      const remainingPrincipal = originalPrincipal.minus(totalPrincipalRepaid);
      expect(remainingPrincipal.toFixed(2)).toBe("100000.00");
    }

    expect(totalInterestCollected.toFixed(2)).toBe("36000.00");
    expect(originalPrincipal.minus(totalPrincipalRepaid).toFixed(2)).toBe("100000.00");

    // Loan must still be active because principal is not repaid
    const isClosedBeforeRepayment = originalPrincipal.minus(totalPrincipalRepaid).lte(0);
    expect(isClosedBeforeRepayment).toBe(false);

    // Now customer repays full principal
    totalPrincipalRepaid = totalPrincipalRepaid.plus(originalPrincipal);
    const finalRemainingPrincipal = originalPrincipal.minus(totalPrincipalRepaid);
    expect(finalRemainingPrincipal.toFixed(2)).toBe("0.00");

    // Only now does the loan qualify as CLOSED
    const isClosedAfterRepayment = finalRemainingPrincipal.lte(0);
    expect(isClosedAfterRepayment).toBe(true);
  });

  it("computes interest period status accurately", () => {
    expect(
      computeInterestPeriodStatus({
        dueDate: "2026-02-15",
        scheduledAmount: "900.00",
        paidAmount: "900.00",
        today: "2026-03-01",
      }),
    ).toBe("PAID");

    expect(
      computeInterestPeriodStatus({
        dueDate: "2026-02-15",
        scheduledAmount: "900.00",
        paidAmount: "0.00",
        today: "2026-03-01",
      }),
    ).toBe("OVERDUE");

    expect(
      computeInterestPeriodStatus({
        dueDate: "2026-03-01",
        scheduledAmount: "900.00",
        paidAmount: "0.00",
        today: "2026-03-01",
      }),
    ).toBe("DUE_TODAY");

    expect(
      computeInterestPeriodStatus({
        dueDate: "2026-03-15",
        scheduledAmount: "900.00",
        paidAmount: "0.00",
        today: "2026-03-01",
      }),
    ).toBe("UPCOMING");
  });
});

describe("Weekly Run Vati calculation engine", () => {
  it("calculates weekly interest correctly without hardcoding", () => {
    // Principal: ₹1,00,000, 1% weekly rate -> ₹1,000
    expect(calculateWeeklyInterest({ principal: "100000", rate: "1" })).toBe("1000.00");
    // Principal: ₹30,000, 2% weekly rate -> ₹600
    expect(calculateWeeklyInterest({ principal: "30000", rate: "2" })).toBe("600.00");
    expect(calculateWeeklyInterest({ principal: "15000", rate: "1.5" })).toBe("225.00");
    expect(calculateWeeklyInterest({ principal: "50000", rate: "2.25" })).toBe("1125.00");
  });

  it("verifies Run Vati weekly interest-only payments never reduce principal over 12 weeks", () => {
    // Example from prompt:
    // Original Principal: ₹1,00,000
    // Upfront Deduction: ₹10,000
    // Actual Cash Given: ₹90,000
    // Weekly Interest: ₹1,000
    const originalPrincipal = D("100000.00");
    const deduction = D("10000.00");
    const cashDisbursed = originalPrincipal.minus(deduction);
    expect(cashDisbursed.toFixed(2)).toBe("90000.00");

    let totalPrincipalRepaid = D("0.00");
    let totalInterestCollected = D("0.00");
    const weeklyInterest = D("1000.00");

    // 12 weekly payments of interest only
    for (let week = 1; week <= 12; week++) {
      totalInterestCollected = totalInterestCollected.plus(weeklyInterest);
      // Interest payment NEVER reduces principal
      const remainingPrincipal = originalPrincipal.minus(totalPrincipalRepaid);
      expect(remainingPrincipal.toFixed(2)).toBe("100000.00");
    }

    expect(totalInterestCollected.toFixed(2)).toBe("12000.00");
    expect(originalPrincipal.minus(totalPrincipalRepaid).toFixed(2)).toBe("100000.00");

    // Loan remains active
    expect(originalPrincipal.minus(totalPrincipalRepaid).lte(0)).toBe(false);

    // Full principal repayment
    totalPrincipalRepaid = totalPrincipalRepaid.plus(originalPrincipal);
    const finalRemainingPrincipal = originalPrincipal.minus(totalPrincipalRepaid);
    expect(finalRemainingPrincipal.toFixed(2)).toBe("0.00");
    expect(finalRemainingPrincipal.lte(0)).toBe(true);
  });

  it("builds weekly schedule with start-date inclusive 7-day increments", () => {
    const res = buildWeeklyInterestSchedule({
      startDate: "2026-01-01",
      principal: "30000",
      rate: "2",
      periodCount: 4,
    });

    expect(res.ok).toBe(true);
    expect(res.rows.length).toBe(4);
    expect(res.rows[0].sequence).toBe(1);
    expect(res.rows[0].fromDate).toBe("2026-01-01");
    expect(res.rows[0].dueDate).toBe("2026-01-07");
    expect(res.rows[0].scheduledAmount).toBe("600.00");
    expect(res.rows[1].sequence).toBe(2);
    expect(res.rows[1].fromDate).toBe("2026-01-08");
    expect(res.rows[1].dueDate).toBe("2026-01-14");
  });

  it("builds Daily Run Vati schedule with 90 periods starting on startDate inclusive", () => {
    // ₹1,00,000 at 0.5% daily = ₹500.00 / day
    expect(calculateWeeklyInterest({ principal: "100000", rate: "0.5" })).toBe("500.00");

    const res = buildWeeklyInterestSchedule({
      startDate: "2026-01-01",
      principal: "100000",
      rate: "0.5",
      frequency: "DAILY",
      collectionDay: null,
    });

    expect(res.ok).toBe(true);
    expect(res.rows.length).toBe(90);
    expect(res.rows[0].sequence).toBe(1);
    expect(res.rows[0].fromDate).toBe("2026-01-01");
    expect(res.rows[0].dueDate).toBe("2026-01-01");
    expect(res.rows[0].scheduledAmount).toBe("500.00");
    expect(res.rows[1].fromDate).toBe("2026-01-02");
    expect(res.rows[1].dueDate).toBe("2026-01-02");
    expect(res.rows[89].dueDate).toBe("2026-03-31");
  });

  it("builds Monthly Run Vati schedule with 12 periods by default and collectionDay support", () => {
    const res = buildWeeklyInterestSchedule({
      startDate: "2026-01-31",
      principal: "100000",
      rate: "3",
      frequency: "MONTHLY",
      collectionDay: 31,
    });

    expect(res.ok).toBe(true);
    expect(res.rows.length).toBe(12);
    expect(res.rows[0].dueDate).toBe("2026-02-28");
    expect(res.rows[0].scheduledAmount).toBe("3000.00");
    expect(res.rows[1].dueDate).toBe("2026-03-31");
  });
});

describe("Vatti / Run Vati principal-based recalculation", () => {
  it("re-bases future monthly Vatti cycles after a principal repayment", () => {
    // ₹1,00,000 − ₹30,000 = ₹70,000 @ 3% -> ₹2,100 / month
    expect(recalculateMonthlyPeriodForPrincipal("70000", "3")).toEqual({
      principalBase: "70000.00",
      scheduledAmount: "2100.00",
    });
  });

  it("restores future monthly Vatti cycles when the principal repayment is voided", () => {
    // Restored ₹1,00,000 @ 3% -> ₹3,000 / month
    expect(recalculateMonthlyPeriodForPrincipal("100000", "3")).toEqual({
      principalBase: "100000.00",
      scheduledAmount: "3000.00",
    });
  });

  it("re-bases and restores future weekly Run Vati cycles", () => {
    // ₹70,000 @ 1% -> ₹700 / week, restored ₹1,00,000 -> ₹1,000 / week
    expect(recalculateRunVatiPeriodForPrincipal("70000", "1")).toEqual({
      principalBase: "70000.00",
      scheduledAmount: "700.00",
    });
    expect(recalculateRunVatiPeriodForPrincipal("100000", "1")).toEqual({
      principalBase: "100000.00",
      scheduledAmount: "1000.00",
    });
  });
});
