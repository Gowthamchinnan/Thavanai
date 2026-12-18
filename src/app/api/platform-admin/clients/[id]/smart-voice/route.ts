import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getApiPlatformAdmin } from "@/lib/auth-guard";
import { checkApiRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { updateSmartVoiceSchema } from "@/lib/validation";
import { setClientSmartVoiceEnabled } from "@/lib/services/platform-clients";
import { isDatabaseUnavailableError, logServerError } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleToggle(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const admin = await getApiPlatformAdmin();
    if (!admin) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const ip = clientIpFromHeaders(request.headers);
    const limit = checkApiRateLimit("platform-smart-voice", `${admin.id}:${ip ?? "unknown"}`, 30);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const parsed = updateSmartVoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "smartVoiceEnabled boolean is required." },
        { status: 400 },
      );
    }

    const { id } = await params;
    const res = await setClientSmartVoiceEnabled(id, parsed.data.smartVoiceEnabled, admin, ip);
    if (!res.ok) {
      return NextResponse.json({ error: res.message }, { status: res.status });
    }

    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${id}`);
    revalidatePath("/dashboard");
    revalidatePath("/loans");

    return NextResponse.json(
      {
        ok: true,
        clientId: id,
        smartVoiceEnabled: res.smartVoiceEnabled,
        message: `Smart Voice ${res.smartVoiceEnabled ? "enabled" : "disabled"} for ${res.clientName}.`,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logServerError("api.platform-admin.smart-voice", error);
    if (isDatabaseUnavailableError(error)) {
      return NextResponse.json({ error: "Platform Control DB is temporarily unavailable." }, { status: 503 });
    }
    return NextResponse.json({ error: "Could not update Smart Voice setting." }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return handleToggle(request, context);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handleToggle(request, context);
}
