import { describe, expect, it } from "vitest";
import {
  buildWeeklyInterestSchedule,
  calculateDailyInterest,
  computeRunVatiDayBreakdown,
  isRunVatiPerDayPeriod,
  recalculateRunVatiPeriodForPrincipal,
  runVatiPeriodDays,
} from "@/lib/run-vati-engine";

describe("Run Vati per-day rate helpers", () => {
  it("maps each collection frequency to its day count", () => {
    expect(runVatiPeriodDays("DAILY")).toBe(1);
    expect(runVatiPeriodDays("WEEKLY")).toBe(7);
    expect(runVatiPeriodDays("MONTHLY")).toBe(30);
    expect(runVatiPeriodDays(null)).toBe(7);
    expect(runVatiPeriodDays(undefined)).toBe(7);
  });

  it("calculates daily interest from a daily percentage rate", () => {
    // ₹1,00,000 at 0.3% per day → ₹300 per day.
    expect(calculateDailyInterest({ principal: "100000", rate: "0.3" })).toBe("300.00");
    expect(calculateDailyInterest({ principal: "0", rate: "0.3" })).toBe("0.00");
    expect(calculateDailyInterest({ principal: "100000", rate: "0" })).toBe("0.00");
  });
});

describe("buildWeeklyInterestSchedule per-day mode", () => {
  const base = {
    startDate: "2026-01-01",
    principal: "100000",
    rate: "0.3",
    method: "FLAT_SIMPLE" as const,
    periodCount: 3,
  };

  it("prices a weekly period as dailyInterest × 7", () => {
    const result = buildWeeklyInterestSchedule({ ...base, frequency: "WEEKLY", perDayRate: true });
    expect(result.ok).toBe(true);
    // ₹300/day × 7 days = ₹2,100.
    expect(result.rows[0].scheduledAmount).toBe("2100.00");
    expect(result.rows[0].principalBase).toBe("100000.00");
    expect(result.rows[0].interestRate).toBe("0.300");
  });

  it("prices a monthly period as dailyInterest × 30", () => {
    const result = buildWeeklyInterestSchedule({ ...base, frequency: "MONTHLY", perDayRate: true });
    expect(result.ok).toBe(true);
    // ₹300/day × 30 days = ₹9,000.
    expect(result.rows[0].scheduledAmount).toBe("9000.00");
  });

  it("prices a daily period as a single day", () => {
    const result = buildWeeklyInterestSchedule({ ...base, frequency: "DAILY", perDayRate: true });
    expect(result.ok).toBe(true);
    expect(result.rows[0].scheduledAmount).toBe("300.00");
  });

  it("keeps the legacy per-period math when per-day mode is off", () => {
    const result = buildWeeklyInterestSchedule({
      ...base,
      frequency: "WEEKLY",
      rate: "2",
      perDayRate: false,
    });
    expect(result.ok).toBe(true);
    // 2% of ₹1,00,000 = ₹2,000 for the whole week (unchanged legacy behavior).
    expect(result.rows[0].scheduledAmount).toBe("2000.00");
  });
});

describe("recalculateRunVatiPeriodForPrincipal", () => {
  it("re-bases a per-day period on the reduced principal", () => {
    const result = recalculateRunVatiPeriodForPrincipal("80000", "0.3", { perDayRate: true, periodDays: 7 });
    // ₹80,000 × 0.3% = ₹240/day × 7 = ₹1,680.
    expect(result.principalBase).toBe("80000.00");
    expect(result.scheduledAmount).toBe("1680.00");
  });

  it("re-bases a monthly per-day period on 30 days", () => {
    const result = recalculateRunVatiPeriodForPrincipal("50000", "0.3", { perDayRate: true, periodDays: 30 });
    // ₹50,000 × 0.3% = ₹150/day × 30 = ₹4,500.
    expect(result.scheduledAmount).toBe("4500.00");
  });

  it("keeps standard per-period math when per-day mode is off", () => {
    const result = recalculateRunVatiPeriodForPrincipal("80000", "2");
    expect(result.principalBase).toBe("80000.00");
    expect(result.scheduledAmount).toBe("1600.00");
  });
});

