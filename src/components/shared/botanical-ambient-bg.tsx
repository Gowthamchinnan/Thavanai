import * as React from "react";
import { cn } from "@/lib/utils";

interface BotanicalAmbientBgProps {
  variant: "dark" | "light";
  className?: string;
}

interface VineLeafNode {
  x: number;
  y: number;
  angle: number;
  scale: number;
  origin: string;
  duration: string;
  delay: string;
  tone: "primary" | "accent";
}

const TOP_LEFT_LEAVES: VineLeafNode[] = [
  { x: 48, y: 36, angle: -24, scale: 0.95, origin: "2px 18px", duration: "6.4s", delay: "-0.8s", tone: "primary" },
  { x: 64, y: 54, angle: 64, scale: 0.85, origin: "2px 18px", duration: "7.2s", delay: "-2.1s", tone: "accent" },
  { x: 112, y: 78, angle: -18, scale: 1.05, origin: "2px 18px", duration: "6.8s", delay: "-3.4s", tone: "accent" },
  { x: 126, y: 102, angle: 72, scale: 0.9, origin: "2px 18px", duration: "7.6s", delay: "-1.5s", tone: "primary" },
  { x: 178, y: 126, angle: -12, scale: 0.88, origin: "2px 18px", duration: "6.2s", delay: "-4.2s", tone: "primary" },
  { x: 194, y: 148, angle: 78, scale: 0.78, origin: "2px 18px", duration: "7.8s", delay: "-2.9s", tone: "accent" },
  { x: 244, y: 174, angle: 8, scale: 0.72, origin: "2px 18px", duration: "6.6s", delay: "-5.1s", tone: "accent" },
];

const BOTTOM_RIGHT_LEAVES: VineLeafNode[] = [
  { x: 312, y: 284, angle: 156, scale: 0.95, origin: "2px 18px", duration: "6.6s", delay: "-1.2s", tone: "primary" },
  { x: 296, y: 264, angle: -116, scale: 0.86, origin: "2px 18px", duration: "7.4s", delay: "-3.1s", tone: "accent" },
  { x: 248, y: 242, angle: 162, scale: 1.05, origin: "2px 18px", duration: "6.3s", delay: "-2.4s", tone: "accent" },
  { x: 232, y: 218, angle: -108, scale: 0.92, origin: "2px 18px", duration: "7.9s", delay: "-4.6s", tone: "primary" },
  { x: 182, y: 192, angle: 168, scale: 0.85, origin: "2px 18px", duration: "6.9s", delay: "-0.5s", tone: "primary" },
  { x: 166, y: 170, angle: -102, scale: 0.76, origin: "2px 18px", duration: "7.5s", delay: "-3.8s", tone: "accent" },
  { x: 118, y: 144, angle: -165, scale: 0.7, origin: "2px 18px", duration: "6.1s", delay: "-2.0s", tone: "accent" },
];

const DRIFTING_PETALS = [
  { left: "10%", bottom: "14%", size: "h-4 w-4", duration: "15s", delay: "-2s", accent: false },
  { left: "24%", bottom: "26%", size: "h-3.5 w-3.5", duration: "19s", delay: "-9s", accent: true },
  { left: "42%", bottom: "12%", size: "h-5 w-5", duration: "17s", delay: "-5s", accent: false },
  { left: "58%", bottom: "22%", size: "h-3.5 w-3.5", duration: "21s", delay: "-13s", accent: true },
  { left: "72%", bottom: "16%", size: "h-4 w-4", duration: "16s", delay: "-7s", accent: false },
  { left: "84%", bottom: "30%", size: "h-3 w-3", duration: "20s", delay: "-11s", accent: true },
  { left: "32%", bottom: "48%", size: "h-3.5 w-3.5", duration: "18s", delay: "-14s", accent: false },
];

function PairedLeaf({
  leaf,
  primaryFill,
  accentFill,
  veinStroke,
}: {
  leaf: VineLeafNode;
  primaryFill: string;
  accentFill: string;
  veinStroke: string;
}) {
  const fill = leaf.tone === "primary" ? primaryFill : accentFill;
  return (
    <g transform={`translate(${leaf.x}, ${leaf.y}) rotate(${leaf.angle}) scale(${leaf.scale})`}>
      <g
        className="vine-leaf-sway"
        style={{
          transformOrigin: leaf.origin,
          animationDuration: leaf.duration,
          animationDelay: leaf.delay,
        }}
      >
        <path
          d="M2 18C10 6 24 2 42 5C34 20 20 26 2 18Z"
          fill={fill}
        />
        <path
          d="M4 17C16 12 27 9 38 7"
          fill="none"
          stroke={veinStroke}
          strokeWidth="1.15"
          strokeLinecap="round"
        />
      </g>
    </g>
  );
}

function TinyLeafParticle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="currentColor" aria-hidden="true">
      <path d="M27 5C16 6 8 13 6 25c11-2 19-10 21-20Z" />
    </svg>
  );
}

