import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { sessionFingerprint } from "@/lib/session-epoch";
import { prisma } from "@/lib/db";
import { getControlPrisma, isControlDbConfigured } from "@/lib/control-db";
import { getActiveClientMetadata } from "@/lib/client-db-manager";
import {
  DemoUnavailableError,
  DatabaseUnavailableError,
  isDatabaseUnavailableError,
  isDemoUnavailableError,
  isTenantUnavailableError,
  logServerError,
} from "@/lib/errors";
import { setDbContext } from "@/lib/db-context";
import { isDemoSessionActive } from "@/lib/demo/demo-engine";
import { getClientControlConfig, PRIMARY_VIRTUAL_CLIENT_ID } from "@/lib/platform-control";
import type { AppUserRole } from "@/types/next-auth";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role?: AppUserRole;
  clientId?: string;
  isDemo?: boolean;
  demoSessionId?: string;
}

export interface PlatformAdminUser {
  id: string;
  email: string;
  name: string;
}

interface PlatformAdminCacheEntry {
  id: string;
  emailNormalized: string;
  name: string;
  passwordHash: string;
  isActive: boolean;
  cachedAt: number;
}

const PLATFORM_ADMIN_TTL_MS = 15_000;
const globalForAuthCache = globalThis as unknown as {
  platformAdminCache?: Map<string, PlatformAdminCacheEntry>;
};
const platformAdminCache = globalForAuthCache.platformAdminCache ?? new Map<string, PlatformAdminCacheEntry>();
globalForAuthCache.platformAdminCache = platformAdminCache;

export function evictPlatformAdminCache(platformAdminId?: string): void {
  if (platformAdminId) {
    platformAdminCache.delete(platformAdminId);
  } else {
    platformAdminCache.clear();
  }
}

const getRequestSession = cache(async () => auth());

export const resolvePlatformAdmin = cache(async (): Promise<PlatformAdminUser | null> => {
  if (!isControlDbConfigured()) return null;

  let session = null;
  try {
    session = await getRequestSession();
  } catch (error) {
    if (error instanceof Error && error.message.includes("NEXT_REDIRECT")) throw error;
    logServerError("auth-guard.resolvePlatformAdmin.session", error);
    return null;
  }

  if (!session?.user?.id || session.user.role !== "PLATFORM_ADMIN") {
    return null;
  }

  try {
    const canCache = process.env.NODE_ENV !== "test";
    const cached = canCache ? platformAdminCache.get(session.user.id) : undefined;
    let admin:
      | { id: string; emailNormalized: string; name: string; passwordHash: string; isActive: boolean }
      | undefined;

    if (cached && Date.now() - cached.cachedAt < PLATFORM_ADMIN_TTL_MS) {
      admin = cached;
    } else {
      const control = getControlPrisma();
      const row = await control.platformAdmin.findUnique({
        where: { id: session.user.id },
        select: { id: true, emailNormalized: true, name: true, passwordHash: true, isActive: true },
      });
      if (row) {
        admin = row;
        if (canCache) {
          if (platformAdminCache.size >= 50) platformAdminCache.clear();
          platformAdminCache.set(row.id, { ...row, cachedAt: Date.now() });
        }
      }
    }
    if (!admin || !admin.isActive) return null;

    if (session.user.sessionEpoch && session.user.sessionEpoch !== sessionFingerprint(admin.passwordHash)) {
      return null;
    }

    return {
      id: admin.id,
      email: admin.emailNormalized,
      name: admin.name,
    };
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      throw new DatabaseUnavailableError("Platform Control DB unavailable.", error);
    }
    logServerError("auth-guard.resolvePlatformAdmin.lookup", error);
    return null;
  }
});

export async function requirePlatformAdmin(): Promise<PlatformAdminUser> {
  let session = null;
  try {
    session = await getRequestSession();
  } catch {
    redirect("/login");
  }

  // Client Owners / Demo Guests / Legacy Admins cannot access Platform Admin routes
  if (session?.user && session.user.role !== "PLATFORM_ADMIN") {
    redirect("/dashboard");
  }

  let platformAdmin: PlatformAdminUser | null = null;
  try {
    platformAdmin = await resolvePlatformAdmin();
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      redirect("/login?error=db_unavailable");
    }
    throw error;
  }

  if (!platformAdmin) {
    redirect("/login");
  }
  return platformAdmin;
}

export async function getApiPlatformAdmin(): Promise<PlatformAdminUser | null> {
  try {
    return await resolvePlatformAdmin();
  } catch (error) {
    if (isDatabaseUnavailableError(error)) throw error;
    logServerError("auth-guard.getApiPlatformAdmin", error);
    return null;
  }
}

