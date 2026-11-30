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
    return {
      error: error instanceof Error ? error.message : "Failed to initialize demo environment.",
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
