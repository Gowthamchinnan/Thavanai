import * as React from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  alt?: string;
  priority?: boolean;
}

const SIZE_MAP = {
  sm: { cls: "h-8 w-8", px: 32 },
  md: { cls: "h-10 w-10", px: 40 },
  lg: { cls: "h-12 w-12", px: 48 },
  xl: { cls: "h-16 w-16", px: 64 },
} as const;

export function BrandLogo({ size = "md", className, alt = "Logo", priority = false }: BrandLogoProps) {
  const { cls, px } = SIZE_MAP[size];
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
