"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Mic } from "lucide-react";
import { toast } from "sonner";
import { toggleClientSmartVoiceAction } from "@/app/actions/platform-super-control";
import { cn } from "@/lib/utils";

interface SmartVoiceSwitchProps {
  clientId: string;
  clientName: string;
  enabled: boolean;
  compact?: boolean;
  onChanged?: (next: boolean) => void;
}

export function SmartVoiceSwitch({
  clientId,
  clientName,
  enabled,
  compact = false,
  onChanged,
}: SmartVoiceSwitchProps) {
  const router = useRouter();
  const [checked, setChecked] = React.useState(enabled);
  const [pending, setPending] = React.useState(false);

  React.useEffect(() => {
    setChecked(enabled);
  }, [enabled]);

  async function handleToggle() {
    if (pending) return;
    const previous = checked;
    const next = !previous;
    setChecked(next);
    setPending(true);
    try {
      const res = await toggleClientSmartVoiceAction(clientId, next);
      if (!res.ok) {
        setChecked(previous);
        toast.error(res.message);
        return;
      }
      const resolved = res.smartVoiceEnabled ?? next;
      setChecked(resolved);
      onChanged?.(resolved);
      toast.success(res.message ?? `Smart Voice ${resolved ? "ON" : "OFF"} for ${clientName}.`);
      router.refresh();
    } catch {
      setChecked(previous);
      toast.error("Could not update Smart Voice setting.");
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`Toggle Smart Voice for ${clientName}`}
      disabled={pending}
      onClick={() => void handleToggle()}
      className={cn(
        "inline-flex items-center justify-between gap-2.5 rounded-xl border text-left transition-colors disabled:opacity-60",
        compact ? "min-h-9 px-2.5 py-1 text-xs" : "min-h-11 w-full px-3 py-2 text-xs",
        checked
          ? "border-[#004643]/40 bg-[#D6E4E1]/65 text-[#072422] dark:border-[#333537] dark:bg-[#282A2C] dark:text-[#F0EDE5]"
          : "border-border bg-background text-foreground hover:bg-muted/40",
      )}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
        <Mic className={cn("h-3.5 w-3.5 shrink-0", checked ? "text-[#004643] dark:text-[#F0EDE5]" : "text-muted-foreground")} />
        <span className="truncate">Smart Voice</span>
        <span
          className={cn(
            "rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
            checked
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "bg-muted text-muted-foreground",
          )}
        >
          {pending ? "…" : checked ? "ON" : "OFF"}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-[#004643] dark:bg-[#F0EDE5]" : "bg-muted-foreground/30",
        )}
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform dark:bg-[#131314]",
            checked ? "translate-x-4.5" : "translate-x-1",
          )}
        />
      </span>
    </button>
  );
}
