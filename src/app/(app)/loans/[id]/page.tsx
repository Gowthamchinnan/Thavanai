import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  ArrowLeft,
  CalendarClock,
  FileText,
  Landmark,
  TriangleAlert,
  User,
} from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { getLoanDetail } from "@/lib/services/loans";
import { getSettings } from "@/lib/services/settings";
import { getCustomerTrackingStatus } from "@/lib/services/tracking";
import { headers } from "next/headers";
import { D, formatINR, money, percent } from "@/lib/money";
import { formatDateISO, formatDateTimeIndia, indiaDateTimeInputNow } from "@/lib/dates";
import {
  FREQUENCY_LABELS,
  INTEREST_CALCULATION_METHOD_LABELS,
  LOAN_STATUS_LABELS,
  PAYMENT_MODE_LABELS,
  WEEKDAY_NAMES,
} from "@/lib/constants";
import { calculateWeeklyInterest, computeRunVatiDayBreakdown, isRunVatiPerDayPeriod, runVatiPeriodDays } from "@/lib/run-vati-engine";
import { installmentOutstanding } from "@/lib/installments";
import { isRunVatiFlexibleDaysEnabled, isTamilHelperLabelsEnabled } from "@/lib/services/feature-guard";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { getTamilCategoryLabel, TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { buildPaymentWhatsAppMessage, buildStatementWhatsAppMessage } from "@/lib/whatsapp";
import { PageHeader } from "@/components/shared/page-header";
import { CurrencyDisplay } from "@/components/shared/currency-display";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  LoanCategoryBadge,
  LoanStatusBadge,
  InstallmentStatusBadge,
  PaymentStatusBadge,
} from "@/components/shared/status-badge";
import { LoanActionButtons } from "@/components/shared/loan-action-buttons";
import { PaymentDialog } from "@/components/forms/payment-dialog";
import { WhatsAppShareButton, DownloadPdfButton } from "@/components/shared/whatsapp-share";
import { VoidPaymentButton } from "@/components/shared/void-payment-button";

export const metadata: Metadata = { title: "Loan Detail" };
export const dynamic = "force-dynamic";

