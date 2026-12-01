"use client";

import * as React from "react";
import dynamic from "next/dynamic";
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
import { RoyalLoader } from "@/components/shared/royal-loader";

const PaymentForm = dynamic(
  () => import("@/components/forms/payment-form").then((m) => m.PaymentForm),
  { loading: () => <RoyalLoader compact label="Loading payment form…" /> },
);

export interface PaymentDialogProps {
  loanId: string;
  loanReference: string;
  customerName: string;
  category: string;
  outstanding: string;
  installmentAmount: string;
  principalOutstanding: string;
  interestPending: string;
  nextDueDate: string | null;
  nextDueAmount: string | null;
  nextDueSequence: number | null;
  nowInput: string;
  loanStatus: string;
}

export function PaymentDialog(props: PaymentDialogProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = React.useState(false);
  const autoHandledRef = React.useRef(false);

  React.useEffect(() => {
    if (props.loanStatus !== "ACTIVE") return;
    const wantsPay = searchParams.get("pay") === "1" || (typeof window !== "undefined" && window.location.hash === "#record");
    if (wantsPay && !autoHandledRef.current) {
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

  if (props.loanStatus !== "ACTIVE") {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" className="font-semibold">
          <ReceiptIndianRupee className="h-4 w-4" /> Pay
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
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
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
