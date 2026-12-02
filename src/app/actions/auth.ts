"use server";

import { auth, signIn, signOut } from "@/auth";
import { loginSchema } from "@/lib/validation";
import {
  isDatabaseUnavailableError,
  isLoginRateLimitError,
  isNextRedirectError,
  logServerError,
} from "@/lib/errors";

export interface LoginState {
  error?: string;
}

function isInvalidCredentialsError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; type?: unknown; code?: unknown; message?: unknown };
  if (candidate.name === "CredentialsSignin" || candidate.name === "SignInError") return true;
  if (candidate.type === "CredentialsSignin" || candidate.code === "credentials") return true;
  return typeof candidate.message === "string" && candidate.message.includes("#credentialssignin");
}

export async function loginAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: "Enter a valid email address and password." };

  try {
    try {
      const { cookies } = await import("next/headers");
      const cookieStore = await cookies();
      if (cookieStore.has("siva_demo_session")) {
        cookieStore.delete("siva_demo_session");
      }
    } catch {}

    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
  } catch (error) {
    if (isNextRedirectError(error)) {
      throw error;
    }

    if (isDatabaseUnavailableError(error)) {
      logServerError("loginAction.database", error);
      return { error: "The database is temporarily unavailable. Please try again in a moment." };
    }

    if (isLoginRateLimitError(error)) {
      return { error: "Too many failed attempts. Please wait 15 minutes and try again." };
    }

    if (isInvalidCredentialsError(error)) {
      return { error: "Invalid email or password." };
    }

    logServerError("loginAction", error);
    const detail =
      process.env.NODE_ENV === "development" && error instanceof Error ? ` (${error.message.slice(0, 120)})` : "";
    return { error: `Sign-in failed due to a server error. Please try again.${detail}` };
  }
  return {};
}

export async function logoutAction(): Promise<void> {
  try {
    const { cookies } = await import("next/headers");
    const cookieStore = await cookies();
    const demoId = cookieStore.get("siva_demo_session")?.value;
    if (demoId) {
      cookieStore.delete("siva_demo_session");
      const { cleanupDemoSession } = await import("@/lib/demo/demo-engine");
      await cleanupDemoSession(demoId).catch(() => {});
    } else {
      const session = await auth();
      if (session?.user?.isDemo && session?.user?.demoSessionId) {
        const { cleanupDemoSession } = await import("@/lib/demo/demo-engine");
        await cleanupDemoSession(session.user.demoSessionId).catch(() => {});
      }
    }
  } catch (err) {
    console.warn("[auth] Failed to cleanup demo session during logout:", err);
  }
  await signOut({ redirectTo: "/login" });
}
