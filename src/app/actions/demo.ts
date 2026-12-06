"use server";

import { cookies } from "next/headers";
import { auth, signIn, signOut } from "@/auth";
import { createDemoSession, cleanupDemoSession, isValidDemoSessionId } from "@/lib/demo/demo-engine";
import { getActionIp } from "@/lib/request-ip";
import { isNextRedirectError, logServerError, toSafeErrorMessage } from "@/lib/errors";

export interface DemoState {
  error?: string;
}

export async function startDemoAction(): Promise<DemoState> {
  try {
    const ip = await getActionIp();
    const session = await createDemoSession(ip);

    const cookieStore = await cookies();
    cookieStore.set("siva_demo_session", session.sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 3600,
    });

    await signIn("demo", {
      demoSessionId: session.sessionId,
      redirectTo: "/dashboard",
    });

    return {};
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }
    logServerError("demo.startDemoAction", error);
    if (error instanceof Error && error.message.includes("DEMO_DATABASE_URL is not configured")) {
      return {
        error: "Demo database is not configured. Please add DEMO_DATABASE_URL in environment settings and redeploy.",
      };
    }
    if (error instanceof Error && error.message.includes("Too many demo sessions created")) {
      return { error: error.message };
    }
    return {
      error: toSafeErrorMessage(error, "Failed to initialize demo environment. Please try again."),
    };
  }
}

export async function exitDemoAction(): Promise<void> {
  const verifiedSessionIds = new Set<string>();
  try {
    const session = await auth();
    if (session?.user?.isDemo && session.user.demoSessionId && isValidDemoSessionId(session.user.demoSessionId)) {
      verifiedSessionIds.add(session.user.demoSessionId);
    }
  } catch (error) {
    logServerError("demo.exitDemoAction.auth", error);
  }

  try {
    const cookieStore = await cookies();
    const cookieSessionId = cookieStore.get("siva_demo_session")?.value;
    if (cookieSessionId && isValidDemoSessionId(cookieSessionId)) {
      verifiedSessionIds.add(cookieSessionId);
    }
    cookieStore.delete("siva_demo_session");
  } catch {}

  for (const sessionId of verifiedSessionIds) {
    await cleanupDemoSession(sessionId).catch(() => {});
  }
  await signOut({ redirectTo: "/login" });
}
