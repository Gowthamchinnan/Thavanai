"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { BrandLogo } from "@/components/shared/brand-logo";
import { cn } from "@/lib/utils";

let splashCompletedForPageLoad = false;

export function SplashScreen() {
  const pathname = usePathname();
  const isPublicTrackingRoute = Boolean(pathname?.startsWith("/track"));

  const [phase, setPhase] = React.useState<"enter" | "exit" | "done">(() =>
    splashCompletedForPageLoad ? "done" : "enter",
  );

  React.useEffect(() => {
    if (isPublicTrackingRoute) {
      splashCompletedForPageLoad = true;
      setPhase("done");
      return;
    }

    if (splashCompletedForPageLoad) {
      setPhase("done");
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const fadeStartMs = reducedMotion ? 220 : 1850;
    const finishMs = reducedMotion ? 450 : 2300;

    const exitTimer = window.setTimeout(() => {
      setPhase("exit");
    }, fadeStartMs);

    const doneTimer = window.setTimeout(() => {
      splashCompletedForPageLoad = true;
      setPhase("done");
    }, finishMs);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [isPublicTrackingRoute]);

  if (isPublicTrackingRoute || phase === "done") {
    return null;
  }

  return (
    <div
      role="status"
      aria-label="Opening THAINOVA Technologies"
      className={cn(
        "splash-bg fixed inset-0 z-100 flex flex-col items-center justify-center bg-[#F0EDE5] px-6 select-none transition-opacity duration-450 ease-out dark:bg-[#131314]",
        phase === "exit" ? "pointer-events-none opacity-0" : "opacity-100",
      )}
    >
      <div className="flex flex-col items-center text-center">
        <div className="splash-logo relative overflow-hidden rounded-3xl border border-[#D5CFC2]/30 bg-[#F0EDE5] p-3 shadow-md">
          <BrandLogo
            size="2xl"
            alt="ThaiNova Technologies logo"
            priority
            className="drop-shadow-none"
          />
          <span aria-hidden="true" className="splash-sheen pointer-events-none absolute inset-y-0 -left-1/3 w-2/3" />
        </div>

        <h1 className="splash-title mt-5 text-lg font-semibold tracking-[0.22em] text-[#072422] dark:text-[#F0EDE5] sm:text-xl">
          THAINOVA TECHNOLOGIES
        </h1>

        <p className="splash-tagline mt-2 text-xs font-normal tracking-[0.08em] text-[#465B58] dark:text-[#C4C7C5] sm:text-sm">
          Simple Finance. Clear Records.
        </p>
      </div>
    </div>
  );
}
