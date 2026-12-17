"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Lightweight top progress bar for App Router navigations.
 *
 * The App Router emits no route-change events, so a capture-phase click
 * listener starts the bar the moment an internal link is pressed and
 * `usePathname` completes it when the new route is committed. No polling,
 * no dependencies, no layout work.
 */
export function NavProgress() {
  const pathname = usePathname();
  const [visible, setVisible] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const activeRef = React.useRef(false);
  const safetyTimer = React.useRef<number | null>(null);

  const clearSafetyTimer = React.useCallback(() => {
    if (safetyTimer.current !== null) {
      window.clearTimeout(safetyTimer.current);
      safetyTimer.current = null;
    }
  }, []);

  React.useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as Element | null)?.closest?.("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;

      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (query-only links included) - nothing to wait for.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      activeRef.current = true;
      setVisible(true);
      setProgress(12);
      clearSafetyTimer();
      // Never leave a stuck bar if the navigation is cancelled or fails.
      safetyTimer.current = window.setTimeout(() => {
        activeRef.current = false;
        setVisible(false);
        setProgress(0);
      }, 12_000);
    }

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearSafetyTimer();
    };
  }, [clearSafetyTimer]);

  // Ease towards 90% while the navigation is in flight.
  React.useEffect(() => {
    if (!visible) return;
    const id = window.setInterval(() => {
      setProgress((current) => (current >= 90 ? current : current + Math.max(1.5, (90 - current) * 0.12)));
    }, 180);
    return () => window.clearInterval(id);
  }, [visible]);

  // Complete as soon as the new route commits.
  React.useEffect(() => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearSafetyTimer();
    setProgress(100);
    const timeout = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 220);
    return () => window.clearTimeout(timeout);
  }, [pathname, clearSafetyTimer]);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-[70] h-0.5 transition-opacity duration-200",
        visible ? "opacity-100" : "opacity-0",
      )}
    >
      <div
        className="h-full bg-[#004643] shadow-[0_0_8px_rgba(0,70,67,0.55)] transition-[width] duration-200 ease-out dark:bg-[#F0EDE5] dark:shadow-[0_0_8px_rgba(240,237,229,0.45)]"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