describe("isRunVatiPerDayPeriod", () => {
  it("detects a period priced at dailyInterest × periodDays", () => {
    expect(
      isRunVatiPerDayPeriod(
        { principalBase: "100000", interestRate: "0.300", scheduledAmount: "2100" },
        7,
      ),
    ).toBe(true);
  });

  it("rejects a legacy per-period amount even for the same rate", () => {
    expect(
      isRunVatiPerDayPeriod(
        { principalBase: "100000", interestRate: "2.000", scheduledAmount: "2000" },
        7,
      ),
    ).toBe(false);
  });

  it("treats a 1-day (DAILY) period as standard, since both interpretations match", () => {
    expect(
      isRunVatiPerDayPeriod(
        { principalBase: "100000", interestRate: "0.300", scheduledAmount: "300" },
        1,
      ),
    ).toBe(false);
  });
});

describe("computeRunVatiDayBreakdown", () => {  it("splits a partial weekly payment into paid and pending days", () => {
    const result = computeRunVatiDayBreakdown(
      { scheduledAmount: "2100.00", paidAmount: "1500.00" },
      "300.00",
    );
    expect(result.totalDays).toBe(7);
    expect(result.paidDays).toBe(5);
    expect(result.pendingDays).toBe(2);
    expect(result.paidAmount).toBe("1500.00");
    expect(result.pendingAmount).toBe("600.00");
    expect(result.remainder).toBe("0.00");
    expect(result.isPartial).toBe(true);
  });

  it("reports all days pending when nothing is paid", () => {
    const result = computeRunVatiDayBreakdown({ scheduledAmount: "2100.00", paidAmount: "0" }, "300.00");
    expect(result.totalDays).toBe(7);
    expect(result.paidDays).toBe(0);
    expect(result.pendingDays).toBe(7);
    expect(result.pendingAmount).toBe("2100.00");
    expect(result.isPartial).toBe(false);
  });

  it("reports a fully paid period with no pending days", () => {
    const result = computeRunVatiDayBreakdown({ scheduledAmount: "2100.00", paidAmount: "2100.00" }, "300.00");
    expect(result.paidDays).toBe(7);
    expect(result.pendingDays).toBe(0);
    expect(result.pendingAmount).toBe("0.00");
    expect(result.isPartial).toBe(false);
  });

  it("clamps overpayment to the scheduled amount", () => {
    const result = computeRunVatiDayBreakdown({ scheduledAmount: "2100.00", paidAmount: "2700.00" }, "300.00");
    expect(result.paidDays).toBe(7);
    expect(result.pendingDays).toBe(0);
    expect(result.pendingAmount).toBe("0.00");
  });

  it("keeps a sub-day remainder visible", () => {
    const result = computeRunVatiDayBreakdown({ scheduledAmount: "2100.00", paidAmount: "1600.00" }, "300.00");
    expect(result.paidDays).toBe(5);
    expect(result.pendingDays).toBe(2);
    expect(result.remainder).toBe("100.00");
  });

  it("never divides by zero when daily interest is zero", () => {
    const result = computeRunVatiDayBreakdown({ scheduledAmount: "2100.00", paidAmount: "1500.00" }, "0");
    expect(result.totalDays).toBe(0);
    expect(result.paidDays).toBe(0);
    expect(result.pendingDays).toBe(0);
    expect(result.pendingAmount).toBe("600.00");
  });
});

describe("Run Vati blank / non-numeric boundary guards", () => {
  it("treats blank or invalid daily interest and amounts as zero without throwing", () => {
    const blank = computeRunVatiDayBreakdown({ scheduledAmount: "", paidAmount: "" }, "");
    expect(blank.totalDays).toBe(0);
    expect(blank.pendingDays).toBe(0);
    expect(blank.paidAmount).toBe("0.00");
    expect(blank.pendingAmount).toBe("0.00");

    expect(() =>
      computeRunVatiDayBreakdown({ scheduledAmount: "not-a-number", paidAmount: "NaN" }, "abc"),
    ).not.toThrow();
  });

  it("returns zero-interest strings for blank principal or rate", () => {
    expect(calculateDailyInterest({ principal: "", rate: "" })).toBe("0.00");
    expect(calculateDailyInterest({ principal: "100000", rate: " " })).toBe("0.00");
  });

  it("re-bases to zero instead of throwing on blank principal / rate", () => {
    expect(recalculateRunVatiPeriodForPrincipal("", "")).toEqual({
      principalBase: "0.00",
      scheduledAmount: "0.00",
    });
    expect(recalculateRunVatiPeriodForPrincipal("", "", { perDayRate: true, periodDays: 7 })).toEqual({
      principalBase: "0.00",
      scheduledAmount: "0.00",
    });
  });

  it("never flags a per-day period when the stored rate is blank or zero", () => {
    expect(isRunVatiPerDayPeriod({ principalBase: "", interestRate: "", scheduledAmount: "" }, 7)).toBe(false);
    expect(isRunVatiPerDayPeriod({ principalBase: "100000", interestRate: "0", scheduledAmount: "0" }, 7)).toBe(false);
  });

  it("reports a validation error instead of throwing for a blank rate", () => {
    const result = buildWeeklyInterestSchedule({
      startDate: "2026-01-01",
      principal: "100000",
      rate: "",
      frequency: "WEEKLY",
    });
    expect(result.ok).toBe(false);
    expect(result.rows).toHaveLength(0);
    expect(result.errors[0]).toMatch(/greater than zero/i);
  });
});

