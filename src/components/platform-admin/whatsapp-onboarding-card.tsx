"use client";

import * as React from "react";
import { Check, CheckCircle2, Copy, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  buildWhatsAppOnboardingMessage,
  buildWhatsAppOnboardingUrl,
  type OnboardingEnabledFeatures,
  type WhatsAppOnboardingLanguage,
} from "@/lib/platform/whatsapp-onboarding";

export interface OnboardingCredentialsData {
  clientName: string;
  phone?: string | null;
  loginUrl: string;
  userId: string;
  password: string;
  enabledFeatures?: OnboardingEnabledFeatures;
}

export function OnboardingCredentialsPanel({
  credentials,
  onDone,
}: {
  credentials: OnboardingCredentialsData;
  onDone: () => void;
}) {
  const [language, setLanguage] = React.useState<WhatsAppOnboardingLanguage>("ta");
  const [copied, setCopied] = React.useState(false);

  const message = React.useMemo(
    () =>
      buildWhatsAppOnboardingMessage({
        brandName: "GS Portal",
        clientName: credentials.clientName,
        phone: credentials.phone,
        loginUrl: credentials.loginUrl,
        userId: credentials.userId,
        password: credentials.password,
        enabledFeatures: credentials.enabledFeatures,
        language,
      }),
    [credentials, language],
  );

  const whatsappUrl = React.useMemo(
    () =>
      buildWhatsAppOnboardingUrl({
        brandName: "GS Portal",
        clientName: credentials.clientName,
        phone: credentials.phone,
        loginUrl: credentials.loginUrl,
        userId: credentials.userId,
        password: credentials.password,
        enabledFeatures: credentials.enabledFeatures,
        language,
      }),
    [credentials, language],
  );

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      toast.success("Copied!");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy message.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <div className="min-w-0">
          <p className="font-semibold">Onboarding Credentials Ready</p>
          <p className="mt-0.5 break-words text-[11px] opacity-90">
            {credentials.clientName} · <span className="font-mono">{credentials.userId}</span>
          </p>
        </div>
      </div>

      {/* Language Toggle Pills (Default: தமிழ்) */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Message language">
        <button
          type="button"
          onClick={() => setLanguage("ta")}
          aria-pressed={language === "ta"}
          className={cn(
            "min-h-9 rounded-full border px-3.5 py-1 text-xs font-semibold transition-colors",
            language === "ta"
              ? "border-[#004643] bg-[#004643] text-white"
              : "border-border bg-card text-foreground hover:bg-muted",
          )}
        >
          தமிழ் (Tamil)
        </button>
        <button
          type="button"
          onClick={() => setLanguage("en")}
          aria-pressed={language === "en"}
          className={cn(
            "min-h-9 rounded-full border px-3.5 py-1 text-xs font-semibold transition-colors",
            language === "en"
              ? "border-[#004643] bg-[#004643] text-white"
              : "border-border bg-card text-foreground hover:bg-muted",
          )}
        >
          English
        </button>
      </div>

      {/* Scrollable Message Preview */}
      <div className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/35 p-3 text-xs leading-relaxed text-foreground">
        {message}
      </div>

      {/* Primary WhatsApp Share + Copy + Done */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          asChild
          className="min-h-11 flex-1 bg-[#16A34A] text-xs font-semibold text-white hover:bg-[#15803D] dark:bg-[#16A34A] dark:text-white dark:hover:bg-[#15803D]"
        >
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="h-4 w-4" /> Share on WhatsApp
          </a>
        </Button>
        <Button type="button" variant="outline" onClick={handleCopy} className="min-h-11 shrink-0 text-xs font-semibold">
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied!" : "Copy Message"}
        </Button>
      </div>

      <Button type="button" variant="ghost" onClick={onDone} className="min-h-10 w-full text-xs text-muted-foreground">
        Done / Close
      </Button>
    </div>
  );
}

export function OnboardingCredentialsDialog({
  open,
  credentials,
  onDone,
}: {
  open: boolean;
  credentials: OnboardingCredentialsData | null;
  onDone: () => void;
}) {
  return (
    <Dialog open={open && credentials !== null} onOpenChange={(nextOpen) => !nextOpen && onDone()}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">Onboarding Credentials Ready</DialogTitle>
        </DialogHeader>
        {credentials ? <OnboardingCredentialsPanel credentials={credentials} onDone={onDone} /> : null}
      </DialogContent>
    </Dialog>
  );
}
