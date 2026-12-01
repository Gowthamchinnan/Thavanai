import { cn } from "@/lib/utils";

const TONES = {
  default: "bg-card text-foreground",
  primary: "border-primary/30 bg-accent/60 text-foreground",
  soft: "bg-muted/35 text-foreground",
  rose: "border-rose-200 bg-rose-50/70 text-rose-950 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100",
} as const;

export function StatCard({
  label,
  sublabel,
  value,
  hint,
  tone = "default",
  valueClassName,
}: {
  label: string;
  sublabel?: string;
  value: string;
  hint?: string;
  tone?: keyof typeof TONES;
  valueClassName?: string;
}) {
  return (
    <div className={cn("flex flex-col justify-between rounded-xl border border-border p-4 shadow-xs", TONES[tone])}>
      <div>
        <p className="text-xs font-medium text-foreground/85">{label}</p>
        {sublabel ? <p className="mt-0.5 text-[11px] text-muted-foreground">{sublabel}</p> : null}
      </div>
      <div className="mt-2.5">
        <p className={cn("num text-xl font-semibold tracking-tight sm:text-2xl", tone === "primary" && "text-primary", valueClassName)}>
          {value}
        </p>
        {hint ? <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );
}
