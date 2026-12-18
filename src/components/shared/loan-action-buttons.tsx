"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Ban, CheckCircle2, Loader2, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { activateLoanAction, cancelLoanAction, deleteLoanAction, writeOffLoanAction } from "@/app/actions/loans";

export function LoanActionButtons({
  loanId,
  reference,
  status,
  customerId,
  paymentsCount = 0,
}: {
  loanId: string;
  reference: string;
  status: string;
  customerId?: string;
  paymentsCount?: number;
}) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<"activate" | "cancel" | "writeoff" | "delete" | null>(null);
  const [reason, setReason] = React.useState("");
  const [confirmReference, setConfirmReference] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const pendingRef = React.useRef(false);

  const referenceMatches = confirmReference.trim().toUpperCase() === reference.toUpperCase();

  function closeDialog() {
    if (pending) return;
    setDialog(null);
    setReason("");
    setConfirmReference("");
  }

  async function run() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      const actionType = dialog;
      const result =
        actionType === "activate"
          ? await activateLoanAction(loanId)
          : actionType === "cancel"
            ? await cancelLoanAction(loanId)
            : actionType === "writeoff"
              ? await writeOffLoanAction({ loanId, reason })
              : await deleteLoanAction({ loanId, confirmReference, reason });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message ?? "Loan updated.");
      setDialog(null);
      setReason("");
      setConfirmReference("");
      if (actionType === "writeoff" || actionType === "delete") {
        router.replace(customerId ? `/customers/${customerId}` : "/loans");
      }
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the loan. Please try again.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return (
    <>
      {status === "DRAFT" ? (
        <>
          <Button size="sm" onClick={() => setDialog("activate")}>
            <CheckCircle2 className="h-4 w-4" /> Activate loan
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDialog("cancel")}>
            <Ban className="h-4 w-4" /> Cancel draft
          </Button>
        </>
      ) : status === "ACTIVE" ? (
        <Button size="sm" variant="outline" onClick={() => setDialog("writeoff")}>
          <TriangleAlert className="h-4 w-4" /> Close Loan
        </Button>
      ) : null}

      <Button
        size="sm"
        variant="outline"
        className="border-rose-300 text-rose-700 hover:bg-rose-50 hover:text-rose-800 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
        onClick={() => {
          setReason("");
          setConfirmReference("");
          setDialog("delete");
        }}
      >
        <Trash2 className="h-4 w-4" /> Delete Loan
      </Button>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "activate"
                ? "Activate this loan?"
                : dialog === "cancel"
                  ? "Cancel this draft?"
                  : dialog === "writeoff"
                    ? "Close this loan?"
                    : "Permanently delete this loan?"}
            </DialogTitle>
            <DialogDescription>
              {dialog === "activate"
                ? `Activating ${reference} generates its full installment schedule and locks the agreed terms. This cannot be undone.`
                : dialog === "cancel"
                  ? `The draft ${reference} will be marked cancelled. No financial records exist yet.`
                  : dialog === "writeoff"
                    ? "No more collections will be made for this loan. Confirming will permanently remove this loan from operational loan records and active balances, while securely archiving its write-off details and payment receipts for audit."
                    : `Use Delete Loan only for mistaken or duplicate entries. This permanently deletes ${reference} (${status}), its repayment schedule${
                        paymentsCount > 0
                          ? `, and ${paymentsCount} recorded payment ${paymentsCount === 1 ? "receipt" : "receipts"}`
                          : ""
                      } from all operational records and summary totals. This action cannot be undone.`}
            </DialogDescription>
          </DialogHeader>
          {dialog === "writeoff" ? (
            <div className="space-y-2">
              <label htmlFor="writeoff-reason" className="text-sm font-medium">
                Why are you closing this loan? <span className="text-rose-600">*</span>
              </label>
              <Input
                id="writeoff-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Enter the reason for closing this loan..."
              />
            </div>
          ) : dialog === "delete" ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                Unlike <strong>Close Loan</strong>, deleting a loan erases it from financial totals and does not keep a write-off archive. An audit log entry will be kept.
              </div>
              <div className="space-y-1.5">
                <label htmlFor="delete-loan-confirm-ref" className="text-sm font-medium">
                  Type <span className="font-mono font-semibold">{reference}</span> to confirm{" "}
                  <span className="text-rose-600">*</span>
                </label>
                <Input
                  id="delete-loan-confirm-ref"
                  value={confirmReference}
                  onChange={(event) => setConfirmReference(event.target.value)}
                  placeholder={reference}
                  autoComplete="off"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="delete-loan-reason" className="text-sm font-medium">
                  Reason for permanent deletion <span className="text-rose-600">*</span>
                </label>
                <Input
                  id="delete-loan-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="e.g. Duplicate entry created by mistake"
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog} disabled={pending}>
              {dialog === "writeoff" || dialog === "delete" ? "Cancel" : "Go back"}
            </Button>
            <Button
              variant={dialog === "activate" ? "default" : "destructive"}
              onClick={run}
              disabled={
                pending ||
                (dialog === "writeoff" && reason.trim().length < 5) ||
                (dialog === "delete" && (!referenceMatches || reason.trim().length < 5))
              }
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {dialog === "activate"
                ? "Activate"
                : dialog === "cancel"
                  ? "Cancel draft"
                  : dialog === "writeoff"
                    ? "Confirm Closure"
                    : "Permanently Delete Loan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
