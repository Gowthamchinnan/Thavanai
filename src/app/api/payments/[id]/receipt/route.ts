import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth-guard";
import { checkApiRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { isClientInMaintenanceMode, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { getPaymentDetail } from "@/lib/services/payments";
import { getSettings } from "@/lib/services/settings";
import { buildReceiptPdf } from "@/lib/pdf/receipt";
import { money, D, sumMoney } from "@/lib/money";
import { getIndiaTodayISO } from "@/lib/dates";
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
    const limit = checkApiRateLimit("payments-receipt", `${admin.id}:${ip ?? "unknown"}`, 60);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }

    const { id } = await params;
    const detail = await getPaymentDetail(id);
    if (!detail) return NextResponse.json({ error: "Payment not found" }, { status: 404 });

    const settings = await getSettings();
    const { payment, customer, loan, totalPaid, principalPaid, interestPaid, remaining, nextDue } = detail;

    const today = getIndiaTodayISO();
    const accruedPeriods = (loan.interestPeriods || []).filter((p) => p.dueDate.toISOString().slice(0, 10) <= today);
    const accruedInterest = money(sumMoney(accruedPeriods.map((p) => p.scheduledAmount)));
    const pendingInterest = money(D(accruedInterest).minus(D(interestPaid ?? "0")).clamp(0, Infinity));
    const outstandingPrincipal = money(D(loan.nominalAmount).minus(D(principalPaid ?? "0")).clamp(0, Infinity));

    const pdf = await buildReceiptPdf(
      {
        payment: {
          receiptNumber: payment.receiptNumber,
          amount: money(payment.amount),
          principalAmount: money(payment.principalAmount),
          interestAmount: money(payment.interestAmount),
          previousPrincipal: payment.previousPrincipal ? money(payment.previousPrincipal) : null,
          newPrincipal: payment.newPrincipal ? money(payment.newPrincipal) : null,
          previousInterest: payment.previousInterest ? money(payment.previousInterest) : null,
          newInterest: payment.newInterest ? money(payment.newInterest) : null,
          paidAt: payment.paidAt,
          mode: payment.mode,
          status: payment.status,
          notes: payment.notes,
          voidedAt: payment.voidedAt,
          voidReason: payment.voidReason,
        },
        customer: {
          fullName: customer.fullName,
          mobile: customer.mobile,
          code: customer.code,
          address: customer.address,
        },
        loan: {
          reference: loan.reference,
          category: loan.category,
          frequency: loan.frequency,
          nominalAmount: money(loan.nominalAmount),
          deductionAmount: money(loan.deductionAmount),
          netDisbursed: money(loan.netDisbursed),
          totalRepayment: money(loan.totalRepayment),
          interestRate: loan.interestRate ? loan.interestRate.toString() : null,
          interestType: loan.interestType,
          collectionDay: loan.collectionDay,
        },
        totalPaid,
        principalPaid,
        interestPaid,
        remaining,
        outstandingPrincipal,
        pendingInterest,
        interestAccrued: accruedInterest,
        nextDue,
      },
      settings,
    );

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${payment.receiptNumber}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logServerError("api.payments.receipt", error);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json({ error: "Database temporarily unavailable. Please try again." }, { status: 503 });
    }
    return NextResponse.json({ error: "Failed to generate receipt." }, { status: 500 });
  }
}
