"use client";

import * as React from "react";
import { CheckCircle2, RotateCcw, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/money";
import { buildInstantReceiptWhatsAppMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import { voidPaymentAction } from "@/app/actions/payments";

export interface PostPaymentToastPayload {
  paymentId: string;
  receiptNumber: string;
  amountPaid: string;
  remainingBalance: string;
  customerName: string;
  customerMobile: string;
  loanReference: string;
  businessName: string;
  trackingUrl?: string | null;
  tamilHelperLabels?: boolean;
  onUndone?: () => void;
}

function PaymentActionToastBody({
  toastId,
  payload,
}: {
  toastId: string | number;
  payload: PostPaymentToastPayload;
}) {
  const [secondsLeft, setSecondsLeft] = React.useState(60);
  const [undoing, setUndoing] = React.useState(false);
  const mountedRef = React.useRef(true);

  React.useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const waMessage = React.useMemo(
    () =>
      buildInstantReceiptWhatsAppMessage({
        businessName: payload.businessName,
        customerName: payload.customerName,
        loanReference: payload.loanReference,
        receiptNumber: payload.receiptNumber,
        amountPaid: formatINR(payload.amountPaid),
        remainingBalance: formatINR(payload.remainingBalance),
        trackingUrl: payload.trackingUrl,
        tamil: Boolean(payload.tamilHelperLabels),
      }),
    [payload],
  );

  const waUrl = React.useMemo(
    () => buildWhatsAppUrl(payload.customerMobile, waMessage),
    [payload.customerMobile, waMessage],
  );

  async function handleUndo() {
    if (undoing || secondsLeft <= 0) return;
    setUndoing(true);
    try {
      const res = await voidPaymentAction({
        paymentId: payload.paymentId,
        reason: "Entered by mistake",
      });
      if (!res.ok) {
        toast.error(res.message || "Could not undo payment.");
        return;
      }
      toast.dismiss(toastId);
      toast.success(
        payload.tamilHelperLabels
          ? `ரசீது ${payload.receiptNumber} ரத்து செய்யப்பட்டது`
          : `Payment ${payload.receiptNumber} undone`,
      );
      payload.onUndone?.();
    } finally {
      if (mountedRef.current) setUndoing(false);
    }
  }

  return (
    <div className="relative w-[min(92vw,380px)] rounded-xl border border-emerald-200 bg-card p-3.5 shadow-lg dark:border-emerald-900">
      <button
        type="button"
        onClick={() => toast.dismiss(toastId)}
        aria-label="Dismiss"
        className="absolute right-1 top-1 flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex items-start gap-2.5 pr-12">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">
            Saved {formatINR(payload.amountPaid)} · {payload.receiptNumber}
          </p>
          <p className="text-xs text-muted-foreground">
            {payload.customerName} · Balance {formatINR(payload.remainingBalance)}
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {waUrl ? (
          <Button asChild size="sm" className="min-h-11 flex-1 bg-[#004643] text-xs font-semibold text-[#F0EDE5] hover:bg-[#003634]">
            <a href={waUrl} target="_blank" rel="noopener noreferrer">
              <Share2 className="h-3.5 w-3.5" />
              {payload.tamilHelperLabels ? "WhatsApp ரசீது" : "Share Receipt"}
            </a>
          </Button>
        ) : null}
        {secondsLeft > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={undoing}
            onClick={handleUndo}
            className="min-h-11 border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-300 dark:hover:bg-rose-950/40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {undoing ? "Undoing…" : `Undo (${secondsLeft}s)`}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function showPostPaymentActionToast(payload: PostPaymentToastPayload): void {
  toast.custom((id) => <PaymentActionToastBody toastId={id} payload={payload} />, {
    duration: 60_000,
    // Renderer-level x is suppressed for custom (jsx) toasts; the body owns the single x.
    closeButton: false,
  });
}
