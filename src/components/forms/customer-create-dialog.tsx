"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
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
import { LoanCreateDialog } from "@/components/forms/loan-create-dialog";
import type { CreatedCustomerSummary, CustomerFormSuccessMeta } from "@/components/forms/customer-form";
import type { LoanCategoryPermissions } from "@/lib/services/feature-guard";

const CustomerForm = dynamic(
  () => import("@/components/forms/customer-form").then((m) => m.CustomerForm),
  { loading: () => <RoyalLoader compact label="Loading customer form…" /> },
);

function fallbackTodayISO(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export interface CustomerCreateDialogProps {
  permissions?: LoanCategoryPermissions;
  runVatiFlexibleDays?: boolean;
  tamilHelperLabels?: boolean;
  today?: string;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCreated?: (customerId: string) => void;
}

export function CustomerCreateDialog({
  permissions,
  runVatiFlexibleDays = false,
  tamilHelperLabels = false,
  today,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onCreated,
}: CustomerCreateDialogProps) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = React.useState(false);
  const [pendingLoanCustomer, setPendingLoanCustomer] = React.useState<CreatedCustomerSummary | null>(null);
  const effectiveToday = today || fallbackTodayISO();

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
    (newCustomerId: string, meta?: CustomerFormSuccessMeta) => {
      setOpen(false);
      router.refresh();
      if (meta?.openLoanModal && meta.customer) {
        setPendingLoanCustomer(meta.customer);
        return;
      }
      if (onCreated) {
        onCreated(newCustomerId);
      }
    },
    [setOpen, router, onCreated],
  );

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        {trigger ? (
          <DialogTrigger asChild>{trigger}</DialogTrigger>
        ) : (
          <DialogTrigger asChild>
            <Button size="sm">
              <UserPlus className="h-4 w-4" /> Add customer
            </Button>
          </DialogTrigger>
        )}
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add Customer</DialogTitle>
            <DialogDescription>
              Enter customer contact details. A unique customer code will be assigned automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            {open && (
              <CustomerForm
                mode="create"
                permissions={permissions}
                onSuccess={handleSuccess}
                onCancel={() => setOpen(false)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {pendingLoanCustomer ? (
        <LoanCreateDialog
          hideTrigger
          open={true}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setPendingLoanCustomer(null);
          }}
          customers={[pendingLoanCustomer]}
          initialCustomerId={pendingLoanCustomer.id}
          today={effectiveToday}
          permissions={permissions}
          runVatiFlexibleDays={runVatiFlexibleDays}
          tamilHelperLabels={tamilHelperLabels}
          onCreated={(loanId) => {
            setPendingLoanCustomer(null);
            router.push(`/loans/${loanId}`);
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Full-page customer creation flow (`/customers/new`) that launches the unified
 * `LoanCreateDialog` (`LoanForm`) immediately when "Create first loan immediately" is checked.
 */
export function NewCustomerFlow({
  permissions,
  runVatiFlexibleDays = false,
  tamilHelperLabels = false,
  today,
}: {
  permissions: LoanCategoryPermissions;
  runVatiFlexibleDays?: boolean;
  tamilHelperLabels?: boolean;
  today: string;
}) {
  const router = useRouter();
  const [pendingLoanCustomer, setPendingLoanCustomer] = React.useState<CreatedCustomerSummary | null>(null);

  return (
    <>
      <CustomerForm
        mode="create"
        permissions={permissions}
        onSuccess={(newCustomerId, meta) => {
          if (meta?.openLoanModal && meta.customer) {
            setPendingLoanCustomer(meta.customer);
            return;
          }
          router.push(`/customers/${newCustomerId}`);
          router.refresh();
        }}
      />

      {pendingLoanCustomer ? (
        <LoanCreateDialog
          hideTrigger
          open={true}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              const targetId = pendingLoanCustomer.id;
              setPendingLoanCustomer(null);
              router.push(`/customers/${targetId}`);
              router.refresh();
            }
          }}
          customers={[pendingLoanCustomer]}
          initialCustomerId={pendingLoanCustomer.id}
          today={today}
          permissions={permissions}
          runVatiFlexibleDays={runVatiFlexibleDays}
          tamilHelperLabels={tamilHelperLabels}
          onCreated={(loanId) => {
            setPendingLoanCustomer(null);
            router.push(`/loans/${loanId}`);
          }}
        />
      ) : null}
    </>
  );
}
