import { prisma } from "@/lib/db";
import { getControlPrisma } from "@/lib/control-db";
import { checkSlidingWindowRateLimit, resetSlidingWindowRateLimits } from "@/lib/security";

const WINDOW_MINUTES = 15;
const MAX_FAILURES = 5;
const IP_AUTH_WINDOW_MS = 15 * 60_000;
const MAX_IP_AUTH_FAILURES = 20;
const WRITE_WINDOW_MS = 60_000;
const MAX_TENANT_WRITES_PER_MIN = 120;
const MAX_PLATFORM_WRITES_PER_MIN = 60;
const API_WINDOW_MS = 60_000;
const MAX_API_REQUESTS_PER_MIN = 120;

export async function isLoginRateLimited(email: string, ipAddress: string | null): Promise<boolean> {
  const since = new Date(Date.now() - WINDOW_MINUTES * 60_000);
  const count = await prisma.loginAttempt.count({
    where: {
      createdAt: { gte: since },
      success: false,
      OR: [{ email: email.toLowerCase() }, ...(ipAddress ? [{ ipAddress }] : [])],
    },
  });
  return count >= MAX_FAILURES;
}

export async function recordLoginAttempt(email: string, ipAddress: string | null, success: boolean): Promise<void> {
  await prisma.loginAttempt.create({
    data: { email: email.toLowerCase(), ipAddress, success },
  });
  if (Math.random() < 0.05) {
    try {
      const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60_000);
      await prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: cutoff } } });
    } catch (error) {
      console.warn("[rate-limit] Could not prune old login attempts.", (error as Error)?.name ?? "UnknownError");
    }
  }
}

export async function isPlatformLoginRateLimited(emailNormalized: string, ipAddress: string | null): Promise<boolean> {
  const control = getControlPrisma();
  const keyIp = ipAddress?.trim() || "unknown";
  const record = await control.platformLoginAttempt.findUnique({
    where: {
      ipAddress_emailNormalized: {
        ipAddress: keyIp,
        emailNormalized,
      },
    },
    select: { lockedUntil: true, attemptCount: true, windowStartedAt: true },
  });
  if (!record) return false;
  const now = new Date();
  if (record.lockedUntil && record.lockedUntil > now) {
    return true;
  }
  const windowCutoff = new Date(now.getTime() - WINDOW_MINUTES * 60_000);
  if (record.windowStartedAt >= windowCutoff && record.attemptCount >= MAX_FAILURES) {
    return true;
  }
  return false;
}

export async function recordPlatformLoginAttempt(
  emailNormalized: string,
  ipAddress: string | null,
  success: boolean,
): Promise<void> {
  const control = getControlPrisma();
  const keyIp = ipAddress?.trim() || "unknown";
  const now = new Date();
  if (success) {
    await control.platformLoginAttempt
      .deleteMany({
        where: { ipAddress: keyIp, emailNormalized },
      })
      .catch(() => {});
    return;
  }

  const windowCutoff = new Date(now.getTime() - WINDOW_MINUTES * 60_000);
  const existing = await control.platformLoginAttempt.findUnique({
    where: { ipAddress_emailNormalized: { ipAddress: keyIp, emailNormalized } },
  });

  if (!existing || existing.windowStartedAt < windowCutoff) {
    await control.platformLoginAttempt.upsert({
      where: { ipAddress_emailNormalized: { ipAddress: keyIp, emailNormalized } },
      update: { attemptCount: 1, windowStartedAt: now, lockedUntil: null },
      create: { ipAddress: keyIp, emailNormalized, attemptCount: 1, windowStartedAt: now },
    });
    return;
  }

  const nextCount = existing.attemptCount + 1;
  await control.platformLoginAttempt.update({
    where: { ipAddress_emailNormalized: { ipAddress: keyIp, emailNormalized } },
    data: {
      attemptCount: nextCount,
      lockedUntil: nextCount >= MAX_FAILURES ? new Date(now.getTime() + WINDOW_MINUTES * 60_000) : null,
    },
  });
}

export function clientIpFromHeaders(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() ?? null;
  return headers.get("x-real-ip");
}

/**
 * Checks IP-wide sliding-window login failure limit to block credential stuffing
 * across rotating email addresses from a single IP.
 */
export function isAuthIpRateLimited(ipAddress: string | null): boolean {
  if (!ipAddress?.trim()) return false;
  return checkSlidingWindowRateLimit("auth-ip", ipAddress, MAX_IP_AUTH_FAILURES, IP_AUTH_WINDOW_MS, {
    consume: false,
  }).limited;
}

export function recordAuthIpFailure(ipAddress: string | null): void {
  if (!ipAddress?.trim()) return;
  checkSlidingWindowRateLimit("auth-ip", ipAddress, MAX_IP_AUTH_FAILURES, IP_AUTH_WINDOW_MS, {
    consume: true,
  });
}

export function clearAuthIpFailures(ipAddress: string | null): void {
  if (!ipAddress?.trim()) return;
  resetSlidingWindowRateLimits(`auth-ip:${ipAddress.trim().toLowerCase()}`);
}

export function checkWriteRateLimit(
  scope: "tenant-write" | "platform-write",
  actorId: string,
  ipAddress: string | null,
): { limited: boolean; retryAfterSeconds: number } {
  const max = scope === "platform-write" ? MAX_PLATFORM_WRITES_PER_MIN : MAX_TENANT_WRITES_PER_MIN;
  const key = `${actorId}:${ipAddress?.trim() || "unknown"}`;
  const res = checkSlidingWindowRateLimit(scope, key, max, WRITE_WINDOW_MS, { consume: true });
  return { limited: res.limited, retryAfterSeconds: res.retryAfterSeconds };
}

export function checkApiRateLimit(
  routeKey: string,
  actorOrIp: string | null,
  maxPerMinute = MAX_API_REQUESTS_PER_MIN,
): { limited: boolean; retryAfterSeconds: number } {
  const res = checkSlidingWindowRateLimit(`api:${routeKey}`, actorOrIp, maxPerMinute, API_WINDOW_MS, {
    consume: true,
  });
  return { limited: res.limited, retryAfterSeconds: res.retryAfterSeconds };
}
