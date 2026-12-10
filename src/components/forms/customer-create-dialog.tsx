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

import type { LoanCategoryPermissions } from "@/lib/services/feature-guard";

const CustomerForm = dynamic(
  () => import("@/components/forms/customer-form").then((m) => m.CustomerForm),
  { loading: () => <RoyalLoader compact label="Loading customer form…" /> },
);

export interface CustomerCreateDialogProps {
  permissions?: LoanCategoryPermissions;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCreated?: (customerId: string) => void;
}

export function CustomerCreateDialog({
  permissions,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onCreated,
}: CustomerCreateDialogProps) {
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
    (newCustomerId: string) => {
      setOpen(false);
      router.refresh();
      if (onCreated) {
        onCreated(newCustomerId);
      }
    },
    [setOpen, router, onCreated],
  );

  return (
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
  );
}
