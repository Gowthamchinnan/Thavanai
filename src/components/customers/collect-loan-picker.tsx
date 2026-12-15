"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export interface CollectLoanOption {
  id: string;
  label: string;
  balance: string;
}

/** Small picker shown when a customer has more than one active loan. */
export function CollectLoanPicker({ loans }: { loans: CollectLoanOption[] }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="lg">Collect</Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Collect from which loan?</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2">
          {loans.map((loan) => (
            <Link
              key={loan.id}
              href={`/loans/${loan.id}?pay=1`}
              onClick={() => setOpen(false)}
              className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm transition-colors hover:bg-muted/50"
            >
              <span className="min-w-0 truncate">{loan.label}</span>
              <span className="num shrink-0 font-semibold">Bal {loan.balance}</span>
            </Link>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
