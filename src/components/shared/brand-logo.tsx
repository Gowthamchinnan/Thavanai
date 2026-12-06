import * as React from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  src?: string | null;
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
  className?: string;
  alt?: string;
  priority?: boolean;
}

const SIZE_MAP = {
  sm: { cls: "h-8 w-8", px: 32 },
  md: { cls: "h-10 w-10", px: 40 },
  lg: { cls: "h-12 w-12", px: 48 },
  xl: { cls: "h-16 w-16", px: 64 },
  "2xl": { cls: "h-24 w-24 sm:h-28 sm:w-28", px: 128 },
} as const;

export function BrandLogo({ src, size = "md", className, alt = "Logo", priority = false }: BrandLogoProps) {
  const { cls, px } = SIZE_MAP[size];
  const resolvedSrc = src?.trim() || "/logo.png";

  if (resolvedSrc !== "/logo.png") {
    return (
      // Custom client PNG logos use validated data URLs or external URLs
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={resolvedSrc}
        alt={alt}
        width={px}
        height={px}
        className={cn("shrink-0 select-none object-contain drop-shadow-sm", cls, className)}
      />
    );
  }

  return (
    <Image
      src="/logo.png"
      alt={alt}
      width={px}
      height={px}
      priority={priority}
      className={cn("shrink-0 select-none object-contain drop-shadow-sm", cls, className)}
    />
  );
}
