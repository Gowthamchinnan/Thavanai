import { cache } from "react";
import { prisma, withDbRetry } from "@/lib/db";
import type { AppSettings } from "@prisma/client";
import type { z } from "zod";
import type { profileSchema, settingsSchema } from "@/lib/validation";
import { hashPassword, verifyPassword } from "@/lib/password";
import { writeAudit } from "@/lib/audit";
import { ServiceError } from "@/lib/services/loans";
import { APP_NAME } from "@/lib/constants";
import { isDatabaseUnavailableError, sanitizeLogMessage } from "@/lib/errors";
import { getScopeKeyFromContext } from "@/lib/db-context";
import { resolveEffectiveDbContext } from "@/lib/effective-db-context";
import { getActiveClientMetadata } from "@/lib/client-db-manager";

type ScopedSettingsResult = AppSettings & { primaryColor?: string; secondaryColor?: string; logoUrl?: string | null };
const SETTINGS_TTL_MS = 15_000;
const settingsCache = new Map<string, { value: ScopedSettingsResult; cachedAt: number }>();

export function invalidateSettingsCache(clientId?: string): void {
  if (clientId) {
    settingsCache.delete(`client:${clientId}`);
    return;
  }
  settingsCache.clear();
}

const DEFAULT_SETTINGS_DATA = {
  id: "singleton",
  businessName: APP_NAME,
  currency: "INR",
  timezone: "Asia/Kolkata",
  receiptHeader: "Thank you for your payment.",
  receiptFooter: "This is a manually recorded payment receipt. No automatic payment was collected.",
  updatedById: null,
};

function defaultSettings(): AppSettings {
  return { ...DEFAULT_SETTINGS_DATA, updatedAt: new Date() };
}

export const getSettings = cache(async (): Promise<ScopedSettingsResult> => {
  const ctx = await resolveEffectiveDbContext();
  const scopeKey = getScopeKeyFromContext(ctx);
  const canCache = process.env.NODE_ENV !== "test";

  if (canCache) {
    const cached = settingsCache.get(scopeKey);
    if (cached && Date.now() - cached.cachedAt < SETTINGS_TTL_MS) {
      return cached.value;
    }
  }

  if (ctx?.clientId && !ctx.isDemo) {
    try {
      const clientMeta = await getActiveClientMetadata(ctx.clientId);
      if (clientMeta.branding) {
        const result: ScopedSettingsResult = {
          id: "singleton",
          businessName: clientMeta.branding.businessDisplayName || clientMeta.legalName,
          currency: "INR",
          timezone: "Asia/Kolkata",
          receiptHeader: clientMeta.branding.receiptHeader ?? "Thank you for your payment.",
          receiptFooter:
            clientMeta.branding.receiptFooter ??
            "This is a manually recorded payment receipt. No automatic payment was collected.",
          updatedAt: new Date(),
          updatedById: null,
          primaryColor: clientMeta.branding.primaryColor,
          secondaryColor: clientMeta.branding.secondaryColor,
          logoUrl: clientMeta.branding.logoUrl ?? null,
        };
        if (canCache) {
          if (settingsCache.size >= 100) settingsCache.clear();
          settingsCache.set(scopeKey, { value: result, cachedAt: Date.now() });
        }
        return result;
      }
    } catch {
      // Fall through only to safe client DB fallback below if Control DB branding row absent
    }
  }

  try {
    const result = await withDbRetry(
      async () => {
        const existing = await prisma.appSettings.findUnique({ where: { id: "singleton" } });
        if (existing) return existing;

        return await prisma.appSettings.upsert({
          where: { id: "singleton" },
          update: {},
          create: DEFAULT_SETTINGS_DATA,
        });
      },
      { attempts: 3, baseDelayMs: 300, context: "getSettings" },
    );
    if (canCache) {
      if (settingsCache.size >= 100) settingsCache.clear();
      settingsCache.set(scopeKey, { value: result, cachedAt: Date.now() });
    }
    return result;
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      console.warn(
        "[settings] Database unavailable while retrieving settings; falling back to default settings:",
        sanitizeLogMessage(error instanceof Error ? error.message : String(error)),
      );
      return defaultSettings();
    }
    throw error;
  }
});

export async function updateSettings(
  input: z.infer<typeof settingsSchema>,
  adminId: string,
  ipAddress?: string | null,
): Promise<AppSettings> {
  const settings = await withDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
        const updated = await tx.appSettings.upsert({
          where: { id: "singleton" },
          update: {
            businessName: input.businessName.trim(),
            receiptHeader: input.receiptHeader?.trim() || "",
            receiptFooter: input.receiptFooter?.trim() || "",
            updatedById: adminId,
          },
          create: {
            id: "singleton",
            businessName: input.businessName.trim(),
            receiptHeader: input.receiptHeader?.trim() || "",
            receiptFooter: input.receiptFooter?.trim() || "",
            updatedById: adminId,
          },
        });
        await writeAudit(tx, {
          actorId: adminId,
          action: "SETTINGS_UPDATED",
          entityType: "AppSettings",
          entityId: "singleton",
          summary: `Business settings updated (${updated.businessName})`,
          ipAddress,
        });
        return updated;
      }),
    { context: "updateSettings" },
  );
  const ctx = await resolveEffectiveDbContext();
  settingsCache.delete(getScopeKeyFromContext(ctx));
  return settings;
}

export async function updateProfile(
  input: z.infer<typeof profileSchema>,
  adminId: string,
  ipAddress?: string | null,
) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.admin.findUnique({ where: { email } });
  if (existing && existing.id !== adminId) throw new ServiceError("That email address is already in use.");

  await withDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
        await tx.admin.update({
          where: { id: adminId },
          data: { name: input.name.trim(), email },
        });
        await writeAudit(tx, {
          actorId: adminId,
          action: "PROFILE_UPDATED",
          entityType: "Admin",
          entityId: adminId,
          summary: `Administrator profile updated (${input.name.trim()}, ${email})`,
          ipAddress,
        });
      }),
    { context: "updateProfile" },
  );
}

export async function changePassword(
  adminId: string,
  currentPassword: string,
  newPassword: string,
  ipAddress?: string | null,
) {
  const admin = await prisma.admin.findUnique({ where: { id: adminId } });
  if (!admin) throw new ServiceError("Administrator not found.");
  const valid = await verifyPassword(admin.passwordHash, currentPassword);
  if (!valid) throw new ServiceError("Current password is incorrect.");
  const passwordHash = await hashPassword(newPassword);
  await withDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
        await tx.admin.update({ where: { id: adminId }, data: { passwordHash } });
        await writeAudit(tx, {
          actorId: adminId,
          action: "PASSWORD_CHANGED",
          entityType: "Admin",
          entityId: adminId,
          summary: "Administrator password changed",
          ipAddress,
        });
      }),
    { context: "changePassword" },
  );
}

export async function getRecentAuditLogs(limit = 25) {
  return prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { actor: { select: { name: true } } },
  });
}
