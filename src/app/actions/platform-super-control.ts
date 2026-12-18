"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePlatformAdmin } from "@/lib/auth-guard";
import { getControlPrisma, isControlDbConfigured } from "@/lib/control-db";
import { evictClientPrismaPool } from "@/lib/client-db-manager";
import { invalidateSettingsCache } from "@/lib/services/settings";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import { getActionIp } from "@/lib/request-ip";
import { sanitizeText } from "@/lib/security";
import { actionError, fieldErrorsFromZod, type ActionResult } from "@/lib/action-result";
import {
  clearClientErrorLogs,
  getClientControlConfig,
  getClientHealthSnapshot,
  getGlobalBroadcastBanner,
  PRIMARY_VIRTUAL_CLIENT_ID,
  recordOfflineModeAudit,
  recordPlatformAdminActivity,
  resolvePrimaryDisplayName,
  saveGlobalBroadcastBanner,
  updateClientControlConfig,
  type BroadcastSeverity,
  type ClientControlConfig,
  type ClientErrorLogEntry,
  type ClientHealthSnapshot,
  type GlobalBroadcastBanner,
  type RunVatiFrequency,
} from "@/lib/platform-control";
import {
  DEMO_VIRTUAL_CLIENT_ID,
  pingAndRefreshClientHealth,
  rotateClientDatabaseUrl,
  testClientDatabaseConnection,
} from "@/lib/services/platform-fleet";
import { setClientSmartVoiceEnabled } from "@/lib/services/platform-clients";
import type { formatNeonStorageMb } from "@/lib/platform-control";

const broadcastSchema = z.object({
  active: z.boolean(),
  severity: z.enum(["INFO", "MAINTENANCE", "FEATURE_UPDATE"]),
  message: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().max(300, "Maximum 300 characters")),
  expiresAt: z.string().trim().max(40).nullable().optional(),
});

const accessControlsSchema = z.object({
  maintenanceMode: z.boolean(),
  maintenanceNotice: z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(4, "Enter a maintenance notice (min 4 characters)").max(240)),
  billingHold: z.boolean(),
  subscriptionExpiresAt: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use YYYY-MM-DD date format"),
});

const modulePresetsSchema = z
  .object({
    enableThavanai: z.boolean(),
    enableMonthlyVatti: z.boolean(),
    enableWeeklyRunVati: z.boolean(),
    smartVoiceEnabled: z.boolean().optional(),
    enableCapitalLedger: z.boolean(),
    runVatiFlexibleDays: z.boolean(),
    tamilHelperLabels: z.boolean().optional(),
    enableOfflineMode: z.boolean().optional(),
    allowedRunVatiFrequencies: z
      .array(z.enum(["DAILY", "WEEKLY", "MONTHLY"]))
      .min(1, "Select at least one Run Vati frequency"),
    defaultInterestRate: z
      .string()
      .trim()
      .refine((v) => {
        const n = Number(v);
        return Number.isFinite(n) && n > 0 && n <= 100;
      }, "Interest rate must be between 0.01 and 100"),
    quickFillAmounts: z
      .array(z.number().int().positive().max(10_000_000))
      .min(1, "Provide at least one quick-fill chip")
      .max(6, "Maximum 6 quick-fill chips"),
  })
  .refine((v) => v.enableThavanai || v.enableMonthlyVatti || v.enableWeeklyRunVati, {
    path: ["enableThavanai"],
    message: "Keep at least one primary loan category enabled.",
  });

const dbUrlInputSchema = z.object({
  databaseUrl: z.string().trim().min(15, "Enter a valid PostgreSQL connection URL").max(600),
});

async function resolveClientLabel(clientId: string): Promise<string> {
  if (clientId === DEMO_VIRTUAL_CLIENT_ID) return "Demo Workspace";
  if (clientId === PRIMARY_VIRTUAL_CLIENT_ID) {
    const [controls, health] = await Promise.all([
      getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID),
      getClientHealthSnapshot(PRIMARY_VIRTUAL_CLIENT_ID),
    ]);
    return resolvePrimaryDisplayName(controls.displayNameOverride, health.businessName);
  }
  if (!isControlDbConfigured()) return clientId;
  const row = await getControlPrisma().client.findUnique({
    where: { id: clientId },
    select: { legalName: true, branding: { select: { businessDisplayName: true } } },
  });
  return row?.branding?.businessDisplayName || row?.legalName || clientId;
}

