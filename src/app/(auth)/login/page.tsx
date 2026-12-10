import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { AnimatedBrandLogo } from "@/components/shared/animated-brand-logo";
import { BotanicalAmbientBg } from "@/components/shared/botanical-ambient-bg";
import { resolveActiveAdmin, resolvePlatformAdmin } from "@/lib/auth-guard";
import { LoginForm } from "@/components/forms/login-form";
import { TryDemoButton } from "@/components/forms/try-demo-button";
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
    <div className="relative min-h-dvh max-h-dvh w-full overflow-hidden bg-[#F6FBF7] dark:bg-[#051F20] md:max-h-none md:min-h-screen">
      {/* Desktop Continuous Top-to-Bottom Organic Cloud Seam Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-0 hidden w-[68%] md:block"
      >
        {/* Soft Mint Mist Back Cloud Layer (with slight feather blur) */}
        <svg
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-55 blur-[2px] dark:opacity-20"
        >
          <defs>
            <linearGradient id="cloudMintMist" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#DAF1DE" />
              <stop offset="100%" stopColor="#8EB69B" />
            </linearGradient>
          </defs>
          <path
            d="M 0,0 L 890,0 C 960,110 850,210 925,330 C 995,440 875,550 935,670 C 985,780 860,890 920,1000 L 0,1000 Z"
            fill="url(#cloudMintMist)"
          />
        </svg>

        {/* Sage Emerald Middle Cloud Layer & Deep Forest Emerald Front Layer */}
        <svg
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="cloudForestPrimary" x1="0%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stopColor="#051F20" />
              <stop offset="55%" stopColor="#0B2B26" />
              <stop offset="100%" stopColor="#163832" />
            </linearGradient>
          </defs>

          {/* Middle Cloud Layer (Sage Emerald) */}
          <path
            d="M 0,0 L 820,0 C 760,130 895,240 815,370 C 745,485 905,600 825,730 C 760,840 890,920 840,1000 L 0,1000 Z"
            fill="#235347"
            fillOpacity="0.8"
          />

          {/* Front Primary Forest Layer (Deep Forest Emerald) */}
          <path
            d="M 0,0 L 745,0 C 825,125 695,250 775,390 C 845,515 705,640 785,780 C 835,870 725,945 770,1000 L 0,1000 Z"
            fill="url(#cloudForestPrimary)"
          />
        </svg>

        {/* Atmospheric Radial Mist Clouds Along the Organic Contour */}
        <div className="absolute left-[75%] top-[10%] h-64 w-64 -translate-x-1/2 rounded-full bg-[#8EB69B]/20 blur-3xl" />
        <div className="absolute left-[80%] top-[44%] h-72 w-72 -translate-x-1/2 rounded-full bg-[#8EB69B]/20 blur-3xl" />
        <div className="absolute left-[76%] bottom-[10%] h-64 w-64 -translate-x-1/2 rounded-full bg-[#8EB69B]/20 blur-3xl" />

        {/* Ambient Botanical Silhouettes softly framed on the deep forest side */}
        <div className="absolute inset-y-0 left-0 w-[72%] overflow-hidden">
          <BotanicalAmbientBg variant="dark" />
        </div>
      </div>

      {/* Mobile Ambient Botanical Backdrop */}
      <div className="md:hidden">
        <BotanicalAmbientBg variant="light" />
      </div>

      {/* Foreground Split Grid */}
      <div className="relative z-10 grid min-h-dvh md:min-h-screen md:grid-cols-12">
        {/* Desktop Left Minimal Centered Showcase Panel (Transparent over Forest Clouds) */}
        <div className="relative hidden bg-transparent p-10 md:col-span-7 md:flex md:flex-col md:items-center md:justify-center lg:p-14">
          <div className="flex flex-col items-center text-center">
            <AnimatedBrandLogo size="lg" />
            <h1 className="mt-6 text-3xl font-bold tracking-tight text-[#DAF1DE]">
              ThaiNova Technologies
            </h1>
            <p className="mt-3 max-w-md text-center text-sm leading-relaxed text-[#8EB69B]">
              Smart Lending &amp; Collection Register — Manage Thavanai, Vatti, customer ledgers, receipts, and daily collections in one secure workspace.
            </p>
          </div>
        </div>

        {/* Right Botanical-Wave Login Panel (Transparent over Unified Canvas) */}
        <div className="relative flex min-h-dvh max-h-dvh flex-col items-center justify-center bg-transparent px-4 py-3 md:col-span-5 md:max-h-none md:min-h-screen md:px-6 md:py-8">
          <div className="pointer-events-none absolute inset-0 hidden md:block">
            <BotanicalAmbientBg variant="light" />
          </div>
          <div className="relative z-10 w-full max-w-md">
          {/* Mobile Only Centered Animated Crest */}
          <div className="mb-2 flex justify-center md:hidden">
            <AnimatedBrandLogo size="md" className="h-20 w-20" />
          </div>

          {/* Botanical-Wave Login Card */}
          <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[#8EB69B]/35 bg-white/85 shadow-xl backdrop-blur-md dark:bg-[#0B2B26]/85">
            {/* Top Curved Botanical Wave Header */}
            <div className="relative h-16 overflow-hidden bg-linear-to-br from-[#051F20] via-[#163832] to-[#235347] md:h-28">
              <svg
                aria-hidden="true"
                viewBox="0 0 240 160"
                className="pointer-events-none absolute -right-4 -top-4 h-24 w-36 text-[#8EB69B]/15 md:h-36 md:w-48"
                fill="currentColor"
              >
                <path d="M196 14C132 16 80 54 62 122c56-6 112-44 134-108ZM40 132c10-44 42-76 86-86-10 44-42 76-86 86Z" />
              </svg>
              <svg
                aria-hidden="true"
                viewBox="0 0 180 120"
                className="pointer-events-none absolute -left-6 top-1 h-20 w-28 text-[#DAF1DE]/10 md:top-2 md:h-28 md:w-40"
                fill="currentColor"
              >
                <path d="M18 102C22 52 60 18 122 14c-12 48-50 82-104 88Z" />
              </svg>

              {/* Organic Bottom Wave Cutout */}
              <svg
                aria-hidden="true"
                viewBox="0 0 1440 120"
                preserveAspectRatio="none"
                className="absolute bottom-0 left-0 h-7 w-full fill-white/95 dark:fill-[#0B2B26]/95 md:h-11"
              >
                <path d="M0,48 C280,115 580,5 940,56 C1180,90 1330,68 1440,36 L1440,120 L0,120 Z" />
              </svg>
            </div>

            {/* Card Body */}
            <div className="px-5 pb-4 pt-3 md:px-7 md:pb-6 md:pt-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-[#163832] dark:text-[#DAF1DE] md:text-2xl">
                    Welcome back
                  </h2>
                  <p className="mt-0.5 text-xs font-medium text-[#4A6B5D] dark:text-[#8EB69B]">
                    login to your account
                  </p>
                </div>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 48 48"
                  className="mt-0.5 h-8 w-8 shrink-0 text-[#235347]/80 dark:text-[#8EB69B]/80 md:h-9 md:w-9"
                  fill="none"
                >
                  <path
                    d="M39 9C24 10 13 20 11 36c16-2 26-13 28-27Z"
                    fill="currentColor"
                    fillOpacity="0.16"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M11 36c6-7 13-13 21-17"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              {isDbUnavailable || isDemoUnavailable || isAccountSuspended ? (
                <div
                  role="alert"
                  className="mt-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 md:mt-4 md:py-2.5"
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

              <div className="my-3.5 flex items-center gap-3">
                <span className="h-px flex-1 bg-[#8EB69B]/30" />
                <span className="text-[11px] font-medium text-[#4A6B5D]/80 dark:text-[#8EB69B]/80">
                  or
                </span>
                <span className="h-px flex-1 bg-[#8EB69B]/30" />
              </div>

              <TryDemoButton />

              {/* Footer Attribution inside card */}
              <div className="mt-4 border-t border-[#D3E6D8]/70 pt-3 text-center text-[11px] text-[#4A6B5D] dark:border-[#163832] dark:text-[#8EB69B] md:text-xs">
                Built by{" "}
                <a
                  href="https://thainovatech.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#235347] hover:underline dark:text-[#DAF1DE]"
                >
                  ThaiNova Technologies
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
