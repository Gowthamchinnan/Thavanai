import { prisma, withDbRetry } from "@/lib/db";
import { Prisma, type Customer, type LoanCategory, type LoanStatus, type LoanFrequency } from "@prisma/client";
import { D, money, sumMoney } from "@/lib/money";
import { normalizeMobile } from "@/lib/whatsapp";
import { formatCustomerCode, temporaryReference } from "@/lib/references";
import { writeAudit } from "@/lib/audit";
import type { CustomerInput, LoanInput } from "@/lib/validation";
import { paymentBreakdownByLoan, outstandingFrom } from "@/lib/services/balances";
import { syncInstallmentStatuses } from "@/lib/services/status-sync";
import { getIndiaTodayISO } from "@/lib/dates";
import { createLoanInTransaction, ServiceError } from "@/lib/services/loans";
import { assertLoanCategoryEnabled } from "@/lib/services/feature-guard";

export interface CustomerListParams {
  q?: string;
  status?: "active" | "archived" | "all";
  page?: number;
  pageSize?: number;
}

export interface ActiveLoanSummary {
  id: string;
  category: LoanCategory;
  frequency: LoanFrequency;
  nominalAmount: string;
  balance: string;
}

export interface CustomerListRow {
  id: string;
  code: string;
  fullName: string;
  mobile: string;
  alternateMobile: string | null;
  address: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  totalLoans: number;
  activeLoans: number;
  singleActiveLoanId: string | null;
  outstanding: string;
  activeLoanSummaries: ActiveLoanSummary[];
}

export async function listCustomers(params: CustomerListParams) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, params.pageSize ?? 20));
  const where: Prisma.CustomerWhereInput = {};
  if (params.status === "archived") where.archivedAt = { not: null };
  else if (params.status !== "all") where.archivedAt = null;
  if (params.q?.trim()) {
    const q = params.q.trim();
    where.OR = [
      { fullName: { contains: q, mode: "insensitive" } },
      { mobile: { contains: q } },
      { code: { contains: q, mode: "insensitive" } },
      { alternateMobile: { contains: q } },
    ];
  }

  const [total, customers] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      // Only the columns the customer list row renders.
      select: {
        id: true,
        code: true,
        fullName: true,
        mobile: true,
        alternateMobile: true,
        address: true,
        archivedAt: true,
        createdAt: true,
      },
    }),
  ]);

  const today = getIndiaTodayISO();
  const ids = customers.map((c) => c.id);
  const loans = ids.length
    ? await prisma.loan.findMany({
        where: { customerId: { in: ids } },
        select: {
          id: true,
          customerId: true,
          category: true,
          frequency: true,
          status: true,
          totalRepayment: true,
          nominalAmount: true,
          interestPeriods: {
            select: { dueDate: true, scheduledAmount: true },
          },
        },
        orderBy: { createdAt: "asc" },
      })
    : [];

  const breakdowns = await paymentBreakdownByLoan(loans.map((l) => l.id));

  const items: CustomerListRow[] = customers.map((customer) => {
    const customerLoans = loans.filter((l) => l.customerId === customer.id);
    const activeLoans = customerLoans.filter((l) => l.status === "ACTIVE");

    let totalCustomerOutstanding = D(0);
    const activeLoanSummaries: ActiveLoanSummary[] = [];
    for (const loan of activeLoans) {
      const b = breakdowns.get(loan.id) ?? { totalAmount: "0.00", principalAmount: "0.00", interestAmount: "0.00" };
      if (loan.category === "THAVANAI") {
        const perLoanOutstanding = outstandingFrom(loan.totalRepayment, b.totalAmount);
        totalCustomerOutstanding = totalCustomerOutstanding.plus(D(perLoanOutstanding));
        activeLoanSummaries.push({
          id: loan.id,
          category: loan.category,
          frequency: loan.frequency,
          nominalAmount: money(loan.nominalAmount),
          balance: perLoanOutstanding,
        });
      } else {
        const principalRemaining = D(loan.nominalAmount).minus(D(b.principalAmount)).clamp(0, Infinity);
        const accrued = sumMoney(
          loan.interestPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) <= today).map((p) => p.scheduledAmount),
        );
        const pendingInterest = accrued.minus(D(b.interestAmount)).clamp(0, Infinity);
        totalCustomerOutstanding = totalCustomerOutstanding.plus(principalRemaining).plus(pendingInterest);
        activeLoanSummaries.push({
          id: loan.id,
          category: loan.category,
          frequency: loan.frequency,
          nominalAmount: money(loan.nominalAmount),
          balance: money(principalRemaining.plus(pendingInterest)),
        });
      }
    }

    return {
      id: customer.id,
      code: customer.code,
      fullName: customer.fullName,
      mobile: customer.mobile,
      alternateMobile: customer.alternateMobile,
      address: customer.address,
      archivedAt: customer.archivedAt,
      createdAt: customer.createdAt,
      totalLoans: customerLoans.length,
      activeLoans: activeLoans.length,
      singleActiveLoanId: activeLoans.length === 1 ? activeLoans[0].id : null,
      outstanding: money(totalCustomerOutstanding),
      activeLoanSummaries,
    };
  });

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function searchCustomers(q: string, limit = 20) {
  const where: Prisma.CustomerWhereInput = { archivedAt: null };
  if (q.trim()) {
    const term = q.trim();
    where.OR = [
      { fullName: { contains: term, mode: "insensitive" } },
      { mobile: { contains: term } },
      { code: { contains: term, mode: "insensitive" } },
    ];
  }
  return prisma.customer.findMany({
    where,
    orderBy: { fullName: "asc" },
    take: limit,
    select: { id: true, code: true, fullName: true, mobile: true },
  });
}

