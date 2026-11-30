import * as React from "react";
import { cn } from "@/lib/utils";

interface BrandLogoProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const SIZE_MAP = {
  sm: "h-8 w-8",
  md: "h-10 w-10",
  lg: "h-12 w-12",
  xl: "h-16 w-16",
};

export function BrandLogo({ size = "md", className, alt = "Logo", ...props }: BrandLogoProps) {
  return (
    <img
      src="/logo.png"
      alt={alt}
      width={64}
      height={64}
      className={cn("shrink-0 select-none object-contain drop-shadow-sm", SIZE_MAP[size], className)}
      loading="eager"
      {...props}
    />
  );
}
