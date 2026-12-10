import { money, safeD, type MoneyInput } from "@/lib/money";
import { addDaysISO, type Frequency, type ISODate } from "@/lib/dates";
import { computeNextMonthlyDueDate } from "@/lib/vatti-engine";
import type { InterestCalculationMethod } from "@prisma/client";

/**
 * Run Vati (Flexible Frequency Interest Loan) Engine
 *
 * Rules:
 * - Supports Daily, Weekly (default), and Monthly interest cycles.
 * - Interest payments NEVER reduce principal.
 * - Principal remains unchanged until principal repayments are received.
 * - Remaining Principal = Original Principal - Total Principal Repaid.
 * - Actual Cash Disbursed = Original Principal - Upfront Deduction.
 * - Never compound or capitalize unpaid interest.
 */

export interface WeeklyInterestInput {
  principal: MoneyInput;
  rate: MoneyInput;
  method?: InterestCalculationMethod;
}

/** Number of days represented by one Run Vati collection period. */
export function runVatiPeriodDays(frequency?: Frequency | string | null): number {
  if (frequency === "DAILY") return 1;
  if (frequency === "MONTHLY") return 30;
  return 7;
}

export function calculateWeeklyInterest({ principal, rate }: WeeklyInterestInput): string {
  const p = safeD(principal);
  const r = safeD(rate);
  if (p.lte(0) || r.lte(0)) return "0.00";
  // Simple per-period interest: Principal * (Rate / 100)
  const interest = p.times(r.dividedBy(100));
  return money(interest);
}

export const calculateRunVatiInterest = calculateWeeklyInterest;

/**
 * Per-day interest on the outstanding principal. When the flexible per-day rate
 * feature is enabled, the entered rate is a DAILY rate (e.g. 0.3% per day).
 */
export function calculateDailyInterest({ principal, rate }: WeeklyInterestInput): string {
  const p = safeD(principal);
  const r = safeD(rate);
  if (p.lte(0) || r.lte(0)) return "0.00";
  return money(p.times(r.dividedBy(100)));
}

export interface RunVatiRecalcOptions {
  /** Interpret `rate` as a per-day rate rather than a per-period rate. */
  perDayRate?: boolean;
  /** Days covered by the period (1 / 7 / 30). Defaults to 1. */
  periodDays?: number;
}

/**
 * Recalculated base + amount for a future Run Vati period after a principal repayment.
 * Standard mode: per-period interest = `principal × rate / 100`.
 * Per-day mode: `principal × rate / 100 × periodDays`.
 */
export function recalculateRunVatiPeriodForPrincipal(
  principal: MoneyInput,
  rate: MoneyInput,
  options: RunVatiRecalcOptions = {},
): { principalBase: string; scheduledAmount: string } {
  if (!options.perDayRate) {
    return {
      principalBase: money(safeD(principal)),
      scheduledAmount: calculateWeeklyInterest({ principal, rate }),
    };
  }
  const days = options.periodDays && options.periodDays > 0 ? options.periodDays : 1;
  return {
    principalBase: money(safeD(principal)),
    scheduledAmount: money(safeD(calculateDailyInterest({ principal, rate })).times(days)),
  };
}

/**
 * Detects whether a persisted Run Vati period was built with a per-day rate.
 * Used so principal-reduction re-basing keeps the same interpretation without
 * any stored schema flag.
 */
export function isRunVatiPerDayPeriod(
  period: { principalBase: MoneyInput; interestRate: MoneyInput; scheduledAmount: MoneyInput },
  periodDays: number,
): boolean {
  const base = safeD(period.principalBase).times(safeD(period.interestRate).dividedBy(100));
  if (base.lte(0) || periodDays <= 1) return false;
  const scheduled = safeD(period.scheduledAmount);
  const perDay = base.times(periodDays);
  const matchesPerDay = perDay.minus(scheduled).abs().lte(0.011);
  const matchesPerPeriod = base.minus(scheduled).abs().lte(0.011);
  return matchesPerDay && !matchesPerPeriod;
}

export interface RunVatiDayBreakdown {
  dailyInterest: string;
  totalDays: number;
  paidDays: number;
  pendingDays: number;
  paidAmount: string;
  pendingAmount: string;
  /** Leftover money that does not cover a whole extra day. */
  remainder: string;
  isPartial: boolean;
}

