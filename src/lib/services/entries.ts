import { prisma } from "@/lib/db";
import {
  formatDateTimeIndia,
  formatDateTimeISOIndia,
  getIndiaTodayISO,
  indiaDayRangeUTC,
  isValidISODate,
} from "@/lib/dates";
import { D, money, sumMoney } from "@/lib/money";
import { outstandingFrom, paymentBreakdownByLoan } from "@/lib/services/balances";
import type { Prisma } from "@prisma/client";

export interface EntryCustomerRow {
  id: string;
  code: string;
  fullName: string;
  mobile: string;
  alternateMobile: string | null;
  address: string | null;
  notes: string | null;
  archivedAt: string | null;
  totalLoans: number;
  activeLoans: number;
  totalLoanAmount: string;
  totalReceived: string;
  totalRemaining: string;
}

export interface EntryLoanRow {
  id: string;
  reference: string;
  category: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  status: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  customerMobile: string;
  nominalAmount: string;
  deductionAmount: string;
  netDisbursed: string;
  installmentAmount: string;
  installmentCount: number;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  startDate: string;
  firstDueDate: string;
  nextDueDate: string;
  disbursementDate: string;
  interestRate: string;
  interestType: "FLAT_SIMPLE" | "REDUCING_BALANCE";
  collectionDay: string;
  maturityDate: string;
  notes: string;
  terms: string;
  receivedAmount: string;
  remainingAmount: string;
  principalPaid: string;
  interestPaid: string;
  postedPaymentsCount: number;
}

export interface EntryPaymentRow {
  id: string;
  receiptNumber: string;
  loanId: string;
  loanReference: string;
  loanCategory: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  amount: string;
  principalAmount: string;
  interestAmount: string;
  paidAtDisplay: string;
  paidAtInput: string;
  paidDateISO: string;
  mode: "CASH" | "BANK_TRANSFER" | "UPI" | "OTHER";
  status: "POSTED" | "VOIDED";
  notes: string;
  voidReason: string | null;
  replacedByReceiptNumber: string | null;
  replacesReceiptNumber: string | null;
}

export interface AuditDiffItem {
  label: string;
  before: string;
  after: string;
}

export interface EntryAuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  loanId: string | null;
  originalPaymentId: string | null;
  newPaymentId: string | null;
  summary: string;
  actorName: string;
  createdAtDisplay: string;
  reason: string | null;
  diffs: AuditDiffItem[];
}

export interface EntryManagementQuery {
  q?: string;
  tab?: string;
  customerId?: string;
  loanId?: string;
  from?: string;
  to?: string;
  paymentStatus?: string;
}

const AUDIT_FIELD_LABELS: Record<string, string> = {
  fullName: "Customer name",
  mobile: "Phone number",
  alternateMobile: "Alternate phone",
  address: "Address",
  notes: "Notes",
  terms: "Agreed terms",
  nominalAmount: "Loan amount",
  deductionAmount: "Upfront deduction",
  installmentAmount: "Installment amount",
  installmentCount: "Installments",
  frequency: "Frequency",
  startDate: "Start date",
  firstDueDate: "First due date",
  disbursementDate: "Disbursement date",
  maturityDate: "Maturity date",
  interestRate: "Interest rate (%)",
  interestType: "Interest method",
  collectionDay: "Collection day",
  amount: "Payment amount",
  mode: "Payment method",
  paidAt: "Payment date & time",
};

function formatAuditFieldValue(key: string, val: unknown): string {
  if (val === null || val === undefined || val === "") return "—";
  if (key === "paidAt" && typeof val === "string") {
    const dt = new Date(val);
    return Number.isNaN(dt.getTime()) ? val : formatDateTimeIndia(dt);
  }
  return String(val);
}

function extractAuditDetails(metadata: Prisma.JsonValue | null): {
  reason: string | null;
  diffs: AuditDiffItem[];
  loanId: string | null;
  originalPaymentId: string | null;
  originalReceiptNumber: string | null;
  newPaymentId: string | null;
  newReceiptNumber: string | null;
} {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return {
      reason: null,
      diffs: [],
      loanId: null,
      originalPaymentId: null,
      originalReceiptNumber: null,
      newPaymentId: null,
      newReceiptNumber: null,
    };
  }
  const obj = metadata as Record<string, unknown>;
  const reason = typeof obj.reason === "string" && obj.reason.trim() ? obj.reason.trim() : null;
  const loanId = typeof obj.loanId === "string" ? obj.loanId : null;
  const originalPaymentId = typeof obj.originalPaymentId === "string" ? obj.originalPaymentId : null;
  const originalReceiptNumber = typeof obj.originalReceiptNumber === "string" ? obj.originalReceiptNumber : null;
  const newPaymentId = typeof obj.newPaymentId === "string" ? obj.newPaymentId : null;
  const newReceiptNumber = typeof obj.newReceiptNumber === "string" ? obj.newReceiptNumber : null;

  const diffs: AuditDiffItem[] = [];
  const before =
    obj.before && typeof obj.before === "object" && !Array.isArray(obj.before)
      ? (obj.before as Record<string, unknown>)
      : null;
  const after =
    obj.after && typeof obj.after === "object" && !Array.isArray(obj.after)
      ? (obj.after as Record<string, unknown>)
      : null;

  if (before && after) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      const bStr = formatAuditFieldValue(key, before[key]);
      const aStr = formatAuditFieldValue(key, after[key]);
      if (bStr !== aStr) {
        diffs.push({
          label: AUDIT_FIELD_LABELS[key] ?? key,
          before: bStr,
          after: aStr,
        });
      }
    }
  }

  return {
    reason,
    diffs,
    loanId,
    originalPaymentId,
    originalReceiptNumber,
    newPaymentId,
    newReceiptNumber,
  };
}

