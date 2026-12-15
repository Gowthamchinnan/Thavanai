import { D, money, safeD, type MoneyInput } from "@/lib/money";
import {
  addDaysISO,
  addMonthsClampedISO,
  isoParts,
  type Frequency,
  type ISODate,
} from "@/lib/dates";
import {
  computeInterestPeriodStatus,
  computeNextMonthlyDueDate,
  recalculateMonthlyPeriodForPrincipal,
} from "@/lib/vatti-engine";
import {
  isRunVatiPerDayPeriod,
  recalculateRunVatiPeriodForPrincipal,
  runVatiPeriodDays,
} from "@/lib/run-vati-engine";
import type { InstallmentStatus, InterestCalculationMethod, LoanCategory } from "@prisma/client";

const MAX_EXTENSION_PERIODS = 730;

export interface ExistingInterestPeriodForExtension {
  sequence: number;
  fromDate: ISODate;
  dueDate: ISODate;
  principalBase: MoneyInput;
  interestRate: MoneyInput;
  scheduledAmount: MoneyInput;
  /** Collected so far on this period (missing = nothing collected yet). */
  paidAmount?: MoneyInput;
}

export interface ExtendedInterestPeriodRow {
  sequence: number;
  fromDate: ISODate;
  dueDate: ISODate;
  principalBase: string;
  interestRate: string;
  scheduledAmount: string;
  paidAmount: "0.00";
  status: InstallmentStatus;
}

export interface ExtendInterestPeriodsInput {
  category: LoanCategory;
  frequency: Frequency;
  startDate: ISODate;
  collectionDay: number | null;
  maturityDate: ISODate | null;
  interestRate: MoneyInput;
  remainingPrincipal: MoneyInput;
  /** Pricing method for Monthly Vatti (FLAT keeps the original principal). */
  interestType?: InterestCalculationMethod | null;
  /** Original nominal principal, used to price FLAT_SIMPLE extensions. */
  originalPrincipal?: MoneyInput;
  /** Minimum unpaid periods kept ahead of the latest period (rolling buffer). */
  minUnpaidPeriodsAhead?: number;
  existingPeriods: ExistingInterestPeriodForExtension[];
  today: ISODate;
}

function resolveHorizonEnd(category: LoanCategory, frequency: Frequency, today: ISODate): ISODate {
  if (category === "MONTHLY_VATTI") {
    return addMonthsClampedISO(today, 6);
  }
  if (frequency === "DAILY") {
    return addDaysISO(today, 30);
  }
  if (frequency === "MONTHLY") {
    return addMonthsClampedISO(today, 6);
  }
  // WEEKLY
  return addDaysISO(today, 7 * 12);
}

/**
 * Generates missing subsequent `InterestPeriod` rows when an active Monthly Vatti
 * or Run Vatti loan exceeds its initially generated horizon (e.g. 90 days for Daily
 * Run Vatti, 26 weeks for Weekly Run Vatti, 12 months for Monthly Vatti).
 *
 * New periods are priced using `remainingPrincipal` so prior principal reductions
 * are carried forward (REDUCING_BALANCE). Monthly Vatti FLAT_SIMPLE keeps pricing
 * on the original principal instead.
 */