/**
 * GPU-accelerated Botanical Vine & Branch Breeze background layer.
 * Uses subtle corner stems with paired swaying emerald leaves anchored at their base
 * plus soft drifting mint/emerald petals, strictly non-interactive (`pointer-events-none`).
 */
export function BotanicalAmbientBg({ variant, className }: BotanicalAmbientBgProps) {
  const isDark = variant === "dark";

  const stemStroke = isDark ? "rgba(209, 250, 229, 0.34)" : "rgba(6, 78, 59, 0.26)";
  const primaryLeaf = isDark ? "rgba(16, 185, 129, 0.26)" : "rgba(6, 78, 59, 0.20)";
  const accentLeaf = isDark ? "rgba(209, 250, 229, 0.22)" : "rgba(16, 185, 129, 0.24)";
  const veinStroke = isDark ? "rgba(236, 253, 245, 0.30)" : "rgba(236, 253, 245, 0.45)";

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden select-none",
        !isDark && "z-0",
        className,
      )}
    >
      {/* Soft breathing emerald/mint ambient corner glows */}
      <div
        className={cn(
          "ambient-breath absolute -left-24 -top-24 rounded-full",
          isDark ? "h-96 w-96 opacity-[0.18]" : "h-72 w-72 opacity-[0.34] dark:opacity-[0.18]",
        )}
        style={{
          background: isDark
            ? "radial-gradient(circle, rgba(16, 185, 129, 0.45) 0%, transparent 70%)"
            : "radial-gradient(circle, rgba(209, 250, 229, 0.95) 0%, rgba(16, 185, 129, 0.22) 45%, transparent 72%)",
        }}
      />
      <div
        className={cn(
          "ambient-breath absolute -bottom-24 -right-24 rounded-full",
          isDark ? "h-104 w-104 opacity-[0.16]" : "h-80 w-80 opacity-[0.30] dark:opacity-[0.16]",
        )}
        style={{
          background: isDark
            ? "radial-gradient(circle, rgba(6, 78, 59, 0.8) 0%, rgba(16, 185, 129, 0.25) 45%, transparent 72%)"
            : "radial-gradient(circle, rgba(236, 253, 245, 0.95) 0%, rgba(16, 185, 129, 0.2) 48%, transparent 72%)",
          animationDelay: "-7s",
        }}
      />

      {/* Top-Left Curved Botanical Vine & Paired Leaves */}
      <svg
        viewBox="0 0 360 320"
        className={cn(
          "vine-branch-sway absolute -left-4 -top-4 h-60 w-64 sm:h-72 sm:w-80",
          isDark ? "opacity-90" : "opacity-85 dark:opacity-75",
        )}
        style={{
          transformOrigin: "0% 0%",
          animationDuration: "7.6s",
        }}
      >
        <path
          d="M-6,16 C64,28 124,78 186,132 C222,164 256,192 296,208"
          fill="none"
          stroke={stemStroke}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <path
          d="M72,56 C92,88 106,118 118,154"
          fill="none"
          stroke={stemStroke}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        {TOP_LEFT_LEAVES.map((leaf, idx) => (
          <PairedLeaf
            key={`tl-${idx}`}
            leaf={leaf}
            primaryFill={primaryLeaf}
            accentFill={accentLeaf}
            veinStroke={veinStroke}
          />
        ))}
      </svg>

      {/* Bottom-Right Curved Botanical Vine & Paired Leaves */}
      <svg
        viewBox="0 0 360 320"
        className={cn(
          "vine-branch-sway absolute -bottom-4 -right-4 h-60 w-64 sm:h-72 sm:w-80",
          isDark ? "opacity-90" : "opacity-85 dark:opacity-75",
        )}
        style={{
          transformOrigin: "100% 100%",
          animationDuration: "7.2s",
          animationDelay: "-3.2s",
        }}
      >
        <path
          d="M366,304 C296,292 236,242 174,188 C138,156 104,128 64,112"
          fill="none"
          stroke={stemStroke}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <path
          d="M288,264 C268,232 254,202 242,166"
          fill="none"
          stroke={stemStroke}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        {BOTTOM_RIGHT_LEAVES.map((leaf, idx) => (
          <PairedLeaf
            key={`br-${idx}`}
            leaf={leaf}
            primaryFill={primaryLeaf}
            accentFill={accentLeaf}
            veinStroke={veinStroke}
          />
        ))}
      </svg>

      {/* Soft Drifting Mint & Emerald Leaf Petals */}
      {DRIFTING_PETALS.map((petal, idx) => (
        <div
          key={`petal-${idx}`}
          className={cn(
            "vine-petal-drift absolute",
            petal.size,
            isDark
              ? petal.accent
                ? "text-[#d1fae5]/25"
                : "text-[#10b981]/25"
              : petal.accent
                ? "text-[#10b981]/25 dark:text-[#d1fae5]/22"
                : "text-[#064e3b]/20 dark:text-[#10b981]/25",
          )}
          style={{
            left: petal.left,
            bottom: petal.bottom,
            animationDuration: petal.duration,
            animationDelay: petal.delay,
          }}
        >
          <TinyLeafParticle className="h-full w-full" />
        </div>
      ))}
    </div>
  );
}
