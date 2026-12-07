import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { cleanupExpiredSessions } from "@/lib/demo/demo-engine";
import { getApiAdmin } from "@/lib/auth-guard";
import { runWithDbContext } from "@/lib/db-context";
import { logServerError } from "@/lib/errors";
import { checkApiRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function matchesSecret(candidate: string | null, expected: string): boolean {
  if (!candidate) return false;
  const candidateDigest = createHash("sha256").update(candidate).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  return timingSafeEqual(candidateDigest, expectedDigest);
}

export async function GET(request: Request) {
  try {
    const ip = clientIpFromHeaders(request.headers);
    const limit = checkApiRateLimit("demo-cleanup", ip ?? "unknown", 30);
    if (limit.limited) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds), "Cache-Control": "no-store" } },
      );
    }

    const expectedSecret = process.env.CRON_SECRET?.trim();
    if (!expectedSecret) {
      return NextResponse.json({ error: "Demo cleanup service is not configured." }, { status: 503 });
    }

    const authHeader = request.headers.get("authorization");
    const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : null;
    const cronSecretHeader = request.headers.get("x-cron-secret")?.trim() ?? null;
    const hasCronCredentials = bearerToken !== null || cronSecretHeader !== null;

    if (hasCronCredentials) {
      const cronValid =
        matchesSecret(bearerToken, expectedSecret) || matchesSecret(cronSecretHeader, expectedSecret);
      if (!cronValid) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    } else {
      const admin = await getApiAdmin();
      if (!admin) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
      if (admin.isDemo) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    // Never accept client-supplied sessionId query/header parameters; clean only expired demo rows.
    const cleaned = await runWithDbContext({ isDemo: false }, () => cleanupExpiredSessions());
    return NextResponse.json({ ok: true, cleanedCount: cleaned, timestamp: new Date().toISOString() });
  } catch (error) {
    logServerError("api.demo.cleanup", error);
    return NextResponse.json({ error: "Cleanup failed" }, { status: 500 });
  }
}
