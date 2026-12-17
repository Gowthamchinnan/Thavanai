"use client";

import * as React from "react";

/**
 * Returns `value` delayed by `delayMs`. Use it for keystroke-driven filtering
 * so long lists only recompute once the user pauses, while the input itself
 * stays fully responsive.
 */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = React.useState(value);

  React.useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timeout);
  }, [value, delayMs]);

  return debounced;
}
