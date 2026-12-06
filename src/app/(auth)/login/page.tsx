import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AlertCircle, CalendarCheck2, FileSpreadsheet, ShieldCheck, Users } from "lucide-react";
import { BrandLogo } from "@/components/shared/brand-logo";
import { resolveActiveAdmin, resolvePlatformAdmin } from "@/lib/auth-guard";
import { LoginForm } from "@/components/forms/login-form";
import { TryDemoButton } from "@/components/forms/try-demo-button";
import { APP_NAME } from "@/lib/constants";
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

  const isDbUnavailable = resolvedParams?.error === "db_unavailable";
  const isDemoUnavailable = resolvedParams?.error === "demo_unavailable";
  const isAccountSuspended = resolvedParams?.error === "account_suspended";

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.15fr_0.85fr]">
      {/* Left Brand & Overview Panel */}
      <div className="hidden bg-sidebar p-10 text-sidebar-foreground lg:flex lg:flex-col lg:justify-between xl:p-12">
        <div className="space-y-8">
          <div className="flex items-center gap-3">
            <BrandLogo size="lg" className="h-11 w-11 rounded-xl" priority />
            <div>
              <p className="text-base font-semibold text-white">{APP_NAME}</p>
              <p className="text-xs text-sidebar-muted">Personal Loan &amp; Collection Register</p>
            </div>
          </div>

          <div className="max-w-xl">
            <h1 className="text-3xl font-semibold leading-snug tracking-tight text-white xl:text-4xl">
              Simple loan and collection tracking for everyday lending.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-sidebar-foreground/85">
              Keep every customer record, repayment schedule, cash collection, and receipt organized in one clear register.
            </p>
          </div>

          {/* Core Features */}
          <div className="grid max-w-xl gap-3 sm:grid-cols-3">
            {[
              {
                icon: Users,
                title: "Customers & Loans",
                text: "Manage customer profiles with daily, weekly, or monthly loan schedules.",
              },
              {
                icon: CalendarCheck2,
                title: "Daily Collections",
                text: "Record cash and other manual payments, and monitor pending or overdue dues.",
              },
              {
                icon: FileSpreadsheet,
                title: "Receipts & Reports",
                text: "Create PDF receipts and statements, share on WhatsApp, and export Excel files.",
              },
            ].map((item) => (
              <div key={item.title} className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                <item.icon className="h-4 w-4 text-teal-300" />
                <p className="mt-2 text-xs font-semibold text-white">{item.title}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-sidebar-muted">{item.text}</p>
              </div>
            ))}
          </div>

          {/* How it works */}
          <div className="max-w-xl rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">How it works</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3 text-xs">
              <div>
                <p className="font-semibold text-white">1. Add Customer</p>
                <p className="mt-0.5 text-[11px] text-sidebar-muted">Save customer name, mobile number, and address.</p>
              </div>
              <div>
                <p className="font-semibold text-white">2. Create Loan</p>
                <p className="mt-0.5 text-[11px] text-sidebar-muted">Set Thavanai installments or Vatti interest terms.</p>
              </div>
              <div>
                <p className="font-semibold text-white">3. Record &amp; Share</p>
                <p className="mt-0.5 text-[11px] text-sidebar-muted">Enter each collection and share receipts instantly.</p>
              </div>
            </div>
          </div>

          {/* Privacy & Security */}
          <div className="flex max-w-xl items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-300" />
            <div>
              <p className="text-xs font-semibold text-white">Private &amp; Auditable</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-sidebar-muted">
                Single-lender access with encrypted sessions, sign-in rate limiting, and a complete correction history.
              </p>
            </div>
          </div>
        </div>

        <footer className="border-t border-white/10 pt-4 text-[11px] text-sidebar-muted">
          {APP_NAME} is a manual bookkeeping and collection management tool. All entries are recorded by the lender; no online payment processing or automatic bank sync is connected.
        </footer>
      </div>

      {/* Right Sign-In & Demo Panel */}
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 sm:px-6">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <BrandLogo size="md" className="h-10 w-10 rounded-xl" priority />
            <div>
              <p className="text-base font-semibold">{APP_NAME}</p>
              <p className="text-xs text-muted-foreground">Personal Loan &amp; Collection Register</p>
            </div>
          </div>

          <div className="card-surface p-6 sm:p-8">
            <h2 className="text-xl font-semibold tracking-tight">Administrator Sign In</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Sign in to manage your customers, loans, and daily collections.
            </p>

            {isDbUnavailable || isDemoUnavailable || isAccountSuspended ? (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  {isAccountSuspended
                    ? "Your business workspace is inactive or suspended. Contact your Platform Administrator."
                    : isDemoUnavailable
                      ? "Your demo session is unavailable or has expired. Start a new demo or sign in below."
                      : "Database connection is waking up. Please try signing in again."}
                </span>
              </div>
            ) : null}

            <LoginForm />

            <div className="mt-6 border-t border-border/60 pt-5">
              <div className="relative mb-4 flex items-center justify-center">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-border/60" />
                </div>
                <span className="relative bg-card px-3 text-[11px] uppercase tracking-wider text-muted-foreground">
                  Or preview with sample data
                </span>
              </div>
              <TryDemoButton />
              <p className="mt-2.5 text-center text-xs text-muted-foreground">
                Try all features in a separate sample workspace without affecting live data.
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-2 text-center text-xs text-muted-foreground">
            <p>Private single-lender access. Sign-in attempts are protected against misuse.</p>
            <p className="lg:hidden">
              Manual bookkeeping and collection tracking only. No online payment processing.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
