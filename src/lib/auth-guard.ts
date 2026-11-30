import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { sessionFingerprint } from "@/lib/session-epoch";
import { prisma } from "@/lib/db";
import { DatabaseUnavailableError, isDatabaseUnavailableError } from "@/lib/errors";
import { setDbContext } from "@/lib/db-context";
import { isDemoSessionActive } from "@/lib/demo/demo-engine";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  isDemo?: boolean;
  demoSessionId?: string;
}

export const resolveActiveAdmin = cache(async (): Promise<AdminUser | null> => {
  let session = null;
  try {
    session = await auth();
  } catch (error) {
    if (error instanceof Error && error.message.includes("NEXT_REDIRECT")) {
      throw error;
    }
    console.error("Session verification error:", error);
    return null;
  }

  const userId = session?.user?.id;
  if (!userId) return null;

  // Demo user session handling: strictly isolated from production DB
  if (session?.user?.isDemo && session?.user?.demoSessionId) {
    const sessionId = session.user.demoSessionId;
    const active = await isDemoSessionActive(sessionId);
    if (!active) {
      try {
        const { cookies } = await import("next/headers");
        const cookieStore = await cookies();
        cookieStore.delete("siva_demo_session");
        cookieStore.delete("authjs.session-token");
        cookieStore.delete("__Secure-authjs.session-token");
      } catch {}
      return null;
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
          maxAge: 3600,
        });
      }
    } catch {}
    setDbContext({ isDemo: true, demoSessionId: sessionId });
    return {
      id: userId,
      email: session.user.email ?? "demo@thavanai.local",
      name: session.user.name ?? "Demo Administrator",
      isDemo: true,
      demoSessionId: sessionId,
    };
  }

  // Production admin session handling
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

    return {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      isDemo: false,
    };
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      throw new DatabaseUnavailableError("Database temporarily unavailable while verifying session.", error);
    }
    console.error("Admin lookup error:", error);
    return null;
  }
});

export async function requireAdmin(): Promise<AdminUser> {
  let admin: AdminUser | null = null;
  try {
    admin = await resolveActiveAdmin();
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      console.warn("[auth-guard] Database unavailable during requireAdmin:", error instanceof Error ? error.message : error);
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
    if (isDatabaseUnavailableError(error)) {
      throw error;
    }
    console.error("getApiAdmin error:", error);
    return null;
  }
}
