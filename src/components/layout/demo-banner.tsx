"use client";

import { useTransition } from "react";
import { LogOut, Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exitDemoAction } from "@/app/actions/demo";

export function DemoBanner({ sessionId }: { sessionId?: string }) {
  const [isPending, startTransition] = useTransition();

  const handleExit = () => {
    startTransition(async () => {
      await exitDemoAction(sessionId);
    });
  };

  return (
    <div className="relative z-40 border-b border-amber-500/30 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/15 px-4 py-2 text-xs text-amber-900 dark:text-amber-200">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/25 px-2 py-0.5 font-bold uppercase tracking-wider text-[11px] text-amber-900 dark:text-amber-100 border border-amber-500/30">
            <Sparkles className="h-3 w-3" />
            DEMO MODE
          </span>
          <span className="hidden sm:inline font-medium">
            Temporary isolated environment. You have full CRUD permissions on sample data. Resets upon logout.
          </span>
          <span className="sm:hidden font-medium">
            Sample data only. Resets on exit.
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleExit}
          disabled={isPending}
          className="h-7 border-amber-600/30 bg-amber-50/50 hover:bg-amber-100/80 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-100 text-xs font-medium"
        >
          {isPending ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogOut className="mr-1.5 h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
          )}
          {isPending ? "Exiting…" : "Exit Demo"}
        </Button>
      </div>
    </div>
  );
}
