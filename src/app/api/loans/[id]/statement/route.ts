import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth-guard";
import { checkApiRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { isClientInMaintenanceMode, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { getLoanDetail } from "@/lib/services/loans";
import { getSettings } from "@/lib/services/settings";
import { buildStatementPdf } from "@/lib/pdf/statement";
import { money } from "@/lib/money";
import { isDatabaseUnavailableError, logServerError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await getApiAdmin();
    if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const maint = await isClientInMaintenanceMode(resolveTenantControlScopeKey(admin));
    if (maint.maintenanceMode) {
      return NextResponse.json({ error: maint.maintenanceNotice }, { status: 503 });
    }

    const ip = clientIpFromHeaders(request.headers);
    const limit = checkApiRateLimit("loans-statement", `${admin.id}:${ip ?? "unknown"}`, 60);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }

    const { id } = await params;
    const detail = await getLoanDetail(id);
    if (!detail) return NextResponse.json({ error: "Loan not found" }, { status: 404 });

    const settings = await getSettings();
  const { loan, customer, installments, interestPeriods, payments, stats } = detail;

  const pdf = await buildStatementPdf(
    {
      customer: {
        fullName: customer.fullName,
        mobile: customer.mobile,
        code: customer.code,
        address: customer.address,
        alternateMobile: customer.alternateMobile,
      },
      loan: {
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
        interestRate: loan.interestRate ? loan.interestRate.toString() : null,
        interestType: loan.interestType,
        collectionDay: loan.collectionDay,
        maturityDate: loan.maturityDate ? loan.maturityDate.toISOString().slice(0, 10) : null,
        startDate: loan.startDate.toISOString().slice(0, 10),
        firstDueDate: loan.firstDueDate ? loan.firstDueDate.toISOString().slice(0, 10) : null,
        disbursementDate: loan.disbursementDate ? loan.disbursementDate.toISOString().slice(0, 10) : null,
        notes: loan.notes,
        terms: loan.terms,
        createdAt: loan.createdAt,
      },
      installments: installments.map((installment) => ({
        sequence: installment.sequence,
        dueDate: installment.dueDate.toISOString().slice(0, 10),
        scheduledAmount: money(installment.scheduledAmount),
        paidAmount: money(installment.paidAmount),
        status: installment.status,
      })),
      interestPeriods: interestPeriods.map((p) => ({
        sequence: p.sequence,
        dueDate: p.dueDate.toISOString().slice(0, 10),
        principalBase: money(p.principalBase),
        interestRate: p.interestRate.toString(),
        scheduledAmount: money(p.scheduledAmount),
        paidAmount: money(p.paidAmount),
        status: p.status,
      })),
      payments: payments.map((payment) => ({
        receiptNumber: payment.receiptNumber,
        paidAt: payment.paidAt,
        amount: money(payment.amount),
        principalAmount: payment.principalAmount ? money(payment.principalAmount) : undefined,
        interestAmount: payment.interestAmount ? money(payment.interestAmount) : undefined,
        mode: payment.mode,
        status: payment.status,
        notes: payment.notes,
        reversal: payment.reversal ? { reason: payment.reversal.reason } : null,
      })),
      stats: {
        collected: stats.collected,
        outstanding: stats.outstanding,
        principalPaid: stats.principalPaid,
        interestPaid: stats.interestPaid,
        outstandingPrincipal: stats.outstandingPrincipal,
        interestAccrued: stats.interestAccrued,
        interestPending: stats.interestPending,
        expectedGrossMargin: stats.expectedGrossMargin,
        overdueAmount: stats.overdueAmount,
        overdueCount: stats.overdueCount,
        nextDueDate: stats.nextDueDate,
        nextDueAmount: stats.nextDueAmount,
        nextDueSequence: stats.nextDueSequence,
      },
    },
    settings,
  );

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${loan.reference}-statement.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logServerError("api.loans.statement", error);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json({ error: "Database temporarily unavailable. Please try again." }, { status: 503 });
    }
    return NextResponse.json({ error: "Failed to generate statement." }, { status: 500 });
  }
}
