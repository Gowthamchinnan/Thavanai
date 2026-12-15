"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ReceiptIndianRupee } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { PaymentForm } from "@/components/forms/payment-form";

export interface PaymentDialogProps {
  loanId: string;
  loanReference: string;
  customerName: string;
  customerMobile?: string;
  businessName?: string;
  trackingUrl?: string | null;
  category: string;
  frequency?: string;
  outstanding: string;
  installmentAmount: string;
  principalOutstanding: string;
  interestPending: string;
  openInterest?: string;
  nextDueDate: string | null;
  nextDueAmount: string | null;
  nextDueSequence: number | null;
  weeklyScheduledInterest?: string | null;
  interestRate?: string | null;
  runVatiPerDayRate?: boolean;
  tamilHelperLabels?: boolean;
  nowInput: string;
  loanStatus: string;
}

export function PaymentDialog(props: PaymentDialogProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = React.useState(false);
  const autoHandledRef = React.useRef(false);

  React.useEffect(() => {
    const wantsPay = searchParams.get("pay") === "1" || (typeof window !== "undefined" && window.location.hash === "#record");
    if (!wantsPay) {
      autoHandledRef.current = false;
      return;
    }
    if (props.loanStatus !== "ACTIVE") return;
    if (!autoHandledRef.current) {
      autoHandledRef.current = true;
      setOpen(true);
    }
  }, [searchParams, props.loanStatus]);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen && typeof window !== "undefined") {
      if (searchParams.get("pay") === "1" || window.location.hash === "#record") {
        router.replace(`/loans/${props.loanId}`, { scroll: false });
      }
    }
  }

  function handleSuccess() {
    setOpen(false);
    if (typeof window !== "undefined" && (searchParams.get("pay") === "1" || window.location.hash === "#record")) {
      router.replace(`/loans/${props.loanId}`, { scroll: false });
    } else {
      router.refresh();
    }
  }

  if (props.loanStatus !== "ACTIVE") {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="lg" className="font-semibold">
          <ReceiptIndianRupee className="h-4 w-4" /> Pay
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Record Manual Payment</DialogTitle>
          <DialogDescription>
            Enter the amount collected from {props.customerName} for Loan No: {props.loanReference}.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <PaymentForm
            {...props}
            onCancel={() => handleOpenChange(false)}
            onSuccess={handleSuccess}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