export const resolveActiveAdmin = cache(async (): Promise<AdminUser | null> => {
  let session = null;
  try {
    session = await getRequestSession();
  } catch (error) {
    if (error instanceof Error && error.message.includes("NEXT_REDIRECT")) {
      throw error;
    }
    logServerError("auth-guard.resolveActiveAdmin.session", error);
    return null;
  }

  const userId = session?.user?.id;
  if (!userId) return null;

  // Platform Admins do not operate client business pages via client guard
  if (session?.user?.role === "PLATFORM_ADMIN") {
    return null;
  }

  // Fail closed on role/context mismatches (prevent tenant downgrade/escape)
  if (session?.user?.role === "CLIENT_OWNER" && !session.user.clientId) {
    return null;
  }
  if (session?.user?.role === "DEMO_GUEST" && !session.user.isDemo) {
    return null;
  }

  // Demo user session handling: strictly isolated from production DB (fail-closed)
  if (session?.user?.isDemo) {
    const sessionId = session.user.demoSessionId;
    let active = false;
    try {
      active = Boolean(sessionId) && (await isDemoSessionActive(sessionId!));
    } catch (error) {
      logServerError("auth-guard.resolveActiveAdmin.demoCheck", error);
      // A transient demo DB/WebSocket failure must not crash the page: drop the
      // stale demo cookie and route the user to the demo-unavailable banner.
      try {
        const { cookies } = await import("next/headers");
        const cookieStore = await cookies();
        cookieStore.delete("siva_demo_session");
        cookieStore.delete("authjs.session-token");
        cookieStore.delete("__Secure-authjs.session-token");
      } catch {}
      throw new DemoUnavailableError("Demo session is unavailable right now.", error);
    }
    if (!sessionId) {
      return null;
    }
    if (!active) {
      try {
        const { cookies } = await import("next/headers");
        const cookieStore = await cookies();
        cookieStore.delete("siva_demo_session");
        cookieStore.delete("authjs.session-token");
        cookieStore.delete("__Secure-authjs.session-token");
      } catch {}
      // Route to the login page's demo-unavailable banner instead of a 500 page.
      throw new DemoUnavailableError("Demo session has expired. Start a new demo.");
    }
    try {
      const { cookies } = await import("next/headers");
      const cookieStore = await cookies();
      if (!cookieStore.has("siva_demo_session")) {
        cookieStore.set("siva_demo_session", sessionId, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: 8 * 60 * 60,
        });
      }
    } catch {}
    setDbContext({ isDemo: true, demoSessionId: sessionId });
    return {
      id: userId,
      email: session.user.email ?? "demo@thavanai.local",
      name: session.user.name ?? "Demo Administrator",
      role: "DEMO_GUEST",
      isDemo: true,
      demoSessionId: sessionId,
    };
  }

  // Multi-tenant Client Owner session handling
  if (session?.user?.clientId) {
    const clientId = session.user.clientId;
    try {
      await getActiveClientMetadata(clientId);
      setDbContext({ isDemo: false, clientId });
      const admin = await prisma.admin.findUnique({
        where: { id: userId },
        select: { id: true, email: true, name: true, passwordHash: true },
      });
      if (!admin) return null;

      if (session.user.sessionEpoch && session.user.sessionEpoch !== sessionFingerprint(admin.passwordHash)) {
        return null;
      }

      const clientControl = await getClientControlConfig(clientId);
      if (
        clientControl.forceLogoutBefore &&
        (!session.user.sessionIssuedAt || session.user.sessionIssuedAt < clientControl.forceLogoutBefore)
      ) {
        return null;
      }

      return {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: "CLIENT_OWNER",
        clientId,
        isDemo: false,
      };
    } catch (error) {
      if (isTenantUnavailableError(error)) {
        throw error;
      }
      if (isDatabaseUnavailableError(error)) {
        throw new DatabaseUnavailableError("Database temporarily unavailable while verifying client session.", error);
      }
      logServerError("auth-guard.resolveActiveAdmin.clientLookup", error);
      return null;
    }
  }

  // Legacy single-tenant admin session handling
  setDbContext({ isDemo: false });
  try {
    const admin = await prisma.admin.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, passwordHash: true },
    });
    if (!admin) return null;

    if (session?.user?.sessionEpoch && session.user.sessionEpoch !== sessionFingerprint(admin.passwordHash)) {
      return null;
    }

    const primaryControl = await getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID);
    if (
      primaryControl.forceLogoutBefore &&
      (!session?.user?.sessionIssuedAt || session.user.sessionIssuedAt < primaryControl.forceLogoutBefore)
    ) {
      return null;
    }

    return {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: "LEGACY_ADMIN",
      isDemo: false,
    };
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      throw new DatabaseUnavailableError("Database temporarily unavailable while verifying session.", error);
    }
    logServerError("auth-guard.resolveActiveAdmin.adminLookup", error);
    return null;
  }
});

export async function requireAdmin(): Promise<AdminUser> {
  let session = null;
  try {
    session = await getRequestSession();
  } catch {}
  if (session?.user?.role === "PLATFORM_ADMIN") {
    redirect("/platform-admin");
  }

  let admin: AdminUser | null = null;
  try {
    admin = await resolveActiveAdmin();
  } catch (error) {
    if (isDemoUnavailableError(error)) {
      logServerError("auth-guard.requireAdmin.demoUnavailable", error);
      redirect("/login?error=demo_unavailable");
    }
    if (isTenantUnavailableError(error)) {
      logServerError("auth-guard.requireAdmin.tenantUnavailable", error);
      redirect("/login?error=account_suspended");
    }
    if (isDatabaseUnavailableError(error)) {
      logServerError("auth-guard.requireAdmin.dbUnavailable", error);
      redirect("/login?error=db_unavailable");
    }
    throw error;
  }
  if (!admin) {
    redirect("/login");
  }
  return admin;
}

export async function getApiAdmin(): Promise<AdminUser | null> {
  try {
    return await resolveActiveAdmin();
  } catch (error) {
    if (isDatabaseUnavailableError(error) || isDemoUnavailableError(error) || isTenantUnavailableError(error)) {
      throw error;
    }
    logServerError("auth-guard.getApiAdmin", error);
    return null;
  }
}
