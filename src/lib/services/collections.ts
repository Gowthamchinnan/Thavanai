import { prisma } from "@/lib/db";
import type { InstallmentStatus, LoanCategory, LoanFrequency } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { D, money, percent, sumMoney } from "@/lib/money";
import {
  daysBetweenISO,
  getIndiaTodayISO,
  indiaDateTimeInputNow,
  indiaDayRangeUTC,
  isoToUtcMidnight,
  isValidISODate,
} from "@/lib/dates";
import { paymentBreakdownByLoan, outstandingFrom } from "@/lib/services/balances";
import { syncInstallmentStatuses } from "@/lib/services/status-sync";
import { resolveEffectiveDbContext } from "@/lib/effective-db-context";
import {
  getActiveLoanCategoryPermissions,
  isRunVatiFlexibleDaysEnabled,
  isTamilHelperLabelsEnabled,
} from "@/lib/services/feature-guard";
import { getSettings } from "@/lib/services/settings";
import { buildTrackingPath, decryptTrackingToken } from "@/lib/tracking";
import {
  computeRunVatiDayBreakdown,
  isRunVatiPerDayPeriod,
  runVatiPeriodDays,
} from "@/lib/run-vati-engine";
import type { LoanCategoryPermissions } from "@/lib/loan-permissions";

export type CollectionScope = "today" | "overdue" | "upcoming" | "all";