export default async function LoanDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const detail = await getLoanDetail(id);
  if (!detail) notFound();
  const [settings, tamilHelperLabels, trackingState, headerStore] = await Promise.all([
    getSettings(),
    isTamilHelperLabelsEnabled(),
    getCustomerTrackingStatus(detail.customer.id),
    headers(),
  ]);
  const forwardedProto = headerStore.get("x-forwarded-proto");
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host") ?? "";
  const proto = forwardedProto ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  const fallbackAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()?.replace(/\/$/, "") ?? "";
  const originHint = host ? `${proto}://${host}` : fallbackAppUrl;
  const trackingUrl =
    trackingState.status === "ACTIVE" && trackingState.trackingPath
      ? `${originHint}${trackingState.trackingPath}`
      : null;
  const { loan, customer, stats, installments, interestPeriods, payments } = detail;

  const isThavanai = loan.category === "THAVANAI";
  const isMonthlyVatti = loan.category === "MONTHLY_VATTI";
  const isRunVati = loan.category === "WEEKLY_RUN_VATI";

  const monthlyCollectionDay =
    loan.collectionDay != null && loan.collectionDay >= 1 && loan.collectionDay <= 31
      ? loan.collectionDay
      : loan.startDate.getUTCDate();

  const weeklyWeekdayIndex =
    loan.collectionDay != null && loan.collectionDay >= 0 && loan.collectionDay <= 6
      ? loan.collectionDay
      : loan.startDate.getUTCDay();
  const weeklyFrequencyLabel = `Weekly (Every ${WEEKDAY_NAMES[weeklyWeekdayIndex] ?? "Monday"})`;

  const runVatiFrequency: "DAILY" | "WEEKLY" | "MONTHLY" =
    loan.frequency === "DAILY" || loan.frequency === "WEEKLY" || loan.frequency === "MONTHLY"
      ? loan.frequency
      : "WEEKLY";
  const runVatiRateUnit =
    runVatiFrequency === "DAILY" ? "/ day" : runVatiFrequency === "MONTHLY" ? "/ month" : "/ week";
  const runVatiFrequencyLabel =
    runVatiFrequency === "DAILY"
      ? "Daily"
      : runVatiFrequency === "MONTHLY"
      ? `Monthly (Day ${monthlyCollectionDay})`
      : weeklyFrequencyLabel;

  const runVatiDaysPerPeriod = runVatiPeriodDays(runVatiFrequency);
  const runVatiDaysLabel =
    runVatiFrequency === "DAILY" ? "Daily (1 Day)" : runVatiFrequency === "MONTHLY" ? "Monthly (30 Days)" : "Weekly (7 Days)";

  const runVatiFlexibleDays = isRunVati ? await isRunVatiFlexibleDaysEnabled() : false;
  const runVatiPerDayRate =
    isRunVati &&
    (interestPeriods.length > 0
      ? interestPeriods.some((period) => isRunVatiPerDayPeriod(period, runVatiDaysPerPeriod))
      : runVatiFlexibleDays);

  const weeklyRatePrincipal =
    (loan.interestType ?? "FLAT_SIMPLE") === "REDUCING_BALANCE" && Number(stats.outstandingPrincipal) > 0
      ? stats.outstandingPrincipal
      : loan.nominalAmount.toString();
  const weeklyVattiAmount = isRunVati
    ? calculateWeeklyInterest({
        principal: weeklyRatePrincipal,
        rate: loan.interestRate?.toString() ?? "0",
        method: loan.interestType ?? "FLAT_SIMPLE",
      })
    : null;
  // In per-day mode `weeklyVattiAmount` is the daily interest; convert it into the
  // actual scheduled amount for one collection period.
  const runVatiDailyInterest = runVatiPerDayRate ? weeklyVattiAmount : null;
  const runVatiPerPeriodInterest =
    runVatiPerDayRate && weeklyVattiAmount
      ? money(D(weeklyVattiAmount).times(runVatiDaysPerPeriod))
      : weeklyVattiAmount;
  const fourWeekTotal = runVatiPerPeriodInterest ? money(D(runVatiPerPeriodInterest).times(4)) : null;
  const thirtyDayTotal = runVatiPerPeriodInterest ? money(D(runVatiPerPeriodInterest).times(30)) : null;
  const perDayWeeklyTotal = runVatiDailyInterest ? money(D(runVatiDailyInterest).times(7)) : null;
  const perDayMonthlyTotal = runVatiDailyInterest ? money(D(runVatiDailyInterest).times(30)) : null;

  const statementMessage = buildStatementWhatsAppMessage({
    businessName: settings.businessName,
    customerName: customer.fullName,
    loanReference: loan.reference,
    category: loan.category,
    totalRepayment: isThavanai ? formatINR(loan.totalRepayment) : undefined,
    totalPaid: formatINR(stats.collected),
    remainingBalance: formatINR(stats.outstanding),
    outstandingPrincipal: !isThavanai ? formatINR(stats.outstandingPrincipal) : undefined,
    pendingInterest: !isThavanai ? formatINR(stats.interestPending) : undefined,
    nextDueAmount: stats.nextDueAmount ? formatINR(stats.nextDueAmount) : null,
    nextDueDate: stats.nextDueDate ? formatDateISO(stats.nextDueDate) : null,
    loanStatus: LOAN_STATUS_LABELS[loan.status] ?? loan.status,
  });

  const progress = isThavanai
    ? Math.min(100, percent(stats.collected, loan.totalRepayment))
    : Math.min(100, percent(stats.principalPaid, loan.nominalAmount));

  const pendingInstallmentCount = isThavanai
    ? installments.filter((i) => i.status !== "PAID").length
    : interestPeriods.filter((p) => p.status !== "PAID").length;

  function paymentMessage(payment: (typeof payments)[number]): string {
    return buildPaymentWhatsAppMessage({
      businessName: settings.businessName,
      customerName: customer.fullName,
      loanReference: loan.reference,
      category: loan.category,
      receiptNumber: payment.receiptNumber,
      amount: formatINR(payment.amount),
      principalAmount: payment.principalAmount ? formatINR(payment.principalAmount) : null,
      interestAmount: payment.interestAmount ? formatINR(payment.interestAmount) : null,
      paymentDate: formatDateTimeIndia(payment.paidAt),
      totalPaid: formatINR(stats.collected),
      remainingBalance: formatINR(stats.outstanding),
      outstandingPrincipal: !isThavanai ? formatINR(payment.newPrincipal ?? stats.outstandingPrincipal) : null,
      pendingInterest: !isThavanai ? formatINR(payment.newInterest ?? stats.interestPending) : null,
      nextDueAmount: stats.nextDueAmount ? formatINR(stats.nextDueAmount) : null,
      nextDueDate: stats.nextDueDate ? formatDateISO(stats.nextDueDate) : null,
    });
  }

  const sortedInstallments = [...installments].sort((a, b) => a.sequence - b.sequence);
  const sortedInterestPeriods = [...interestPeriods].sort((a, b) => a.sequence - b.sequence);
  const periodNoun = isMonthlyVatti
    ? "months"
    : runVatiFrequency === "DAILY"
      ? "days"
      : runVatiFrequency === "MONTHLY"
        ? "months"
        : "weeks";

  function runVatiBreakdown(period: (typeof interestPeriods)[number]) {
    const daily = D(period.principalBase).times(D(period.interestRate ?? 0).dividedBy(100));
    return computeRunVatiDayBreakdown(
      { scheduledAmount: period.scheduledAmount, paidAmount: period.paidAmount },
      daily,
    );
  }

  return (
    <div className="space-y-5">
      {/* 1. Customer Identity & 4. Important Actions */}
      <PageHeader
        title={customer.fullName}
        description={
          isThavanai
            ? `Loan No: ${loan.reference} · ${customer.mobile} · ${FREQUENCY_LABELS[loan.frequency]} schedule`
            : isMonthlyVatti
            ? `Loan No: ${loan.reference} · ${customer.mobile} · ${loan.interestRate}% / month`
            : `Loan No: ${loan.reference} · ${customer.mobile} · ${loan.interestRate}% ${runVatiPerDayRate ? "/ day" : runVatiRateUnit}`
        }
        actions={
          <>
            <Suspense fallback={null}>
              <PaymentDialog
                loanId={loan.id}
                loanReference={loan.reference}
                customerName={customer.fullName}
                customerMobile={customer.mobile}
                businessName={settings.businessName}
                trackingUrl={trackingUrl}
                category={loan.category}
                frequency={loan.frequency}
                outstanding={stats.outstanding}
                installmentAmount={loan.installmentAmount ? loan.installmentAmount.toString() : "0"}
                principalOutstanding={stats.outstandingPrincipal}
                interestPending={stats.interestPending}
                nextDueDate={stats.nextDueDate ? formatDateISO(stats.nextDueDate) : null}
                nextDueAmount={stats.nextDueAmount}
                nextDueSequence={stats.nextDueSequence}
                weeklyScheduledInterest={runVatiPerPeriodInterest}
                interestRate={loan.interestRate?.toString() ?? null}
                runVatiPerDayRate={runVatiPerDayRate}
                tamilHelperLabels={tamilHelperLabels}
                nowInput={indiaDateTimeInputNow()}
                loanStatus={loan.status}
              />
            </Suspense>
            <DownloadPdfButton href={`/api/loans/${loan.id}/statement`} label="Statement PDF" />
            <WhatsAppShareButton
              mobile={customer.mobile}
              message={statementMessage}
              pdfUrl={`/api/loans/${loan.id}/statement`}
              fileName={`${loan.reference}-statement.pdf`}
              label="Share statement"
            />
            <LoanActionButtons loanId={loan.id} reference={loan.reference} status={loan.status} customerId={customer.id} />
            <Button asChild variant="ghost" size="sm">
              <Link href="/loans">
                <ArrowLeft className="h-4 w-4" /> Back
              </Link>
            </Button>
          </>
        }
      />

      {/* Compact Identity & Status Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <LoanCategoryBadge category={loan.category} />
        {tamilHelperLabels ? (
          <span className="text-xs text-muted-foreground">{getTamilCategoryLabel(loan.category)}</span>
        ) : null}
        <LoanStatusBadge status={loan.status} />
        <Badge variant="outline">
          <User className="mr-1 h-3 w-3" />
          <Link href={`/customers/${customer.id}`} className="hover:underline">
            {customer.fullName} ({customer.code})
          </Link>
        </Badge>
        {loan.status === "ACTIVE" && stats.overdueCount > 0 ? (
          <Badge variant="destructive">
            <TriangleAlert className="mr-1 h-3 w-3" /> {stats.overdueCount} overdue · {formatINR(stats.overdueAmount)}
          </Badge>
        ) : null}
      </div>

      {/* 2. Loan Summary & 3. Collection Status */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Compact Loan Summary (Agreed Loan Terms) */}
        <Card className="min-w-0">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Loan Summary</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:gap-x-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Original loan amount</p>
              <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.loanAmount} />
              <div className="mt-0.5"><CurrencyDisplay amount={loan.nominalAmount} size="md" /></div>
            </div>
            {Number(loan.deductionAmount) > 0 ? (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Deduction / Net given</p>
                <TamilSubLabel
                  show={tamilHelperLabels}
                  text={`${TAMIL_HELPER_LABELS.deduction} · ${TAMIL_HELPER_LABELS.netDisbursed}`}
                />
                <p className="num mt-0.5 font-medium">
                  {formatINR(loan.deductionAmount)} · <CurrencyDisplay amount={loan.netDisbursed} size="sm" />
                </p>
              </div>
            ) : (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Cash disbursed</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.netDisbursed} />
                <div className="mt-0.5"><CurrencyDisplay amount={loan.netDisbursed} size="md" /></div>
              </div>
            )}

            {isThavanai ? (
              <>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Installment amount</p>
                  <div className="mt-0.5"><CurrencyDisplay amount={loan.installmentAmount} size="md" /></div>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Payment frequency</p>
                  <p className="mt-0.5 font-medium">
                    {FREQUENCY_LABELS[loan.frequency]} · {loan.installmentCount} installments
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total repayment amount</p>
                  <div className="mt-0.5"><CurrencyDisplay amount={loan.totalRepayment} size="md" /></div>
                </div>
              </>
            ) : (
              <>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Interest rate</p>
                  <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.interest} />
                  <p className="num mt-0.5 font-semibold">
                    {loan.interestRate?.toString()}%{" "}
                    {isMonthlyVatti ? "/ month" : runVatiPerDayRate ? "/ day" : runVatiRateUnit}
                  </p>
                  {isRunVati && weeklyVattiAmount ? (
                    <p className="num mt-0.5 text-xs text-muted-foreground">
                      {runVatiPerDayRate && runVatiDailyInterest
                        ? `Daily: ${formatINR(runVatiDailyInterest)} · Weekly (7 Days): ${formatINR(perDayWeeklyTotal ?? "0")} · Monthly (30 Days): ${formatINR(perDayMonthlyTotal ?? "0")}`
                        : runVatiFrequency === "DAILY" && thirtyDayTotal
                          ? `Daily Vatti: ${formatINR(weeklyVattiAmount)} · 30-Day Total: ${formatINR(thirtyDayTotal)}`
                          : runVatiFrequency === "WEEKLY" && fourWeekTotal
                            ? `Weekly Vatti: ${formatINR(weeklyVattiAmount)} · 4-Week Total: ${formatINR(fourWeekTotal)}`
                            : `Monthly Vatti: ${formatINR(weeklyVattiAmount)}`}
                    </p>
                  ) : null}
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Interest method</p>
                  <p className="mt-0.5 font-medium">
                    {INTEREST_CALCULATION_METHOD_LABELS[loan.interestType ?? "FLAT_SIMPLE"]}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Payment frequency</p>
                  <p className="mt-0.5 font-medium">
                    {isMonthlyVatti
                      ? `Monthly (Day ${monthlyCollectionDay})`
                      : runVatiPerDayRate
                        ? runVatiDaysLabel
                        : runVatiFrequencyLabel}
                  </p>
                </div>
              </>
            )}

            <div>
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Loan start date</p>
              <p className="mt-0.5 font-medium">{formatDateISO(loan.startDate.toISOString().slice(0, 10))}</p>
            </div>

            {!isThavanai && loan.maturityDate ? (
              <div>
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Maturity date</p>
                <p className="mt-0.5 font-medium">{formatDateISO(loan.maturityDate.toISOString().slice(0, 10))}</p>
              </div>
            ) : null}

            {(loan.terms || loan.notes) ? (
              <div className="col-span-2 border-t border-border pt-2.5 text-xs text-muted-foreground space-y-1">
                {loan.terms ? <p><span className="font-medium text-foreground">Terms:</span> {loan.terms}</p> : null}
                {loan.notes ? <p><span className="font-medium text-foreground">Notes:</span> {loan.notes}</p> : null}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Simplified Collection Status */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4 text-primary" /> Collection Status
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border border-l-[3px] border-l-[#051F20] bg-[#DAF1DE]/35 p-3 dark:border-l-[#DAF1DE] dark:bg-[#163832]/60">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  {isThavanai ? "Total to collect" : "Principal + Accrued"}
                </p>
                <TamilSubLabel
                  show={tamilHelperLabels}
                  text={
                    isThavanai
                      ? TAMIL_HELPER_LABELS.loanAmount
                      : `${TAMIL_HELPER_LABELS.principal} + ${TAMIL_HELPER_LABELS.interest}`
                  }
                />
                <div className="mt-1">
                  <CurrencyDisplay
                    amount={isThavanai ? loan.totalRepayment : Number(loan.nominalAmount) + Number(stats.interestAccrued)}
                    size="md"
                  />
                </div>
              </div>
              <div className="rounded-lg border border-border border-l-[3px] border-l-[#235347] bg-[#DAF1DE]/65 p-3 dark:border-l-[#8EB69B] dark:bg-[#163832]">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Total collected</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.collected} />
                <div className="mt-1">
                  <CurrencyDisplay amount={stats.collected} tone="emerald" size="md" />
                </div>
                {!isThavanai ? (
                  <p className="num mt-1 text-[10px] text-[#4A6B5D] dark:text-[#8EB69B]">
                    Prin: {formatINR(stats.principalPaid)} · Int: {formatINR(stats.interestPaid)}
                  </p>
                ) : null}
              </div>
              <div className="col-span-2 rounded-lg border border-border border-l-[3px] border-l-amber-600 bg-amber-50/70 p-3 dark:bg-amber-950/30 sm:col-span-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Remaining balance</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.balance} />
                <div className="mt-1">
                  <CurrencyDisplay amount={stats.outstanding} tone="gold" size="lg" />
                </div>
                {!isThavanai ? (
                  <p className="num mt-1 text-[10px] text-[#4A6B5D] dark:text-[#8EB69B]">
                    Prin: {formatINR(stats.outstandingPrincipal)} · Int: {formatINR(stats.interestPending)}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 border-t border-[#D3E6D8]/60 pt-3 text-xs dark:border-[#163832]">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Paid {isThavanai ? "installments" : periodNoun}
                </p>
                <p className="num mt-0.5 text-sm font-semibold">{stats.paidInstallments}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">
                  Pending {isThavanai ? "installments" : periodNoun}
                </p>
                <p className="num mt-0.5 text-sm font-semibold">{pendingInstallmentCount}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6B5D] dark:text-[#8EB69B]">Overdue amount</p>
                <TamilSubLabel show={tamilHelperLabels} text={TAMIL_HELPER_LABELS.overdue} />
                <div className="mt-0.5">
                  <CurrencyDisplay
                    amount={stats.overdueAmount}
                    tone={stats.overdueCount > 0 ? "rose" : "default"}
                    size="sm"
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  <span className="num font-semibold text-foreground">{progress}%</span> {isThavanai ? "collected" : "principal repaid"}
                </span>
                <span className="wrap-break-word">
                  {stats.nextDueDate
                    ? `Next due: ${formatDateISO(stats.nextDueDate)} (${formatINR(stats.nextDueAmount ?? "0")})`
                    : "No pending dues"}
                </span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[#DAF1DE] dark:bg-[#163832]">
                <div className="h-full rounded-full bg-[#235347] transition-all dark:bg-[#8EB69B]" style={{ width: `${progress}%` }} />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 5. Additional Loan Information: Schedule Table */}
      {isThavanai ? (
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Installment schedule</CardTitle>
            <p className="text-xs text-muted-foreground">
              Final installment adjusts for any remainder. Status updates automatically from payments.
            </p>
          </CardHeader>
          <CardContent>
            {sortedInstallments.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                This loan is a draft. Activate it to generate the installment schedule.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-160 text-sm">
                  <thead className="border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2 text-left">#</th>
                      <th className="px-2 py-2 text-left">Due date</th>
                      <th className="px-2 py-2 text-right">Scheduled</th>
                      <th className="px-2 py-2 text-right">Paid</th>
                      <th className="px-2 py-2 text-right">Outstanding</th>
                      <th className="px-2 py-2 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sortedInstallments.map((installment) => (
                      <tr key={installment.id} className={installment.status === "OVERDUE" ? "bg-rose-50/50 dark:bg-rose-950/10" : undefined}>
                        <td className="px-2 py-2 text-muted-foreground">{installment.sequence}</td>
                        <td className="px-2 py-2">{formatDateISO(installment.dueDate.toISOString().slice(0, 10))}</td>
                        <td className="num px-2 py-2 text-right">{formatINR(installment.scheduledAmount)}</td>
                        <td className="num px-2 py-2 text-right">{formatINR(installment.paidAmount)}</td>
                        <td className="num px-2 py-2 text-right font-medium">
                          {formatINR(installmentOutstanding(installment.scheduledAmount, installment.paidAmount))}
                        </td>
                        <td className="px-2 py-2">
                          <InstallmentStatusBadge status={installment.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Interest schedule</CardTitle>
            <p className="text-xs text-muted-foreground">
              {isMonthlyVatti ? "Monthly" : FREQUENCY_LABELS[runVatiFrequency] ?? "Weekly"} interest schedule. Payments
              allocate to the oldest unpaid {isMonthlyVatti ? "months" : "periods"} first.
            </p>
          </CardHeader>
          <CardContent>
            {sortedInterestPeriods.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                This loan is a draft. Activate it to generate the interest schedule.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-175 text-sm">
                  <thead className="border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2 text-left">#</th>
                      <th className="px-2 py-2 text-left">Period Range</th>
                      <th className="px-2 py-2 text-left">Due Date</th>
                      <th className="px-2 py-2 text-right">Principal Base</th>
                      <th className="px-2 py-2 text-right">Rate</th>
                      <th className="px-2 py-2 text-right">Scheduled Interest</th>
                      <th className="px-2 py-2 text-right">Paid Interest</th>
                      {runVatiPerDayRate ? <th className="px-2 py-2 text-left">Day Tracking</th> : null}
                      <th className="px-2 py-2 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sortedInterestPeriods.map((period) => {
                      const showDayBreakdown =
                        runVatiPerDayRate &&
                        (period.status === "PARTIALLY_PAID" || period.status === "OVERDUE");
                      const breakdown = showDayBreakdown ? runVatiBreakdown(period) : null;
                      return (
                        <tr key={period.id} className={period.status === "OVERDUE" ? "bg-rose-50/50 dark:bg-rose-950/10" : undefined}>
                          <td className="px-2 py-2 text-muted-foreground">#{period.sequence}</td>
                          <td className="px-2 py-2 text-xs text-muted-foreground">
                            {formatDateISO(period.fromDate.toISOString().slice(0, 10))} → {formatDateISO(period.dueDate.toISOString().slice(0, 10))}
                          </td>
                          <td className="px-2 py-2 font-medium">{formatDateISO(period.dueDate.toISOString().slice(0, 10))}</td>
                          <td className="num px-2 py-2 text-right">{formatINR(period.principalBase)}</td>
                          <td className="num px-2 py-2 text-right text-xs">
                            {period.interestRate?.toString()}%{runVatiPerDayRate ? " / day" : ""}
                          </td>
                          <td className="num px-2 py-2 text-right font-medium">{formatINR(period.scheduledAmount)}</td>
                          <td className="num px-2 py-2 text-right font-medium text-emerald-700 dark:text-emerald-400">
                            {formatINR(period.paidAmount)}
                          </td>
                          {runVatiPerDayRate ? (
                            <td className="px-2 py-2">
                              {breakdown ? (
                                <span className="inline-flex flex-wrap items-center gap-x-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                                  {breakdown.paidDays > 0 ? (
                                    <span className="num">
                                      {breakdown.paidDays} Days Paid ({formatINR(breakdown.paidAmount)})
                                    </span>
                                  ) : null}
                                  {breakdown.paidDays > 0 && breakdown.pendingDays > 0 ? <span>•</span> : null}
                                  {breakdown.pendingDays > 0 ? (
                                    <span className="num">
                                      {breakdown.pendingDays} Days Pending ({formatINR(breakdown.pendingAmount)})
                                    </span>
                                  ) : null}
                                </span>
                              ) : null}
                            </td>
                          ) : null}
                          <td className="px-2 py-2">
                            <InstallmentStatusBadge status={period.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Collection Ledger Card */}
      <Card className="min-w-0 overflow-hidden">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div>
            <CardTitle className="text-base">Collection ledger</CardTitle>
            <p className="text-xs text-muted-foreground">
              Posted receipts and any audited corrections.
            </p>
          </div>
          <Badge variant="outline">{payments.length} entries</Badge>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No payments recorded for this loan.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-205 text-sm">
                <thead className="border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 text-left">Receipt</th>
                    <th className="px-2 py-2 text-left">Date</th>
                    <th className="px-2 py-2 text-right">Amount</th>
                    <th className="px-2 py-2 text-left">Breakdown / Allocation</th>
                    <th className="px-2 py-2 text-left">Mode</th>
                    <th className="px-2 py-2 text-left">Status</th>
                    <th className="px-2 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {payments.map((payment) => (
                    <tr key={payment.id} className={payment.status === "VOIDED" ? "text-muted-foreground opacity-70" : undefined}>
                      <td className="px-2 py-2">
                        <Link href={`/payments/${payment.id}`} className="num text-xs font-semibold hover:underline">
                          {payment.receiptNumber}
                        </Link>
                        {payment.notes ? <p className="max-w-40 truncate text-[10px] text-muted-foreground">{payment.notes}</p> : null}
                      </td>
                      <td className="px-2 py-2 text-xs">{formatDateTimeIndia(payment.paidAt)}</td>
                      <td className="px-2 py-2 text-right">
                        <CurrencyDisplay
                          amount={payment.amount}
                          size="sm"
                          strikethrough={payment.status === "VOIDED"}
                        />
                      </td>
                      <td className="px-2 py-2 text-xs">
                        {isThavanai ? (
                          payment.allocations.length > 0 ? (
                            payment.allocations.map((a) => `#${a.installment.sequence} ${formatINR(a.amount)}`).join(" · ")
                          ) : (
                            "—"
                          )
                        ) : (
                          <div>
                            <span className="font-medium">Prin: {formatINR(payment.principalAmount ?? "0")}</span>
                            <span className="mx-1 text-muted-foreground">·</span>
                            <span className="font-medium text-amber-700 dark:text-amber-400">Int: {formatINR(payment.interestAmount ?? "0")}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2 text-xs">{PAYMENT_MODE_LABELS[payment.mode] ?? payment.mode}</td>
                      <td className="px-2 py-2">
                        <PaymentStatusBadge status={payment.status} />
                        {payment.reversal ? (
                          <p className="mt-0.5 max-w-45 truncate text-[10px] text-rose-600 dark:text-rose-400">
                            {payment.reversal.reason}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/payments/${payment.id}`}>
                              <FileText className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                          {payment.status === "POSTED" ? (
                            <>
                              <WhatsAppShareButton
                                mobile={customer.mobile}
                                message={paymentMessage(payment)}
                                pdfUrl={`/api/payments/${payment.id}/receipt`}
                                fileName={`${payment.receiptNumber}.pdf`}
                                label=""
                                variant="ghost"
                                size="icon"
                              />
                              <VoidPaymentButton
                                paymentId={payment.id}
                                receiptNumber={payment.receiptNumber}
                                amount={formatINR(payment.amount)}
                              />
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Landmark className="h-3.5 w-3.5" /> Manual cash collections only. Other payment modes are recorded for bookkeeping.
      </p>
    </div>
  );
}
