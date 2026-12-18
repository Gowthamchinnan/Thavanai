import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth-guard";
import { checkApiRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { isClientInMaintenanceMode, resolveTenantControlScopeKey } from "@/lib/platform-control";
import { isSmartVoiceEnabled } from "@/lib/services/feature-guard";
import { getSmartEntryContext } from "@/lib/services/smart-entry";
import { isDatabaseUnavailableError, logServerError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const admin = await getApiAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const maint = await isClientInMaintenanceMode(resolveTenantControlScopeKey(admin));
    if (maint.maintenanceMode) {
      return NextResponse.json({ error: maint.maintenanceNotice }, { status: 503 });
    }

    const smartVoiceEnabled = await isSmartVoiceEnabled();
    if (!smartVoiceEnabled) {
      return NextResponse.json(
        { error: "Smart Voice is disabled for this business workspace. Contact your Platform Administrator." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const ip = clientIpFromHeaders(request.headers);
    const limit = checkApiRateLimit("smart-voice-context", `${admin.id}:${ip ?? "unknown"}`, 60);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }

    const data = await getSmartEntryContext();
    return NextResponse.json(
      { ok: true, data },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logServerError("api.smart-voice.context", error);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json({ error: "Database temporarily unavailable. Please try again." }, { status: 503 });
    }
    return NextResponse.json({ error: "Could not load Smart Voice context." }, { status: 500 });
  }
}
