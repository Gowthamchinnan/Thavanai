import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth-guard";
import { checkApiRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { isClientInMaintenanceMode, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { generateReport, isReportType } from "@/lib/services/reports";
import { isDatabaseUnavailableError, logServerError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const admin = await getApiAdmin();
    if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const maint = await isClientInMaintenanceMode(resolveTenantControlScopeKey(admin));
    if (maint.maintenanceMode) {
      return NextResponse.json({ error: maint.maintenanceNotice }, { status: 503 });
    }

    const ip = clientIpFromHeaders(request.headers);
    const limit = checkApiRateLimit("reports-export", `${admin.id}:${ip ?? "unknown"}`, 30);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }

    const url = new URL(request.url);
    const type = url.searchParams.get("type") ?? "";
    if (!isReportType(type)) {
      return NextResponse.json({ error: "Unknown report type" }, { status: 400 });
    }

    const report = await generateReport(type, {
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
    });

    return new NextResponse(new Uint8Array(report.buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${report.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logServerError("api.reports.export", error);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json({ error: "Database temporarily unavailable. Please try again." }, { status: 503 });
    }
    return NextResponse.json({ error: "Failed to generate report." }, { status: 500 });
  }
}
