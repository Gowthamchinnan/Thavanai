"use server";

import { signIn, signOut } from "@/auth";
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
  await signOut({ redirectTo: "/login" });
}
