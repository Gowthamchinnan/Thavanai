import { prisma } from "@/lib/db";
import { getControlPrisma } from "@/lib/control-db";

const WINDOW_MINUTES = 15;
const MAX_FAILURES = 5;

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
