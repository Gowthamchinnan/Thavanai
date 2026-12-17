"use client";

import * as React from "react";
import { flushSync } from "react-dom";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

type ViewTransitionLike = {
  ready: Promise<void>;
  finished: Promise<void>;
};

type DocumentWithViewTransition = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionLike;
};

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  const cleanupTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    setMounted(true);
    return () => {
      if (cleanupTimer.current) clearTimeout(cleanupTimer.current);
    };
  }, []);

  function handleToggle(event: React.MouseEvent<HTMLButtonElement>) {
    const nextTheme = resolvedTheme === "dark" ? "light" : "dark";
    const rect = event.currentTarget.getBoundingClientRect();
    // Keyboard activation reports (0,0): ripple from the button center instead.
    const keyboardTriggered = event.detail === 0 || (event.clientX === 0 && event.clientY === 0);
    const x = keyboardTriggered ? rect.left + rect.width / 2 : event.clientX;
    const y = keyboardTriggered ? rect.top + rect.height / 2 : event.clientY;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const doc = document as DocumentWithViewTransition;

    if (doc.startViewTransition && !reduceMotion) {
      try {
        const transition = doc.startViewTransition(() => {
          flushSync(() => setTheme(nextTheme));
        });
        transition.ready
          .then(() => {
            document.documentElement.animate(
              {
                clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`],
              },
              {
                duration: 500,
                easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                pseudoElement: "::view-transition-new(root)",
              } as KeyframeAnimationOptions & { pseudoElement: string },
            );
          })
          .catch(() => {
            // Transition aborted (e.g. rapid taps) - the theme change already committed.
          });
        return;
      } catch {
        // Some browsers/emulators throw when another transition is running.
        // Fall through so setTheme still executes.
      }
    }

    // Fallback: smooth color cross-fade without the circular reveal.
    document.documentElement.classList.add("theme-transitioning");
    setTheme(nextTheme);
    if (cleanupTimer.current) clearTimeout(cleanupTimer.current);
    cleanupTimer.current = setTimeout(() => {
      document.documentElement.classList.remove("theme-transitioning");
      cleanupTimer.current = null;
    }, 480);
  }

  return (
    <Button type="button" variant="ghost" size="icon" aria-label="Toggle dark mode" onClick={handleToggle} className="cursor-pointer">
      <span
        className={`inline-flex h-4 w-4 items-center justify-center transition-transform duration-300 ${
          mounted && resolvedTheme === "dark" ? "rotate-180" : "rotate-0"
        }`}
      >
        {mounted && resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </span>
    </Button>
  );
}
