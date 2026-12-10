import { D, money, safeD, type MoneyInput } from "@/lib/money";

export interface ProfitLoanPaymentInput {
  amount?: MoneyInput | null;
  interestAmount?: MoneyInput | null;
  status?: string | null;
}

export interface ProfitLoanInput {
  category: string;
  nominalAmount?: MoneyInput | null;
  deductionAmount?: MoneyInput | null;
  netDisbursed?: MoneyInput | null;
  payments?: ProfitLoanPaymentInput[];
}

export interface LoanProfitBreakdown {
  thavanaiProfit: string;
  monthlyVattiProfit: string;
  runVatiProfit: string;
  totalProfit: string;
}

/**
 * Computes realized net profit across Thavanai, Monthly Vatti, and Run Vati loans
 * from loan terms and non-voided (POSTED) payments without counting recovered principal.
 */
export function computeLoanProfitBreakdown(loans: ProfitLoanInput[]): LoanProfitBreakdown {
  let thavanaiProfit = D(0);
  let monthlyVattiProfit = D(0);
  let runVatiProfit = D(0);

  for (const loan of loans) {
    const validPayments = (loan.payments ?? []).filter((p) => (p.status ?? "POSTED") === "POSTED");

    if (loan.category === "THAVANAI") {
      const netDisbursed =
        loan.nominalAmount != null
          ? safeD(loan.nominalAmount)
              .clamp(0, Infinity)
              .minus(safeD(loan.deductionAmount).clamp(0, Infinity))
              .clamp(0, Infinity)
          : safeD(loan.netDisbursed).clamp(0, Infinity);

      const totalCollected = validPayments.reduce(
        (sum, payment) => sum.plus(safeD(payment.amount).clamp(0, Infinity)),
        D(0),
      );
      const realizedLoanMargin = totalCollected.minus(netDisbursed).clamp(0, Infinity);
      thavanaiProfit = thavanaiProfit.plus(realizedLoanMargin);
    } else if (loan.category === "MONTHLY_VATTI") {
      const interestCollected = validPayments.reduce(
        (sum, payment) => sum.plus(safeD(payment.interestAmount).clamp(0, Infinity)),
        D(0),
      );
      monthlyVattiProfit = monthlyVattiProfit.plus(interestCollected);
    } else if (loan.category === "WEEKLY_RUN_VATI") {
      const interestCollected = validPayments.reduce(
        (sum, payment) => sum.plus(safeD(payment.interestAmount).clamp(0, Infinity)),
        D(0),
      );
      runVatiProfit = runVatiProfit.plus(interestCollected);
    }
  }

  const totalProfit = thavanaiProfit.plus(monthlyVattiProfit).plus(runVatiProfit);

  return {
    thavanaiProfit: money(thavanaiProfit),
    monthlyVattiProfit: money(monthlyVattiProfit),
    runVatiProfit: money(runVatiProfit),
    totalProfit: money(totalProfit),
  };
}