describe("Run Vati start-date inclusive periods (same-day accrual)", () => {
  const start = "2026-12-01";

  it("Daily (1 Day): Period 1 covers startDate to startDate (2026-12-01 -> 2026-12-01), Period 2 is 2026-12-02", () => {
    const res = buildWeeklyInterestSchedule({
      startDate: start,
      principal: "100000",
      rate: "0.3",
      frequency: "DAILY",
      periodCount: 10,
      perDayRate: true,
    });
    expect(res.ok).toBe(true);
    expect(res.rows[0]).toMatchObject({ sequence: 1, fromDate: "2026-12-01", dueDate: "2026-12-01", scheduledAmount: "300.00" });
    expect(res.rows[1]).toMatchObject({ sequence: 2, fromDate: "2026-12-02", dueDate: "2026-12-02", scheduledAmount: "300.00" });
    expect(res.rows[9]).toMatchObject({ sequence: 10, fromDate: "2026-12-10", dueDate: "2026-12-10", scheduledAmount: "300.00" });
    // Backdated loan created on 2026-12-10 accrues all 10 inclusive days (Dec 1..Dec 10)
    const accruedUpToDec10 = res.rows.filter((row) => row.dueDate <= "2026-12-10");
    expect(accruedUpToDec10).toHaveLength(10);
  });

  it("Weekly (7 Days): Period 1 covers 2026-12-01 to 2026-12-07 and Period 2 covers 2026-12-08 to 2026-12-14", () => {
    const res = buildWeeklyInterestSchedule({
      startDate: start,
      principal: "100000",
      rate: "0.3",
      frequency: "WEEKLY",
      collectionDay: null,
      periodCount: 4,
      perDayRate: true,
    });
    expect(res.ok).toBe(true);
    expect(res.rows[0]).toMatchObject({ sequence: 1, fromDate: "2026-12-01", dueDate: "2026-12-07", scheduledAmount: "2100.00" });
    expect(res.rows[1]).toMatchObject({ sequence: 2, fromDate: "2026-12-08", dueDate: "2026-12-14", scheduledAmount: "2100.00" });

    // Even when collectionDay is pinned to the same weekday as startDate (Tuesday = 2), Period 1 stays 7 days inclusive
    const sameWeekday = buildWeeklyInterestSchedule({
      startDate: start,
      principal: "100000",
      rate: "2",
      frequency: "WEEKLY",
      collectionDay: 2,
      periodCount: 2,
    });
    expect(sameWeekday.ok).toBe(true);
    expect(sameWeekday.rows[0]).toMatchObject({ fromDate: "2026-12-01", dueDate: "2026-12-07" });
    expect(sameWeekday.rows[1]).toMatchObject({ fromDate: "2026-12-08", dueDate: "2026-12-14" });
  });

  it("Monthly (30 Days): Period 1 covers 2026-12-01 to 2026-12-30 (dueDate = 2026-12-30) when unpinned", () => {
    const res = buildWeeklyInterestSchedule({
      startDate: start,
      principal: "100000",
      rate: "0.3",
      frequency: "MONTHLY",
      collectionDay: null,
      periodCount: 3,
      perDayRate: true,
    });
    expect(res.ok).toBe(true);
    expect(res.rows[0]).toMatchObject({ sequence: 1, fromDate: "2026-12-01", dueDate: "2026-12-30", scheduledAmount: "9000.00" });
    expect(res.rows[1]).toMatchObject({ sequence: 2, fromDate: "2026-12-31", dueDate: "2027-01-29", scheduledAmount: "9000.00" });
  });
});