export async function getEntryManagementData(query: EntryManagementQuery) {
  const q = query.q?.trim() ?? "";
  const today = getIndiaTodayISO();

  const paymentWhere: Prisma.PaymentWhereInput = {};
  if (q) {
    paymentWhere.OR = [
      { receiptNumber: { contains: q, mode: "insensitive" } },
      { customer: { fullName: { contains: q, mode: "insensitive" } } },
      { customer: { code: { contains: q, mode: "insensitive" } } },
      { loan: { reference: { contains: q, mode: "insensitive" } } },
    ];
  }
  if (query.from && isValidISODate(query.from)) {
    paymentWhere.paidAt = { ...(paymentWhere.paidAt as Prisma.DateTimeFilter), gte: indiaDayRangeUTC(query.from).start };
  }
  if (query.to && isValidISODate(query.to)) {
    paymentWhere.paidAt = { ...(paymentWhere.paidAt as Prisma.DateTimeFilter), lt: indiaDayRangeUTC(query.to).end };
  }

  const [rawCustomers, rawLoans, rawPayments, auditLogs] = await Promise.all([
    prisma.customer.findMany({
      where: q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { mobile: { contains: q } },
              { alternateMobile: { contains: q } },
              { code: { contains: q, mode: "insensitive" } },
            ],
          }
        : undefined,
      orderBy: { updatedAt: "desc" },
      take: 150,
    }),
    prisma.loan.findMany({
      where: q
        ? {
            OR: [
              { reference: { contains: q, mode: "insensitive" } },
              { customer: { fullName: { contains: q, mode: "insensitive" } } },
              { customer: { mobile: { contains: q } } },
              { customer: { code: { contains: q, mode: "insensitive" } } },
            ],
          }
        : undefined,
      orderBy: { createdAt: "desc" },
      take: 150,
      include: {
        customer: { select: { id: true, code: true, fullName: true, mobile: true } },
        payments: { where: { status: "POSTED" }, select: { id: true } },
        installments: {
          orderBy: { sequence: "asc" },
          select: { dueDate: true, scheduledAmount: true, paidAmount: true },
        },
        interestPeriods: {
          orderBy: { sequence: "asc" },
          select: { dueDate: true, scheduledAmount: true, paidAmount: true },
        },
      },
    }),
    prisma.payment.findMany({
      where: paymentWhere,
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
      take: 200,
      include: {
        customer: { select: { id: true, code: true, fullName: true } },
        loan: { select: { id: true, reference: true, category: true } },
        reversal: { select: { reason: true } },
      },
    }),
    prisma.auditLog.findMany({
      where: {
        action: {
          in: [
            "CUSTOMER_UPDATED",
            "LOAN_UPDATED",
            "LOAN_METADATA_UPDATED",
            "LOAN_WRITTEN_OFF",
            "LOAN_DELETED",
            "PAYMENT_RECORDED",
            "PAYMENT_VOIDED",
            "PAYMENT_CORRECTED",
          ],
        },
      },
      orderBy: { createdAt: "desc" },
      take: 150,
      include: { actor: { select: { name: true } } },
    }),
  ]);

  const breakdowns = await paymentBreakdownByLoan(rawLoans.map((l) => l.id));

  // Build replacement map from PAYMENT_CORRECTED audit logs so UI clearly marks Original vs Corrected records
  const replacedByMap = new Map<string, string>();
  const replacesMap = new Map<string, string>();
  const formattedLogs: EntryAuditLogRow[] = [];

  for (const log of auditLogs) {
    const details = extractAuditDetails(log.metadata);
    if (log.action === "PAYMENT_CORRECTED") {
      if (details.originalPaymentId && details.newReceiptNumber) {
        replacedByMap.set(details.originalPaymentId, details.newReceiptNumber);
      }
      if (details.newPaymentId && details.originalReceiptNumber) {
        replacesMap.set(details.newPaymentId, details.originalReceiptNumber);
      }
    }
    formattedLogs.push({
      id: log.id,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      loanId: details.loanId,
      originalPaymentId: details.originalPaymentId,
      newPaymentId: details.newPaymentId,
      summary: log.summary,
      actorName: log.actor?.name ?? "Admin",
      createdAtDisplay: formatDateTimeIndia(log.createdAt),
      reason: details.reason,
      diffs: details.diffs,
    });
  }

  const loans: EntryLoanRow[] = rawLoans.map((l) => {
    const b = breakdowns.get(l.id) ?? { totalAmount: "0.00", principalAmount: "0.00", interestAmount: "0.00" };
    let remainingAmount = "0.00";
    let nextDueDate = l.firstDueDate ? l.firstDueDate.toISOString().slice(0, 10) : "";

    if (l.category === "THAVANAI") {
      remainingAmount = outstandingFrom(l.totalRepayment, b.totalAmount);
      const next = l.installments.find((i) => D(i.paidAmount).lt(D(i.scheduledAmount)));
      if (next) nextDueDate = next.dueDate.toISOString().slice(0, 10);
    } else {
      const principalRemaining = D(l.nominalAmount).minus(D(b.principalAmount)).clamp(0, Infinity);
      const accrued = sumMoney(
        l.interestPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) <= today).map((p) => p.scheduledAmount),
      );
      const pendingInterest = accrued.minus(D(b.interestAmount)).clamp(0, Infinity);
      remainingAmount = money(principalRemaining.plus(pendingInterest));
      const nextPeriod = l.interestPeriods.find((p) => D(p.paidAmount).lt(D(p.scheduledAmount)));
      if (nextPeriod) nextDueDate = nextPeriod.dueDate.toISOString().slice(0, 10);
    }

    return {
      id: l.id,
      reference: l.reference,
      category: l.category,
      status: l.status,
      customerId: l.customerId,
      customerCode: l.customer.code,
      customerName: l.customer.fullName,
      customerMobile: l.customer.mobile,
      nominalAmount: money(l.nominalAmount),
      deductionAmount: money(l.deductionAmount),
      netDisbursed: money(l.netDisbursed),
      installmentAmount: money(l.installmentAmount),
      installmentCount: l.installmentCount,
      frequency: l.frequency,
      startDate: l.startDate.toISOString().slice(0, 10),
      firstDueDate: l.firstDueDate ? l.firstDueDate.toISOString().slice(0, 10) : "",
      nextDueDate,
      disbursementDate: l.disbursementDate ? l.disbursementDate.toISOString().slice(0, 10) : "",
      interestRate: l.interestRate ? l.interestRate.toString() : "",
      interestType: l.interestType ?? "FLAT_SIMPLE",
      collectionDay: l.collectionDay != null ? String(l.collectionDay) : "",
      maturityDate: l.maturityDate ? l.maturityDate.toISOString().slice(0, 10) : "",
      notes: l.notes ?? "",
      terms: l.terms ?? "",
      receivedAmount: b.totalAmount,
      remainingAmount,
      principalPaid: b.principalAmount,
      interestPaid: b.interestAmount,
      postedPaymentsCount: l.payments.length,
    };
  });

  // Roll up customer loan stats from mapped loans
  const loansByCustomer = new Map<string, EntryLoanRow[]>();
  for (const loan of loans) {
    const arr = loansByCustomer.get(loan.customerId) ?? [];
    arr.push(loan);
    loansByCustomer.set(loan.customerId, arr);
  }

  const customers: EntryCustomerRow[] = rawCustomers.map((c) => {
    const cLoans = loansByCustomer.get(c.id) ?? [];
    const activeLoans = cLoans.filter((l) => l.status === "ACTIVE");
    return {
      id: c.id,
      code: c.code,
      fullName: c.fullName,
      mobile: c.mobile,
      alternateMobile: c.alternateMobile,
      address: c.address,
      notes: c.notes,
      archivedAt: c.archivedAt ? c.archivedAt.toISOString() : null,
      totalLoans: cLoans.length,
      activeLoans: activeLoans.length,
      totalLoanAmount: money(sumMoney(cLoans.map((l) => l.nominalAmount))),
      totalReceived: money(sumMoney(cLoans.map((l) => l.receivedAmount))),
      totalRemaining: money(sumMoney(activeLoans.map((l) => l.remainingAmount))),
    };
  });

  const payments: EntryPaymentRow[] = rawPayments.map((p) => {
    const paidAtInput = formatDateTimeISOIndia(p.paidAt);
    return {
      id: p.id,
      receiptNumber: p.receiptNumber,
      loanId: p.loanId,
      loanReference: p.loan.reference,
      loanCategory: p.loan.category,
      customerId: p.customerId,
      customerCode: p.customer.code,
      customerName: p.customer.fullName,
      amount: money(p.amount),
      principalAmount: money(p.principalAmount),
      interestAmount: money(p.interestAmount),
      paidAtDisplay: formatDateTimeIndia(p.paidAt),
      paidAtInput,
      paidDateISO: paidAtInput.slice(0, 10),
      mode: p.mode,
      status: p.status,
      notes: p.notes ?? "",
      voidReason: p.reversal?.reason ?? p.voidReason ?? null,
      replacedByReceiptNumber: replacedByMap.get(p.id) ?? null,
      replacesReceiptNumber: replacesMap.get(p.id) ?? null,
    };
  });

  return {
    customers,
    loans,
    payments,
    auditLogs: formattedLogs,
  };
}