export async function saveGlobalBroadcastAction(input: {
  active: boolean;
  severity: BroadcastSeverity;
  message: string;
  expiresAt?: string | null;
}): Promise<ActionResult & { banner?: GlobalBroadcastBanner }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }

    const parsed = broadcastSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, message: "Check the broadcast fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }
    if (parsed.data.active && parsed.data.message.trim().length < 3) {
      return { ok: false, message: "Enter an announcement message before enabling the banner." };
    }

    let normalizedExpiry: string | null = null;
    if (parsed.data.expiresAt) {
      const dt = new Date(parsed.data.expiresAt);
      if (Number.isNaN(dt.getTime())) {
        return { ok: false, message: "Invalid expiry date/time format." };
      }
      normalizedExpiry = dt.toISOString();
    }

    const banner = await saveGlobalBroadcastBanner(
      {
        active: parsed.data.active,
        severity: parsed.data.severity,
        message: parsed.data.message,
        expiresAt: normalizedExpiry,
      },
      admin.email,
    );

    await recordPlatformAdminActivity({
      actorEmail: admin.email,
      actorName: admin.name,
      targetClientId: null,
      targetClientName: "All Workspaces",
      action: banner.active ? "BROADCAST_PUBLISHED" : "BROADCAST_DISABLED",
      summary: banner.active
        ? `Published ${banner.severity} banner: "${banner.message.slice(0, 80)}"`
        : "Turned off global announcement banner",
    });

    revalidatePath("/platform-admin");
    revalidatePath("/dashboard");
    return {
      ok: true,
      banner,
      message: banner.active ? "Global announcement banner updated." : "Global announcement banner turned off.",
    };
  } catch (error) {
    return actionError("saveGlobalBroadcastAction", error, "Could not update global broadcast banner.");
  }
}

export async function getGlobalBroadcastStateAction(): Promise<GlobalBroadcastBanner> {
  await requirePlatformAdmin();
  return getGlobalBroadcastBanner();
}

export async function refreshClientHealthAction(clientId: string): Promise<
  | {
      ok: true;
      health: ClientHealthSnapshot;
      storage: ReturnType<typeof formatNeonStorageMb>;
      errorLogs: ClientErrorLogEntry[];
      resolvedName?: string;
      message: string;
    }
  | { ok: false; message: string; health?: ClientHealthSnapshot; errorLogs?: ClientErrorLogEntry[] }
> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many ping requests. Please wait a moment and try again." };
    }

    const res = await pingAndRefreshClientHealth(clientId, admin, ip);
    revalidatePath("/platform-admin");
    if (!res.ok) {
      return {
        ok: false,
        message: res.health.errorSummary || "Database did not respond to health ping.",
        health: res.health,
        errorLogs: res.errorLogs,
      };
    }

    return {
      ok: true,
      health: res.health,
      storage: res.storage,
      errorLogs: res.errorLogs,
      resolvedName: res.resolvedName,
      message: `Database awake & healthy (${res.health.latencyMs}ms).`,
    };
  } catch (error) {
    return actionError("refreshClientHealthAction", error, "Could not ping client database.");
  }
}

export async function updateClientDisplayNameAction(
  clientId: string,
  displayName: string,
): Promise<ActionResult & { resolvedName?: string; controls?: ClientControlConfig }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    if (clientId === DEMO_VIRTUAL_CLIENT_ID) {
      return { ok: false, message: "Demo Sandbox display name cannot be customized." };
    }

    const cleaned = sanitizeText(displayName).slice(0, 120);
    const controls = await updateClientControlConfig(clientId, {
      displayNameOverride: cleaned || null,
    });

    const resolvedName = await resolveClientLabel(clientId);
    const isVirtualPrimary = clientId === PRIMARY_VIRTUAL_CLIENT_ID;

    await recordPlatformAdminActivity({
      actorEmail: admin.email,
      actorName: admin.name,
      targetClientId: isVirtualPrimary ? null : clientId,
      targetClientName: resolvedName,
      action: "CLIENT_DISPLAY_RENAMED",
      summary: cleaned
        ? `Renamed Super-Control display label to "${resolvedName}"`
        : `Reset display label to workspace default ("${resolvedName}")`,
    });

    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    return {
      ok: true,
      resolvedName,
      controls,
      message: cleaned
        ? `Display label updated to "${resolvedName}".`
        : `Reverted to workspace name "${resolvedName}".`,
    };
  } catch (error) {
    return actionError("updateClientDisplayNameAction", error, "Could not update display label.");
  }
}