/**
 * Pure day-level breakdown for a Run Vati interest period. Converts amounts into
 * whole paid/pending days using the effective daily interest, and keeps any odd
 * remainder visible instead of hiding it.
 */
export function computeRunVatiDayBreakdown(
  period: { scheduledAmount: MoneyInput; paidAmount: MoneyInput },
  dailyInterest: MoneyInput,
): RunVatiDayBreakdown {
  const daily = safeD(dailyInterest);
  const scheduled = safeD(period.scheduledAmount).clamp(0, Infinity);
  const paid = safeD(period.paidAmount).clamp(0, scheduled);
  const pendingAmount = scheduled.minus(paid);

  if (daily.lte(0) || scheduled.lte(0)) {
    return {
      dailyInterest: money(daily.lte(0) ? 0 : daily),
      totalDays: 0,
      paidDays: 0,
      pendingDays: 0,
      paidAmount: money(paid),
      pendingAmount: money(pendingAmount),
      remainder: money(paid),
      isPartial: paid.gt(0) && paid.lt(scheduled),
    };
  }

  const totalDays = Math.max(0, Math.round(scheduled.dividedBy(daily).toNumber()));
  const rawPaidDays = paid.dividedBy(daily).toNumber();
  const paidDays = Math.min(totalDays, Math.max(0, Math.floor(rawPaidDays + 1e-9)));
  const pendingDays = Math.max(0, totalDays - paidDays);
  const wholeDaysAmount = daily.times(paidDays);
  const remainder = paid.minus(wholeDaysAmount).clamp(0, Infinity);

  return {
    dailyInterest: money(daily),
    totalDays,
    paidDays,
    pendingDays,
    paidAmount: money(paid),
    pendingAmount: money(pendingAmount),
    remainder: money(remainder),
    isPartial: paid.gt(0) && paid.lt(scheduled),
  };
}

export interface BuildWeeklyScheduleParams {
  startDate: ISODate;
  principal: MoneyInput;
  rate: MoneyInput;
  method?: InterestCalculationMethod;
  frequency?: Frequency;
  collectionDay?: number | null; // Weekly: 0=Sun..6=Sat; Monthly: 1..31; Daily: ignored
  maturityDate?: ISODate | null;
  periodCount?: number | null;
  /** When true, `rate` is a DAILY rate and each period = dailyInterest × periodDays. */
  perDayRate?: boolean;
}

export interface WeeklyInterestScheduleRow {
  sequence: number;
  fromDate: ISODate;
  dueDate: ISODate;
  principalBase: string;
  interestRate: string;
  scheduledAmount: string;
}

export function computeFirstWeeklyDueDate(startDate: ISODate, collectionDay?: number | null): ISODate {
  if (collectionDay == null || collectionDay < 0 || collectionDay > 6) {
    // Inclusive 7-day period: startDate (day 1) through startDate + 6 (day 7).
    return addDaysISO(startDate, 6);
  }
  const [y, m, d] = startDate.split("-").map(Number);
  const currentDayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (collectionDay === currentDayOfWeek) {
    // Not pinned to a different weekday -> full 7-day cycle inclusive of startDate.
    return addDaysISO(startDate, 6);
  }
  const daysUntil = (collectionDay - currentDayOfWeek + 7) % 7;
  return addDaysISO(startDate, daysUntil);
}

