"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

interface AnimatedBrandLogoProps {
  size?: "md" | "lg";
  className?: string;
}

const LOGO_SIZE_CLASSES = {
  md: "h-28 w-28",
  lg: "h-28 w-28 md:h-40 md:w-40",
} as const;

export function AnimatedBrandLogo({ size = "lg", className }: AnimatedBrandLogoProps) {
  return (
    <div
      className={cn(
        "gs-logo-reveal relative flex shrink-0 items-center justify-center select-none pointer-events-none",
        LOGO_SIZE_CLASSES[size],
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.png"
        alt="GS Logo"
        className="h-full w-full object-contain select-none pointer-events-none drop-shadow-[0_12px_24px_rgba(5,31,32,0.18)] dark:drop-shadow-[0_14px_30px_rgba(0,0,0,0.45)] md:drop-shadow-[0_14px_30px_rgba(0,0,0,0.45)]"
      />

      {/* Single diagonal golden-emerald light sweep masked strictly to the GS monogram */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          maskImage: "url('/logo.png')",
          WebkitMaskImage: "url('/logo.png')",
          maskSize: "contain",
          WebkitMaskSize: "contain",
          maskRepeat: "no-repeat",
          WebkitMaskRepeat: "no-repeat",
          maskPosition: "center",
          WebkitMaskPosition: "center",
        }}
      >
        <span className="gs-logo-sheen block h-full w-2/3" />
      </div>
    </div>
  );
}
