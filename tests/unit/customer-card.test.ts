import { describe, expect, it } from "vitest";
import { activeLoanLabel, formatCompactINR } from "@/lib/customer-card";

describe("activeLoanLabel", () => {
  it("prefixes Thavanai with its frequency", () => {
    expect(activeLoanLabel("THAVANAI", "DAILY")).toBe("Daily Thavanai");
    expect(activeLoanLabel("THAVANAI", "WEEKLY")).toBe("Weekly Thavanai");
    expect(activeLoanLabel("THAVANAI", "MONTHLY")).toBe("Monthly Thavanai");
  });

  it("labels Monthly Vatti without a frequency prefix", () => {
    expect(activeLoanLabel("MONTHLY_VATTI", "DAILY")).toBe("Monthly Vatti");
    expect(activeLoanLabel("MONTHLY_VATTI", "MONTHLY")).toBe("Monthly Vatti");
  });

  it("prefixes Run Vatti with its frequency", () => {
    expect(activeLoanLabel("WEEKLY_RUN_VATI", "DAILY")).toBe("Daily Run Vatti");
    expect(activeLoanLabel("WEEKLY_RUN_VATI", "WEEKLY")).toBe("Weekly Run Vatti");
    expect(activeLoanLabel("WEEKLY_RUN_VATI", "MONTHLY")).toBe("Monthly Run Vatti");
  });
});

describe("formatCompactINR", () => {
  it("hides .00 when there are no paise", () => {
    expect(formatCompactINR("30000.00")).toBe("₹30,000");
    expect(formatCompactINR("0.00")).toBe("₹0");
  });

  it("keeps both decimals when paise exist", () => {
    expect(formatCompactINR("27200.50")).toBe("₹27,200.50");
    expect(formatCompactINR("18.05")).toBe("₹18.05");
  });
});
