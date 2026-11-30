"use server";

import { cookies } from "next/headers";
import { signIn, signOut } from "@/auth";
import { createDemoSession, cleanupDemoSession } from "@/lib/demo/demo-engine";
import { getActionIp } from "@/lib/request-ip";
import { isNextRedirectError } from "@/lib/errors";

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
    console.error("[demo] Failed to start demo session:", error);
    let message = "Failed to initialize demo environment.";
    if (error instanceof Error) {
      if (error.message.includes("DEMO_DATABASE_URL is not configured")) {
        message = "Demo database is not configured. Please add DEMO_DATABASE_URL in Vercel Settings (Environment Variables) and redeploy.";
      } else {
        message = error.message;
      }
    }
    return {
      error: message,
    };
  }
}

export async function exitDemoAction(sessionId?: string): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete("siva_demo_session");
  } catch {}

  if (sessionId) {
    await cleanupDemoSession(sessionId).catch(() => {});
  }
  await signOut({ redirectTo: "/login" });
}