function buildInitialLoanInput(customerId: string, input: CustomerInput): LoanInput {
  const today = getIndiaTodayISO();
  const category = input.initialLoanCategory || "THAVANAI";
  return {
    customerId,
    category,
    nominalAmount: input.initialNominalAmount || "0",
    deductionAmount: input.initialDeductionAmount || "0",
    totalRepayment: input.initialNominalAmount || "0",
    installmentAmount:
      category === "THAVANAI"
        ? input.initialInstallmentAmount || input.initialNominalAmount || "0"
        : "0",
    frequency: input.initialFrequency || "WEEKLY",
    firstDueDate: today,
    startDate: today,
    interestRate: input.initialInterestRate || "0",
    interestType: input.initialInterestType || "FLAT_SIMPLE",
    activate: true,
    idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:loan` : undefined,
  };
}

export interface CustomerNameMatch {
  id: string;
  fullName: string;
  maskedMobile: string;
  area: string;
}

/** Trimmed, whitespace-collapsed, lower-cased name used for duplicate checks. */
export function normalizeCustomerName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-IN");
}

/** Partial phone shown next to a duplicate match, e.g. "98••••••10". */
export function maskCustomerMobile(mobile: string): string {
  const national = normalizeMobile(mobile) ?? mobile.replace(/\D/g, "");
  if (national.length < 4) return national ? "••••" : "No phone";
  return `${national.slice(0, 2)}••••••${national.slice(-2)}`;
}

/** Short area hint from the address so same-name customers can be told apart. */
export function customerAreaLabel(address: string | null | undefined): string {
  const clean = (address ?? "").trim();
  if (!clean) return "No area";
  const firstSegment = clean.split(",")[0]?.trim() || clean;
  return firstSegment.length > 28 ? `${firstSegment.slice(0, 28)}…` : firstSegment;
}

/**
 * Active customers whose normalized name equals `name` (case/whitespace
 * insensitive). The current customer is excluded when editing.
 */
export async function findActiveCustomerNameMatches(
  name: string,
  excludeCustomerId?: string,
): Promise<CustomerNameMatch[]> {
  const normalized = normalizeCustomerName(name);
  if (normalized.length < 2) return [];
  const firstToken = normalized.split(" ")[0] ?? normalized;
  const candidates = await prisma.customer.findMany({
    where: {
      archivedAt: null,
      ...(excludeCustomerId ? { id: { not: excludeCustomerId } } : {}),
      fullName: { contains: firstToken, mode: "insensitive" },
    },
    select: { id: true, fullName: true, mobile: true, address: true },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  return candidates
    .filter((candidate) => normalizeCustomerName(candidate.fullName) === normalized)
    .slice(0, 5)
    .map((candidate) => ({
      id: candidate.id,
      fullName: candidate.fullName,
      maskedMobile: maskCustomerMobile(candidate.mobile),
      area: customerAreaLabel(candidate.address),
    }));
}

async function assertNoUnconfirmedDuplicateName(
  name: string,
  confirmed: boolean | undefined,
  excludeCustomerId?: string,
): Promise<void> {
  if (confirmed) return;
  const matches = await findActiveCustomerNameMatches(name, excludeCustomerId);
  if (matches.length === 0) return;
  const match = matches[0]!;
  throw new ServiceError(
    `A customer named "${match.fullName}" already exists (${match.maskedMobile} · ${match.area}). Add an initial or nickname, or confirm to save anyway.`,
  );
}

export async function createCustomer(
  input: CustomerInput,
  adminId: string,
  ipAddress?: string | null,
): Promise<Customer> {
  const trimmedName = input.fullName.trim();
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw new ServiceError("Enter a valid 10-digit Indian mobile number.");
  const alternateMobile = input.alternateMobile ? normalizeMobile(input.alternateMobile) : null;
  if (input.alternateMobile && !alternateMobile) {
    throw new ServiceError("Enter a valid 10-digit alternate mobile number.");
  }
  const idempotencyKey = input.idempotencyKey?.trim() || null;
  const shouldCreateInitialLoan =
    Boolean(input.createInitialLoan) &&
    Boolean(input.initialNominalAmount?.trim()) &&
    Number(input.initialNominalAmount) > 0;

  if (shouldCreateInitialLoan) {
    await assertLoanCategoryEnabled(input.initialLoanCategory || "THAVANAI", input.initialFrequency);
  }

  return withDbRetry(async () => {
    if (idempotencyKey) {
      const priorAudit = await prisma.auditLog.findFirst({
        where: {
          action: "CUSTOMER_CREATED",
          entityType: "Customer",
          metadata: { path: ["idempotencyKey"], equals: idempotencyKey },
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
        orderBy: { createdAt: "desc" },
      });
      if (priorAudit) {
        const existing = await prisma.customer.findUnique({ where: { id: priorAudit.entityId } });
        if (existing) return existing;
      }
    }

    const recentDuplicate = await prisma.customer.findFirst({
      where: {
        fullName: { equals: trimmedName, mode: "insensitive" },
        mobile,
        createdAt: { gte: new Date(Date.now() - 15_000) },
      },
    });
    if (recentDuplicate) {
      return recentDuplicate;
    }

    return prisma.$transaction(async (tx) => {
      await assertNoUnconfirmedDuplicateName(trimmedName, input.confirmDuplicateName);
      const created = await tx.customer.create({
        data: {
          code: temporaryReference("CUS"),
          fullName: trimmedName,
          mobile,
          alternateMobile,
          address: input.address?.trim() || null,
          notes: input.notes?.trim() || null,
        },
      });
      const updated = await tx.customer.update({
        where: { id: created.id },
        data: { code: formatCustomerCode(created.seq) },
      });
      await writeAudit(tx, {
        actorId: adminId,
        action: "CUSTOMER_CREATED",
        entityType: "Customer",
        entityId: updated.id,
        summary: `Customer ${updated.code} (${updated.fullName}) created`,
        metadata: { mobile: updated.mobile, ...(idempotencyKey ? { idempotencyKey } : {}) },
        ipAddress,
      });

      if (shouldCreateInitialLoan) {
        await createLoanInTransaction(
          tx,
          buildInitialLoanInput(updated.id, input),
          updated,
          adminId,
          ipAddress,
        );
      }

      return updated;
    });
  }, { context: "createCustomer" });
}

export async function updateCustomer(
  id: string,
  input: CustomerInput,
  adminId: string,
  ipAddress?: string | null,
): Promise<Customer> {
  const mobile = normalizeMobile(input.mobile);
  if (!mobile) throw new ServiceError("Enter a valid 10-digit Indian mobile number.");
  const alternateMobile = input.alternateMobile ? normalizeMobile(input.alternateMobile) : null;
  if (input.alternateMobile && !alternateMobile) {
    throw new ServiceError("Enter a valid 10-digit alternate mobile number.");
  }
  await assertNoUnconfirmedDuplicateName(input.fullName.trim(), input.confirmDuplicateName, id);

  return withDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
        const existing = await tx.customer.findUnique({ where: { id } });
        if (!existing) throw new ServiceError("Customer not found.");
        const updated = await tx.customer.update({
          where: { id },
          data: {
            fullName: input.fullName.trim(),
            mobile,
            alternateMobile,
            address: input.address?.trim() || null,
            notes: input.notes?.trim() || null,
          },
        });
        const cleanReason = input.reason?.trim() || null;
        await writeAudit(tx, {
          actorId: adminId,
          action: "CUSTOMER_UPDATED",
          entityType: "Customer",
          entityId: id,
          summary: cleanReason
            ? `Customer ${updated.code} (${updated.fullName}) updated: ${cleanReason}`
            : `Customer ${updated.code} (${updated.fullName}) updated`,
          metadata: {
            ...(cleanReason ? { reason: cleanReason } : {}),
            before: {
              fullName: existing.fullName,
              mobile: existing.mobile,
              alternateMobile: existing.alternateMobile,
              address: existing.address,
              notes: existing.notes,
            },
            after: {
              fullName: updated.fullName,
              mobile: updated.mobile,
              alternateMobile: updated.alternateMobile,
              address: updated.address,
              notes: updated.notes,
            },
          },
          ipAddress,
        });
        return updated;
      }),
    { context: "updateCustomer" },
  );
}

export async function setCustomerArchived(
  id: string,
  archived: boolean,
  adminId: string,
  ipAddress?: string | null,
): Promise<void> {
  await withDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findUnique({
          where: { id },
          include: { loans: { select: { status: true } } },
        });
        if (!customer) throw new ServiceError("Customer not found.");
        if (archived && customer.loans.some((l) => l.status === "ACTIVE" || l.status === "DRAFT")) {
          throw new ServiceError("Cannot archive a customer with active or draft loans. Complete or cancel those loans first.");
        }
        await tx.customer.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
        await writeAudit(tx, {
          actorId: adminId,
          action: archived ? "CUSTOMER_ARCHIVED" : "CUSTOMER_UNARCHIVED",
          entityType: "Customer",
          entityId: id,
          summary: `Customer ${customer.code} ${archived ? "archived" : "restored"}`,
          ipAddress,
        });
      }),
    { context: "setCustomerArchived" },
  );
}

export interface CustomerLoanSummary {
  id: string;
  reference: string;
  category: LoanCategory;
  status: LoanStatus;
  frequency: LoanFrequency;
  nominalAmount: string;
  deductionAmount: string;
  netDisbursed: string;
  totalRepayment: string;
  installmentAmount: string;
  installmentCount: number;
  interestRate: string | null;
  interestType: string | null;
  collectionDay: number | null;
  startDate: string;
  collected: string;
  principalPaid: string;
  interestPaid: string;
  outstanding: string;
  outstandingPrincipal: string;
  pendingInterest: string;
  nextDueDate: string | null;
  nextDueAmount: string | null;
  overdueAmount: string;
  overdueCount: number;
}

export async function getCustomerDetail(id: string) {
  await syncInstallmentStatuses();
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      loans: {
        orderBy: { createdAt: "desc" },
        include: {
          installments: { orderBy: { sequence: "asc" } },
          interestPeriods: { orderBy: { sequence: "asc" } },
        },
      },
    },
  });
  if (!customer) return null;

  const loanIds = customer.loans.map((l) => l.id);
  const breakdowns = await paymentBreakdownByLoan(loanIds);
  const today = getIndiaTodayISO();

  const loans: CustomerLoanSummary[] = customer.loans.map((loan) => {
    const b = breakdowns.get(loan.id) ?? { totalAmount: "0.00", principalAmount: "0.00", interestAmount: "0.00" };

    if (loan.category === "THAVANAI") {
      const openInstallments = loan.installments.filter((i) => D(i.paidAmount).lt(D(i.scheduledAmount)));
      const overdue = openInstallments.filter((i) => i.dueDate.toISOString().slice(0, 10) < today);
      const next = openInstallments.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())[0];
      const outstanding = outstandingFrom(loan.totalRepayment, b.totalAmount);

      return {
        id: loan.id,
        reference: loan.reference,
        category: loan.category,
        status: loan.status,
        frequency: loan.frequency,
        nominalAmount: money(loan.nominalAmount),
        deductionAmount: money(loan.deductionAmount),
        netDisbursed: money(loan.netDisbursed),
        totalRepayment: money(loan.totalRepayment),
        installmentAmount: money(loan.installmentAmount),
        installmentCount: loan.installmentCount,
        interestRate: null,
        interestType: null,
        collectionDay: null,
        startDate: loan.startDate.toISOString().slice(0, 10),
        collected: b.totalAmount,
        principalPaid: b.totalAmount,
        interestPaid: "0.00",
        outstanding,
        outstandingPrincipal: outstanding,
        pendingInterest: "0.00",
        nextDueDate: next ? next.dueDate.toISOString().slice(0, 10) : null,
        nextDueAmount: next ? money(D(next.scheduledAmount).minus(D(next.paidAmount))) : null,
        overdueAmount: money(sumMoney(overdue.map((i) => D(i.scheduledAmount).minus(D(i.paidAmount))))),
        overdueCount: overdue.length,
      };
    }

    // MONTHLY_VATTI or WEEKLY_RUN_VATI
    const principalRemaining = D(loan.nominalAmount).minus(D(b.principalAmount)).clamp(0, Infinity);
    const accruedPeriods = loan.interestPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) <= today);
    const accruedInterest = sumMoney(accruedPeriods.map((p) => p.scheduledAmount));
    const pendingInterest = accruedInterest.minus(D(b.interestAmount)).clamp(0, Infinity);
    const totalOutstanding = principalRemaining.plus(pendingInterest);

    const openPeriods = loan.interestPeriods.filter((p) => D(p.paidAmount).lt(D(p.scheduledAmount)));
    const overduePeriods = openPeriods.filter((p) => p.dueDate.toISOString().slice(0, 10) < today);
    const next = openPeriods.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())[0];

    return {
      id: loan.id,
      reference: loan.reference,
      category: loan.category,
      status: loan.status,
      frequency: loan.frequency,
      nominalAmount: money(loan.nominalAmount),
      deductionAmount: money(loan.deductionAmount),
      netDisbursed: money(loan.netDisbursed),
      totalRepayment: money(loan.nominalAmount),
      installmentAmount: "0.00",
      installmentCount: loan.installmentCount,
      interestRate: loan.interestRate ? loan.interestRate.toString() : null,
      interestType: loan.interestType,
      collectionDay: loan.collectionDay,
      startDate: loan.startDate.toISOString().slice(0, 10),
      collected: b.totalAmount,
      principalPaid: b.principalAmount,
      interestPaid: b.interestAmount,
      outstanding: money(totalOutstanding),
      outstandingPrincipal: money(principalRemaining),
      pendingInterest: money(pendingInterest),
      nextDueDate: next ? next.dueDate.toISOString().slice(0, 10) : null,
      nextDueAmount: next ? money(D(next.scheduledAmount).minus(D(next.paidAmount))) : null,
      overdueAmount: money(sumMoney(overduePeriods.map((p) => D(p.scheduledAmount).minus(D(p.paidAmount))))),
      overdueCount: overduePeriods.length,
    };
  });

  const activeLoans = loans.filter((l) => l.status === "ACTIVE");

  // Detailed totals across active loans
  const totalPrincipalDisbursed = money(sumMoney(loans.map((l) => l.nominalAmount)));
  const totalCollected = money(sumMoney(loans.map((l) => l.collected)));
  const outstandingPrincipal = money(sumMoney(activeLoans.map((l) => l.outstandingPrincipal)));
  const outstandingInterest = money(sumMoney(activeLoans.map((l) => l.pendingInterest)));
  const totalOutstandingBalance = money(sumMoney(activeLoans.map((l) => l.outstanding)));
  const totalOverdue = money(sumMoney(activeLoans.map((l) => l.overdueAmount)));

  const rawPayments = await prisma.payment.findMany({
    where: { customerId: id },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    take: 100,
    include: {
      loan: { select: { reference: true, category: true } },
      createdBy: { select: { name: true } },
      reversal: true,
    },
  });

  const cleanCustomer = {
    id: customer.id,
    seq: customer.seq,
    code: customer.code,
    fullName: customer.fullName,
    mobile: customer.mobile,
    alternateMobile: customer.alternateMobile,
    address: customer.address,
    notes: customer.notes,
    archivedAt: customer.archivedAt,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
  };

  const payments = rawPayments.map((p) => ({
    id: p.id,
    receiptNumber: p.receiptNumber,
    paidAt: p.paidAt,
    amount: p.amount.toString(),
    principalAmount: p.principalAmount ? p.principalAmount.toString() : null,
    interestAmount: p.interestAmount ? p.interestAmount.toString() : null,
    previousPrincipal: p.previousPrincipal ? p.previousPrincipal.toString() : null,
    newPrincipal: p.newPrincipal ? p.newPrincipal.toString() : null,
    previousInterest: p.previousInterest ? p.previousInterest.toString() : null,
    newInterest: p.newInterest ? p.newInterest.toString() : null,
    mode: p.mode,
    status: p.status,
    notes: p.notes,
    loan: p.loan,
    createdBy: p.createdBy,
  }));

  return {
    customer: cleanCustomer,
    loans,
    thavanaiLoans: loans.filter((l) => l.category === "THAVANAI"),
    monthlyVattiLoans: loans.filter((l) => l.category === "MONTHLY_VATTI"),
    weeklyRunVatiLoans: loans.filter((l) => l.category === "WEEKLY_RUN_VATI"),
    payments,
    stats: {
      totalLoans: loans.length,
      activeLoans: activeLoans.length,
      totalPrincipalDisbursed,
      totalCollected,
      outstandingPrincipal,
      outstandingInterest,
      totalOutstandingBalance,
      totalOverdue,
    },
  };
}

export async function listActiveCustomerOptions() {
  return prisma.customer.findMany({
    where: { archivedAt: null },
    orderBy: { fullName: "asc" },
    select: { id: true, code: true, fullName: true, mobile: true },
  });
}

export async function getCustomerById(id: string) {
  return prisma.customer.findUnique({ where: { id } });
}
