import { cache } from "react";
import { prisma, withDbRetry } from "@/lib/db";
import type { AppSettings } from "@prisma/client";
import type { z } from "zod";
import type { profileSchema, settingsSchema } from "@/lib/validation";
import { hashPassword, verifyPassword } from "@/lib/password";
import { writeAudit } from "@/lib/audit";
import { ServiceError } from "@/lib/services/loans";
import { APP_NAME } from "@/lib/constants";
import { isDatabaseUnavailableError } from "@/lib/errors";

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

export const getSettings = cache(async (): Promise<AppSettings> => {
  try {
    return await withDbRetry(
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
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      console.warn(
        "[settings] Database unavailable while retrieving settings; falling back to default settings:",
        error instanceof Error ? error.message : error,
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

export interface AdminAccountSummary {
  id: string;
  email: string;
  name: string;
  createdAt: Date;
  lastLoginAt: Date | null;
  loanCount: number;
  paymentCount: number;
  auditLogCount: number;
}

/** Lists all registered administrator accounts without ever returning password hashes. */
export async function listAdminAccounts(): Promise<AdminAccountSummary[]> {
  const admins = await prisma.admin.findMany({
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      email: true,
      name: true,
      createdAt: true,
      lastLoginAt: true,
      _count: { select: { loans: true, payments: true, auditLogs: true } },
    },
  });
  return admins.map((a) => ({
    id: a.id,
    email: a.email,
    name: a.name,
    createdAt: a.createdAt,
    lastLoginAt: a.lastLoginAt,
    loanCount: a._count.loans,
    paymentCount: a._count.payments,
    auditLogCount: a._count.auditLogs,
  }));
}

/**
 * Retains exactly one administrator account, hashes its new password, preserves all
 * financial and audit records, removes any extra admin accounts, and clears login attempts.
 */
export async function consolidateToSingleAdmin(
  retainAdminId: string,
  newPassword: string,
  actingAdminId: string,
  ipAddress?: string | null,
): Promise<{ retainedEmail: string; removedEmails: string[] }> {
  const passwordHash = await hashPassword(newPassword);

  return withDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
        const allAdmins = await tx.admin.findMany({
          orderBy: { createdAt: "asc" },
          select: { id: true, email: true, name: true },
        });
        const retained = allAdmins.find((a) => a.id === retainAdminId);
        if (!retained) {
          throw new ServiceError("Selected administrator account was not found.");
        }

        const others = allAdmins.filter((a) => a.id !== retainAdminId);
        const otherIds = others.map((a) => a.id);

        if (otherIds.length > 0) {
          await tx.loan.updateMany({
            where: { createdById: { in: otherIds } },
            data: { createdById: retainAdminId },
          });
          await tx.payment.updateMany({
            where: { createdById: { in: otherIds } },
            data: { createdById: retainAdminId },
          });
          await tx.auditLog.updateMany({
            where: { actorId: { in: otherIds } },
            data: { actorId: retainAdminId },
          });
          await tx.admin.deleteMany({
            where: { id: { in: otherIds } },
          });
        }

        await tx.admin.update({
          where: { id: retainAdminId },
          data: { passwordHash },
        });

        await tx.loginAttempt.deleteMany({});

        await writeAudit(tx, {
          actorId: retainAdminId,
          action: "ADMIN_ACCOUNTS_CONSOLIDATED",
          entityType: "Admin",
          entityId: retainAdminId,
          summary:
            others.length > 0
              ? `Retained single admin ${retained.email} and removed ${others.length} unwanted admin account(s)`
              : `Updated password and cleared login attempts for single admin ${retained.email}`,
          metadata: {
            retainedEmail: retained.email,
            removedEmails: others.map((o) => o.email),
            initiatedById: actingAdminId,
          },
          ipAddress,
        });

        return {
          retainedEmail: retained.email,
          removedEmails: others.map((o) => o.email),
        };
      }),
    { context: "consolidateToSingleAdmin" },
  );
}
