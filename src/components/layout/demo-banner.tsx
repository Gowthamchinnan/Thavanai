"use client";

import { useTransition } from "react";
import { FlaskConical, Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { exitDemoAction } from "@/app/actions/demo";

export function DemoBanner() {
  const [isPending, startTransition] = useTransition();

  const handleExit = () => {
    startTransition(async () => {
      await exitDemoAction();
    });
  };

  return (
    <div className="relative z-40 w-full px-3 pt-3 sm:px-4 lg:pl-[calc(16rem+1rem)]">
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-between gap-3 rounded-2xl border border-amber-300/70 bg-linear-to-r from-amber-50 via-white to-amber-50 px-4 py-3 shadow-[0_8px_24px_-12px_rgba(180,83,9,0.35)] ring-1 ring-amber-500/10 sm:flex-row sm:gap-4 sm:px-5 dark:border-amber-800/60 dark:from-amber-950/50 dark:via-zinc-950 dark:to-amber-950/50 dark:ring-amber-400/10">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/15 text-amber-700 shadow-inner dark:border-amber-500/30 dark:text-amber-300">
            <FlaskConical className="h-4 w-4" />
          </span>
          <div className="min-w-0 text-center sm:text-left">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-800 dark:text-amber-200">
              Demo Mode
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-amber-900/70 dark:text-amber-100/70">
              Temporary isolated environment · Resets upon logout
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={handleExit}
          disabled={isPending}
          className="h-8 w-full shrink-0 border-amber-500/40 bg-white/70 text-xs font-semibold text-amber-900 shadow-sm hover:bg-amber-100/80 sm:w-auto dark:bg-amber-950/40 dark:text-amber-100 dark:hover:bg-amber-900/60"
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