export interface CollectionListParams {
  scope: CollectionScope;
  category?: string;
  q?: string;
  frequency?: string;
  status?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface CollectionItem {
  id: string;
  sequence: number;
  category: LoanCategory;
  dueDate: string;
  scheduledAmount: string;
  paidAmount: string;
  outstandingAmount: string;
  status: InstallmentStatus;
  overdueDays: number;
  loan: {
    id: string;
    reference: string;
    status: string;
    frequency: LoanFrequency;
    category: LoanCategory;
    totalRepayment: string;
    installmentCount: number;
  };
  customer: {
    id: string;
    fullName: string;
    mobile: string;
    code: string;
  };
  loanBalance: string;
}

export async function listCollections(params: CollectionListParams) {
  const today = getIndiaTodayISO();
  await syncInstallmentStatuses(today);
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, params.pageSize ?? 20));
  const todayDate = isoToUtcMidnight(today);

  const loanFilter: Prisma.LoanWhereInput = {};
  if (params.scope !== "all") loanFilter.status = "ACTIVE";
  if (params.category && params.category !== "ALL") {
    loanFilter.category = params.category as LoanCategory;
  }
  if (params.frequency && params.frequency !== "ALL") {
    loanFilter.frequency = params.frequency as LoanFrequency;
  }

  const dueDateFilter: Prisma.DateTimeFilter = {};
  let statusFilter: InstallmentStatus | Prisma.EnumInstallmentStatusFilter | undefined = undefined;

  if (params.scope === "today") statusFilter = "DUE_TODAY";
  else if (params.scope === "overdue") statusFilter = "OVERDUE";
  else if (params.scope === "upcoming") {
    statusFilter = { in: ["UPCOMING", "PARTIALLY_PAID"] };
    dueDateFilter.gt = todayDate;
  } else if (params.status && params.status !== "ALL") {
    statusFilter = params.status as InstallmentStatus;
  }

  if (params.from && isValidISODate(params.from)) {
    dueDateFilter.gte = isoToUtcMidnight(params.from);
  }
  if (params.to && isValidISODate(params.to)) {
    dueDateFilter.lte = isoToUtcMidnight(params.to);
  }

  const installmentWhere: Prisma.InstallmentWhereInput = {};
  const interestPeriodWhere: Prisma.InterestPeriodWhereInput = {};

  if (Object.keys(loanFilter).length) {
    installmentWhere.loan = loanFilter;
    interestPeriodWhere.loan = loanFilter;
  }
  if (statusFilter) {
    installmentWhere.status = statusFilter;
    interestPeriodWhere.status = statusFilter;
  }
  if (Object.keys(dueDateFilter).length) {
    installmentWhere.dueDate = dueDateFilter;
    interestPeriodWhere.dueDate = dueDateFilter;
  }

  if (params.q?.trim()) {
    const q = params.q.trim();
    const orFilter = [
      { reference: { contains: q, mode: "insensitive" as const } },
      { customer: { fullName: { contains: q, mode: "insensitive" as const } } },
      { customer: { mobile: { contains: q } } },
      { customer: { code: { contains: q, mode: "insensitive" as const } } },
    ];
    installmentWhere.loan = { ...loanFilter, OR: orFilter };
    interestPeriodWhere.loan = { ...loanFilter, OR: orFilter };
  }

  const queryInstallments = !params.category || params.category === "ALL" || params.category === "THAVANAI";
  const queryInterestPeriods =
    !params.category || params.category === "ALL" || params.category === "MONTHLY_VATTI" || params.category === "WEEKLY_RUN_VATI";

  const windowLimit = Math.max(200, page * pageSize);

  const [
    installmentCount,
    interestPeriodCount,
    installmentRows,
    interestPeriodRows,
    installmentAgg,
    interestPeriodAgg,
  ] = await Promise.all([
    queryInstallments ? prisma.installment.count({ where: installmentWhere }) : 0,
    queryInterestPeriods ? prisma.interestPeriod.count({ where: interestPeriodWhere }) : 0,
    queryInstallments
      ? prisma.installment.findMany({
          where: installmentWhere,
          include: {
            loan: {
              include: { customer: { select: { id: true, fullName: true, mobile: true, code: true } } },
            },
          },
          orderBy: [{ dueDate: "asc" }, { sequence: "asc" }],
          take: windowLimit,
        })
      : [],
    queryInterestPeriods
      ? prisma.interestPeriod.findMany({
          where: interestPeriodWhere,
          include: {
            loan: {
              include: { customer: { select: { id: true, fullName: true, mobile: true, code: true } } },
            },
          },
          orderBy: [{ dueDate: "asc" }, { sequence: "asc" }],
          take: windowLimit,
        })
      : [],
    queryInstallments ? prisma.installment.aggregate({ where: installmentWhere, _sum: { scheduledAmount: true, paidAmount: true } }) : null,
    queryInterestPeriods ? prisma.interestPeriod.aggregate({ where: interestPeriodWhere, _sum: { scheduledAmount: true, paidAmount: true } }) : null,
  ]);

  const allLoanIds = Array.from(
    new Set([...installmentRows.map((i) => i.loanId), ...interestPeriodRows.map((i) => i.loanId)]),
  );
  const breakdowns = await paymentBreakdownByLoan(allLoanIds);

  const mappedInstallments: CollectionItem[] = installmentRows.map((inst) => {
    const dueDate = inst.dueDate.toISOString().slice(0, 10);
    const b = breakdowns.get(inst.loanId) ?? { totalAmount: "0.00", principalAmount: "0.00", interestAmount: "0.00" };
    return {
      id: inst.id,
      sequence: inst.sequence,
      category: inst.loan.category,
      dueDate,
      scheduledAmount: money(inst.scheduledAmount),
      paidAmount: money(inst.paidAmount),
      outstandingAmount: money(D(inst.scheduledAmount).minus(D(inst.paidAmount))),
      status: inst.status,
      overdueDays: inst.status === "OVERDUE" ? daysBetweenISO(dueDate, today) : 0,
      loan: {
        id: inst.loan.id,
        reference: inst.loan.reference,
        status: inst.loan.status,
        frequency: inst.loan.frequency,
        category: inst.loan.category,
        totalRepayment: money(inst.loan.totalRepayment),
        installmentCount: inst.loan.installmentCount,
      },
      customer: inst.loan.customer,
      loanBalance: outstandingFrom(inst.loan.totalRepayment, b.totalAmount),
    };
  });

  const mappedInterestPeriods: CollectionItem[] = interestPeriodRows.map((p) => {
    const dueDate = p.dueDate.toISOString().slice(0, 10);
    const b = breakdowns.get(p.loanId) ?? { totalAmount: "0.00", principalAmount: "0.00", interestAmount: "0.00" };
    const principalRem = D(p.loan.nominalAmount).minus(D(b.principalAmount)).clamp(0, Infinity);
    return {
      id: p.id,
      sequence: p.sequence,
      category: p.loan.category,
      dueDate,
      scheduledAmount: money(p.scheduledAmount),
      paidAmount: money(p.paidAmount),
      outstandingAmount: money(D(p.scheduledAmount).minus(D(p.paidAmount))),
      status: p.status,
      overdueDays: p.status === "OVERDUE" ? daysBetweenISO(dueDate, today) : 0,
      loan: {
        id: p.loan.id,
        reference: p.loan.reference,
        status: p.loan.status,
        frequency: p.loan.frequency,
        category: p.loan.category,
        totalRepayment: money(p.loan.nominalAmount),
        installmentCount: p.loan.installmentCount,
      },
      customer: p.loan.customer,
      loanBalance: money(principalRem),
    };
  });

  // Combine and sort by dueDate
  const combined = [...mappedInstallments, ...mappedInterestPeriods].sort((a, b) => {
    const d = a.dueDate.localeCompare(b.dueDate);
    if (d !== 0) return d;
    return a.sequence - b.sequence;
  });

  const total = installmentCount + interestPeriodCount;
  const items = combined.slice((page - 1) * pageSize, page * pageSize);

  const instScheduled = D(installmentAgg?._sum.scheduledAmount ?? 0);
  const instPaid = D(installmentAgg?._sum.paidAmount ?? 0);
  const periodScheduled = D(interestPeriodAgg?._sum.scheduledAmount ?? 0);
  const periodPaid = D(interestPeriodAgg?._sum.paidAmount ?? 0);

  const totalScheduled = instScheduled.plus(periodScheduled);
  const totalPaid = instPaid.plus(periodPaid);
  const outstandingTotal = totalScheduled.minus(totalPaid).clamp(0, Infinity);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    today,
    summary: {
      outstanding: money(outstandingTotal),
      scheduledTotal: money(totalScheduled),
      count: total,
    },
  };
}

