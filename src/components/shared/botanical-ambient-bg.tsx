import * as React from "react";
import { cn } from "@/lib/utils";

interface BotanicalAmbientBgProps {
  variant: "dark" | "light";
  className?: string;
}

function LeafSilhouette({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 220" className={className} fill="currentColor" aria-hidden="true">
      <path d="M24 196C26 106 86 38 192 24c-12 96-74 158-168 172Zm28-28c56-16 98-58 112-112-54 14-96 56-112 112Z" />
    </svg>
  );
}

function FernSprig({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 180 240" className={className} fill="currentColor" aria-hidden="true">
      <path d="M90 228c-2-58 4-118 22-176 4-12 12-22 18-30-6 20-12 46-16 74 18-16 36-26 52-30-14 18-32 34-54 46-2 14-3 28-4 42 20-14 38-22 54-24-14 16-32 30-56 40-1 18 0 36 2 58H90ZM84 146C62 134 42 118 28 100c18 4 38 14 56 30v16Zm2-46C66 86 48 70 36 52c16 4 34 14 50 30v18Z" />
    </svg>
  );
}

function TinyLeafParticle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="currentColor" aria-hidden="true">
      <path d="M27 5C16 6 8 13 6 25c11-2 19-10 21-20Z" />
    </svg>
  );
}

