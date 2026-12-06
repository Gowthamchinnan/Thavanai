import { getControlPrisma } from "@/lib/control-db";
import { evictClientPrismaPool } from "@/lib/client-db-manager";
import { invalidateSettingsCache } from "@/lib/services/settings";
import { evictPlatformAdminCache } from "@/lib/auth-guard";
import { hashPassword, verifyPassword } from "@/lib/password";
import type { ValidatedClientLogo } from "@/lib/branding-logo";
import type { ClientStatus } from "@prisma/control-client";

const LATEST_CLIENT_TTL_MS = 15_000;
let latestClientCache: { value: string | null; cachedAt: number } | null = null;

export function evictLatestClientIdCache(): void {
  latestClientCache = null;
}

export async function getPlatformDashboardData() {
  const control = getControlPrisma();
  const [statusGroups, recentClients, recentLogs] = await Promise.all([
    control.client.groupBy({ by: ["status"], _count: { _all: true } }),
    control.client.findMany({
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        id: true,
        slug: true,
        legalName: true,
        status: true,
        provisioningStep: true,
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
        createdAt: true,
        provisionedAt: true,
        ownerIndex: { select: { emailNormalized: true, ownerName: true } },
        branding: { select: { businessDisplayName: true, primaryColor: true } },
      },
    }),
    control.platformAuditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        action: true,
        createdAt: true,
        metadata: true,
        platformAdmin: { select: { name: true, emailNormalized: true } },
        targetClient: { select: { id: true, legalName: true, slug: true } },
      },
    }),
  ]);

  let totalClients = 0;
  let activeClients = 0;
  let suspendedClients = 0;
  let attentionClients = 0;
  for (const row of statusGroups) {
    const count = row._count._all;
    totalClients += count;
    if (row.status === "ACTIVE") activeClients += count;
    else if (row.status === "SUSPENDED" || row.status === "ARCHIVED" || row.status === "CANCELLED") {
      suspendedClients += count;
    } else if (row.status === "PROVISIONING" || row.status === "FAILED") {
      attentionClients += count;
    }
  }

  return {
    stats: {
      totalClients,
      activeClients,
      suspendedClients,
      attentionClients,
    },
    recentClients,
    recentLogs,
  };
}

