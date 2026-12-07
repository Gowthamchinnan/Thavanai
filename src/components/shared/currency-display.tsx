import { formatINR, type MoneyInput } from "@/lib/money";
import { cn } from "@/lib/utils";

export type CurrencyTone = "default" | "emerald" | "gold" | "rose" | "indigo";
export type CurrencySize = "xs" | "sm" | "md" | "lg" | "xl";

const TONE_CLASSES: Record<CurrencyTone, string> = {
  default: "text-[#051F20] dark:text-[#DAF1DE]",
  emerald: "text-[#235347] dark:text-[#8EB69B]",
  gold: "text-[#B45309] dark:text-amber-400",
  rose: "text-[#BE123C] dark:text-rose-400",
  indigo: "text-[#163832] dark:text-[#DAF1DE]",
};

const SIZE_CLASSES: Record<CurrencySize, string> = {
  xs: "text-xs font-semibold tracking-tight",
  sm: "text-sm font-semibold tracking-tight",
  md: "text-base font-semibold tracking-tight",
  lg: "text-xl font-semibold tracking-tight",
  xl: "text-xl font-bold tracking-tight sm:text-2xl",
};

const DECIMAL_SIZE_CLASSES: Record<CurrencySize, string> = {
  xs: "text-[10px]",
  sm: "text-[11px]",
  md: "text-xs",
  lg: "text-xs",
  xl: "text-xs sm:text-sm",
};

export function CurrencyDisplay({
  amount,
  tone = "default",
  size = "md",
  showDecimals = true,
  strikethrough = false,
  className,
  decimalClassName,
}: {
  amount: MoneyInput;
  tone?: CurrencyTone;
  size?: CurrencySize;
  showDecimals?: boolean;
  strikethrough?: boolean;
  className?: string;
  decimalClassName?: string;
}) {
  const formatted = formatINR(amount, { decimals: showDecimals });
  const dotIdx = showDecimals ? formatted.lastIndexOf(".") : -1;
  const integerPart = dotIdx >= 0 ? formatted.slice(0, dotIdx) : formatted;
  const decimalPart = dotIdx >= 0 ? formatted.slice(dotIdx) : "";

  return (
    <span
      className={cn(
        "num inline-flex items-baseline tabular-nums",
        SIZE_CLASSES[size],
        strikethrough ? "line-through text-[#8EB69B]" : TONE_CLASSES[tone],
        className,
      )}
    >
      <span>{integerPart}</span>
      {decimalPart ? (
        <span
          className={cn(
            "font-medium text-[#8EB69B]",
            DECIMAL_SIZE_CLASSES[size],
            strikethrough ? "line-through" : undefined,
            decimalClassName,
          )}
        >
          {decimalPart}
        </span>
      ) : null}
    </span>
  );
}
