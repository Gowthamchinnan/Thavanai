"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, KeyRound, Lock, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useOptionalOfflineSyncContext } from "@/components/offline/offline-provider";
import { formatDateTimeIndia } from "@/lib/dates";

export function OfflinePinSettingsCard() {
  const offline = useOptionalOfflineSyncContext();
  if (!offline) return null;

  const hasSyncScreenAccess =
    offline.offlineEnabled || offline.drainOnly || offline.allEntries.length > 0;
  const showPinCard = offline.offlineEnabled && !offline.isDemo;

  if (!showPinCard && !hasSyncScreenAccess) {
    return null;
  }

  return (
    <div className="mb-4 space-y-4">
      {hasSyncScreenAccess ? (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <RefreshCw className="h-4 w-4 text-primary" /> Offline Sync &amp; Conflicts
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Inspect pending/failed offline entries, prepare offline route caches, and export JSON or CSV backups.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {offline.pendingCount > 0 ? (
                <Badge variant="outline">{offline.pendingCount} pending</Badge>
              ) : null}
              {offline.failedCount > 0 ? (
                <Badge variant="destructive">{offline.failedCount} failed</Badge>
              ) : null}
              <Button asChild size="sm" variant="outline" className="min-h-11">
                <Link href="/settings/sync">
                  Manage Sync <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </div>
          </CardHeader>
        </Card>
      ) : null}

      {showPinCard ? (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="h-4 w-4 text-primary" /> Offline Unlock PIN (4-Digit)
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                Required to unlock this device when field collection runs with zero signal. Locks automatically after 5 minutes of inactivity and expires 7 days after your last online sign-in.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={offline.hasOfflinePin ? "secondary" : "outline"}>
                {offline.hasOfflinePin ? "PIN Active" : "Not Set"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 pt-0">
            <div className="text-xs text-muted-foreground">
              {offline.offlineSession ? (
                <span>
                  Valid offline until{" "}
                  <span className="font-medium text-foreground">
                    {formatDateTimeIndia(new Date(offline.offlineSession.offlineExpiresAt))}
                  </span>
                </span>
              ) : (
                <span>Set a 4-digit PIN while online so you can still collect when signal drops.</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {offline.hasOfflinePin && !offline.isOnline ? (
                <Button type="button" variant="outline" size="sm" onClick={() => offline.lockNow()} className="min-h-11">
                  <Lock className="h-4 w-4" /> Lock Now
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                disabled={!offline.isOnline}
                onClick={() => offline.openPinSetupPrompt()}
                className="min-h-11"
              >
                <KeyRound className="h-4 w-4" />
                {offline.hasOfflinePin ? "Change Offline PIN" : "Set Offline PIN"}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