export async function clearClientErrorLogsAction(clientId: string): Promise<ActionResult> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }

    await clearClientErrorLogs(clientId);
    const clientName = await resolveClientLabel(clientId);
    await recordPlatformAdminActivity({
      actorEmail: admin.email,
      actorName: admin.name,
      targetClientId: clientId === DEMO_VIRTUAL_CLIENT_ID || clientId === PRIMARY_VIRTUAL_CLIENT_ID ? null : clientId,
      targetClientName: clientName,
      action: "CLIENT_ERRORS_CLEARED",
      summary: "Cleared recent error log ring buffer",
    });

    revalidatePath("/platform-admin");
    return { ok: true, message: "Error logs cleared." };
  } catch (error) {
    return actionError("clearClientErrorLogsAction", error, "Could not clear error logs.");
  }
}

export async function updateClientAccessControlsAction(
  clientId: string,
  input: {
    maintenanceMode: boolean;
    maintenanceNotice: string;
    billingHold: boolean;
    subscriptionExpiresAt?: string | null;
  },
): Promise<ActionResult & { controls?: ClientControlConfig }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    if (clientId === DEMO_VIRTUAL_CLIENT_ID) {
      return { ok: false, message: "Maintenance and billing locks do not apply to the Demo sandbox." };
    }

    const parsed = accessControlsSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const controls = await updateClientControlConfig(clientId, {
      maintenanceMode: parsed.data.maintenanceMode,
      maintenanceNotice: parsed.data.maintenanceNotice,
      billingHold: parsed.data.billingHold,
      subscriptionExpiresAt: parsed.data.subscriptionExpiresAt?.trim() || null,
    });

    const clientName = await resolveClientLabel(clientId);
    const isVirtualPrimary = clientId === PRIMARY_VIRTUAL_CLIENT_ID;
    await recordPlatformAdminActivity({
      actorEmail: admin.email,
      actorName: admin.name,
      targetClientId: isVirtualPrimary ? null : clientId,
      targetClientName: clientName,
      action: "CLIENT_ACCESS_UPDATED",
      summary: `Maintenance=${controls.maintenanceMode ? "ON" : "OFF"}, BillingHold=${controls.billingHold ? "ON" : "OFF"}${controls.subscriptionExpiresAt ? `, Expiry=${controls.subscriptionExpiresAt}` : ""}`,
    });

    if (isControlDbConfigured() && !isVirtualPrimary) {
      await getControlPrisma()
        .platformAuditLog.create({
          data: {
            platformAdminId: admin.id,
            targetClientId: clientId,
            action: "CLIENT_FEATURES_UPDATED",
            metadata: {
              event: "ACCESS_CONTROLS_UPDATED",
              maintenanceMode: controls.maintenanceMode,
              billingHold: controls.billingHold,
              subscriptionExpiresAt: controls.subscriptionExpiresAt,
            },
            ipAddress: ip,
          },
        })
        .catch(() => {});
    }

    if (!isVirtualPrimary) {
      evictClientPrismaPool(clientId);
      invalidateSettingsCache(clientId);
    }
    revalidatePath("/platform-admin");
    return { ok: true, controls, message: "Access & billing controls saved." };
  } catch (error) {
    return actionError("updateClientAccessControlsAction", error, "Could not save access controls.");
  }
}

