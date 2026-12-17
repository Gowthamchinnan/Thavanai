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
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-left text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
        >
          {error}
        </div>
      ) : null}
      <Button
        type="button"
        variant="outline"
        onClick={handleClick}
        disabled={isPending}
        className="h-10 w-full rounded-full border border-[#D5CFC2]/60 bg-[#F0EDE5]/60 font-medium text-[#003634] transition-colors hover:bg-[#E5E0D4] dark:border-[#333537] dark:bg-[#282A2C]/40 dark:text-[#F0EDE5] dark:hover:bg-[#333537]"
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
