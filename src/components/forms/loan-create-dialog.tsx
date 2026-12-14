"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { RoyalLoader } from "@/components/shared/royal-loader";

import type { LoanCategoryPermissions } from "@/lib/loan-permissions";
import { formatEnabledCategoriesLabel } from "@/lib/loan-permissions";

const LoanForm = dynamic(
  () => import("@/components/forms/loan-form").then((m) => m.LoanForm),
  { loading: () => <RoyalLoader compact label="Loading loan form…" /> },
);

interface CustomerOption {
  id: string;
  code: string;
  fullName: string;
  mobile: string;
}

export interface LoanCreateDialogProps {
  customers: CustomerOption[];
  today: string;
  initialCustomerId?: string;
  initialCategory?: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  permissions?: LoanCategoryPermissions;
  runVatiFlexibleDays?: boolean;
  tamilHelperLabels?: boolean;
  hideTrigger?: boolean;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCreated?: (loanId: string) => void;
}

export function LoanCreateDialog({
  customers,
  today,
  initialCustomerId,
  initialCategory = "THAVANAI",
  permissions = { enableThavanai: true, enableMonthlyVatti: true, enableWeeklyRunVati: true },
  runVatiFlexibleDays = false,
  tamilHelperLabels = false,
  hideTrigger = false,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onCreated,
}: LoanCreateDialogProps) {
  const effectiveInitialCategory =
    (initialCategory === "THAVANAI" && permissions.enableThavanai) ||
    (initialCategory === "MONTHLY_VATTI" && permissions.enableMonthlyVatti) ||
    (initialCategory === "WEEKLY_RUN_VATI" && permissions.enableWeeklyRunVati)
      ? initialCategory
      : permissions.enableThavanai
        ? "THAVANAI"
        : permissions.enableMonthlyVatti
          ? "MONTHLY_VATTI"
          : "WEEKLY_RUN_VATI";
  const router = useRouter();
  const [internalOpen, setInternalOpen] = React.useState(false);

  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = React.useCallback(
    (nextOpen: boolean) => {
      if (isControlled && controlledOnOpenChange) {
        controlledOnOpenChange(nextOpen);
      } else {
        setInternalOpen(nextOpen);
      }
    },
    [isControlled, controlledOnOpenChange],
  );

  const handleSuccess = React.useCallback(
    (newLoanId: string) => {
      setOpen(false);
      router.refresh();
      if (onCreated) {
        onCreated(newLoanId);
      }
    },
    [setOpen, router, onCreated],
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {hideTrigger ? null : trigger ? (
        <DialogTrigger asChild>{trigger}</DialogTrigger>
      ) : (
        <DialogTrigger asChild>
          <Button size="sm">
            <Wallet className="h-4 w-4" /> Create loan
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Create Loan</DialogTitle>
          <DialogDescription>
            Issue a {formatEnabledCategoriesLabel(permissions, "or")} loan account.
          </DialogDescription>
        </DialogHeader>
        <div className="py-2">
          {open && (
            <LoanForm
              customers={customers}
              today={today}
              initialCustomerId={initialCustomerId}
              initialCategory={effectiveInitialCategory}
              permissions={permissions}
              runVatiFlexibleDays={runVatiFlexibleDays}
              tamilHelperLabels={tamilHelperLabels}
              isDialog={true}
              onSuccess={handleSuccess}
              onCancel={() => setOpen(false)}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