export async function forceLogoutClientSessionsAction(
  clientId: string,
): Promise<ActionResult & { controls?: ClientControlConfig }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    if (clientId === DEMO_VIRTUAL_CLIENT_ID) {
      return { ok: false, message: "Demo sessions expire automatically on their 1-hour TTL." };
    }

    const controls = await updateClientControlConfig(clientId, {
      forceLogoutBefore: Date.now(),
    });
    const isVirtualPrimary = clientId === PRIMARY_VIRTUAL_CLIENT_ID;
    if (!isVirtualPrimary) {
      evictClientPrismaPool(clientId);
      invalidateSettingsCache(clientId);
    }

    const clientName = await resolveClientLabel(clientId);
    await recordPlatformAdminActivity({
      actorEmail: admin.email,
      actorName: admin.name,
      targetClientId: isVirtualPrimary ? null : clientId,
      targetClientName: clientName,
      action: "CLIENT_FORCE_LOGOUT",
      summary: "Forced logout of all active owner sessions",
    });

    if (isControlDbConfigured() && !isVirtualPrimary) {
      await getControlPrisma()
        .platformAuditLog.create({
          data: {
            platformAdminId: admin.id,
            targetClientId: clientId,
            action: "CLIENT_ACTIVATED",
            metadata: { event: "FORCE_LOGOUT_ALL_SESSIONS", forceLogoutBefore: controls.forceLogoutBefore },
            ipAddress: ip,
          },
        })
        .catch(() => {});
    }

    revalidatePath("/platform-admin");
    return { ok: true, controls, message: "All active sessions for this client have been invalidated." };
  } catch (error) {
    return actionError("forceLogoutClientSessionsAction", error, "Could not invalidate active sessions.");
  }
}

export async function updateClientModulePresetsAction(
  clientId: string,
  input: {
    enableThavanai: boolean;
    enableMonthlyVatti: boolean;
    enableWeeklyRunVati: boolean;
    smartVoiceEnabled?: boolean;
    enableCapitalLedger: boolean;
    runVatiFlexibleDays: boolean;
    tamilHelperLabels?: boolean;
    enableOfflineMode?: boolean;
    allowedRunVatiFrequencies: RunVatiFrequency[];
    defaultInterestRate: string;
    quickFillAmounts: number[];
  },
): Promise<ActionResult & { controls?: ClientControlConfig }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    if (clientId === DEMO_VIRTUAL_CLIENT_ID) {
      return { ok: false, message: "Demo sandbox keeps all standard loan modules enabled." };
    }

    const parsed = modulePresetsSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, message: "Check the module settings.", fieldErrors: fieldErrorsFromZod(parsed.error) };
    }

    const isVirtualPrimary = clientId === PRIMARY_VIRTUAL_CLIENT_ID;

    if (!isVirtualPrimary) {
      const control = getControlPrisma();
      await control.$transaction([
        control.client.update({
          where: { id: clientId },
          data: {
            enableThavanai: parsed.data.enableThavanai,
            enableMonthlyVatti: parsed.data.enableMonthlyVatti,
            enableWeeklyRunVati: parsed.data.enableWeeklyRunVati,
            ...(parsed.data.smartVoiceEnabled !== undefined
              ? { smartVoiceEnabled: parsed.data.smartVoiceEnabled }
              : {}),
          },
        }),
        control.platformAuditLog.create({
          data: {
            platformAdminId: admin.id,
            targetClientId: clientId,
            action: "CLIENT_FEATURES_UPDATED",
            metadata: parsed.data,
            ipAddress: ip,
          },
        }),
      ]);
      evictClientPrismaPool(clientId);
      invalidateSettingsCache(clientId);
    }

    const previousControl =
      parsed.data.enableOfflineMode !== undefined ? await getClientControlConfig(clientId) : null;

    const controls = await updateClientControlConfig(clientId, {
      ...(isVirtualPrimary
        ? {
            enableThavanai: parsed.data.enableThavanai,
            enableMonthlyVatti: parsed.data.enableMonthlyVatti,
            enableWeeklyRunVati: parsed.data.enableWeeklyRunVati,
            ...(parsed.data.smartVoiceEnabled !== undefined
              ? { smartVoiceEnabled: parsed.data.smartVoiceEnabled }
              : {}),
          }
        : {}),
      enableCapitalLedger: parsed.data.enableCapitalLedger,
      runVatiFlexibleDays: parsed.data.runVatiFlexibleDays,
      ...(parsed.data.tamilHelperLabels !== undefined
        ? { tamilHelperLabels: parsed.data.tamilHelperLabels }
        : {}),
      ...(parsed.data.enableOfflineMode !== undefined
        ? { enableOfflineMode: parsed.data.enableOfflineMode }
        : {}),
      allowedRunVatiFrequencies: parsed.data.allowedRunVatiFrequencies,
      defaultInterestRate: Number(parsed.data.defaultInterestRate).toFixed(2),
      quickFillAmounts: parsed.data.quickFillAmounts,
    });

    if (parsed.data.enableOfflineMode !== undefined && previousControl) {
      await recordOfflineModeAudit({
        clientId,
        actorId: admin.id,
        actorEmail: admin.email,
        actorName: admin.name,
        previousValue: previousControl.enableOfflineMode,
        nextValue: controls.enableOfflineMode,
        ipAddress: ip,
      });
    }

    const clientName = await resolveClientLabel(clientId);
    await recordPlatformAdminActivity({
      actorEmail: admin.email,
      actorName: admin.name,
      targetClientId: isVirtualPrimary ? null : clientId,
      targetClientName: clientName,
      action: "CLIENT_MODULES_UPDATED",
      summary: `Modules updated (FundAndPartners=${controls.enableCapitalLedger ? "ON" : "OFF"}, OfflineMode=${controls.enableOfflineMode ? "ON" : "OFF"}, RunVati=${controls.allowedRunVatiFrequencies.join("/")}, RunVatiFlexibleDays=${controls.runVatiFlexibleDays ? "ON" : "OFF"})`,
    });

    revalidatePath("/platform-admin");
    revalidatePath("/fund-partners");
    revalidatePath("/dashboard");
    revalidatePath("/collections");
    revalidatePath("/loans");
    revalidatePath("/loans/new");
    revalidatePath("/customers");
    revalidatePath("/customers/new");
    if (!isVirtualPrimary) {
      revalidatePath(`/platform-admin/clients/${clientId}`);
    }
    return { ok: true, controls, message: "Loan modules & Run Vati presets saved." };
  } catch (error) {
    return actionError("updateClientModulePresetsAction", error, "Could not update loan modules.");
  }
}