export function collectionTotals(rows: { outstandingAmount: string }[]): string {
  return money(sumMoney(rows.map((r) => r.outstandingAmount)));
}

export interface CollectQueueDayBreakdown {
  dailyInterest: string;
  totalDays: number;
  paidDays: number;
  pendingDays: number;
  paidAmount: string;
  pendingAmount: string;
}

export interface CollectQueueRow {
  loanId: string;
  loanReference: string;
  category: LoanCategory;
  frequency: LoanFrequency;
  customerId: string;
  customerName: string;
  customerCode: string;
  customerMobile: string;
  trackingPath: string | null;
  todayDueAmount: string;
  overdueDueAmount: string;
  nextDueAmount: string;
  nextDueDate: string | null;
  earliestDueDate: string;
  overdueDays: number;
  overduePeriodsCount: number;
  todayPeriodsCount: number;
  principalOutstanding: string;
  interestPending: string;
  totalOpenInterest: string;
  totalLoanOutstanding: string;
  isPerDayRunVati: boolean;
  dayBreakdown: CollectQueueDayBreakdown | null;
}

export interface CollectRecentCustomerChip {
  id: string;
  fullName: string;
  code: string;
  mobileLast4: string;
}

export interface UnifiedCollectQueueData {
  today: string;
  nowInput: string;
  businessName: string;
  tamilHelperLabels: boolean;
  runVatiFlexibleDays: boolean;
  permissions: LoanCategoryPermissions;
  todayProgress: {
    collected: string;
    target: string;
    remainingDueToday: string;
    percent: number;
    todayCount: number;
    overdueCount: number;
    allCount: number;
  };
  recentCustomers: CollectRecentCustomerChip[];
  items: CollectQueueRow[];
}

/**
 * Loads all active loans with open dues (overdue, due today, or next upcoming),
 * today's IST collection progress bar, recent 5 customer chips, and decrypted
 * borrower tracking paths for instant 1-tap mobile collection.
 */