export function buildWeeklyInterestSchedule({
  startDate,
  principal,
  rate,
  frequency = "WEEKLY",
  collectionDay = null,
  maturityDate = null,
  periodCount = null,
  perDayRate = false,
}: BuildWeeklyScheduleParams): { ok: boolean; rows: WeeklyInterestScheduleRow[]; errors: string[] } {
  const p = safeD(principal);
  const r = safeD(rate);

  if (p.lte(0)) return { ok: false, rows: [], errors: ["Principal must be greater than zero."] };
  if (r.lte(0)) {
    const label = frequency === "DAILY" ? "Daily" : frequency === "MONTHLY" ? "Monthly" : "Weekly";
    return { ok: false, rows: [], errors: [`${label} interest rate must be greater than zero.`] };
  }

  const periodDays = runVatiPeriodDays(frequency);
  const perPeriodInterest = p.times(r.dividedBy(100));
  const periodicScheduled = money(perDayRate ? perPeriodInterest.times(periodDays) : perPeriodInterest);
  const rows: WeeklyInterestScheduleRow[] = [];

  if (frequency === "DAILY") {
    let count = periodCount ?? 90; // default 90 days (3 months)
    const firstDue = startDate;

    if (maturityDate) {
      let currentDue = firstDue;
      let derivedCount = 0;
      while (derivedCount < 730) {
        derivedCount += 1;
        if (currentDue >= maturityDate) break;
        currentDue = addDaysISO(currentDue, 1);
      }
      count = Math.max(1, derivedCount);
    }

    for (let seq = 1; seq <= count; seq += 1) {
      const day = addDaysISO(startDate, seq - 1);
      rows.push({
        sequence: seq,
        fromDate: day,
        dueDate: day,
        principalBase: money(p),
        interestRate: r.toFixed(3),
        scheduledAmount: periodicScheduled,
      });
    }

    return { ok: true, rows, errors: [] };
  }

  if (frequency === "MONTHLY") {
    const hasPinnedDay = collectionDay != null && collectionDay >= 1 && collectionDay <= 31;
    let count = periodCount ?? 12; // default 12 months

    if (!hasPinnedDay) {
      const firstDue = addDaysISO(startDate, 29); // 30 days inclusive of startDate
      if (maturityDate) {
        let currentDue = firstDue;
        let derivedCount = 0;
        while (derivedCount < 120) {
          derivedCount += 1;
          if (currentDue >= maturityDate) break;
          currentDue = addDaysISO(currentDue, 30);
        }
        count = Math.max(1, derivedCount);
      }

      let currentFrom = startDate;
      let currentDue = firstDue;
      for (let seq = 1; seq <= count; seq += 1) {
        rows.push({
          sequence: seq,
          fromDate: currentFrom,
          dueDate: currentDue,
          principalBase: money(p),
          interestRate: r.toFixed(3),
          scheduledAmount: periodicScheduled,
        });
        currentFrom = addDaysISO(currentDue, 1);
        currentDue = addDaysISO(currentFrom, 29);
      }

      return { ok: true, rows, errors: [] };
    }

    if (maturityDate) {
      let anchor = startDate;
      let derivedCount = 0;
      while (derivedCount < 120) {
        const nextDue = computeNextMonthlyDueDate(anchor, collectionDay);
        derivedCount += 1;
        if (nextDue >= maturityDate) break;
        anchor = nextDue;
      }
      count = Math.max(1, derivedCount);
    }

    let anchor = startDate;
    let currentFrom = startDate;
    for (let seq = 1; seq <= count; seq += 1) {
      const nextDue = computeNextMonthlyDueDate(anchor, collectionDay);
      rows.push({
        sequence: seq,
        fromDate: currentFrom,
        dueDate: nextDue,
        principalBase: money(p),
        interestRate: r.toFixed(3),
        scheduledAmount: periodicScheduled,
      });
      anchor = nextDue;
      currentFrom = addDaysISO(nextDue, 1);
    }

    return { ok: true, rows, errors: [] };
  }

  // Default: WEEKLY
  let count = periodCount ?? 26; // default 26 weeks horizon
  const firstDue = computeFirstWeeklyDueDate(startDate, collectionDay);

  if (maturityDate) {
    let currentDue = firstDue;
    let derivedCount = 0;
    while (derivedCount < 520) {
      derivedCount += 1;
      if (currentDue >= maturityDate) break;
      currentDue = addDaysISO(currentDue, 7);
    }
    count = Math.max(1, derivedCount);
  }

  let currentFrom = startDate;
  let currentDue = firstDue;

  for (let seq = 1; seq <= count; seq += 1) {
    rows.push({
      sequence: seq,
      fromDate: currentFrom,
      dueDate: currentDue,
      principalBase: money(p),
      interestRate: r.toFixed(3),
      scheduledAmount: periodicScheduled,
    });
    currentFrom = addDaysISO(currentDue, 1);
    currentDue = addDaysISO(currentDue, 7);
  }

  return { ok: true, rows, errors: [] };
}

export const buildRunVatiInterestSchedule = buildWeeklyInterestSchedule;
