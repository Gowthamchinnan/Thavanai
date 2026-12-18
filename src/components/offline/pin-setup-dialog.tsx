"use client";

import * as React from "react";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { validatePinStrength } from "@/lib/offline/pin-crypto";
import type { SetupOfflinePinResult } from "@/lib/offline/session";

export function PinSetupDialog({
  open,
  reasonNotice,
  onOpenChange,
  onDismiss,
  onSetupPin,
}: {
  open: boolean;
  reasonNotice?: string | null;
  onOpenChange: (open: boolean) => void;
  onDismiss: () => void;
  onSetupPin: (pin: string, currentPassword?: string) => Promise<SetupOfflinePinResult>;
}) {
  const [pin, setPin] = React.useState("");
  const [confirmPin, setConfirmPin] = React.useState("");
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setPin("");
      setConfirmPin("");
      setCurrentPassword("");
      setError(null);
    }
  }, [open]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const strength = validatePinStrength(pin);
    if (!strength.valid) {
      setError(strength.message);
      return;
    }
    if (pin !== confirmPin) {
      setError("PIN confirmation does not match.");
      return;
    }

    setSaving(true);
    try {
      const res = await onSetupPin(pin, currentPassword.trim() || undefined);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onDismiss();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" />
            Set offline unlock PIN
          </DialogTitle>
          <DialogDescription>
            Create a 4-digit PIN to unlock cached loans and queue collections when this device has zero signal. Valid for 7 days between online sign-ins.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {reasonNotice ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              {reasonNotice}
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
            >
              {error}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="offline-pin-input" className="text-xs font-semibold">
                4-digit PIN
              </Label>
              <Input
                id="offline-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={4}
                autoComplete="off"
                placeholder="e.g. 4829"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                className="num min-h-11 text-center text-lg tracking-[0.4em]"
                disabled={saving}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="offline-pin-confirm" className="text-xs font-semibold">
                Confirm PIN
              </Label>
              <Input
                id="offline-pin-confirm"
                type="password"
                inputMode="numeric"
                maxLength={4}
                autoComplete="off"
                placeholder="••••"
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                className="num min-h-11 text-center text-lg tracking-[0.4em]"
                disabled={saving}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="offline-pin-account-pw" className="text-xs font-semibold">
              Account password (optional confirmation)
            </Label>
            <Input
              id="offline-pin-account-pw"
              type="password"
              autoComplete="current-password"
              placeholder="Optional — leave blank if just signed in"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="min-h-11 text-sm"
              disabled={saving}
            />
          </div>

          <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span>
              Avoid repeated digits (0000) or sequences (1234). Your PIN is hashed with PBKDF2-SHA256 on this device and never sent to the server.
            </span>
          </p>

          <DialogFooter className="gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => {
                onDismiss();
                onOpenChange(false);
              }}
              className="min-h-11"
            >
              Skip for now
            </Button>
            <Button
              type="submit"
              disabled={saving || pin.length !== 4 || confirmPin.length !== 4}
              className="min-h-11 bg-[#004643] text-white hover:bg-[#003634]"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save Offline PIN
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
