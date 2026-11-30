"use client";

import * as React from "react";
import { useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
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
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300 text-left"
        >
          {error}
        </div>
      ) : null}
      <Button
        type="button"
        onClick={handleClick}
        disabled={isPending}
        className="relative w-full overflow-hidden bg-gradient-to-r from-teal-600 via-emerald-600 to-teal-600 hover:from-teal-500 hover:via-emerald-500 hover:to-teal-500 text-white font-medium py-2.5 rounded-xl shadow-sm hover:shadow transition-all duration-200 border border-teal-400/20 active:scale-[0.99]"
      >
        {isPending ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-teal-100" />
            <span>Setting up isolated demo environment…</span>
          </>
        ) : (
          <>
            <Sparkles className="h-4 w-4 text-teal-200 animate-pulse" />
            <span className="font-semibold tracking-wide">Try Demo</span>
          </>
        )}
      </Button>
    </div>
  );
}
