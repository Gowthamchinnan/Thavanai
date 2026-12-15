import { D, money, safeD, type MoneyInput } from "@/lib/money";

export interface ProfitLoanPaymentInput {
  amount?: MoneyInput | null;
  principalAmount?: MoneyInput | null;
  interestAmount?: MoneyInput | null;
  status?: string | null;
}

export interface ProfitLoanInput {
  category: string;
  status?: string | null;
  nominalAmount?: MoneyInput | null;
  deductionAmount?: MoneyInput | null;
  netDisbursed?: MoneyInput | null;
  totalCollected?: MoneyInput | null;
  principalPaid?: MoneyInput | null;
  interestPaid?: MoneyInput | null;
  payments?: ProfitLoanPaymentInput[];
}

export interface WrittenOffProfitArchiveInput {
  category: string;
  nominalAmount: MoneyInput;
  netDisbursed: MoneyInput;
  totalCollected: MoneyInput;
  principalPaid: MoneyInput;
  interestPaid: MoneyInput;
}

export function writtenOffArchiveToProfitInput(archive: WrittenOffProfitArchiveInput): ProfitLoanInput {
  return {
    category: archive.category,
    status: "WRITTEN_OFF",
    nominalAmount: archive.nominalAmount,
    netDisbursed: archive.netDisbursed,
    totalCollected: archive.totalCollected,
    principalPaid: archive.principalPaid,
    interestPaid: archive.interestPaid,
  };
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
 * Written-off loans include their realized principal loss (`netDisbursed - recovered`).
 */
export function computeLoanProfitBreakdown(loans: ProfitLoanInput[]): LoanProfitBreakdown {
  let thavanaiProfit = D(0);
  let monthlyVattiProfit = D(0);
  let runVatiProfit = D(0);

  for (const loan of loans) {
    const validPayments = (loan.payments ?? []).filter((p) => (p.status ?? "POSTED") === "POSTED");
    const isWrittenOff = loan.status === "WRITTEN_OFF";

    const netDisbursed =
      loan.netDisbursed != null
        ? safeD(loan.netDisbursed).clamp(0, Infinity)
        : loan.nominalAmount != null
          ? safeD(loan.nominalAmount)
              .clamp(0, Infinity)
              .minus(safeD(loan.deductionAmount).clamp(0, Infinity))
              .clamp(0, Infinity)
          : D(0);

    if (loan.category === "THAVANAI") {
      const totalCollected =
        loan.totalCollected != null
          ? safeD(loan.totalCollected).clamp(0, Infinity)
          : validPayments.reduce(
              (sum, payment) => sum.plus(safeD(payment.amount).clamp(0, Infinity)),
              D(0),
            );
      const realizedLoanMargin = isWrittenOff
        ? totalCollected.minus(netDisbursed)
        : totalCollected.minus(netDisbursed).clamp(0, Infinity);
      thavanaiProfit = thavanaiProfit.plus(realizedLoanMargin);
    } else if (loan.category === "MONTHLY_VATTI") {
      const interestCollected =
        loan.interestPaid != null
          ? safeD(loan.interestPaid).clamp(0, Infinity)
          : validPayments.reduce(
              (sum, payment) => sum.plus(safeD(payment.interestAmount).clamp(0, Infinity)),
              D(0),
            );
      if (isWrittenOff) {
        const principalRecovered =
          loan.principalPaid != null
            ? safeD(loan.principalPaid).clamp(0, Infinity)
            : validPayments.reduce(
                (sum, payment) => sum.plus(safeD(payment.principalAmount).clamp(0, Infinity)),
                D(0),
              );
        const principalLoss = netDisbursed.minus(principalRecovered).clamp(0, Infinity);
        monthlyVattiProfit = monthlyVattiProfit.plus(interestCollected.minus(principalLoss));
      } else {
        monthlyVattiProfit = monthlyVattiProfit.plus(interestCollected);
      }
    } else if (loan.category === "WEEKLY_RUN_VATI") {
      const interestCollected =
        loan.interestPaid != null
          ? safeD(loan.interestPaid).clamp(0, Infinity)
          : validPayments.reduce(
              (sum, payment) => sum.plus(safeD(payment.interestAmount).clamp(0, Infinity)),
              D(0),
            );
      if (isWrittenOff) {
        const principalRecovered =
          loan.principalPaid != null
            ? safeD(loan.principalPaid).clamp(0, Infinity)
            : validPayments.reduce(
                (sum, payment) => sum.plus(safeD(payment.principalAmount).clamp(0, Infinity)),
                D(0),
              );
        const principalLoss = netDisbursed.minus(principalRecovered).clamp(0, Infinity);
        runVatiProfit = runVatiProfit.plus(interestCollected.minus(principalLoss));
      } else {
        runVatiProfit = runVatiProfit.plus(interestCollected);
      }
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
