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
        "block line-clamp-2 text-xs font-normal leading-tight text-muted-foreground",
        className,
      )}
    >
      {text}
    </span>
  );
}