export async function toggleClientSmartVoiceAction(
  clientId: string,
  smartVoiceEnabled: boolean,
): Promise<ActionResult & { smartVoiceEnabled?: boolean }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }

    const res = await setClientSmartVoiceEnabled(clientId, Boolean(smartVoiceEnabled), admin, ip);
    if (!res.ok) {
      return { ok: false, message: res.message };
    }

    revalidatePath("/platform-admin");
    revalidatePath("/platform-admin/clients");
    revalidatePath(`/platform-admin/clients/${clientId}`);
    revalidatePath("/dashboard");
    revalidatePath("/loans");

    return {
      ok: true,
      smartVoiceEnabled: res.smartVoiceEnabled,
      message: `Smart Voice turned ${res.smartVoiceEnabled ? "ON" : "OFF"} for ${res.clientName}.`,
    };
  } catch (error) {
    return actionError("toggleClientSmartVoiceAction", error, "Could not update Smart Voice toggle.");
  }
}

export async function testClientDbUrlAction(
  clientId: string,
  databaseUrl: string,
): Promise<{ ok: boolean; message: string; latencyMs?: number; maskedHost?: string }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many connection tests. Please wait a moment and try again." };
    }
    if (clientId === DEMO_VIRTUAL_CLIENT_ID) {
      return { ok: false, message: "Demo DB URL is managed via environment variables." };
    }

    const parsed = dbUrlInputSchema.safeParse({ databaseUrl });
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Enter a valid PostgreSQL connection URL." };
    }

    return await testClientDatabaseConnection(clientId, parsed.data.databaseUrl);
  } catch (error) {
    return actionError("testClientDbUrlAction", error, "Connection test failed. Verify hostname, SSL, and credentials.");
  }
}

export async function saveRotatedClientDbUrlAction(
  clientId: string,
  databaseUrl: string,
): Promise<{ ok: boolean; message: string; maskedUrl?: string; lastDbRotatedAt?: string }> {
  try {
    const admin = await requirePlatformAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("platform-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    if (clientId === DEMO_VIRTUAL_CLIENT_ID) {
      return { ok: false, message: "Demo DB URL is managed via environment variables." };
    }

    const parsed = dbUrlInputSchema.safeParse({ databaseUrl });
    if (!parsed.success) {
      return { ok: false, message: parsed.error.issues[0]?.message ?? "Enter a valid PostgreSQL connection URL." };
    }

    const res = await rotateClientDatabaseUrl(clientId, parsed.data.databaseUrl, admin, ip);
    if (res.ok) {
      revalidatePath("/platform-admin");
      revalidatePath(`/platform-admin/clients/${clientId}`);
    }
    return res;
  } catch (error) {
    return actionError("saveRotatedClientDbUrlAction", error, "Could not rotate client database URL.");
  }
}