export async function getUnifiedCollectQueueData(): Promise<UnifiedCollectQueueData> {
  const today = getIndiaTodayISO();
  await syncInstallmentStatuses(today);

  const todayRange = indiaDayRangeUTC(today);
  const ctx = await resolveEffectiveDbContext();
  const demoSessionId = ctx?.isDemo ? ctx.demoSessionId : undefined;

  const [
    settings,
    permissions,
    tamilHelperLabels,
    runVatiFlexibleDays,
    activeLoans,
    todayPaymentsAgg,
    recentPayments,
    writtenOffTodayArchives,
  ] = await Promise.all([
    getSettings(),
    getActiveLoanCategoryPermissions(),
    isTamilHelperLabelsEnabled(),
    isRunVatiFlexibleDaysEnabled(),
    prisma.loan.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        reference: true,
        category: true,
        frequency: true,
        nominalAmount: true,
        totalRepayment: true,
        customer: {
          select: { id: true, fullName: true, mobile: true, code: true },
        },
        installments: {
          orderBy: { sequence: "asc" },
          select: {
            id: true,
            sequence: true,
            dueDate: true,
            scheduledAmount: true,
            paidAmount: true,
            status: true,
          },
        },
        interestPeriods: {
          orderBy: { sequence: "asc" },
          select: {
            id: true,
            sequence: true,
            dueDate: true,
            principalBase: true,
            interestRate: true,
            scheduledAmount: true,
            paidAmount: true,
            status: true,
          },
        },
      },
    }),
    prisma.payment.aggregate({
      where: { status: "POSTED", paidAt: { gte: todayRange.start, lt: todayRange.end } },
      _sum: { amount: true },
    }),
    prisma.payment.findMany({
      where: { status: "POSTED" },
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
      take: 25,
      select: {
        customer: { select: { id: true, fullName: true, code: true, mobile: true } },
      },
    }),
    typeof prisma.writtenOffLoanArchive?.findMany === "function"
      ? prisma.writtenOffLoanArchive.findMany({
          where: { writtenOffAt: { gte: todayRange.start } },
          select: { paymentsArchive: true },
        })
      : Promise.resolve([]),
  ]);

  const loanIds = activeLoans.map((l) => l.id);
  const customerIds = Array.from(new Set(activeLoans.map((l) => l.customer.id)));

  const [breakdowns, trackingLinks] = await Promise.all([
    paymentBreakdownByLoan(loanIds),
    customerIds.length > 0
      ? prisma.customerTrackingLink.findMany({
          where: { customerId: { in: customerIds }, status: "ACTIVE", revokedAt: null },
          orderBy: { createdAt: "desc" },
          select: { customerId: true, encryptedToken: true },
        })
      : Promise.resolve([]),
  ]);

  const trackingByCustomer = new Map<string, string>();
  for (const link of trackingLinks) {
    if (trackingByCustomer.has(link.customerId)) continue;
    const token = decryptTrackingToken(link.encryptedToken);
    if (token) {
      trackingByCustomer.set(link.customerId, buildTrackingPath(token, demoSessionId));
    }
  }

  let todayTargetScheduled = D(0);
  let todayRemainingTotal = D(0);
  const rows: CollectQueueRow[] = [];

  for (const loan of activeLoans) {
    const b = breakdowns.get(loan.id) ?? {
      totalAmount: "0.00",
      principalAmount: "0.00",
      interestAmount: "0.00",
    };

    if (loan.category === "THAVANAI") {
      const dueTodayInsts = loan.installments.filter(
        (i) => i.dueDate.toISOString().slice(0, 10) === today,
      );
      todayTargetScheduled = todayTargetScheduled.plus(
        sumMoney(dueTodayInsts.map((i) => i.scheduledAmount)),
      );

      const openInsts = loan.installments.filter((i) => D(i.paidAmount).lt(D(i.scheduledAmount)));
      if (openInsts.length === 0) continue;

      const overdueInsts = openInsts.filter((i) => i.dueDate.toISOString().slice(0, 10) < today);
      const todayInsts = openInsts.filter((i) => i.dueDate.toISOString().slice(0, 10) === today);
      const upcomingInst = openInsts.find((i) => i.dueDate.toISOString().slice(0, 10) > today);

      const overdueDue = sumMoney(overdueInsts.map((i) => D(i.scheduledAmount).minus(D(i.paidAmount))));
      const todayDue = sumMoney(todayInsts.map((i) => D(i.scheduledAmount).minus(D(i.paidAmount))));
      todayRemainingTotal = todayRemainingTotal.plus(todayDue);

      const nextInst = openInsts[0] ?? upcomingInst;
      const nextDueAmt = nextInst
        ? D(nextInst.scheduledAmount).minus(D(nextInst.paidAmount))
        : D(0);
      const earliestDueDate = (overdueInsts[0] ?? todayInsts[0] ?? nextInst)!.dueDate
        .toISOString()
        .slice(0, 10);
      const maxOverdueDays =
        overdueInsts.length > 0
          ? daysBetweenISO(overdueInsts[0]!.dueDate.toISOString().slice(0, 10), today)
          : 0;
      const loanBalance = outstandingFrom(loan.totalRepayment, b.totalAmount);

      rows.push({
        loanId: loan.id,
        loanReference: loan.reference,
        category: loan.category,
        frequency: loan.frequency,
        customerId: loan.customer.id,
        customerName: loan.customer.fullName,
        customerCode: loan.customer.code,
        customerMobile: loan.customer.mobile,
        trackingPath: trackingByCustomer.get(loan.customer.id) ?? null,
        todayDueAmount: money(todayDue),
        overdueDueAmount: money(overdueDue),
        nextDueAmount: money(nextDueAmt),
        nextDueDate: nextInst ? nextInst.dueDate.toISOString().slice(0, 10) : null,
        earliestDueDate,
        overdueDays: maxOverdueDays,
        overduePeriodsCount: overdueInsts.length,
        todayPeriodsCount: todayInsts.length,
        principalOutstanding: loanBalance,
        interestPending: "0.00",
        totalOpenInterest: "0.00",
        totalLoanOutstanding: loanBalance,
        isPerDayRunVati: false,
        dayBreakdown: null,
      });
    } else {
      // MONTHLY_VATTI or WEEKLY_RUN_VATI
      const dueTodayPeriods = loan.interestPeriods.filter(
        (p) => p.dueDate.toISOString().slice(0, 10) === today,
      );
      todayTargetScheduled = todayTargetScheduled.plus(
        sumMoney(dueTodayPeriods.map((p) => p.scheduledAmount)),
      );

      const openPeriods = loan.interestPeriods.filter((p) =>
        D(p.paidAmount).lt(D(p.scheduledAmount)),
      );
      const overduePeriods = openPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) < today);
      const todayPeriods = openPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) === today);
      const upcomingPeriod = openPeriods.find((p) => p.dueDate.toISOString().slice(0, 10) > today);

      const overdueDue = sumMoney(overduePeriods.map((p) => D(p.scheduledAmount).minus(D(p.paidAmount))));
      const todayDue = sumMoney(todayPeriods.map((p) => D(p.scheduledAmount).minus(D(p.paidAmount))));
      todayRemainingTotal = todayRemainingTotal.plus(todayDue);

      const principalRemaining = D(loan.nominalAmount).minus(D(b.principalAmount)).clamp(0, Infinity);
      const accruedScheduled = sumMoney(
        loan.interestPeriods
          .filter((p) => p.dueDate.toISOString().slice(0, 10) <= today)
          .map((p) => p.scheduledAmount),
      );
      const interestPending = accruedScheduled.minus(D(b.interestAmount)).clamp(0, Infinity);
      const totalOpenInterest = sumMoney(
        openPeriods.map((p) => D(p.scheduledAmount).minus(D(p.paidAmount))),
      );
      const totalLoanOutstanding = principalRemaining.plus(interestPending);

      if (openPeriods.length === 0 && totalLoanOutstanding.lte(0)) continue;

      const nextPeriod = openPeriods[0] ?? upcomingPeriod;
      const nextDueAmt = nextPeriod
        ? D(nextPeriod.scheduledAmount).minus(D(nextPeriod.paidAmount))
        : principalRemaining;
      const earliestDueDate = (overduePeriods[0] ?? todayPeriods[0] ?? nextPeriod)?.dueDate
        .toISOString()
        .slice(0, 10) ?? today;
      const maxOverdueDays =
        overduePeriods.length > 0
          ? daysBetweenISO(overduePeriods[0]!.dueDate.toISOString().slice(0, 10), today)
          : 0;

      const periodDays = runVatiPeriodDays(loan.frequency);
      const isPerDayRunVati =
        runVatiFlexibleDays &&
        loan.category === "WEEKLY_RUN_VATI" &&
        loan.interestPeriods.some((p) =>
          isRunVatiPerDayPeriod(
            {
              principalBase: p.principalBase,
              interestRate: p.interestRate ?? "0",
              scheduledAmount: p.scheduledAmount,
            },
            periodDays,
          ),
        );

      let dayBreakdown: CollectQueueDayBreakdown | null = null;
      if (isPerDayRunVati) {
        const focusPeriods = [...overduePeriods, ...todayPeriods];
        const targetPeriods = focusPeriods.length > 0 ? focusPeriods : nextPeriod ? [nextPeriod] : [];
        if (targetPeriods.length > 0) {
          const sample = targetPeriods[0]!;
          const daily = D(sample.principalBase).times(D(sample.interestRate ?? 0).dividedBy(100));
          const totalSched = sumMoney(targetPeriods.map((p) => p.scheduledAmount));
          const totalPaid = sumMoney(targetPeriods.map((p) => p.paidAmount));
          const bdown = computeRunVatiDayBreakdown(
            { scheduledAmount: totalSched, paidAmount: totalPaid },
            daily,
          );
          dayBreakdown = {
            dailyInterest: bdown.dailyInterest,
            totalDays: bdown.totalDays,
            paidDays: bdown.paidDays,
            pendingDays: bdown.pendingDays,
            paidAmount: bdown.paidAmount,
            pendingAmount: bdown.pendingAmount,
          };
        }
      }

      rows.push({
        loanId: loan.id,
        loanReference: loan.reference,
        category: loan.category,
        frequency: loan.frequency,
        customerId: loan.customer.id,
        customerName: loan.customer.fullName,
        customerCode: loan.customer.code,
        customerMobile: loan.customer.mobile,
        trackingPath: trackingByCustomer.get(loan.customer.id) ?? null,
        todayDueAmount: money(todayDue),
        overdueDueAmount: money(overdueDue),
        nextDueAmount: money(nextDueAmt),
        nextDueDate: nextPeriod ? nextPeriod.dueDate.toISOString().slice(0, 10) : null,
        earliestDueDate,
        overdueDays: maxOverdueDays,
        overduePeriodsCount: overduePeriods.length,
        todayPeriodsCount: todayPeriods.length,
        principalOutstanding: money(principalRemaining),
        interestPending: money(interestPending),
        totalOpenInterest: money(totalOpenInterest),
        totalLoanOutstanding: money(totalLoanOutstanding),
        isPerDayRunVati,
        dayBreakdown,
      });
    }
  }

  // Sort: Overdue first (most overdue / earliest date), then Today, then Upcoming
  rows.sort((a, b) => {
    const aHasOverdue = Number(a.overdueDueAmount) > 0 ? 0 : Number(a.todayDueAmount) > 0 ? 1 : 2;
    const bHasOverdue = Number(b.overdueDueAmount) > 0 ? 0 : Number(b.todayDueAmount) > 0 ? 1 : 2;
    if (aHasOverdue !== bHasOverdue) return aHasOverdue - bHasOverdue;
    const dateCmp = a.earliestDueDate.localeCompare(b.earliestDueDate);
    if (dateCmp !== 0) return dateCmp;
    return a.customerName.localeCompare(b.customerName);
  });

  let writtenOffTodayCollected = D(0);
  for (const arch of writtenOffTodayArchives) {
    if (!Array.isArray(arch.paymentsArchive)) continue;
    for (const raw of arch.paymentsArchive) {
      if (!raw || typeof raw !== "object") continue;
      const entry = raw as { status?: unknown; amount?: unknown; paidAt?: unknown };
      if (entry.status !== "POSTED" || typeof entry.paidAt !== "string") continue;
      const dt = new Date(entry.paidAt);
      if (!Number.isNaN(dt.getTime()) && dt >= todayRange.start && dt < todayRange.end) {
        writtenOffTodayCollected = writtenOffTodayCollected.plus(D((entry.amount as string | number) ?? 0));
      }
    }
  }

  const todayCollected = D(todayPaymentsAgg._sum.amount ?? 0).plus(writtenOffTodayCollected);
  const progressTarget = todayTargetScheduled.gt(0) ? todayTargetScheduled : todayCollected;
  const progressPercent = progressTarget.gt(0)
    ? Math.min(100, percent(todayCollected, progressTarget))
    : 0;

  const recentSeen = new Set<string>();
  const recentCustomers: CollectRecentCustomerChip[] = [];
  for (const p of recentPayments) {
    if (recentSeen.has(p.customer.id)) continue;
    recentSeen.add(p.customer.id);
    recentCustomers.push({
      id: p.customer.id,
      fullName: p.customer.fullName,
      code: p.customer.code,
      mobileLast4: p.customer.mobile.slice(-4),
    });
    if (recentCustomers.length >= 5) break;
  }

  const todayCount = rows.filter((r) => Number(r.todayDueAmount) > 0).length;
  const overdueCount = rows.filter((r) => Number(r.overdueDueAmount) > 0).length;

  return {
    today,
    nowInput: indiaDateTimeInputNow(),
    businessName: settings.businessName,
    tamilHelperLabels,
    runVatiFlexibleDays,
    permissions,
    todayProgress: {
      collected: money(todayCollected),
      target: money(todayTargetScheduled),
      remainingDueToday: money(todayRemainingTotal),
      percent: progressPercent,
      todayCount,
      overdueCount,
      allCount: rows.length,
    },
    recentCustomers,
    items: rows,
  };
}
