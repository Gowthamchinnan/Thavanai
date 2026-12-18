"use client";

import * as React from "react";
import Image from "next/image";
import { useTheme } from "next-themes";
import { ArrowRight, ArrowUpRight, ChevronLeft, Mail, MessageCircle, X } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import { LoginForm } from "@/components/forms/login-form";
import { TryDemoButton } from "@/components/forms/try-demo-button";

// Placeholders: update with the real support contacts when they change.
const SUPPORT_EMAIL = "gowthamchinnan@gmail.com";
const SUPPORT_WHATSAPP = "https://wa.me/919003480578";

function HelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-full border border-[#072422]/15 bg-[#FAF8F4]/70 px-3.5 py-2 text-sm font-medium text-[#072422]/85 backdrop-blur-md transition-all hover:bg-[#FAF8F4]/95 hover:text-[#072422] dark:border-white/15 dark:bg-[#1E1F20]/70 dark:text-[#E3E3E3]/85 dark:hover:bg-[#282A2C]/90 dark:hover:text-[#F0EDE5]"
    >
      Help
    </button>
  );
}

function LoginCard3D({
  open,
  onBack,
  children,
}: {
  open: boolean;
  onBack: () => void;
  children: React.ReactNode;
}) {
  const [canTilt, setCanTilt] = React.useState(false);
  const [tilt, setTilt] = React.useState({ x: 0, y: 0 });
  const [glare, setGlare] = React.useState({ x: 50, y: 50, active: false });

  React.useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const update = () => setCanTilt(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  React.useEffect(() => {
    if (!open) {
      setTilt({ x: 0, y: 0 });
      setGlare((prev) => ({ ...prev, active: false }));
    }
  }, [open]);

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!canTilt || event.pointerType !== "mouse") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    setTilt({ x: (0.5 - y) * 10, y: (x - 0.5) * 10 });
    setGlare({ x: x * 100, y: y * 100, active: true });
  };

  const resetTilt = () => {
    setTilt({ x: 0, y: 0 });
    setGlare((prev) => ({ ...prev, active: false }));
  };

  return (
    <div
      onClick={(event) => event.stopPropagation()}
      className={`w-full max-w-md transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${open ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-4 scale-[0.95] opacity-0"
        }`}
    >
      <div className="perspective-[1200px] [transform-style:preserve-3d]">
        <div
          onPointerMove={handlePointerMove}
          onPointerLeave={resetTilt}
          className={`relative [transform-style:preserve-3d] transition-transform ease-out will-change-transform motion-reduce:transition-none ${glare.active ? "duration-100" : "duration-500"
            } ${open ? "card3d-enter" : ""}`}
          style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
        >
          {/* Glass surface */}
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-3xl border border-white/60 bg-white/70 shadow-[0_20px_50px_-15px_rgba(15,23,42,0.18),inset_0_1px_0_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/15 dark:bg-[#0B1220]/70 dark:shadow-[0_20px_50px_-15px_rgba(0,0,0,0.65),inset_0_1px_0_0_rgba(255,255,255,0.12)]"
          />
          {/* Pulsing rim light */}
          <div
            aria-hidden="true"
            className="emerald-rim-glow pointer-events-none absolute inset-0 rounded-3xl border border-white/50 dark:border-[#10B981]/30"
          />
          {/* Top rim highlight */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent dark:via-[#10B981]/70"
          />
          {/* Cursor-following specular glare */}
          <div
            aria-hidden="true"
            className="login-card-glare pointer-events-none absolute inset-0 rounded-3xl transition-opacity duration-300"
            style={
              {
                opacity: glare.active ? 1 : 0,
                "--glare-x": `${glare.x}%`,
                "--glare-y": `${glare.y}%`,
              } as React.CSSProperties
            }
          />
          <div className="relative p-8 [transform-style:preserve-3d]">
            <div className="flex items-start justify-between gap-3 [transform:translateZ(16px)]">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Welcome Back</h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Sign in to open your ledger.</p>
              </div>
              <button
                type="button"
                onClick={onBack}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
              >
                ← Back
              </button>
            </div>
            <div className="mt-4 [transform-style:preserve-3d]">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginExperience({
  dbUnavailable = false,
  demoUnavailable = false,
  accountSuspended = false,
}: {
  dbUnavailable?: boolean;
  demoUnavailable?: boolean;
  accountSuspended?: boolean;
}) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  const [stage, setStage] = React.useState<"welcome" | "login">("welcome");
  const [isHelpOpen, setIsHelpOpen] = React.useState(false);
  const [helpTab, setHelpTab] = React.useState<"guide" | "support">("guide");
  const [isDesktop, setIsDesktop] = React.useState(false);

  React.useEffect(() => setMounted(true), []);
  React.useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  React.useEffect(() => {
    if (stage !== "login" || isDesktop) return;
    const timer = setTimeout(() => document.getElementById("email")?.focus(), 320);
    return () => clearTimeout(timer);
  }, [stage, isDesktop]);
  React.useEffect(() => {
    if (!isDesktop || stage !== "login") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setStage("welcome");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDesktop, stage]);
  React.useEffect(() => {
    if (!isHelpOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsHelpOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isHelpOpen]);

  const isDark = mounted && resolvedTheme === "dark";
  const sheetOpen = stage === "login";

  const errorMessage = accountSuspended
    ? "Your business workspace is inactive or suspended. Contact your Platform Administrator."
    : demoUnavailable
      ? "Your demo session is unavailable or has expired. Start a new demo or sign in below."
      : dbUnavailable
        ? "Database connection is waking up. Please try signing in again."
        : null;

  const errorBanner = errorMessage ? (
    <div
      role="alert"
      className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
    >
      {errorMessage}
    </div>
  ) : null;

  const credentialsPanel = (
    <>
      {errorBanner}
      <div className="[transform:translateZ(16px)]">
        <LoginForm />
      </div>
      <div className="my-4 flex items-center gap-3">
        <span className="h-px flex-1 bg-slate-300/70 dark:bg-slate-700/80" />
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">or</span>
        <span className="h-px flex-1 bg-slate-300/70 dark:bg-slate-700/80" />
      </div>
      <TryDemoButton />
    </>
  );

  const helpModal = isHelpOpen ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        aria-label="Close help"
        onClick={() => setIsHelpOpen(false)}
        className="animate-in fade-in absolute inset-0 bg-black/30 backdrop-blur-[3px] duration-300"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        className="animate-in fade-in zoom-in-95 relative z-10 max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#D5CFC2] bg-[#FAF8F4]/95 p-6 text-[#072422] shadow-2xl backdrop-blur-2xl duration-300 ease-out dark:border-[#333537] dark:bg-[#1E1F20]/95 dark:text-[#E3E3E3] sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="help-title" className="text-xl font-bold tracking-tight">
              GS Portal Help
            </h2>
            <p className="mt-1 text-xs text-[#465B58] dark:text-[#C4C7C5]">
              Everything you need to get started.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close help"
            onClick={() => setIsHelpOpen(false)}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#465B58] transition-colors hover:bg-[#E8E4D8] hover:text-[#072422] dark:text-[#C4C7C5] dark:hover:bg-[#282A2C] dark:hover:text-[#F0EDE5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Help sections"
          className="mt-4 flex gap-1 rounded-full border border-[#D5CFC2]/70 bg-[#F0EDE5]/70 p-1 dark:border-white/10 dark:bg-white/4"
        >
          {(["guide", "support"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={helpTab === tab}
              onClick={() => setHelpTab(tab)}
              className={`flex-1 cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition-all ${helpTab === tab
                ? "bg-[#FAF8F4] text-[#072422] shadow-sm dark:bg-[#282A2C] dark:text-[#F0EDE5]"
                : "text-[#465B58] hover:text-[#072422] dark:text-[#C4C7C5] dark:hover:text-[#F0EDE5]"
                }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div key={helpTab} className="animate-in fade-in mt-4 text-sm duration-200">
          {helpTab === "guide" ? (
            <div className="space-y-3">
              <div className="divide-y divide-[#D5CFC2]/60 dark:divide-white/10">
                {[
                  {
                    title: "Sign In",
                    body: (
                      <>
                        Click <span className="font-semibold">Get Started</span> and enter your Email/Username and
                        Password.
                      </>
                    ),
                  },
                  {
                    title: "Try Demo",
                    body: (
                      <>
                        Everything is ready to explore — click the{" "}
                        <span className="font-semibold">Try Demo</span> button inside the login card to try it out.
                      </>
                    ),
                  },
                  {
                    title: "Forgot Password / Access Issue",
                    body: (
                      <>
                        Passwords can only be reset by your admin. Contact{" "}
                        <span className="font-semibold">Thainova Support</span> to restore access.
                      </>
                    ),
                  },
                ].map((row) => (
                  <div key={row.title} className="py-3 first:pt-0 last:pb-0">
                    <p className="text-sm font-semibold">{row.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#465B58] dark:text-[#C4C7C5]">{row.body}</p>
                  </div>
                ))}
              </div>

              <p className="text-center text-xs text-[#465B58] dark:text-[#C4C7C5]">
                Your records are private and encrypted.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="flex min-h-12 items-center gap-2 rounded-2xl border border-[#D5CFC2] bg-[#FAF8F4] px-4 text-sm font-semibold text-[#072422] transition-colors hover:bg-[#E5E0D4] dark:border-[#333537] dark:bg-[#131314] dark:text-[#F0EDE5] dark:hover:bg-[#282A2C]"
              >
                <Mail className="h-4 w-4 text-[#004643] dark:text-[#F0EDE5]" /> Email Support ↗
              </a>
              <a
                href={SUPPORT_WHATSAPP}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-12 items-center gap-2 rounded-2xl bg-[#004643] px-4 text-sm font-semibold text-[#F0EDE5] transition-colors hover:bg-[#003634] dark:bg-[#F0EDE5] dark:text-[#131314] dark:hover:bg-[#E4E0D5]"
              >
                <MessageCircle className="h-4 w-4" /> Chat on WhatsApp ↗
              </a>
              <p className="pt-1 text-center text-xs text-[#465B58] dark:text-[#C4C7C5]">
                Built by Thainova
              </p>
            </div>
          )}

        </div>
      </div>
    </div>
  ) : null;

  // ---------------------------------------------------------------- Mobile (< lg)
  if (!isDesktop) {
    return (
      <div className="relative flex h-dvh flex-col overflow-hidden bg-[#F0EDE5] text-[#072422] dark:bg-[#131314] dark:text-[#E3E3E3]">
        {/* Decorative mountain backdrop */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <Image
            src="/login-light.jpg?v=3"
            alt=""
            fill
            priority
            sizes="100vw"
            className={`mountain-drift object-cover object-bottom transition-opacity duration-500 ${isDark ? "opacity-0" : "opacity-100"
              }`}
          />
          <Image
            src="/login-dark.png"
            alt=""
            fill
            sizes="100vw"
            className={`mountain-drift object-cover object-bottom transition-opacity duration-500 ${isDark ? "opacity-100" : "opacity-0"
              }`}
          />
          <div className="absolute inset-x-0 top-0 h-64 bg-linear-to-b from-[#F0EDE5]/90 via-[#F0EDE5]/35 to-transparent dark:from-[#131314]/85 dark:via-[#131314]/30" />
        </div>

        {/* Top bar */}
        <div className="relative z-30 flex items-center justify-end gap-3 px-5 pt-5 pointer-events-auto">
          <HelpButton onClick={() => setIsHelpOpen(true)} />
          <ThemeToggle />
        </div>

        {/* Upper-center hero stack */}
        <div className="relative z-20 -mt-6 flex flex-1 flex-col items-center justify-center px-6 text-center pointer-events-auto">
          <span className="rise-in" style={{ animationDelay: "0.05s" }}>
            <span className="icon-levitate block">
              <Image
                src="/icon.png"
                alt="GS Finance icon"
                width={128}
                height={128}
                priority
                className="h-28 w-28 object-contain drop-shadow-[0_12px_28px_rgba(7,36,34,0.18)] dark:drop-shadow-[0_12px_28px_rgba(0,0,0,0.45)] sm:h-32 sm:w-32"
              />
            </span>
          </span>
          <p
            className="rise-in mt-5 text-[10px] font-semibold uppercase tracking-[0.26em] text-[#004643] dark:text-[#F0EDE5]/75"
            style={{ animationDelay: "0.15s" }}
          >
            Built by{" "}
            <a
              href="https://thainovatech.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-[#072422]/30 underline-offset-4 transition-colors hover:text-[#004643] dark:decoration-[#E3E3E3]/30 dark:hover:text-[#F0EDE5]"
            >
              Thainova
            </a>
          </p>
          <p
            className="rise-in mt-3 max-w-75 font-serif text-[22px] font-normal leading-[1.32] tracking-tight text-[#072422] dark:text-[#F0EDE5]"
            style={{ animationDelay: "0.25s" }}
          >
            Calm, structured ledger for daily collections, monthly vatti, and partner funds.
          </p>
        </div>

        {/* Bottom pinned CTA */}
        <div className="relative z-20 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pointer-events-auto">
          <button
            type="button"
            onClick={() => setStage("login")}
            className="rise-in flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#004643] text-base font-semibold text-[#F0EDE5] shadow-xl transition-all hover:bg-[#003634] active:scale-[0.98] dark:bg-[#F0EDE5] dark:text-[#131314] dark:hover:bg-[#E4E0D5]"
            style={{ animationDelay: "0.35s" }}
          >
            Get Started <ArrowUpRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setStage("login")}
            className="rise-in mx-auto mt-3 block cursor-pointer text-xs font-medium text-[#465B58] underline-offset-4 hover:underline dark:text-[#C4C7C5]"
            style={{ animationDelay: "0.42s" }}
          >
            Already have credentials? Sign in
          </button>
        </div>

        {/* Slide-up credentials sheet */}
        <div
          className={`fixed inset-0 z-40 ${sheetOpen ? "pointer-events-auto visible" : "pointer-events-none invisible"
            }`}
          aria-hidden={!sheetOpen}
        >
          <button
            type="button"
            aria-label="Close sign in"
            tabIndex={sheetOpen ? 0 : -1}
            onClick={() => setStage("welcome")}
            className={`absolute inset-0 bg-[#072422]/30 transition-opacity duration-300 dark:bg-black/50 ${sheetOpen ? "opacity-100" : "opacity-0"
              }`}
          />
          <div
            inert={!sheetOpen}
            className={`absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto rounded-t-3xl border-t border-white/60 bg-white/80 pb-[env(safe-area-inset-bottom)] backdrop-blur-2xl transition-transform duration-300 ease-out dark:border-[#10B981]/35 dark:bg-[#0B1220]/90 ${sheetOpen ? "translate-y-0" : "translate-y-full"
              }`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent dark:via-[#10B981]/70"
            />
            <div className="p-5">
              <div className="mx-auto h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-700" />
              <div className="mt-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStage("welcome")}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
                >
                  <ChevronLeft className="h-4 w-4" /> Back
                </button>
              </div>
              <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Welcome Back</h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Enter your credentials to open your ledger.
              </p>
              <div className="mt-4">{credentialsPanel}</div>
            </div>
          </div>
        </div>

        {helpModal}
      </div>
    );
  }

  // ---------------------------------------------------------------- Desktop (lg+)
  return (
    <div className="relative min-h-dvh overflow-hidden bg-[#F0EDE5] text-[#072422] dark:bg-[#131314] dark:text-[#E3E3E3]">
      {/* Full-bleed mountain backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <Image
          src="/desktop-light.png?v=2"
          alt=""
          fill
          priority
          sizes="100vw"
          className={`mountain-drift object-cover object-[center_60%] transition-opacity duration-500 ${isDark ? "opacity-0" : "opacity-100"
            }`}
        />
        <Image
          src="/desktop-dark.png"
          alt=""
          fill
          sizes="100vw"
          className={`mountain-drift object-cover object-[center_60%] transition-opacity duration-500 ${isDark ? "opacity-100" : "opacity-0"
            }`}
        />
        {/* Left-side readability wash: crisp typography without hiding the peaks */}
        <div className="absolute inset-0 bg-linear-to-r from-[#F0EDE5]/55 via-[#F0EDE5]/15 to-transparent dark:from-[#131314]/70 dark:via-[#131314]/25 dark:to-transparent" />
        {/* Dim + blur the backdrop while the card is open */}
        <div
          className={`absolute inset-0 bg-black/25 backdrop-blur-[3px] transition-opacity duration-500 ${sheetOpen ? "opacity-100" : "opacity-0"
            }`}
        />
      </div>

      {/* Top-right chrome */}
      <header className="pointer-events-auto fixed right-8 top-6 z-30">
        <div className="flex items-center gap-3">
          <HelpButton onClick={() => setIsHelpOpen(true)} />
          <ThemeToggle />
        </div>
      </header>

      {/* Left-aligned editorial hero */}
      <div className="pointer-events-auto fixed left-12 top-1/2 z-20 flex max-w-lg -translate-y-1/2 flex-col items-start xl:left-20">
        <div className="rise-in flex items-center gap-4" style={{ animationDelay: "0.05s" }}>
          <span className="icon-levitate flex h-20 w-20 items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/icon.png"
              alt="GS Finance icon"
              width={80}
              height={80}
              className="h-full w-full object-contain drop-shadow-[0_10px_24px_rgba(7,36,34,0.18)] dark:drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)]"
            />
          </span>
          <div>

            <p className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.26em] text-[#072422]/70 dark:text-[#E3E3E3]/70">
              Portal
            </p>
          </div>
        </div>

        <h1
          className="rise-in mt-7 font-serif text-4xl font-normal leading-[1.18] tracking-tight text-[#072422] dark:text-[#F0EDE5] xl:text-[42px]"
          style={{ animationDelay: "0.15s" }}
        >
          Calm, structured ledger for daily collections, monthly vatti, and partner funds.
        </h1>

        <button
          type="button"
          onClick={() => setStage("login")}
          className="rise-in mt-8 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#C8A96A]/50 bg-[#004643] px-7 py-3.5 text-sm font-semibold tracking-wide text-[#F0EDE5] shadow-lg transition-all hover:scale-[1.02] hover:bg-[#003634] active:scale-[0.99] dark:border-[#C8A96A]/40 dark:bg-[#F0EDE5] dark:text-[#131314] dark:hover:bg-[#E4E0D5]"
          style={{ animationDelay: "0.25s" }}
        >
          Get Started <ArrowRight className="h-4 w-4" />
        </button>

        <p
          className="rise-in mt-5 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#072422]/70 dark:text-[#E3E3E3]/65"
          style={{ animationDelay: "0.33s" }}
        >
          Built by{" "}
          <a
            href="https://thainovatech.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[#072422]/30 underline-offset-4 transition-colors hover:text-[#004643] hover:decoration-[#004643] dark:decoration-[#E3E3E3]/30 dark:hover:text-[#F0EDE5] dark:hover:decoration-[#F0EDE5]"
          >
            Thainova
          </a>
        </p>
      </div>

      {/* Pop-up login card */}
      <div
        className={`fixed inset-0 z-30 flex items-center justify-end p-6 pr-12 xl:pr-20 ${sheetOpen ? "pointer-events-auto" : "pointer-events-none"
          }`}
        onClick={() => {
          if (sheetOpen) setStage("welcome");
        }}
      >
        <LoginCard3D open={sheetOpen} onBack={() => setStage("welcome")}>
          {credentialsPanel}
        </LoginCard3D>
      </div>

      {helpModal}
    </div>
  );
}
