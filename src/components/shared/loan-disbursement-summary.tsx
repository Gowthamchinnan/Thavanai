import type { InstallmentStatus } from "@prisma/client";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { InstallmentStatusBadge } from "@/components/shared/status-badge";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { formatDateISO } from "@/lib/dates";
import { TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { formatINR, safeD } from "@/lib/money";

export interface LoanDisbursementSummaryProps {
  nominalAmount: string;
  deductionAmount: string;
  netDisbursed: string;
  tamilHelperLabels?: boolean;
  isRunVati?: boolean;
  firstInterestPeriod?: {
    dueDateISO: string;
    scheduledAmount: string;
    status: InstallmentStatus;
  } | null;
  upfrontPeriodsCovered?: string | null;
}

export function LoanDisbursementSummary({
  nominalAmount,
  deductionAmount,
  netDisbursed,
  tamilHelperLabels = false,
  isRunVati = false,
  firstInterestPeriod = null,
  upfrontPeriodsCovered = null,
}: LoanDisbursementSummaryProps) {
  if (!safeD(deductionAmount).gt(0)) {
    return null;
  }

  const showFirstPeriod = isRunVati && firstInterestPeriod !== null;

  return (
    <div
      aria-label="Upfront deduction"
      className="card-surface p-4 sm:col-span-2 lg:col-span-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[#072422] dark:text-[#F0EDE5]">
          Disbursement &amp; upfront deduction
        </h2>
      </div>
      <div
        className={`mt-3 grid gap-3 sm:grid-cols-3 ${showFirstPeriod ? "lg:grid-cols-4" : ""}`}
      >
        <div>
          <p className="text-xs text-muted-foreground">Sanctioned principal</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.principal} />
          <div className="mt-0.5">
            <CurrencyDisplay amount={nominalAmount} size="md" />
          </div>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Upfront deduction</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.deduction} />
          <div className="mt-0.5">
            <CurrencyDisplay amount={deductionAmount} tone="rose" size="md" />
          </div>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Net disbursed amount</p>
          <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.netDisbursed} />
          <div className="mt-0.5">
            <CurrencyDisplay amount={netDisbursed} tone="emerald" size="md" />
          </div>
        </div>
        {showFirstPeriod ? (
          <div>
            <p className="text-xs text-muted-foreground">First period</p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              <p className="text-sm font-medium">{formatDateISO(firstInterestPeriod.dueDateISO)}</p>
              <InstallmentStatusBadge status={firstInterestPeriod.status} />
            </div>
          </div>
        ) : null}
      </div>
      {upfrontPeriodsCovered && firstInterestPeriod ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Upfront deduction covers{" "}
          <span className="num font-semibold text-foreground">{upfrontPeriodsCovered}</span> period(s) at the
          first period amount of{" "}
          <span className="num">{formatINR(firstInterestPeriod.scheduledAmount)}</span>.
        </p>
      ) : null}
    </div>
  );
}