export async function listPlatformClients(filters: { q?: string; status?: string }) {
  const control = getControlPrisma();
  const q = filters.q?.trim();
  const rawStatus = filters.status?.trim().toUpperCase();
  const validStatuses = new Set<ClientStatus>([
    "PROVISIONING",
    "ACTIVE",
    "SUSPENDED",
    "FAILED",
    "CANCELLED",
    "ARCHIVED",
  ]);
  const statusFilter = rawStatus && validStatuses.has(rawStatus as ClientStatus) ? (rawStatus as ClientStatus) : undefined;

  return control.client.findMany({
    where: {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(q
        ? {
            OR: [
              { legalName: { contains: q, mode: "insensitive" } },
              { slug: { contains: q, mode: "insensitive" } },
              { ownerIndex: { emailNormalized: { contains: q.toLowerCase() } } },
              { ownerIndex: { ownerName: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      slug: true,
      legalName: true,
      status: true,
      provisioningStep: true,
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      createdAt: true,
      provisionedAt: true,
      ownerIndex: { select: { emailNormalized: true, ownerName: true, reservationStatus: true } },
      branding: { select: { businessDisplayName: true, primaryColor: true, supportPhone: true } },
      databaseCredential: {
        select: { hostSanitized: true, databaseNameSanitized: true, schemaSanitized: true, reservationStatus: true },
      },
    },
  });
}

export async function getPlatformClientDetail(clientId: string) {
  const control = getControlPrisma();
  const [client, auditLogs] = await Promise.all([
    control.client.findUnique({
      where: { id: clientId },
      select: {
        id: true,
        slug: true,
        legalName: true,
        status: true,
        provisioningStep: true,
        provisioningStartedAt: true,
        provisioningHeartbeatAt: true,
        lastProvisioningError: true,
        provisionedAt: true,
        suspendedAt: true,
        suspensionReason: true,
        cancelledAt: true,
        cancellationReason: true,
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
        isLegacyProduction: true,
        createdAt: true,
        updatedAt: true,
        ownerIndex: {
          select: {
            emailNormalized: true,
            ownerName: true,
            reservationStatus: true,
            reservedAt: true,
            activatedAt: true,
          },
        },
        // Strict credential security: NEVER select encryptedUrl, iv, or authTag for UI display
        databaseCredential: {
          select: {
            hostSanitized: true,
            databaseNameSanitized: true,
            schemaSanitized: true,
            reservationStatus: true,
            keyVersion: true,
            lastValidatedAt: true,
            lastValidatedResolvedIps: true,
            reservedAt: true,
            activatedAt: true,
          },
        },
        branding: {
          select: {
            businessDisplayName: true,
            tagline: true,
            primaryColor: true,
            secondaryColor: true,
            logoUrl: true,
            receiptHeader: true,
            receiptFooter: true,
            supportPhone: true,
            supportEmail: true,
            address: true,
            updatedAt: true,
          },
        },
      },
    }),
    control.platformAuditLog.findMany({
      where: { targetClientId: clientId },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: { platformAdmin: { select: { name: true, emailNormalized: true } } },
    }),
  ]);

  if (!client) return null;
  return { client, auditLogs };
}

export async function getLatestClientId(): Promise<string | null> {
  if (process.env.NODE_ENV !== "test" && latestClientCache && Date.now() - latestClientCache.cachedAt < LATEST_CLIENT_TTL_MS) {
    return latestClientCache.value;
  }
  const control = getControlPrisma();
  const latest = await control.client.findFirst({
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  const value = latest?.id ?? null;
  if (process.env.NODE_ENV !== "test") {
    latestClientCache = { value, cachedAt: Date.now() };
  }
  return value;
}

export async function updateClientStatus(
  clientId: string,
  nextStatus: "ACTIVE" | "SUSPENDED" | "ARCHIVED",
  platformAdminId: string,
  reason?: string,
  ipAddress?: string | null,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const control = getControlPrisma();
  const existing = await control.client.findUnique({
    where: { id: clientId },
    select: { id: true, status: true, legalName: true },
  });
  if (!existing) return { ok: false, message: "Client not found." };
  if (existing.status === "PROVISIONING" || existing.status === "FAILED" || existing.status === "CANCELLED") {
    return { ok: false, message: `Cannot transition from ${existing.status} to ${nextStatus}.` };
  }

  const cleanReason = reason?.trim() || null;
  const action =
    nextStatus === "ACTIVE"
      ? "CLIENT_ACTIVATED"
      : nextStatus === "SUSPENDED"
        ? "CLIENT_SUSPENDED"
        : "CLIENT_ARCHIVED";

  await control.$transaction([
    control.client.update({
      where: { id: clientId },
      data: {
        status: nextStatus,
        suspendedAt: nextStatus === "SUSPENDED" ? new Date() : nextStatus === "ACTIVE" ? null : undefined,
        suspensionReason: nextStatus === "SUSPENDED" ? cleanReason || "Suspended by Platform Admin" : null,
        archivedAt: nextStatus === "ARCHIVED" ? new Date() : undefined,
      },
    }),
    control.platformAuditLog.create({
      data: {
        platformAdminId,
        targetClientId: clientId,
        action,
        metadata: { previousStatus: existing.status, nextStatus, reason: cleanReason },
        ipAddress: ipAddress ?? null,
      },
    }),
  ]);

  evictClientPrismaPool(clientId);
  invalidateSettingsCache(clientId);
  evictLatestClientIdCache();
  return { ok: true };
}

export async function updateClientFeatureFlags(
  clientId: string,
  flags: { enableThavanai: boolean; enableMonthlyVatti: boolean; enableWeeklyRunVati: boolean },
  platformAdminId: string,
  ipAddress?: string | null,
) {
  const control = getControlPrisma();
  await control.$transaction([
    control.client.update({
      where: { id: clientId },
      data: {
        enableThavanai: flags.enableThavanai,
        enableMonthlyVatti: flags.enableMonthlyVatti,
        enableWeeklyRunVati: flags.enableWeeklyRunVati,
      },
    }),
    control.platformAuditLog.create({
      data: {
        platformAdminId,
        targetClientId: clientId,
        action: "CLIENT_FEATURES_UPDATED",
        metadata: flags,
        ipAddress: ipAddress ?? null,
      },
    }),
  ]);
  evictClientPrismaPool(clientId);
  invalidateSettingsCache(clientId);
}

export async function updateClientBranding(
  clientId: string,
  branding: {
    businessDisplayName: string;
    tagline?: string;
    primaryColor: string;
    secondaryColor: string;
    supportPhone?: string;
    supportEmail?: string;
    address?: string;
    receiptHeader?: string;
    receiptFooter?: string;
  },
  platformAdminId: string,
  ipAddress?: string | null,
) {
  const control = getControlPrisma();
  await control.$transaction([
    control.client.update({
      where: { id: clientId },
      data: { legalName: branding.businessDisplayName.trim() },
    }),
    control.clientBranding.upsert({
      where: { clientId },
      update: {
        businessDisplayName: branding.businessDisplayName.trim(),
        tagline: branding.tagline?.trim() || null,
        primaryColor: branding.primaryColor.trim(),
        secondaryColor: branding.secondaryColor.trim(),
        supportPhone: branding.supportPhone?.trim() || null,
        supportEmail: branding.supportEmail?.trim() || null,
        address: branding.address?.trim() || null,
        receiptHeader: branding.receiptHeader?.trim() || null,
        receiptFooter: branding.receiptFooter?.trim() || null,
        updatedByPlatformAdminId: platformAdminId,
      },
      create: {
        clientId,
        businessDisplayName: branding.businessDisplayName.trim(),
        tagline: branding.tagline?.trim() || null,
        primaryColor: branding.primaryColor.trim(),
        secondaryColor: branding.secondaryColor.trim(),
        supportPhone: branding.supportPhone?.trim() || null,
        supportEmail: branding.supportEmail?.trim() || null,
        address: branding.address?.trim() || null,
        receiptHeader: branding.receiptHeader?.trim() || null,
        receiptFooter: branding.receiptFooter?.trim() || null,
        updatedByPlatformAdminId: platformAdminId,
      },
    }),
    control.platformAuditLog.create({
      data: {
        platformAdminId,
        targetClientId: clientId,
        action: "CLIENT_BRANDING_UPDATED",
        metadata: { businessDisplayName: branding.businessDisplayName.trim(), primaryColor: branding.primaryColor },
        ipAddress: ipAddress ?? null,
      },
    }),
  ]);
  evictClientPrismaPool(clientId);
  invalidateSettingsCache(clientId);
}

export async function updateClientLogo(
  clientId: string,
  logo: ValidatedClientLogo | null,
  platformAdminId: string,
  ipAddress?: string | null,
) {
  const control = getControlPrisma();
  const client = await control.client.findUnique({
    where: { id: clientId },
    select: { id: true, legalName: true },
  });
  if (!client) throw new Error("Client not found.");

  await control.$transaction([
    control.clientBranding.upsert({
      where: { clientId },
      update: {
        logoUrl: logo ? logo.dataUrl : null,
        logoMimeType: logo ? logo.mimeType : null,
        logoSizeBytes: logo ? logo.sizeBytes : null,
        logoSha256: logo ? logo.sha256 : null,
        logoUploadedAt: logo ? new Date() : null,
        updatedByPlatformAdminId: platformAdminId,
      },
      create: {
        clientId,
        businessDisplayName: client.legalName,
        logoUrl: logo ? logo.dataUrl : null,
        logoMimeType: logo ? logo.mimeType : null,
        logoSizeBytes: logo ? logo.sizeBytes : null,
        logoSha256: logo ? logo.sha256 : null,
        logoUploadedAt: logo ? new Date() : null,
        updatedByPlatformAdminId: platformAdminId,
      },
    }),
    control.platformAuditLog.create({
      data: {
        platformAdminId,
        targetClientId: clientId,
        action: "CLIENT_LOGO_UPDATED",
        metadata: logo
          ? { action: "UPLOADED", mimeType: logo.mimeType, sizeBytes: logo.sizeBytes, sha256: logo.sha256 }
          : { action: "REMOVED" },
        ipAddress: ipAddress ?? null,
      },
    }),
  ]);
  evictClientPrismaPool(clientId);
  invalidateSettingsCache(clientId);
}

export async function deleteClientRegistration(
  clientId: string,
  platformAdminId: string,
  ipAddress?: string | null,
): Promise<{ ok: true; slug: string } | { ok: false; message: string }> {
  const control = getControlPrisma();
  const existing = await control.client.findUnique({
    where: { id: clientId },
    select: {
      id: true,
      slug: true,
      legalName: true,
      status: true,
      ownerIndex: { select: { emailNormalized: true } },
    },
  });
  if (!existing) return { ok: false, message: "Client not found." };

  evictClientPrismaPool(clientId);
  evictLatestClientIdCache();

  await control.$transaction(async (tx) => {
    await tx.publicTrackingRouteIndex.deleteMany({ where: { clientId } });
    await tx.clientOwnerIndex.deleteMany({ where: { clientId } });
    await tx.clientDatabaseCredential.deleteMany({ where: { clientId } });
    await tx.clientBranding.deleteMany({ where: { clientId } });
    await tx.platformAuditLog.create({
      data: {
        platformAdminId,
        targetClientId: null,
        action: "CLIENT_PROVISION_CANCELLED",
        metadata: {
          event: "CLIENT_DELETED_FROM_PLATFORM",
          deletedClientId: clientId,
          slug: existing.slug,
          legalName: existing.legalName,
          previousStatus: existing.status,
          releasedOwnerEmail: existing.ownerIndex?.emailNormalized ?? null,
          externalDatabaseDeleted: false,
        },
        ipAddress: ipAddress ?? null,
      },
    });
    await tx.client.delete({ where: { id: clientId } });
  });

  return { ok: true, slug: existing.slug };
}

export async function changePlatformAdminPassword(
  platformAdminId: string,
  currentPassword: string,
  newPassword: string,
  ipAddress?: string | null,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const control = getControlPrisma();
  const admin = await control.platformAdmin.findUnique({ where: { id: platformAdminId } });
  if (!admin) return { ok: false, message: "Platform Administrator account not found." };

  const valid = await verifyPassword(admin.passwordHash, currentPassword);
  if (!valid) return { ok: false, message: "Current password is incorrect." };

  const passwordHash = await hashPassword(newPassword);
  await control.$transaction([
    control.platformAdmin.update({
      where: { id: platformAdminId },
      data: { passwordHash },
    }),
    control.platformAuditLog.create({
      data: {
        platformAdminId,
        action: "PLATFORM_PASSWORD_CHANGED",
        metadata: { email: admin.emailNormalized },
        ipAddress: ipAddress ?? null,
      },
    }),
  ]);
  evictPlatformAdminCache(platformAdminId);
  return { ok: true };
}
