import { NextResponse } from "next/server";
import { cleanupExpiredSessions } from "@/lib/demo/demo-engine";
import { getApiAdmin } from "@/lib/auth-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get("authorization");
    const cronSecretHeader = request.headers.get("x-cron-secret");
    const expectedSecret = process.env.CRON_SECRET?.trim();

    let authorized = false;

    // 1. Check Bearer token or x-cron-secret if CRON_SECRET is configured
    if (expectedSecret) {
      if (authHeader === `Bearer ${expectedSecret}` || cronSecretHeader === expectedSecret) {
        authorized = true;
      }
    }

    // 2. Allow authenticated administrator
    if (!authorized) {
      const admin = await getApiAdmin();
      if (admin) {
        authorized = true;
      }
    }

    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const cleaned = await cleanupExpiredSessions();
    return NextResponse.json({ ok: true, cleanedCount: cleaned, timestamp: new Date().toISOString() });
  } catch (error) {
    console.error("[demo-cleanup] Error during cleanup:", error);
    return NextResponse.json({ error: "Cleanup failed" }, { status: 500 });
  }
}
