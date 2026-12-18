import { D, money, type MoneyInput } from "@/lib/money";

export interface LoanDisbursementSource {
  nominalAmount: MoneyInput;
  deductionAmount?: MoneyInput | null;
  netDisbursed?: MoneyInput | null;
}

export interface LoanDisbursementFields {
  originalPrincipal: string;
  deductionAmount: string;
  netDisbursed: string;
  hasUpfrontDeduction: boolean;
}

/**
 * Normalizes principal, upfront deduction, and net disbursed amounts from a stored
 * Loan record. Falls back to `nominal - deduction` if a legacy/manual row omitted
 * `netDisbursed` or left it equal to `nominalAmount` despite a positive deduction.
 */
export function mapLoanDisbursementFields(loan: LoanDisbursementSource): LoanDisbursementFields {
  const nominal = D(loan.nominalAmount ?? 0);
  const deduction = D(loan.deductionAmount ?? 0).clamp(0, nominal);
  const storedNet =
    loan.netDisbursed !== undefined && loan.netDisbursed !== null
      ? D(loan.netDisbursed)
      : null;

  const computedNet = nominal.minus(deduction).clamp(0, Infinity);
  const effectiveNet =
    storedNet !== null && !(deduction.gt(0) && storedNet.eq(nominal))
      ? storedNet
      : computedNet;

  return {
    originalPrincipal: money(nominal),
    deductionAmount: money(deduction),
    netDisbursed: money(effectiveNet),
    hasUpfrontDeduction: deduction.gt(0),
  };
}
