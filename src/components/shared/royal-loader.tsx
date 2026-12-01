import { BrandLogo } from "@/components/shared/brand-logo";
import { cn } from "@/lib/utils";

/**
 * Minimal, smooth royal loader using the Siva Thul crest with reduced-motion support.
 */
export function RoyalLoader({
  label = "Loading…",
  sublabel,
  compact = false,
  className,
}: {
  label?: string;
  sublabel?: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "py-6" : "py-12",
        className,
      )}
    >
      <div className="relative flex h-16 w-16 items-center justify-center">
        <span
          aria-hidden="true"
          className="royal-ring absolute inset-0 rounded-full border-2 border-primary/15 border-t-primary"
        />
        <span
          aria-hidden="true"
          className="absolute inset-1.5 rounded-full border border-border/80 bg-card/90 shadow-xs"
        />
        <BrandLogo size="sm" className="relative h-8 w-8 rounded-lg" priority />
      </div>
      {label ? (
        <p className="mt-3.5 text-sm font-medium tracking-tight text-foreground">{label}</p>
      ) : null}
      {sublabel ? (
        <p className="mt-0.5 text-xs text-muted-foreground">{sublabel}</p>
      ) : null}
    </div>
  );
}

export function RoyalInlineSpinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "royal-ring inline-block h-4 w-4 shrink-0 rounded-full border-2 border-current/25 border-t-current",
        className,
      )}
    />
  );
}
