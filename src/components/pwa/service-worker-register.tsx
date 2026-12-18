"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  applyWaitingServiceWorkerUpdate,
  getWaitingServiceWorker,
  setWaitingServiceWorker,
  SW_UPDATE_AVAILABLE_EVENT,
} from "@/lib/offline/sw-client";

export function ServiceWorkerRegister() {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((registration) => {
          if (registration.waiting && navigator.serviceWorker.controller) {
            setWaitingServiceWorker(registration.waiting);
          }
          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                setWaitingServiceWorker(installing);
              }
            });
          });
        })
        .catch(() => {
          // Ignore registration errors in restricted/private browser contexts.
        });
    };

    if (document.readyState === "complete") {
      register();
    } else {
      window.addEventListener("load", register, { once: true });
    }

    return () => {
      window.removeEventListener("load", register);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}

export function SwUpdatePrompt({ isSyncing }: { isSyncing: boolean }) {
  const [hasUpdate, setHasUpdate] = React.useState(false);

  React.useEffect(() => {
    if (getWaitingServiceWorker()) {
      setHasUpdate(true);
    }
    const onUpdate = () => setHasUpdate(true);
    window.addEventListener(SW_UPDATE_AVAILABLE_EVENT, onUpdate);
    return () => window.removeEventListener(SW_UPDATE_AVAILABLE_EVENT, onUpdate);
  }, []);

  if (!hasUpdate) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[#004643]/30 bg-[#FAF8F4] px-4 py-2 text-xs shadow-lg dark:border-white/15 dark:bg-[#1E1F20] md:bottom-6"
    >
      <span className="font-semibold">App update available</span>
      <Button
        type="button"
        size="sm"
        disabled={isSyncing}
        onClick={() => applyWaitingServiceWorkerUpdate(isSyncing)}
        className="min-h-9 rounded-full bg-[#004643] px-3 text-xs text-white hover:bg-[#003634]"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        {isSyncing ? "Syncing…" : "Refresh"}
      </Button>
    </div>
  );
}
