import { NextResponse } from "next/server";
import { getApiPlatformAdmin } from "@/lib/auth-guard";
import { checkApiRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { exportSafeClientSnapshot, DEMO_VIRTUAL_CLIENT_ID } from "@/lib/services/platform-fleet";
import { recordPlatformAdminActivity, PRIMARY_VIRTUAL_CLIENT_ID } from "@/lib/platform-control";
import { logServerError } from "@/lib/errors";
import { getIndiaTodayISO } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await getApiPlatformAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const ip = clientIpFromHeaders(request.headers);
    const limit = checkApiRateLimit("platform-snapshot", `${admin.id}:${ip ?? "unknown"}`, 20);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many snapshot requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }

    const { id } = await params;
    if (!id || id === DEMO_VIRTUAL_CLIENT_ID) {
      return NextResponse.json({ error: "Snapshot export is only supported for onboarded client workspaces." }, { status: 400 });
    }

    const snapshot = await exportSafeClientSnapshot(id);
    if (!snapshot) {
      return NextResponse.json({ error: "Client not found" }, { status: 404 });
    }

    await recordPlatformAdminActivity({
      actorEmail: admin.email,
      actorName: admin.name,
      targetClientId: id === PRIMARY_VIRTUAL_CLIENT_ID ? null : id,
      targetClientName: snapshot.client.name,
      action: "CLIENT_SNAPSHOT_EXPORTED",
      summary: `Exported safe read-only JSON snapshot (${snapshot.counts.customers} customers, ${snapshot.counts.totalLoans} loans)`,
    });

    const filename = `${snapshot.client.slug}-snapshot-${getIndiaTodayISO()}.json`;
    return new NextResponse(JSON.stringify(snapshot, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    logServerError("api.platform-admin.snapshot", error);
    return NextResponse.json({ error: "Could not export client snapshot." }, { status: 500 });
  }
}
