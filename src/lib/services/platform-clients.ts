import { PrismaClient } from "@prisma/client";
import { getControlPrisma, isControlDbConfigured } from "@/lib/control-db";
import { evictClientPrismaPool, getClientPrisma } from "@/lib/client-db-manager";
import { decryptClientDatabaseUrl } from "@/lib/crypto/client-credentials";
import { productionPrisma } from "@/lib/db";
import { invalidateSettingsCache } from "@/lib/services/settings";
import { evictPlatformAdminCache } from "@/lib/auth-guard";
import { hashPassword, verifyPassword } from "@/lib/password";
import { logServerError } from "@/lib/errors";
import {
  getClientControlConfig,
  getClientHealthSnapshot,
  PRIMARY_VIRTUAL_CLIENT_ID,
  recordPlatformAdminActivity,
  resolvePrimaryDisplayName,
  updateClientControlConfig,
} from "@/lib/platform-control";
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
        smartVoiceEnabled: true,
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
      smartVoiceEnabled: true,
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
        smartVoiceEnabled: true,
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
  flags: {
    enableThavanai: boolean;
    enableMonthlyVatti: boolean;
    enableWeeklyRunVati: boolean;
    smartVoiceEnabled?: boolean;
  },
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
        ...(flags.smartVoiceEnabled !== undefined ? { smartVoiceEnabled: flags.smartVoiceEnabled } : {}),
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

/**
 * Updates per-tenant Smart Voice access in Control DB (or Primary Virtual Client config)
 * and records both PlatformAuditLog and Recent Admin Activity entries.
 */
export async function setClientSmartVoiceEnabled(
  clientId: string,
  smartVoiceEnabled: boolean,
  actor: { id: string; email: string; name: string },
  ipAddress?: string | null,
): Promise<
  | { ok: true; smartVoiceEnabled: boolean; clientName: string }
  | { ok: false; status: number; message: string }
> {
  if (!clientId.trim()) {
    return { ok: false, status: 400, message: "Client ID is required." };
  }
  if (clientId === "__demo__") {
    return { ok: false, status: 400, message: "Demo Sandbox does not persist tenant feature toggles." };
  }

  if (clientId === PRIMARY_VIRTUAL_CLIENT_ID) {
    const [controls, health] = await Promise.all([
      updateClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID, { smartVoiceEnabled }),
      getClientHealthSnapshot(PRIMARY_VIRTUAL_CLIENT_ID),
    ]);
    const clientName = resolvePrimaryDisplayName(controls.displayNameOverride, health.businessName);
    await recordPlatformAdminActivity({
      actorEmail: actor.email,
      actorName: actor.name,
      targetClientId: null,
      targetClientName: clientName,
      action: "CLIENT_SMART_VOICE_UPDATED",
      summary: `Smart Voice turned ${smartVoiceEnabled ? "ON" : "OFF"}`,
    });
    return { ok: true, smartVoiceEnabled, clientName };
  }

  if (!isControlDbConfigured()) {
    return { ok: false, status: 503, message: "Platform Control DB is not configured." };
  }

  const control = getControlPrisma();
  const existing = await control.client.findUnique({
    where: { id: clientId },
    select: { id: true, legalName: true, branding: { select: { businessDisplayName: true } } },
  });
  if (!existing) {
    return { ok: false, status: 404, message: "Client not found." };
  }

  await control.$transaction([
    control.client.update({
      where: { id: clientId },
      data: { smartVoiceEnabled },
    }),
    control.platformAuditLog.create({
      data: {
        platformAdminId: actor.id,
        targetClientId: clientId,
        action: "CLIENT_FEATURES_UPDATED",
        metadata: { event: "SMART_VOICE_TOGGLED", smartVoiceEnabled },
        ipAddress: ipAddress ?? null,
      },
    }),
  ]);

  evictClientPrismaPool(clientId);
  invalidateSettingsCache(clientId);

  const clientName = existing.branding?.businessDisplayName || existing.legalName;
  await recordPlatformAdminActivity({
    actorEmail: actor.email,
    actorName: actor.name,
    targetClientId: clientId,
    targetClientName: clientName,
    action: "CLIENT_SMART_VOICE_UPDATED",
    summary: `Smart Voice turned ${smartVoiceEnabled ? "ON" : "OFF"}`,
  });

  return { ok: true, smartVoiceEnabled, clientName };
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

const DEMO_VIRTUAL_ID = "__demo__";

export interface PlatformClientUserItem {
  id: string;
  email: string;
  name: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PlatformClientUsersResult {
  users: PlatformClientUserItem[];
  source: "tenant_db" | "not_provisioned" | "unavailable";
  message?: string;
}

type TenantPrismaAccessResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: "demo" | "not_found" | "not_provisioned" | "unavailable"; message: string };

