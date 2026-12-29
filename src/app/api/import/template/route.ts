import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth-guard";
import { checkApiRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { getSettings } from "@/lib/services/settings";
import { buildImportTemplateCsv, buildImportTemplateXlsx } from "@/lib/bulk-import";
import { isDatabaseUnavailableError, logServerError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const admin = await getApiAdmin();
    if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ip = clientIpFromHeaders(request.headers);
    const limit = checkApiRateLimit("import-template", `${admin.id}:${ip ?? "unknown"}`, 30);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }

    const url = new URL(request.url);
    const format = (url.searchParams.get("format") ?? "xlsx").toLowerCase();

    if (format === "csv") {
      const csv = buildImportTemplateCsv();
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="bulk-import-template.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    const settings = await getSettings();
    const buffer = await buildImportTemplateXlsx(settings.businessName);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="gs_finance_clean_import_template.xlsx"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logServerError("api.import.template", error);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json({ error: "Database temporarily unavailable. Please try again." }, { status: 503 });
    }
    return NextResponse.json({ error: "Failed to generate import template." }, { status: 500 });
  }
}
