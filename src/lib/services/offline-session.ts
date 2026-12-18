import { auth } from "@/auth";
import { getActiveClientMetadata } from "@/lib/client-db-manager";
import { getControlPrisma, isControlDbConfigured } from "@/lib/control-db";
import { prisma } from "@/lib/db";
import { runWithDbContext } from "@/lib/db-context";
import { isDemoSessionActive } from "@/lib/demo/demo-engine";
import { isDatabaseUnavailableError, isTenantUnavailableError, toSafeErrorMessage } from "@/lib/errors";
import { verifyPassword } from "@/lib/password";
import { getClientControlConfig, PRIMARY_VIRTUAL_CLIENT_ID } from "@/lib/platform-control";
import { sessionFingerprint } from "@/lib/session-epoch";
import type { OfflineSessionValidationResult } from "@/lib/offline/types";

async function wasPasswordChangedSince(params: {
  adminId: string;
  clientId?: string | null;
  sinceIso?: string;
}): Promise<boolean> {
  if (!params.sinceIso) return false;
  const sinceMs = Date.parse(params.sinceIso);
  if (Number.isNaN(sinceMs)) return false;
  const sinceDate = new Date(sinceMs);

  try {
    const tenantPwAudit = await prisma.auditLog.findFirst({
      where: {
        actorId: params.adminId,
        action: "PASSWORD_CHANGED",
        createdAt: { gt: sinceDate },
      },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (tenantPwAudit) return true;
  } catch {
    // Non-fatal fallback
  }

  if (params.clientId && isControlDbConfigured()) {
    try {
      const control = getControlPrisma();
      const resetLogs = await control.platformAuditLog.findMany({
        where: {
          targetClientId: params.clientId,
          action: "CLIENT_ACTIVATED",
          createdAt: { gt: sinceDate },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { metadata: true },
      });
      if (
        resetLogs.some((log) => {
          const meta = log.metadata as { event?: unknown; targetUserId?: unknown } | null;
          return (
            meta?.event === "CLIENT_USER_PASSWORD_RESET" &&
            (!meta.targetUserId || meta.targetUserId === params.adminId)
          );
        })
      ) {
        return true;
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return false;
}

/**
 * Lightweight authenticated server check run before background sync drains pending entries.
 * Never redirects and strictly distinguishes JWT expiry, password reset (sessionEpoch mismatch),
 * admin force-logout, client suspension, maintenance mode, billing hold, and Offline Mode flag state.
 */
export async function validateOfflineSyncSession(options?: {
  lastPinCachedAt?: string;
}): Promise<OfflineSessionValidationResult> {
  const serverTime = new Date().toISOString();

  let session = null;
  try {
    session = await auth();
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return {
        ok: false,
        reasonCode: "TRANSIENT_DB_ERROR",
        errorCode: "TRANSIENT_DB_ERROR",
        offlineEnabled: false,
        invalidatePin: false,
        needsReauth: false,
        message: "Server is temporarily unreachable. Will retry automatically.",
        serverTime,
      };
    }
    return {
      ok: false,
      reasonCode: "EXPIRED_JWT",
      errorCode: "SESSION_INVALID",
      offlineEnabled: false,
      invalidatePin: false,
      needsReauth: true,
      message: "Session expired — please sign in again to sync your pending entries.",
      serverTime,
    };
  }

  const sessionUser = session?.user;
  const userId = sessionUser?.id;
  if (!sessionUser || !userId || sessionUser.role === "PLATFORM_ADMIN") {
    return {
      ok: false,
      reasonCode: "EXPIRED_JWT",
      errorCode: "SESSION_INVALID",
      offlineEnabled: false,
      invalidatePin: false,
      needsReauth: true,
      message: "Session expired — please sign in again to sync your pending entries.",
      serverTime,
    };
  }

  if (sessionUser.isDemo) {
    const demoId = sessionUser.demoSessionId;
    const active = demoId ? await isDemoSessionActive(demoId).catch(() => false) : false;
    if (!active) {
      return {
        ok: false,
        reasonCode: "EXPIRED_JWT",
        errorCode: "SESSION_INVALID",
        offlineEnabled: false,
        invalidatePin: false,
        needsReauth: true,
        message: "Demo session expired — start a new demo or sign in.",
        serverTime,
      };
    }
    return {
      ok: true,
      reasonCode: "OK",
      offlineEnabled: true,
      invalidatePin: false,
      needsReauth: false,
      message: "Demo session verified.",
      serverTime,
    };
  }

  const clientId = sessionUser.clientId;
  const controlScopeId = clientId ?? PRIMARY_VIRTUAL_CLIENT_ID;

  try {
    if (clientId) {
      await getActiveClientMetadata(clientId);
    }

    return await runWithDbContext(
      clientId ? { isDemo: false, clientId } : { isDemo: false },
      async () => {
        const [admin, control] = await Promise.all([
          prisma.admin.findUnique({
            where: { id: userId },
            select: { id: true, passwordHash: true },
          }),
          getClientControlConfig(controlScopeId),
        ]);

        if (!admin) {
          return {
            ok: false,
            reasonCode: "EXPIRED_JWT",
            errorCode: "SESSION_INVALID",
            offlineEnabled: Boolean(control.enableOfflineMode),
            invalidatePin: false,
            needsReauth: true,
            message: "Session expired — please sign in again to sync your pending entries.",
            serverTime,
          };
        }

        if (
          sessionUser.sessionEpoch &&
          sessionUser.sessionEpoch !== sessionFingerprint(admin.passwordHash)
        ) {
          return {
            ok: false,
            reasonCode: "PASSWORD_RESET",
            errorCode: "SESSION_INVALID",
            offlineEnabled: Boolean(control.enableOfflineMode),
            invalidatePin: true,
            needsReauth: true,
            message:
              "Your password was reset — please sign in again to sync your pending entries and set a new offline PIN.",
            serverTime,
          };
        }

        if (
          control.forceLogoutBefore &&
          (!sessionUser.sessionIssuedAt || sessionUser.sessionIssuedAt < control.forceLogoutBefore)
        ) {
          return {
            ok: false,
            reasonCode: "FORCE_LOGOUT",
            errorCode: "SESSION_INVALID",
            offlineEnabled: Boolean(control.enableOfflineMode),
            invalidatePin: false,
            needsReauth: true,
            message:
              "Session signed out by administrator — please sign in again to sync your pending entries.",
            serverTime,
          };
        }

        const pinInvalidatedByReset = await wasPasswordChangedSince({
          adminId: admin.id,
          clientId: clientId ?? null,
          sinceIso: options?.lastPinCachedAt,
        });

        if (control.maintenanceMode) {
          return {
            ok: false,
            reasonCode: "MAINTENANCE_MODE",
            errorCode: "TENANT_NOT_WRITABLE",
            offlineEnabled: Boolean(control.enableOfflineMode),
            invalidatePin: pinInvalidatedByReset,
            needsReauth: false,
            message: control.maintenanceNotice || "Workspace is in maintenance mode. Sync paused cleanly.",
            serverTime,
          };
        }

        if (control.billingHold) {
          return {
            ok: false,
            reasonCode: "BILLING_HOLD",
            errorCode: "TENANT_NOT_WRITABLE",
            offlineEnabled: Boolean(control.enableOfflineMode),
            invalidatePin: pinInvalidatedByReset,
            needsReauth: false,
            message:
              "Workspace is on Billing Hold (Read-Only Mode). Pending entries stay safe until billing is restored.",
            serverTime,
          };
        }

        if (!control.enableOfflineMode) {
          return {
            ok: false,
            reasonCode: "FLAG_DISABLED",
            errorCode: "OFFLINE_MODE_DISABLED",
            offlineEnabled: false,
            invalidatePin: pinInvalidatedByReset,
            needsReauth: false,
            message: "Offline Mode is disabled for this workspace by your Platform Administrator.",
            serverTime,
          };
        }

        return {
          ok: true,
          reasonCode: "OK",
          offlineEnabled: true,
          invalidatePin: pinInvalidatedByReset,
          needsReauth: false,
          message: "Online session verified.",
          serverTime,
        };
      },
    );
  } catch (error) {
    if (isTenantUnavailableError(error)) {
      return {
        ok: false,
        reasonCode: "CLIENT_SUSPENDED",
        errorCode: "SESSION_INVALID",
        offlineEnabled: false,
        invalidatePin: false,
        needsReauth: true,
        message: toSafeErrorMessage(
          error,
          "Workspace is suspended or inactive — please contact your Platform Administrator.",
        ),
        serverTime,
      };
    }
    if (isDatabaseUnavailableError(error)) {
      return {
        ok: false,
        reasonCode: "TRANSIENT_DB_ERROR",
        errorCode: "TRANSIENT_DB_ERROR",
        offlineEnabled: false,
        invalidatePin: false,
        needsReauth: false,
        message: "Database is temporarily unavailable. Will retry automatically.",
        serverTime,
      };
    }
    return {
      ok: false,
      reasonCode: "EXPIRED_JWT",
      errorCode: "SESSION_INVALID",
      offlineEnabled: false,
      invalidatePin: false,
      needsReauth: true,
      message: "Session expired — please sign in again to sync your pending entries.",
      serverTime,
    };
  }
}

export async function verifyOnlinePinSetupAuth(options?: {
  currentPassword?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const validation = await validateOfflineSyncSession();
  if (!validation.ok) {
    return { ok: false, message: validation.message };
  }
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, message: "Sign in online before setting an offline PIN." };
  }
  if (session.user.isDemo || session.user.role === "DEMO_GUEST") {
    return { ok: false, message: "Demo sessions do not use an offline PIN." };
  }

  const passwordInput = options?.currentPassword;
  if (passwordInput && passwordInput.length > 0) {
    const clientId = session.user.clientId;
    const valid = await runWithDbContext(
      clientId ? { isDemo: false, clientId } : { isDemo: false },
      async () => {
        const admin = await prisma.admin.findUnique({
          where: { id: session.user.id },
          select: { passwordHash: true },
        });
        if (!admin) return false;
        return verifyPassword(admin.passwordHash, passwordInput);
      },
    );
    if (!valid) {
      return { ok: false, message: "Account password is incorrect." };
    }
  }

  return { ok: true };
}
