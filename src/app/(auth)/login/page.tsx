import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { resolveActiveAdmin, resolvePlatformAdmin } from "@/lib/auth-guard";
import { LoginExperience } from "@/components/auth/login-experience";
import { logServerError } from "@/lib/errors";

export const metadata: Metadata = { title: "Sign In" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string }>;
}) {
  const resolvedParams = searchParams ? await searchParams : {};
  let activePlatformAdmin = null;
  let activeAdmin = null;

  try {
    activePlatformAdmin = await resolvePlatformAdmin();
    if (!activePlatformAdmin) {
      activeAdmin = await resolveActiveAdmin();
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("NEXT_REDIRECT")) {
      throw error;
    }
    logServerError("loginPage.resolveSession", error);
  }

  if (activePlatformAdmin) {
    redirect("/platform-admin");
  }

  if (activeAdmin) {
    redirect("/dashboard");
  } else {
    try {
      const { cookies } = await import("next/headers");
      const cookieStore = await cookies();
      cookieStore.delete("authjs.session-token");
      cookieStore.delete("__Secure-authjs.session-token");
      cookieStore.delete("siva_demo_session");
    } catch {}
  }

  return (
    <LoginExperience
      dbUnavailable={resolvedParams?.error === "db_unavailable"}
      demoUnavailable={resolvedParams?.error === "demo_unavailable"}
      accountSuspended={resolvedParams?.error === "account_suspended"}
    />
  );
}
