"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

const COOKIE_NAME = "demo_tamil_labels";
const COOKIE_MAX_AGE = 8 * 60 * 60; // seconds - matches the demo session JWT lifetime

function readPreference(): boolean {
  if (typeof document === "undefined") return true;
  const match = document.cookie.split("; ").find((row) => row.startsWith(`${COOKIE_NAME}=`));
  // Demo default is ON unless the user explicitly turned it off.
  return match?.split("=")[1] !== "off";
}

/**
 * Demo-only pill that flips Tamil helper labels live. The choice is stored in a
 * cookie (no database write - demo settings are read-only) and a soft server
 * refresh re-renders the pages with the new flag.
 */
export function TamilLabelsToggle() {
  const router = useRouter();
  const [enabled, setEnabled] = React.useState(true);

  React.useEffect(() => {
    setEnabled(readPreference());
  }, []);

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    document.cookie = `${COOKIE_NAME}=${next ? "on" : "off"}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={enabled}
      aria-label={`Tamil helper labels ${enabled ? "on" : "off"}`}
      title="Tamil helper labels (Demo only)"
      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D5CFC2]/70 bg-[#FAF8F4]/70 px-2 text-xs font-medium text-[#072422] backdrop-blur-md transition-colors hover:bg-[#FAF8F4] dark:border-white/15 dark:bg-[#1E1F20]/70 dark:text-[#E3E3E3] dark:hover:bg-[#282A2C]"
    >
      <span className="px-0.5">தமிழ்</span>
      <span
        className={`rounded-full px-1.5 py-0.5 text-xs font-semibold ${
          enabled
            ? "bg-[#004643] text-[#F0EDE5] dark:bg-[#F0EDE5] dark:text-[#131314]"
            : "bg-[#E8E4D8] text-[#465B58] dark:bg-[#282A2C] dark:text-[#C4C7C5]"
        }`}
      >
        {enabled ? "ON" : "OFF"}
      </span>
    </button>
  );
}