async function withTenantAdminPrisma<T>(
  clientId: string,
  fn: (tenantPrisma: PrismaClient, meta: { displayName: string; isPrimary: boolean }) => Promise<T>,
): Promise<TenantPrismaAccessResult<T>> {
  if (clientId === DEMO_VIRTUAL_ID) {
    return {
      ok: false,
      reason: "demo",
      message: "Demo sandbox uses ephemeral sessions and does not have persistent user passwords.",
    };
  }

  if (clientId === PRIMARY_VIRTUAL_CLIENT_ID) {
    const [controls, cachedHealth] = await Promise.all([
      getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID),
      getClientHealthSnapshot(PRIMARY_VIRTUAL_CLIENT_ID),
    ]);
    const displayName = resolvePrimaryDisplayName(controls.displayNameOverride, cachedHealth.businessName);
    const data = await fn(productionPrisma, { displayName, isPrimary: true });
    return { ok: true, data };
  }

  if (!isControlDbConfigured()) {
    return { ok: false, reason: "unavailable", message: "Platform Control DB is not configured." };
  }

  const control = getControlPrisma();
  const client = await control.client.findUnique({
    where: { id: clientId },
    select: {
      id: true,
      legalName: true,
      status: true,
      branding: { select: { businessDisplayName: true } },
      databaseCredential: {
        select: {
          encryptedUrl: true,
          iv: true,
          authTag: true,
          keyVersion: true,
          reservationStatus: true,
        },
      },
    },
  });

  if (!client) {
    return { ok: false, reason: "not_found", message: "Client not found." };
  }

  if (
    client.status === "PROVISIONING" ||
    client.status === "FAILED" ||
    client.status === "CANCELLED" ||
    !client.databaseCredential
  ) {
    return {
      ok: false,
      reason: "not_provisioned",
      message: "Client database is not provisioned yet.",
    };
  }

  const displayName = client.branding?.businessDisplayName || client.legalName;

  if (client.status === "ACTIVE" && client.databaseCredential.reservationStatus === "ACTIVE") {
    const tenantPrisma = await getClientPrisma(client.id);
    const data = await fn(tenantPrisma, { displayName, isPrimary: false });
    return { ok: true, data };
  }

  // Suspended / Archived client: open short-lived PrismaClient without registering in runtime active pool
  const decryptedUrl = decryptClientDatabaseUrl(client.databaseCredential, client.id);
  const transientPrisma = new PrismaClient({
    datasources: { db: { url: decryptedUrl } },
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
  try {
    if (typeof transientPrisma.$connect === "function") {
      await transientPrisma.$connect();
    }
    const data = await fn(transientPrisma, { displayName, isPrimary: false });
    return { ok: true, data };
  } finally {
    await transientPrisma.$disconnect().catch(() => {});
  }
}

/**
 * Lists tenant users (Admin records) for a client workspace without selecting password hashes.
 */
export async function listPlatformClientUsers(clientId: string): Promise<PlatformClientUsersResult> {
  try {
    const res = await withTenantAdminPrisma(clientId, async (tenantPrisma) => {
      const rows = await tenantPrisma.admin.findMany({
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          email: true,
          name: true,
          lastLoginAt: true,
          createdAt: true,
        },
      });
      return rows.map((row) => ({
        id: row.id,
        email: row.email,
        name: row.name,
        lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      }));
    });

    if (!res.ok) {
      return {
        users: [],
        source: res.reason === "not_provisioned" || res.reason === "demo" ? "not_provisioned" : "unavailable",
        message: res.message,
      };
    }

    return { users: res.data, source: "tenant_db" };
  } catch (error) {
    logServerError("platform-clients.listPlatformClientUsers", error);
    return {
      users: [],
      source: "unavailable",
      message: "Could not load users from the client database.",
    };
  }
}

/**
 * Super-admin only password reset for a specific user inside a client's isolated database.
 * Hashes via Argon2id (`hashPassword`) and updates `Admin.passwordHash`, which also invalidates
 * existing JWT sessions for that user via `sessionFingerprint`.
 */
export async function resetClientUserPassword(params: {
  clientId: string;
  userId: string;
  newPassword: string;
  actor: { id: string; email: string; name: string };
  ipAddress?: string | null;
}): Promise<{ ok: true; userEmail: string; userName: string } | { ok: false; message: string }> {
  const res = await withTenantAdminPrisma(params.clientId, async (tenantPrisma, meta) => {
    const targetUser = await tenantPrisma.admin.findUnique({
      where: { id: params.userId },
      select: { id: true, email: true, name: true },
    });
    if (!targetUser) {
      return { ok: false as const, message: "User account not found in this client workspace." };
    }

    const passwordHash = await hashPassword(params.newPassword);
    await tenantPrisma.admin.update({
      where: { id: targetUser.id },
      data: { passwordHash },
    });

    return { ok: true as const, targetUser, meta };
  });

  if (!res.ok) {
    return { ok: false, message: res.message };
  }
  if (!res.data.ok) {
    return { ok: false, message: res.data.message };
  }

  const { targetUser, meta } = res.data;

  if (!meta.isPrimary && isControlDbConfigured()) {
    await getControlPrisma()
      .platformAuditLog.create({
        data: {
          platformAdminId: params.actor.id,
          targetClientId: params.clientId,
          action: "CLIENT_ACTIVATED",
          metadata: {
            event: "CLIENT_USER_PASSWORD_RESET",
            targetUserId: targetUser.id,
            targetUserEmail: targetUser.email,
          },
          ipAddress: params.ipAddress ?? null,
        },
      })
      .catch(() => {});
  }

  await recordPlatformAdminActivity({
    actorEmail: params.actor.email,
    actorName: params.actor.name,
    targetClientId: meta.isPrimary ? null : params.clientId,
    targetClientName: meta.displayName,
    action: "CLIENT_USER_PASSWORD_RESET",
    summary: `Reset password for tenant user ${targetUser.email}`,
  }).catch(() => {});

  return {
    ok: true,
    userEmail: targetUser.email,
    userName: targetUser.name,
  };
}
