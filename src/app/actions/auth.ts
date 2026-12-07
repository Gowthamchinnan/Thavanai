"use server";

import { auth, signIn, signOut } from "@/auth";
import { loginSchema } from "@/lib/validation";
import { sanitizeRedirectPath } from "@/lib/security";
import {
  getErrorCode,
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
  if (!parsed.success) return { error: "Enter a valid login email or identifier and password." };

  try {
    try {
      const { cookies } = await import("next/headers");
      const cookieStore = await cookies();
      if (cookieStore.has("siva_demo_session")) {
        cookieStore.delete("siva_demo_session");
      }
    } catch {}

    const rawCallback = formData.get("callbackUrl");
    const safeRedirect =
      typeof rawCallback === "string" && rawCallback.trim()
        ? sanitizeRedirectPath(rawCallback, "/post-login")
        : "/post-login";

    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: safeRedirect,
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

    const errorCode = getErrorCode(error);
    if (errorCode === "P2021" || errorCode === "P2022") {
      logServerError("loginAction.schema", error);
      return { error: "The database schema is out of date. Please run the pending database migrations and try again." };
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
    logServerError("auth.logoutAction.demoCleanup", err);
  }
  await signOut({ redirectTo: "/login" });
}
