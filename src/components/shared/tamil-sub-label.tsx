import { cn } from "@/lib/utils";

export function TamilSubLabel({
  show,
  text,
  className,
}: {
  show?: boolean;
  text: string;
  className?: string;
}) {
  if (!show) return null;
  return (
    <span
      className={cn(
        "block text-[11px] font-normal leading-snug text-muted-foreground break-words",
        className,
      )}
    >
      {text}
    </span>
  );
}
