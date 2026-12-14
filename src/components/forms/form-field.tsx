import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function FormField({
  label,
  tamilLabel,
  htmlFor,
  error,
  hint,
  children,
  required,
  className,
}: {
  label: string;
  tamilLabel?: string | null;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
  required?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <div>
        <Label htmlFor={htmlFor}>
          {label}
          {required ? <span className="ml-0.5 text-rose-600">*</span> : null}
        </Label>
        {tamilLabel ? (
          <span className="mt-0.5 block text-[11px] font-normal leading-snug text-muted-foreground break-words">
            {tamilLabel}
          </span>
        ) : null}
      </div>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
