import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/control-db", () => ({
  isControlDbConfigured: () => false,
  getControlPrisma: vi.fn(),
}));

import {
  addDaysISO,
  formatDateTimeISOIndia,
  getIndiaTodayISO,
  indiaDayRangeUTC,
  indiaLocalInputToDate,
} from "@/lib/dates";
import { buildExtendedInterestPeriods } from "@/lib/vatti-horizon";
import { buildWeeklyInterestSchedule } from "@/lib/run-vati-engine";
import { buildMonthlyInterestSchedule } from "@/lib/vatti-engine";
import { computeLoanProfitBreakdown, writtenOffArchiveToProfitInput } from "@/lib/profit";
import {
  computeFundHealthMetrics,
  computePartnerSummaries,
  computePortfolioFinanceFromRecords,
} from "@/lib/fund-partners-calc";
import {
  ConcurrentModificationError,
  readTenantScopedValueFresh,
  resetPlatformControlMemoryStore,
  writeTenantScopedValueCas,
} from "@/lib/platform-control";
import {
  buildDueReminderWhatsAppMessage,
  buildInstantReceiptWhatsAppMessage,
  buildWhatsAppUrl,
} from "@/lib/whatsapp";

describe("Phase 1 Hardening — Pure Financial, Horizon, IST & Concurrency", () => {
  beforeEach(() => {
    resetPlatformControlMemoryStore();
  });

  afterEach(() => {
    resetPlatformControlMemoryStore();
  });

  describe("1. Vatti / Run Vatti 100+ day Horizon Auto-Extension", () => {
    it("extends a 105-day active Daily Run Vatti loan beyond its initial 90-day horizon", () => {
      const startDate = "2026-01-01";
      const initial = buildWeeklyInterestSchedule({
        startDate,
        principal: "50000",
        rate: "0.5",
        frequency: "DAILY",
      });
      expect(initial.ok).toBe(true);
      expect(initial.rows).toHaveLength(90);
      expect(initial.rows[89]?.dueDate).toBe(addDaysISO(startDate, 89));

      // Day 105 (104 days after startDate)
      const day105 = addDaysISO(startDate, 104);
      const extended = buildExtendedInterestPeriods({
        category: "WEEKLY_RUN_VATI",
        frequency: "DAILY",
        startDate,
        collectionDay: null,
        maturityDate: null,
        interestRate: "0.500",
        remainingPrincipal: "50000.00",
        existingPeriods: initial.rows,
        today: day105,
      });

      // Should cover day 91..105 (15 overdue/due today) plus 30-day forward buffer = 45 new periods
      expect(extended.length).toBe(45);
      expect(extended[0]?.sequence).toBe(91);
      expect(extended[0]?.dueDate).toBe(addDaysISO(startDate, 90));
      expect(extended[0]?.scheduledAmount).toBe("250.00");
      expect(extended[0]?.status).toBe("OVERDUE");

      const todayRow = extended.find((r) => r.dueDate === day105);
      expect(todayRow?.sequence).toBe(105);
      expect(todayRow?.status).toBe("DUE_TODAY");

      const lastRow = extended[extended.length - 1];
      expect(lastRow?.sequence).toBe(135);
      expect(lastRow?.dueDate).toBe(addDaysISO(day105, 30));
      expect(lastRow?.status).toBe("UPCOMING");
    });

    it("carries forward reduced principal and per-day mode when extending Run Vatti", () => {
      const startDate = "2026-01-01";
      const initial = buildWeeklyInterestSchedule({
        startDate,
        principal: "100000",
        rate: "0.3",
        frequency: "WEEKLY",
        perDayRate: true,
        periodCount: 4,
      });
      expect(initial.rows[0]?.scheduledAmount).toBe("2100.00");

      const afterHorizon = addDaysISO(initial.rows[3]!.dueDate, 14);
      const extended = buildExtendedInterestPeriods({
        category: "WEEKLY_RUN_VATI",
        frequency: "WEEKLY",
        startDate,
        collectionDay: null,
        maturityDate: null,
        interestRate: "0.300",
        remainingPrincipal: "50000.00",
        existingPeriods: initial.rows,
        today: afterHorizon,
      });

      expect(extended.length).toBeGreaterThanOrEqual(2);
      // ₹50,000 × 0.3% × 7 days = ₹1,050.00 per week
      expect(extended[0]?.principalBase).toBe("50000.00");
      expect(extended[0]?.scheduledAmount).toBe("1050.00");
    });

    it("extends a Monthly Vatti loan beyond its initial 12-month horizon", () => {
      const startDate = "2025-01-05";
      const initial = buildMonthlyInterestSchedule({
        startDate,
        principal: "100000",
        rate: "2.0",
        collectionDay: 5,
      });
      expect(initial.rows).toHaveLength(12);
      expect(initial.rows[11]?.dueDate).toBe("2026-01-05");

      const extended = buildExtendedInterestPeriods({
        category: "MONTHLY_VATTI",
        frequency: "MONTHLY",
        startDate,
        collectionDay: 5,
        maturityDate: null,
        interestRate: "2.000",
        remainingPrincipal: "100000.00",
        existingPeriods: initial.rows,
        today: "2026-03-10",
      });

      expect(extended.length).toBeGreaterThanOrEqual(3);
      expect(extended[0]?.sequence).toBe(13);
      expect(extended[0]?.dueDate).toBe("2026-02-05");
      expect(extended[0]?.status).toBe("OVERDUE");
      expect(extended[1]?.dueDate).toBe("2026-03-05");
      expect(extended[1]?.status).toBe("OVERDUE");
      expect(extended[2]?.dueDate).toBe("2026-04-05");
      expect(extended[2]?.status).toBe("UPCOMING");
    });
  });

  describe("2. IST (Asia/Kolkata) Day Boundaries", () => {
    it("places 00:15 AM IST and 05:29 AM IST into the IST calendar day rather than previous UTC day", () => {
      // 2026-12-15 00:15 IST === 2026-12-14 18:45 UTC
      const earlyMorningIst = new Date("2026-12-14T18:45:00.000Z");
      expect(getIndiaTodayISO(earlyMorningIst)).toBe("2026-12-15");
      expect(formatDateTimeISOIndia(earlyMorningIst)).toBe("2026-12-15T00:15");

      // 2026-12-15 05:29 IST === 2026-12-14 23:59 UTC
      const beforeUtcShift = new Date("2026-12-14T23:59:00.000Z");
      expect(getIndiaTodayISO(beforeUtcShift)).toBe("2026-12-15");

      const rangeDec15 = indiaDayRangeUTC("2026-12-15");
      expect(rangeDec15.start.toISOString()).toBe("2026-12-14T18:30:00.000Z");
      expect(rangeDec15.end.toISOString()).toBe("2026-12-15T18:30:00.000Z");

      // Both 00:15 IST and 05:29 IST fall inside Dec 15 IST range
      expect(earlyMorningIst >= rangeDec15.start && earlyMorningIst < rangeDec15.end).toBe(true);
      expect(beforeUtcShift >= rangeDec15.start && beforeUtcShift < rangeDec15.end).toBe(true);

      // 2026-12-14 23:59 IST === 2026-12-14 18:29 UTC must NOT fall into Dec 15 IST
      const lateDec14Ist = indiaLocalInputToDate("2026-12-14T23:59")!;
      expect(lateDec14Ist < rangeDec15.start).toBe(true);
      expect(getIndiaTodayISO(lateDec14Ist)).toBe("2026-12-14");
    });
  });

  describe("3. Write-Off Accounting Integrity (Profit & Fund Health)", () => {
    it("deducts realized write-off principal loss in profit.ts", () => {
      const activeProfitLoan = {
        category: "THAVANAI",
        status: "COMPLETED",
        nominalAmount: "10000.00",
        deductionAmount: "1000.00",
        payments: [{ amount: "10000.00", status: "POSTED" }],
      };
      // Written-off Thavanai: ₹9,000 cash disbursed, ₹4,000 collected -> ₹5,000 principal loss
      const writtenOffThavanai = writtenOffArchiveToProfitInput({
        category: "THAVANAI",
        nominalAmount: "10000.00",
        netDisbursed: "9000.00",
        totalCollected: "4000.00",
        principalPaid: "4000.00",
        interestPaid: "0.00",
      });
      // Written-off Vatti: ₹10,000 disbursed, ₹2,000 principal + ₹1,500 interest collected -> ₹6,500 net loss
      const writtenOffVatti = writtenOffArchiveToProfitInput({
        category: "MONTHLY_VATTI",
        nominalAmount: "10000.00",
        netDisbursed: "10000.00",
        totalCollected: "3500.00",
        principalPaid: "2000.00",
        interestPaid: "1500.00",
      });

      const breakdown = computeLoanProfitBreakdown([
        activeProfitLoan,
        writtenOffThavanai,
        writtenOffVatti,
      ]);

      // +1000 - 5000 = -4000.00
      expect(breakdown.thavanaiProfit).toBe("-4000.00");
      // 1500 - 8000 = -6500.00
      expect(breakdown.monthlyVattiProfit).toBe("-6500.00");
      expect(breakdown.totalProfit).toBe("-10500.00");
    });

    it("preserves collected cash and reflects write-off principal loss in availableCashInHand", () => {
      const partners = [
        {
          id: "p1",
          name: "Owner",
          phone: "",
          role: "OWNER" as const,
          returnModel: "PROFIT_SHARE" as const,
          ratePercent: "100",
          status: "ACTIVE" as const,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ];
      const txs = [
        {
          id: "tx1",
          partnerId: "p1",
          type: "CAPITAL_IN" as const,
          amount: "100000.00",
          mode: "CASH" as const,
          entryDate: "2026-12-01",
          note: "",
          createdAt: "2026-12-01T00:00:00.000Z",
          createdBy: "admin",
        },
      ];
      const summaries = computePartnerSummaries(partners, txs);

      // Before write-off: ₹9,000 disbursed on ₹10,000 Thavanai, ₹4,000 collected -> ₹95,000 cash in hand
      const before = computePortfolioFinanceFromRecords({
        loans: [
          {
            id: "l1",
            category: "THAVANAI",
            status: "ACTIVE",
            nominalAmount: "10000.00",
            netDisbursed: "9000.00",
            deductionAmount: "1000.00",
            totalRepayment: "10000.00",
          },
        ],
        payments: [
          {
            loanId: "l1",
            amount: "4000.00",
            principalAmount: "4000.00",
            interestAmount: "0.00",
            paidAt: new Date("2026-12-05T10:00:00.000Z"),
          },
        ],
        monthStart: new Date("2026-11-30T18:30:00.000Z"),
        monthEnd: new Date("2026-12-31T18:30:00.000Z"),
      });
      const healthBefore = computeFundHealthMetrics({
        partnerSummaries: summaries,
        transactions: txs,
        deployedInMarket: before.deployedInMarket,
        totalCollectedInterestProfit: before.totalCollectedInterestProfit,
      });
      expect(healthBefore.availableCashInHand).toBe("95000.00");

      // After write-off: operational loan & payment deleted, archive passed in -> cash-in-hand MUST still be ₹95,000.00!
      const after = computePortfolioFinanceFromRecords({
        loans: [],
        payments: [],
        writtenOffLoans: [
          {
            category: "THAVANAI",
            nominalAmount: "10000.00",
            netDisbursed: "9000.00",
            totalCollected: "4000.00",
            principalPaid: "4000.00",
            interestPaid: "0.00",
            remainingAtWriteOff: "6000.00",
            writtenOffAt: new Date("2026-12-10T10:00:00.000Z"),
            paymentsArchive: [
              { status: "POSTED", amount: "4000.00", paidAt: "2026-12-05T10:00:00.000Z" },
            ],
          },
        ],
        monthStart: new Date("2026-11-30T18:30:00.000Z"),
        monthEnd: new Date("2026-12-31T18:30:00.000Z"),
      });
      expect(after.deployedInMarket).toBe("0.00");
      expect(after.totalCollectedInterestProfit).toBe("-5000.00");
      expect(after.monthCollectedInterestProfit).toBe("-5000.00");

      const healthAfter = computeFundHealthMetrics({
        partnerSummaries: summaries,
        transactions: txs,
        deployedInMarket: after.deployedInMarket,
        totalCollectedInterestProfit: after.totalCollectedInterestProfit,
      });
      expect(healthAfter.availableCashInHand).toBe("95000.00");
    });
  });

  describe("4. Fund Ledger Optimistic Concurrency (CAS)", () => {
    it("increments version on valid writes and rejects stale concurrent versions", async () => {
      const v1 = await writeTenantScopedValueCas<{
        initialized: boolean;
        partners: unknown[];
        transactions: unknown[];
        updatedAt: string;
        version?: number;
      }>("fund_partners", "client:c1", 0, {
        initialized: true,
        partners: [{ id: "p1" }],
        transactions: [],
        updatedAt: "2026-12-15T00:00:00.000Z",
      });
      expect(v1.version).toBe(1);

      const loaded = await readTenantScopedValueFresh<{ version?: number; partners: unknown[] }>(
        "fund_partners",
        "client:c1",
        { version: 0, partners: [] },
      );
      expect(loaded.version).toBe(1);

      // Writer A succeeds with version 1 -> bumps to 2
      const v2 = await writeTenantScopedValueCas<{
        initialized: boolean;
        partners: unknown[];
        transactions: unknown[];
        updatedAt: string;
        version?: number;
      }>("fund_partners", "client:c1", 1, {
        initialized: true,
        partners: [{ id: "p1" }, { id: "p2" }],
        transactions: [],
        updatedAt: "2026-12-15T00:01:00.000Z",
      });
      expect(v2.version).toBe(2);

      // Stale Writer B attempting CAS with version 1 MUST fail with ConcurrentModificationError
      await expect(
        writeTenantScopedValueCas<{
          initialized: boolean;
          partners: unknown[];
          transactions: unknown[];
          updatedAt: string;
          version?: number;
        }>("fund_partners", "client:c1", 1, {
          initialized: true,
          partners: [{ id: "p1" }, { id: "p3" }],
          transactions: [],
          updatedAt: "2026-12-15T00:01:05.000Z",
        }),
      ).rejects.toBeInstanceOf(ConcurrentModificationError);
    });
  });

  describe("5. Bilingual WhatsApp Instant Receipt & Due Reminder", () => {
    it("formats instant receipt and reminder in Tamil or English with tracking URL", () => {
      const taReceipt = buildInstantReceiptWhatsAppMessage({
        businessName: "Siva Finance",
        customerName: "Murugan",
        loanReference: "TM-L2026-00001",
        receiptNumber: "TM-R2026-00012",
        amountPaid: "₹1,000.00",
        remainingBalance: "₹4,000.00",
        trackingUrl: "https://example.com/track/abc",
        tamil: true,
      });
      expect(taReceipt).toContain("TM-R2026-00012");
      expect(taReceipt).toContain("₹1,000.00");
      expect(taReceipt).toContain("₹4,000.00");
      expect(taReceipt).toContain("https://example.com/track/abc");
      expect(taReceipt).toContain("வசூல்");

      const enReminder = buildDueReminderWhatsAppMessage({
        businessName: "Siva Finance",
        customerName: "Murugan",
        loanReference: "TM-L2026-00001",
        dueAmount: "₹500.00",
        dueDate: "15 Dec 2026",
        overdueDays: 3,
        trackingUrl: "https://example.com/track/abc",
        tamil: false,
      });
      expect(enReminder).toContain("3 day(s)");
      expect(enReminder).toContain("₹500.00");
      expect(buildWhatsAppUrl("9876543210", enReminder)).toContain("https://wa.me/919876543210?text=");
    });
  });
});
