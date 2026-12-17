"use client";

import * as React from "react";
import { Eye, EyeOff, KeyRound, Loader2, RefreshCw, Users } from "lucide-react";
import { toast } from "sonner";
import type { PlatformClientUserItem, PlatformClientUsersResult } from "@/lib/services/platform-clients";
import { listClientUsersAction, resetClientUserPasswordAction } from "@/app/actions/platform-clients";
import { formatDateTimeIndia } from "@/lib/dates";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  OnboardingCredentialsPanel,
  type OnboardingCredentialsData,
} from "@/components/platform-admin/whatsapp-onboarding-card";
import type { OnboardingEnabledFeatures } from "@/lib/platform/whatsapp-onboarding";

interface ClientUsersResetSectionProps {
  clientId: string;
  clientName: string;
  clientPhone?: string | null;
  enabledFeatures?: OnboardingEnabledFeatures;
  initialResult?: PlatformClientUsersResult;
  loadOnMount?: boolean;
}

export function ClientUsersResetSection({
  clientId,
  clientName,
  clientPhone = null,
  enabledFeatures,
  initialResult,
  loadOnMount = false,
}: ClientUsersResetSectionProps) {
  const [result, setResult] = React.useState<PlatformClientUsersResult>(
    initialResult ?? { users: [], source: "tenant_db" },
  );
  const [loading, setLoading] = React.useState<boolean>(loadOnMount && !initialResult);
  const [selectedUser, setSelectedUser] = React.useState<PlatformClientUserItem | null>(null);

  const loadUsers = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await listClientUsersAction(clientId);
      if (!res.ok) {
        setResult({ users: [], source: "unavailable", message: res.message });
        return;
      }
      setResult({ users: res.users, source: res.source, message: res.message });
    } catch {
      setResult({ users: [], source: "unavailable", message: "Could not load users for this client." });
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  React.useEffect(() => {
    if (loadOnMount && !initialResult) {
      void loadUsers();
    }
  }, [loadOnMount, initialResult, loadUsers]);

  return (
    <div className="space-y-3">
      {loading ? (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Loading tenant users…</span>
        </div>
      ) : result.source === "not_provisioned" ? (
        <p className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
          {result.message || "Tenant user accounts will appear once database provisioning completes."}
        </p>
      ) : result.source === "unavailable" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <span>{result.message || "Unable to reach client database to list users."}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadUsers()} className="h-8 text-xs">
            <RefreshCw className="h-3 w-3" /> Retry
          </Button>
        </div>
      ) : result.users.length === 0 ? (
        <p className="rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
          No user accounts found in this client database.
        </p>
      ) : (
        <div className="space-y-2">
          {result.users.map((user) => (
            <div
              key={user.id}
              className="flex flex-col gap-2.5 rounded-xl border border-border bg-background/70 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 shrink-0 text-primary" />
                  <p className="truncate text-xs font-semibold text-foreground">{user.name}</p>
                </div>
                <p className="truncate font-mono text-xs text-muted-foreground">{user.email}</p>
                <p className="text-[11px] text-muted-foreground">
                  Last login: {user.lastLoginAt ? formatDateTimeIndia(new Date(user.lastLoginAt)) : "Never"}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedUser(user)}
                className="min-h-10 shrink-0 border-[#004643]/35 text-xs font-semibold hover:bg-[#D6E4E1]/60 dark:border-[#333537]/35 dark:hover:bg-[#003634]"
              >
                <KeyRound className="h-3.5 w-3.5" /> Reset Password
              </Button>
            </div>
          ))}
        </div>
      )}

      <ResetPasswordDialog
        clientId={clientId}
        clientName={clientName}
        clientPhone={clientPhone}
        enabledFeatures={enabledFeatures}
        user={selectedUser}
        onClose={() => setSelectedUser(null)}
      />
    </div>
  );
}

function ResetPasswordDialog({
  clientId,
  clientName,
  clientPhone,
  enabledFeatures,
  user,
  onClose,
}: {
  clientId: string;
  clientName: string;
  clientPhone?: string | null;
  enabledFeatures?: OnboardingEnabledFeatures;
  user: PlatformClientUserItem | null;
  onClose: () => void;
}) {
  const [newPassword, setNewPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [completedCredentials, setCompletedCredentials] = React.useState<OnboardingCredentialsData | null>(null);

  React.useEffect(() => {
    if (user) {
      setNewPassword("");
      setShowPassword(false);
      setError(null);
      setCompletedCredentials(null);
    }
  }, [user]);

  const handleCloseAll = React.useCallback(() => {
    setNewPassword("");
    setShowPassword(false);
    setError(null);
    setCompletedCredentials(null);
    onClose();
  }, [onClose]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await resetClientUserPasswordAction({
        clientId,
        userId: user.id,
        newPassword,
      });
      if (!res.ok) {
        const msg = res.fieldErrors?.newPassword ?? res.message;
        setError(msg);
        toast.error(res.message);
        return;
      }
      const loginUrl = typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";
      const passwordForCard = newPassword;
      setNewPassword("");
      setShowPassword(false);
      setCompletedCredentials({
        clientName,
        phone: clientPhone ?? null,
        loginUrl,
        userId: user.email,
        password: passwordForCard,
        enabledFeatures: enabledFeatures ?? {
          thavanai: true,
          vatti: true,
          runVati: true,
          fundPartners: false,
        },
      });
      toast.success(res.message ?? `Password reset for ${user.email}.`);
    } catch {
      setError("Could not reset user password. Please try again.");
      toast.error("Could not reset user password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={user !== null}
      onOpenChange={(open) => {
        if (!open && !saving) {
          handleCloseAll();
        }
      }}
    >
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base">
            {completedCredentials ? "Onboarding Credentials Ready" : "Reset Password"}
          </DialogTitle>
        </DialogHeader>

        {completedCredentials ? (
          <OnboardingCredentialsPanel credentials={completedCredentials} onDone={handleCloseAll} />
        ) : user ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1 rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <p>
                <span className="text-muted-foreground">Client:</span>{" "}
                <span className="font-semibold text-foreground">{clientName}</span>
              </p>
              <p>
                <span className="text-muted-foreground">User:</span>{" "}
                <span className="font-medium text-foreground">{user.name}</span>
              </p>
              <p>
                <span className="text-muted-foreground">Email:</span>{" "}
                <span className="font-mono text-foreground">{user.email}</span>
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reset-client-user-password" className="text-xs font-medium">
                New Password
              </Label>
              <div className="relative">
                <Input
                  id="reset-client-user-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  minLength={8}
                  placeholder="Minimum 8 characters"
                  className="min-h-11 pr-10"
                  disabled={saving}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide new password" : "Show new password"}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                  disabled={saving}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {error ? (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              ) : null}
            </div>

            <Button type="submit" className="min-h-11 w-full" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {saving ? "Saving…" : "Save Password"}
            </Button>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