export function buildExtendedInterestPeriods(input: ExtendInterestPeriodsInput): ExtendedInterestPeriodRow[] {
  if (input.category !== "MONTHLY_VATTI" && input.category !== "WEEKLY_RUN_VATI") {
    return [];
  }
  const remainingPrincipal = safeD(input.remainingPrincipal);
  const rate = safeD(input.interestRate);
  const isFlatMonthly =
    input.category === "MONTHLY_VATTI" && (input.interestType ?? "FLAT_SIMPLE") === "FLAT_SIMPLE";
  // FLAT_SIMPLE keeps charging on the original principal even after it is repaid.
  const pricingPrincipal = isFlatMonthly ? safeD(input.originalPrincipal ?? remainingPrincipal) : remainingPrincipal;
  if (pricingPrincipal.lte(0) || rate.lte(0)) {
    return [];
  }
  if (input.existingPeriods.length === 0) {
    return [];
  }

  const sorted = [...input.existingPeriods].sort((a, b) => a.sequence - b.sequence);
  const last = sorted[sorted.length - 1]!;

  // Rolling buffer: keep at least N unpaid periods ahead of the latest period so
  // interest payments never run out of open periods when the schedule is prepaid.
  const minUnpaidAhead = Math.max(1, input.minUnpaidPeriodsAhead ?? 6);
  const unpaidAhead = sorted.filter((p) => safeD(p.paidAmount ?? 0).lt(safeD(p.scheduledAmount))).length;
  const horizonExceeded = last.dueDate < input.today;
  if (!horizonExceeded && unpaidAhead >= minUnpaidAhead) {
    return [];
  }

  if (input.maturityDate && last.dueDate >= input.maturityDate) {
    return [];
  }

  const rawHorizonEnd = resolveHorizonEnd(input.category, input.frequency, input.today);
  const periodDays = runVatiPeriodDays(input.frequency);
  const bufferEnd = addDaysISO(last.dueDate, periodDays * minUnpaidAhead);
  const horizonEnd = bufferEnd > rawHorizonEnd ? bufferEnd : rawHorizonEnd;
  const targetEnd =
    input.maturityDate && input.maturityDate < horizonEnd ? input.maturityDate : horizonEnd;

  const perDayRate =
    input.category === "WEEKLY_RUN_VATI" &&
    sorted.some((p) =>
      isRunVatiPerDayPeriod(
        {
          principalBase: p.principalBase,
          interestRate: p.interestRate,
          scheduledAmount: p.scheduledAmount,
        },
        periodDays,
      ),
    );

  const recalc =
    input.category === "MONTHLY_VATTI"
      ? recalculateMonthlyPeriodForPrincipal(remainingPrincipal, rate, {
          method: input.interestType ?? "FLAT_SIMPLE",
          originalPrincipal: input.originalPrincipal,
        })
      : recalculateRunVatiPeriodForPrincipal(remainingPrincipal, rate, { perDayRate, periodDays });

  if (D(recalc.scheduledAmount).lte(0)) {
    return [];
  }

  const effectiveMonthlyCollectionDay =
    input.category === "MONTHLY_VATTI"
      ? (input.collectionDay ?? isoParts(input.startDate).day)
      : input.collectionDay;

  const rows: ExtendedInterestPeriodRow[] = [];
  let prevDue = last.dueDate;
  let seq = last.sequence;

  while (rows.length < MAX_EXTENSION_PERIODS) {
    let nextFrom: ISODate;
    let nextDue: ISODate;

    if (input.category === "MONTHLY_VATTI") {
      nextFrom = prevDue;
      nextDue = computeNextMonthlyDueDate(prevDue, effectiveMonthlyCollectionDay);
    } else if (input.frequency === "DAILY") {
      const nextDay = addDaysISO(prevDue, 1);
      nextFrom = nextDay;
      nextDue = nextDay;
    } else if (input.frequency === "MONTHLY") {
      nextFrom = addDaysISO(prevDue, 1);
      const hasPinnedDay = input.collectionDay != null && input.collectionDay >= 1 && input.collectionDay <= 31;
      nextDue = hasPinnedDay
        ? computeNextMonthlyDueDate(prevDue, input.collectionDay)
        : addDaysISO(nextFrom, 29);
    } else {
      // WEEKLY
      nextFrom = addDaysISO(prevDue, 1);
      nextDue = addDaysISO(prevDue, 7);
    }

    if (input.maturityDate && nextDue > input.maturityDate && prevDue >= input.maturityDate) {
      break;
    }
    if (rows.length > 0 && nextDue > targetEnd && prevDue >= input.today) {
      break;
    }

    seq += 1;
    rows.push({
      sequence: seq,
      fromDate: nextFrom,
      dueDate: nextDue,
      principalBase: money(recalc.principalBase),
      interestRate: rate.toFixed(3),
      scheduledAmount: money(recalc.scheduledAmount),
      paidAmount: "0.00",
      status: computeInterestPeriodStatus({
        dueDate: nextDue,
        scheduledAmount: recalc.scheduledAmount,
        paidAmount: "0",
        today: input.today,
      }),
    });

    prevDue = nextDue;
    if (prevDue >= targetEnd) {
      break;
    }
  }

  return rows;
}
