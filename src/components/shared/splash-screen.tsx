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
        "splash-bg fixed inset-0 z-100 flex flex-col items-center justify-center bg-[#F6FBF7] px-6 select-none transition-opacity duration-450 ease-out dark:bg-[#051F20]",
        phase === "exit" ? "pointer-events-none opacity-0" : "opacity-100",
      )}
    >
      <div className="flex flex-col items-center text-center">
        <div className="splash-logo relative overflow-hidden rounded-3xl border border-[#8EB69B]/30 bg-[#F6FBF7] p-3 shadow-md">
          <BrandLogo
            size="2xl"
            alt="ThaiNova Technologies logo"
            priority
            className="drop-shadow-none"
          />
          <span aria-hidden="true" className="splash-sheen pointer-events-none absolute inset-y-0 -left-1/3 w-2/3" />
        </div>

        <h1 className="splash-title mt-5 text-lg font-semibold tracking-[0.22em] text-[#051F20] dark:text-[#DAF1DE] sm:text-xl">
          THAINOVA TECHNOLOGIES
        </h1>

        <p className="splash-tagline mt-2 text-xs font-normal tracking-[0.08em] text-[#4A6B5D] dark:text-[#8EB69B] sm:text-sm">
          Simple Finance. Clear Records.
        </p>
      </div>
    </div>
  );
}
