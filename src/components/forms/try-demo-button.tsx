"use client";

import * as React from "react";
import { useTransition } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoyalInlineSpinner } from "@/components/shared/royal-loader";
import { startDemoAction } from "@/app/actions/demo";

export function TryDemoButton() {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const handleClick = () => {
    setError(null);
    startTransition(async () => {
      const res = await startDemoAction();
      if (res?.error) {
        setError(res.error);
      }
    });
  };

  return (
    <div className="w-full space-y-3">
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-left text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
        >
          {error}
        </div>
      ) : null}
      <Button
        type="button"
        variant="outline"
        onClick={handleClick}
        disabled={isPending}
        className="h-10 w-full rounded-full border border-slate-300/80 bg-white/60 font-medium text-slate-800 transition-all duration-150 hover:-translate-y-0.5 hover:bg-white/85 active:scale-[0.98] motion-reduce:hover:translate-y-0 dark:border-white/15 dark:bg-white/5 dark:text-slate-100 dark:hover:bg-white/10"
      >
        {isPending ? (
          <>
            <RoyalInlineSpinner />
            <span>Preparing demo workspace…</span>
          </>
        ) : (
          <>
            <Play className="h-3.5 w-3.5" />
            <span>Try Demo</span>
          </>
        )}
      </Button>
    </div>
  );
}
