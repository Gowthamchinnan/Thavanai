import { prisma } from "@/lib/db";
import { getIndiaTodayISO, indiaDayRangeUTC } from "@/lib/dates";
import { money } from "@/lib/money";
import { listCustomers } from "@/lib/services/customers";

export interface SmartEntryLoanOption {
  id: string;
  category: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  nominalAmount: string;
  balance: string;
  paid: string;
}

export interface SmartEntryCustomerOption {
  id: string;
  fullName: string;
  code: string;
  mobile: string;
  loans: SmartEntryLoanOption[];
}

export interface SmartEntryContext {
  today: string;
  customers: SmartEntryCustomerOption[];
  /** Posted payments recorded today, used for duplicate warnings. */
  todayPayments: { loanId: string; amount: string }[];
}

/**
 * Read-only snapshot for the Smart Entry sheet: active customers with their
 * active loans, balances and today's recorded payments.
 */
export async function getSmartEntryContext(): Promise<SmartEntryContext> {
  const today = getIndiaTodayISO();
  const { start, end } = indiaDayRangeUTC(today);
  const [customerPage, todaysPayments] = await Promise.all([
    listCustomers({ status: "active", pageSize: 100 }),
    prisma.payment.findMany({
      where: { status: "POSTED", paidAt: { gte: start, lt: end } },
      select: { loanId: true, amount: true },
    }),
  ]);

  const customers = customerPage.items.filter((customer) => customer.activeLoanSummaries.length > 0);
  const loanIds = customers.flatMap((customer) => customer.activeLoanSummaries.map((loan) => loan.id));
  const paidGroups = loanIds.length
    ? await prisma.payment.groupBy({
        by: ["loanId"],
        where: { loanId: { in: loanIds }, status: "POSTED" },
        _sum: { amount: true },
      })
    : [];
  const paidByLoan = new Map(paidGroups.map((group) => [group.loanId, money(group._sum.amount ?? 0)]));

  return {
    today,
    customers: customers.map((customer) => ({
      id: customer.id,
      fullName: customer.fullName,
      code: customer.code,
      mobile: customer.mobile,
      loans: customer.activeLoanSummaries.map((loan) => ({
        id: loan.id,
        category: loan.category,
        frequency: loan.frequency,
        nominalAmount: loan.nominalAmount,
        balance: loan.balance,
        paid: paidByLoan.get(loan.id) ?? "0.00",
      })),
    })),
    todayPayments: todaysPayments.map((payment) => ({
      loanId: payment.loanId,
      amount: money(payment.amount),
    })),
  };
}