export function BotanicalAmbientBg({ variant, className }: BotanicalAmbientBgProps) {
  if (variant === "dark") {
    return (
      <div
        aria-hidden="true"
        className={cn("pointer-events-none absolute inset-0 overflow-hidden select-none", className)}
      >
        {/* Soft breathing emerald/mint corner glows */}
        <div
          className="ambient-breath absolute -left-24 -top-24 h-96 w-96 rounded-full opacity-[0.14]"
          style={{
            background: "radial-gradient(circle, rgba(142, 182, 155, 0.55) 0%, transparent 70%)",
          }}
        />
        <div
          className="ambient-breath absolute -bottom-24 -right-24 h-[26rem] w-[26rem] rounded-full opacity-[0.14]"
          style={{
            background: "radial-gradient(circle, rgba(35, 83, 71, 0.75) 0%, transparent 70%)",
            animationDelay: "-7s",
          }}
        />

        {/* Delicate edge & corner botanical silhouettes */}
        <div
          className="leaf-breeze-sway absolute -left-10 -top-10 h-56 w-56 text-[#8EB69B] opacity-[0.10]"
          style={{ animationDuration: "11s", transformOrigin: "top left" }}
        >
          <LeafSilhouette className="h-full w-full" />
        </div>

        <div
          className="leaf-breeze-sway absolute -right-12 top-10 h-52 w-40 rotate-[-24deg] text-[#8EB69B] opacity-[0.08]"
          style={{ animationDuration: "13s", animationDelay: "-4s", transformOrigin: "top right" }}
        >
          <FernSprig className="h-full w-full" />
        </div>

        <div
          className="leaf-breeze-sway absolute -left-12 top-1/2 h-44 w-36 -translate-y-1/2 rotate-[18deg] text-[#8EB69B] opacity-[0.07]"
          style={{ animationDuration: "10s", animationDelay: "-2s", transformOrigin: "center left" }}
        >
          <FernSprig className="h-full w-full" />
        </div>

        <div
          className="leaf-breeze-sway absolute -right-10 bottom-1/4 h-40 w-40 -rotate-45 text-[#8EB69B] opacity-[0.07]"
          style={{ animationDuration: "12s", animationDelay: "-6s", transformOrigin: "center right" }}
        >
          <LeafSilhouette className="h-full w-full" />
        </div>

        <div
          className="leaf-breeze-sway absolute -bottom-10 left-8 h-48 w-48 rotate-[15deg] text-[#8EB69B] opacity-[0.09]"
          style={{ animationDuration: "14s", animationDelay: "-5s", transformOrigin: "bottom left" }}
        >
          <LeafSilhouette className="h-full w-full" />
        </div>

        <div
          className="leaf-breeze-sway absolute -bottom-12 -right-12 h-60 w-60 rotate-180 text-[#8EB69B] opacity-[0.12]"
          style={{ animationDuration: "9.5s", animationDelay: "-3s", transformOrigin: "bottom right" }}
        >
          <LeafSilhouette className="h-full w-full" />
        </div>

        {/* 2 tiny translucent drifting leaf particles */}
        <div
          className="leaf-drift-slow absolute bottom-16 left-20 h-5 w-5 text-[#8EB69B] opacity-[0.08]"
          style={{ animationDuration: "20s", animationDelay: "-3s" }}
        >
          <TinyLeafParticle className="h-full w-full" />
        </div>
        <div
          className="leaf-drift-slow absolute bottom-24 right-24 h-4 w-4 text-[#DAF1DE] opacity-[0.08]"
          style={{ animationDuration: "24s", animationDelay: "-12s" }}
        >
          <TinyLeafParticle className="h-full w-full" />
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 z-0 overflow-hidden select-none", className)}
    >
      {/* Soft subtle mint glow */}
      <div
        className="ambient-breath absolute -left-20 -top-20 h-72 w-72 rounded-full opacity-[0.22] dark:opacity-[0.16]"
        style={{
          background: "radial-gradient(circle, rgba(142, 182, 155, 0.55) 0%, transparent 70%)",
        }}
      />

      {/* Top-Left leaf */}
      <div
        className="leaf-breeze-sway absolute -left-7 -top-6 h-40 w-40 text-[#235347] opacity-[0.15] dark:text-[#8EB69B] dark:opacity-[0.14]"
        style={{ animationDuration: "10s", transformOrigin: "top left" }}
      >
        <LeafSilhouette className="h-full w-full" />
      </div>

      {/* Top-Right leaf */}
      <div
        className="leaf-breeze-sway absolute -right-8 -top-6 h-44 w-44 rotate-90 text-[#163832] opacity-[0.16] dark:text-[#8EB69B] dark:opacity-[0.14]"
        style={{ animationDuration: "12s", animationDelay: "-2s", transformOrigin: "top right" }}
      >
        <LeafSilhouette className="h-full w-full" />
      </div>

      {/* Mid-Left fern */}
      <div
        className="leaf-breeze-sway absolute -left-10 top-1/3 h-36 w-28 rotate-[16deg] text-[#235347] opacity-[0.13] dark:text-[#8EB69B] dark:opacity-[0.14]"
        style={{ animationDuration: "11s", animationDelay: "-4s", transformOrigin: "center left" }}
      >
        <FernSprig className="h-full w-full" />
      </div>

      {/* Mid-Right fern */}
      <div
        className="leaf-breeze-sway absolute -right-8 top-1/2 h-36 w-28 -rotate-12 text-[#163832] opacity-[0.13] dark:text-[#8EB69B] dark:opacity-[0.14]"
        style={{ animationDuration: "13s", animationDelay: "-6s", transformOrigin: "center right" }}
      >
        <FernSprig className="h-full w-full" />
      </div>

      {/* Bottom-Left leaf */}
      <div
        className="leaf-breeze-sway absolute -bottom-8 -left-6 h-44 w-44 -rotate-12 text-[#235347] opacity-[0.18] dark:text-[#8EB69B] dark:opacity-[0.14]"
        style={{ animationDuration: "14s", animationDelay: "-5s", transformOrigin: "bottom left" }}
      >
        <LeafSilhouette className="h-full w-full" />
      </div>

      {/* Bottom-Right fern */}
      <div
        className="leaf-breeze-sway absolute -bottom-8 -right-6 h-40 w-32 rotate-[-18deg] text-[#163832] opacity-[0.15] dark:text-[#8EB69B] dark:opacity-[0.14]"
        style={{ animationDuration: "9.5s", animationDelay: "-3s", transformOrigin: "bottom right" }}
      >
        <FernSprig className="h-full w-full" />
      </div>

      {/* 2 subtle drifting leaf particles behind the card edges */}
      <div
        className="leaf-drift-slow absolute bottom-12 left-8 h-5 w-5 text-[#235347] opacity-[0.14] dark:text-[#8EB69B] dark:opacity-[0.14]"
        style={{ animationDuration: "18s", animationDelay: "-3s" }}
      >
        <TinyLeafParticle className="h-full w-full" />
      </div>
      <div
        className="leaf-drift-slow absolute bottom-20 right-10 h-4 w-4 text-[#163832] opacity-[0.14] dark:text-[#8EB69B] dark:opacity-[0.14]"
        style={{ animationDuration: "22s", animationDelay: "-10s" }}
      >
        <TinyLeafParticle className="h-full w-full" />
      </div>
    </div>
  );
}
