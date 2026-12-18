"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  MessageCircle,
  Search,
  TriangleAlert,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LoanCategoryBadge } from "@/components/shared/status-badge";
import { TamilSubLabel } from "@/components/shared/tamil-sub-label";
import { RoyalInlineSpinner } from "@/components/shared/royal-loader";
import { showPostPaymentActionToast } from "@/components/collections/payment-action-toast";
import { useOptionalOfflineSyncContext } from "@/components/offline/offline-provider";
import { OfflineSyncBanner } from "@/components/offline/offline-sync-banner";
import { submitPaymentWithOutbox } from "@/lib/offline/submit";
import { D, formatINR, money } from "@/lib/money";
import { formatDateISO, indiaDateTimeInputNow } from "@/lib/dates";
import { getTamilCategoryLabel, TAMIL_HELPER_LABELS } from "@/lib/i18n/tamil-labels";
import { buildDueReminderWhatsAppMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import { recordPaymentAction } from "@/app/actions/payments";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import type { CollectQueueRow, UnifiedCollectQueueData } from "@/lib/services/collections";
import { cn } from "@/lib/utils";

export type CollectFilterTab = "today" | "overdue" | "all";

interface ActiveDrawerTarget {
  row: CollectQueueRow;
  suggestedAmount: string;
}

function parsePositiveAmount(raw: string) {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(cleaned)) return null;
  try {
    const val = D(cleaned);
    return val.gt(0) ? val : null;
  } catch {
    return null;
  }
}

export function CollectQueueClient({
  data,
  initialTab = "today",
  initialQuery = "",
  originHint = "",
}: {
  data: UnifiedCollectQueueData;
  initialTab?: CollectFilterTab;
  initialQuery?: string;
  originHint?: string;
}) {
  const router = useRouter();
  const offline = useOptionalOfflineSyncContext();
  const [tab, setTab] = React.useState<CollectFilterTab>(initialTab);
  const [query, setQuery] = React.useState(initialQuery);
  const [categoryFilter, setCategoryFilter] = React.useState<string>("ALL");

  // Bottom-sheet payment drawer state
  const [drawerTarget, setDrawerTarget] = React.useState<ActiveDrawerTarget | null>(null);
  const [amountInput, setAmountInput] = React.useState("");
  const [mode, setMode] = React.useState<"CASH" | "UPI">("CASH");
  const [idempotencyKey, setIdempotencyKey] = React.useState("");
  const [drawerError, setDrawerError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  const tamil = data.tamilHelperLabels;
  // Filtering a long queue on every keystroke is wasteful; input stays instant.
  const debouncedQuery = useDebouncedValue(query, 250);

  function resolveTrackingUrl(path: string | null): string | null {
    if (!path) return null;
    if (path.startsWith("http://") || path.startsWith("https://")) return path;
    if (originHint) return `${originHint}${path}`;
    if (typeof window !== "undefined") return `${window.location.origin}${path}`;
    return path;
  }

  function amountForTab(row: CollectQueueRow, currentTab: CollectFilterTab): string {
    if (currentTab === "today") return row.todayDueAmount;
    if (currentTab === "overdue") return row.overdueDueAmount;
    const dueNow = D(row.overdueDueAmount).plus(D(row.todayDueAmount));
    return dueNow.gt(0) ? money(dueNow) : row.nextDueAmount;
  }

  const filteredItems = React.useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return data.items.filter((row) => {
      if (tab === "today" && Number(row.todayDueAmount) <= 0) return false;
      if (tab === "overdue" && Number(row.overdueDueAmount) <= 0) return false;
      if (categoryFilter !== "ALL" && row.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        row.customerName.toLowerCase().includes(q) ||
        row.customerMobile.includes(q) ||
        row.customerMobile.slice(-4).includes(q) ||
        row.customerCode.toLowerCase().includes(q) ||
        row.loanReference.toLowerCase().includes(q)
      );
    });
  }, [data.items, tab, categoryFilter, debouncedQuery]);

  function openDrawerForRow(row: CollectQueueRow) {
    const suggested = amountForTab(row, tab);
    const cleanDefault = Number(suggested) > 0 ? String(Number(suggested)) : "";
    setDrawerTarget({ row, suggestedAmount: suggested });
    setAmountInput(cleanDefault);
    setMode("CASH");
    setDrawerError(null);
    setSubmitting(false);
    submittingRef.current = false;
    setIdempotencyKey(
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `col-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
  }

  function closeDrawer() {
    if (submitting) return;
    setDrawerTarget(null);
    setDrawerError(null);
  }

  function validateDrawerAmount(row: CollectQueueRow, rawAmount: string): { ok: true; value: string } | { ok: false; message: string } {
    const parsed = parsePositiveAmount(rawAmount);
    if (!parsed) {
      return {
        ok: false,
        message: tamil
          ? "Enter a valid amount greater than ₹0 (₹0-க்கு மேல் தொகையை உள்ளிடவும்)."
          : "Enter a valid amount greater than ₹0.",
      };
    }

    const totalBal = D(row.totalLoanOutstanding);
    if (row.category === "THAVANAI") {
      if (parsed.gt(totalBal)) {
        const msg = `Balance is only ${formatINR(totalBal)}; cannot collect ${formatINR(parsed)}`;
        return {
          ok: false,
          message: tamil
            ? `${msg} (பாக்கி ${formatINR(totalBal)} மட்டுமே; ${formatINR(parsed)} வசூலிக்க முடியாது)`
            : msg,
        };
      }
      return { ok: true, value: money(parsed) };
    }

    // Monthly Vatti / Run Vati quick collect applies to interest periods only
    const openInterest = D(row.totalOpenInterest);
    if (parsed.gt(openInterest)) {
      if (parsed.lte(totalBal)) {
        const msg = `Pending interest is ${formatINR(openInterest)}; open loan details to reduce principal.`;
        return {
          ok: false,
          message: tamil
            ? `${msg} (வட்டி பாக்கி ${formatINR(openInterest)} மட்டுமே)`
            : msg,
        };
      }
      const msg = `Balance is only ${formatINR(totalBal)}; cannot collect ${formatINR(parsed)}`;
      return {
        ok: false,
        message: tamil
          ? `${msg} (பாக்கி ${formatINR(totalBal)} மட்டுமே; ${formatINR(parsed)} வசூலிக்க முடியாது)`
          : msg,
      };
    }

    return { ok: true, value: money(parsed) };
  }

  async function handleConfirmCollect(e: React.FormEvent) {
    e.preventDefault();
    if (!drawerTarget || submittingRef.current) return;

    const validation = validateDrawerAmount(drawerTarget.row, amountInput);
    if (!validation.ok) {
      setDrawerError(validation.message);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setDrawerError(null);

    const row = drawerTarget.row;
    const isVatti = row.category === "MONTHLY_VATTI" || row.category === "WEEKLY_RUN_VATI";
    const paidAmountStr = validation.value;

    try {
      const result = await submitPaymentWithOutbox({
        scope: offline?.scope ?? null,
        isOnline: offline?.isOnline,
        offlineEnabled: offline?.canEnqueueOffline ?? false,
        submitOnline: recordPaymentAction,
        input: {
          loanId: row.loanId,
          amount: paidAmountStr,
          paidAt: indiaDateTimeInputNow(),
          collectedAt: new Date().toISOString(),
          mode,
          notes: "",
          idempotencyKey,
          clientMutationId: idempotencyKey,
          interestAmount: isVatti ? paidAmountStr : "0",
          principalAmount: "0",
          paymentType: isVatti ? "INTEREST_ONLY" : "INSTALLMENT",
        },
      });

      if (!result.ok) {
        const errMsg = result.message || "Could not record the payment. Please try again.";
        setDrawerError(errMsg);
        toast.error(errMsg);
        return;
      }

      setDrawerTarget(null);
      if (result.provisional) {
        void offline?.refreshCounts();
        toast.success(
          `Saved offline — ${formatINR(paidAmountStr)} for ${row.customerName} (provisional, will sync automatically when online)`,
        );
        return;
      }

      router.refresh();

      showPostPaymentActionToast({
        paymentId: result.paymentId,
        receiptNumber: result.receiptNumber,
        amountPaid: paidAmountStr,
        remainingBalance: result.outstandingAfter,
        customerName: row.customerName,
        customerMobile: row.customerMobile,
        loanReference: row.loanReference,
        businessName: data.businessName,
        trackingUrl: resolveTrackingUrl(row.trackingPath),
        tamilHelperLabels: tamil,
        onUndone: () => router.refresh(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not record the payment. Please try again.";
      setDrawerError(msg);
      toast.error(msg);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const showCategoryPills =
    [
      data.permissions.enableThavanai || data.items.some((i) => i.category === "THAVANAI"),
      data.permissions.enableMonthlyVatti || data.items.some((i) => i.category === "MONTHLY_VATTI"),
      data.permissions.enableWeeklyRunVati || data.items.some((i) => i.category === "WEEKLY_RUN_VATI"),
    ].filter(Boolean).length > 1;

  return (
    <div className="space-y-4 overflow-x-hidden">
      <OfflineSyncBanner />

      {/* Top Progress Summary Bar */}
      <Card className="border-[#D5CFC2]/40 bg-linear-to-r from-[#004643] via-[#003634] to-[#041E1D] px-3 py-2 text-[#F0EDE5] shadow-sm dark:from-[#1E1F20] dark:via-[#1E1F20] dark:to-[#131314]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C7D8D5]">
              Today · {formatDateISO(data.today)}
            </p>
          </div>
          <p className="num text-sm font-bold text-white">
            {formatINR(data.todayProgress.collected, { decimals: false })}
            {Number(data.todayProgress.target) > 0
              ? ` / ${formatINR(data.todayProgress.target, { decimals: false })}`
              : ""}
          </p>
        </div>

        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/20">
          <div
            className="h-full rounded-full bg-[#C7D8D5] dark:bg-[#F0EDE5]"
            style={{ width: `${data.todayProgress.percent}%` }}
          />
        </div>

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#F0EDE5]/90">
          <span>
            <span className="num font-semibold text-white">{data.todayProgress.percent}%</span> collected
          </span>
          <span className="num">
            {data.todayProgress.overdueCount} overdue · {data.todayProgress.todayCount} due today
          </span>
        </div>
      </Card>

      {/* Filter Chips: Today | Overdue | All */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:flex-wrap"
          role="tablist"
          aria-label="Collection queue filter"
        >
          {(
            [
              {
                key: "today",
                label: "Today",
                tamilLabel: TAMIL_HELPER_LABELS.dueToday,
                count: data.todayProgress.todayCount,
                icon: CalendarClock,
              },
              {
                key: "overdue",
                label: "Overdue",
                tamilLabel: TAMIL_HELPER_LABELS.overdue,
                count: data.todayProgress.overdueCount,
                icon: TriangleAlert,
              },
              {
                key: "all",
                label: "All",
                tamilLabel: TAMIL_HELPER_LABELS.allActive,
                count: data.todayProgress.allCount,
                icon: Wallet,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.key)}
                className={cn(
                  "flex min-h-11 w-full min-w-0 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-full border px-2 py-1.5 text-xs font-semibold transition-colors sm:w-auto sm:px-3",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-border bg-card text-foreground hover:bg-muted",
                )}
              >
                <span className="flex w-full min-w-0 items-center justify-center gap-1">
                  <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:inline-block" />
                  <span className="truncate">{item.label}</span>
                  <span
                    className={cn(
                      "num shrink-0 rounded-full px-1.5 py-0.5 text-xs font-bold",
                      active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {item.count}
                  </span>
                </span>
                <TamilSubLabel
                  show={tamil}
                  text={item.tamilLabel}
                  className={cn("whitespace-nowrap leading-tight", active && "text-primary-foreground/80")}
                />
              </button>
            );
          })}
        </div>

        <Button asChild variant="outline" size="sm" className="min-h-10 text-xs">
          <Link href="/collections/upcoming">Upcoming →</Link>
        </Button>
      </div>

      {/* Sticky Search Bar + Recent 5 Customer Quick-Chips */}
      <div className="sticky top-14 z-10 -mx-1 space-y-2 rounded-xl border border-border/80 bg-background/95 p-3 shadow-xs backdrop-blur-md lg:top-16">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="collect-sticky-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, mobile last 4 digits, or TM-C00xx…"
            aria-label="Search borrower by name, last 4 digits, or code"
            className="min-h-11 pl-9 pr-9 text-sm"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {data.recentCustomers.length > 0 ? (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Recent:
            </span>
            {data.recentCustomers.map((rc) => {
              const isSelected = query.trim().toLowerCase() === rc.code.toLowerCase();
              return (
                <button
                  key={rc.id}
                  type="button"
                  onClick={() => setQuery(isSelected ? "" : rc.code)}
                  className={cn(
                    "inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    isSelected
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-card text-foreground hover:bg-muted",
                  )}
                >
                  <span className="max-w-28 truncate">{rc.fullName}</span>
                  <span className="num text-xs text-muted-foreground">·{rc.mobileLast4}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {showCategoryPills ? (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { value: "ALL", label: "All Types" },
                ...(data.permissions.enableThavanai || data.items.some((i) => i.category === "THAVANAI")
                  ? [{ value: "THAVANAI", label: "Thavanai" }]
                  : []),
                ...(data.permissions.enableMonthlyVatti || data.items.some((i) => i.category === "MONTHLY_VATTI")
                  ? [{ value: "MONTHLY_VATTI", label: "Vatti" }]
                  : []),
                ...(data.permissions.enableWeeklyRunVati || data.items.some((i) => i.category === "WEEKLY_RUN_VATI")
                  ? [{ value: "WEEKLY_RUN_VATI", label: "Run Vati" }]
                  : []),
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setCategoryFilter(opt.value)}
                className={cn(
                  "min-h-10 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                  categoryFilter === opt.value
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:bg-muted",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Queue Rows */}
      {filteredItems.length === 0 ? (
        <Card className="flex flex-col items-center justify-center px-4 py-10 text-center">
          <CheckCircle2 className="mb-2 h-8 w-8 text-[#004643] dark:text-[#C4C7C5]" />
          <p className="text-sm font-semibold text-foreground">
            {query ? "No matching borrowers" : tab === "today" ? "All today's collections done" : tab === "overdue" ? "No overdue dues" : "No active dues"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {query
              ? "Try another name, last 4 digits, or customer code."
              : tab === "today"
                ? "Switch to Overdue or All to view other active loans."
                : "New active loans will appear here automatically."}
          </p>
          {query ? (
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setQuery("")}>
              Clear search
            </Button>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredItems.map((row) => {
            const ctaAmount = amountForTab(row, tab);
            const hasOverdue = Number(row.overdueDueAmount) > 0;
            const hasToday = Number(row.todayDueAmount) > 0;
            const showRemind = hasOverdue || hasToday;
            const pendingOffline =
              offline?.offlineEnabled || offline?.drainOnly
                ? offline.pendingByLoan.get(row.loanId)
                : undefined;

            const reminderMsg = buildDueReminderWhatsAppMessage({
              businessName: data.businessName,
              customerName: row.customerName,
              loanReference: row.loanReference,
              dueAmount: formatINR(ctaAmount),
              dueDate: formatDateISO(row.earliestDueDate),
              overdueDays: hasOverdue ? row.overdueDays : 0,
              trackingUrl: resolveTrackingUrl(row.trackingPath),
              tamil,
            });
            const reminderUrl = buildWhatsAppUrl(row.customerMobile, reminderMsg);

            return (
              <Card
                key={row.loanId}
                className={cn(
                  "flex flex-col justify-between gap-3 p-4 transition-colors",
                  hasOverdue && "border-rose-200/80 bg-rose-50/30 dark:border-rose-900/50 dark:bg-rose-950/10",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-baseline gap-1">
                      <Link
                        href={`/loans/${row.loanId}`}
                        className="min-w-0 truncate text-sm font-bold text-foreground hover:underline"
                      >
                        {row.customerName}
                      </Link>
                      <span className="num shrink-0 text-xs font-normal text-muted-foreground">
                        · {row.customerMobile.slice(-4)}
                      </span>
                    </div>
                  </div>

                  {showCategoryPills ? (
                    <div className="flex shrink-0 flex-col items-end gap-0.5">
                      <LoanCategoryBadge category={row.category} />
                      <TamilSubLabel show={tamil} text={getTamilCategoryLabel(row.category)} />
                    </div>
                  ) : null}
                </div>

                {/* Due state + amount collectable now */}
                <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
                  <div className="min-w-0">
                    {hasOverdue ? (
                      <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                        {row.overdueDays}d overdue
                        {tamil ? ` · ${TAMIL_HELPER_LABELS.overdue}` : ""}
                      </p>
                    ) : hasToday ? (
                      <p className="text-xs font-semibold text-[#004643] dark:text-[#C4C7C5]">
                        Due today
                        {tamil ? ` · ${TAMIL_HELPER_LABELS.dueToday}` : ""}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Next due {row.nextDueDate ? formatDateISO(row.nextDueDate) : "—"}
                      </p>
                    )}
                  </div>

                  <p className="num shrink-0 text-xl font-semibold text-primary">{formatINR(ctaAmount)}</p>
                </div>

                {/* Paid/Pending Days Breakdown ONLY when runVatiFlexibleDays is ON */}
                {data.runVatiFlexibleDays && row.isPerDayRunVati && row.dayBreakdown ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                    <span className="num font-semibold">{row.dayBreakdown.paidDays} Days Paid</span>
                    {" · "}
                    <span className="num font-semibold">{row.dayBreakdown.pendingDays} Days Pending</span>
                    {" "}
                    <span className="num text-amber-800/80 dark:text-amber-300/80">
                      ({formatINR(row.dayBreakdown.dailyInterest)}/day)
                    </span>
                  </div>
                ) : null}

                {pendingOffline ? (
                  <div className="rounded-lg border border-amber-300/80 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    Collected offline {formatINR(pendingOffline.totalAmount)} (pending sync
                    {pendingOffline.count > 1 ? ` · ${pendingOffline.count} entries` : ""})
                  </div>
                ) : null}

                {/* Primary 1-Tap Collect CTA + 1-Tap Due Reminder */}
                <div className="flex items-center gap-2 border-t border-border/60 pt-3">
                  <Button
                    type="button"
                    onClick={() => openDrawerForRow(row)}
                    className="min-h-11 flex-1 text-sm font-bold"
                  >
                    Collect {formatINR(ctaAmount, { decimals: Number(ctaAmount) % 1 !== 0 })}
                  </Button>

                  {showRemind && reminderUrl ? (
                    <Button
                      asChild
                      type="button"
                      variant="outline"
                      className="min-h-11 shrink-0 px-3 text-xs font-semibold"
                      title="Send due reminder on WhatsApp"
                    >
                      <a href={reminderUrl} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="h-4 w-4 text-[#004643] dark:text-[#C4C7C5]" />
                        <span>Remind</span>
                      </a>
                    </Button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* 2-Tap Bottom-Sheet Payment Drawer (Single × close button from DialogContent) */}
      <Dialog
        open={Boolean(drawerTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeDrawer();
        }}
      >
        <DialogContent className="bottom-0 left-0 right-0 top-auto max-h-[88dvh] w-full max-w-none translate-x-0 translate-y-0 rounded-b-none rounded-t-2xl px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:bottom-auto sm:left-[50%] sm:right-auto sm:top-[50%] sm:w-[calc(100vw-1.5rem)] sm:max-w-md sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-xl sm:p-6">
          {drawerTarget ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <span className="truncate">{drawerTarget.row.customerName}</span>
                </DialogTitle>
                <DialogDescription asChild>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="num">{drawerTarget.row.loanReference}</span>
                    <LoanCategoryBadge category={drawerTarget.row.category} />
                    <span className="num">
                      Bal: {formatINR(drawerTarget.row.totalLoanOutstanding)}
                    </span>
                  </div>
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleConfirmCollect} className="space-y-4">
                {offline?.canEnqueueOffline && !offline.isOnline ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    {drawerTarget.row.category === "THAVANAI"
                      ? "Offline Mode — installment payments save locally and sync automatically when online."
                      : "Offline Mode — interest-only collections save locally and sync when online. Full Settlement, Principal-Only, and Combined principal payments require an active connection."}
                  </div>
                ) : null}
                {(offline?.offlineEnabled || offline?.drainOnly) &&
                offline.pendingByLoan.get(drawerTarget.row.loanId) ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    Already collected offline{" "}
                    {formatINR(offline.pendingByLoan.get(drawerTarget.row.loanId)!.totalAmount)} (pending sync).
                  </div>
                ) : null}
                {drawerError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                  >
                    {drawerError}
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <label htmlFor="collect-amount" className="block text-xs font-semibold text-foreground">
                    Amount collected (₹)
                    <TamilSubLabel show={tamil} text={TAMIL_HELPER_LABELS.collected} />
                  </label>
                  <Input
                    id="collect-amount"
                    inputMode="numeric"
                    autoFocus
                    autoComplete="off"
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(e.target.value);
                      if (drawerError) setDrawerError(null);
                    }}
                    placeholder="Enter amount"
                    disabled={submitting}
                    className="num min-h-12 text-xl font-bold"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {Number(drawerTarget.suggestedAmount) > 0 ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          setAmountInput(String(Number(drawerTarget.suggestedAmount)));
                          setDrawerError(null);
                        }}
                        className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium hover:bg-muted"
                      >
                        Due {formatINR(drawerTarget.suggestedAmount)}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        const maxVal =
                          drawerTarget.row.category === "THAVANAI"
                            ? drawerTarget.row.totalLoanOutstanding
                            : drawerTarget.row.totalOpenInterest;
                        if (Number(maxVal) > 0) {
                          setAmountInput(String(Number(maxVal)));
                          setDrawerError(null);
                        }
                      }}
                      className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium hover:bg-muted"
                    >
                      {drawerTarget.row.category === "THAVANAI"
                        ? `Full ${formatINR(drawerTarget.row.totalLoanOutstanding)}`
                        : `Max Interest ${formatINR(drawerTarget.row.totalOpenInterest)}`}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-foreground">Payment mode</span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { value: "CASH", label: "CASH", tamilLabel: TAMIL_HELPER_LABELS.cash },
                        { value: "UPI", label: "UPI", tamilLabel: TAMIL_HELPER_LABELS.upi },
                      ] as const
                    ).map((opt) => {
                      const active = mode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={submitting}
                          aria-pressed={active}
                          onClick={() => setMode(opt.value)}
                          className={cn(
                            "flex min-h-11 flex-col items-center justify-center rounded-xl border px-3 py-2 text-sm font-bold transition-colors",
                            active
                              ? "border-primary bg-primary/15 text-primary ring-2 ring-primary/20"
                              : "border-border bg-card text-foreground hover:bg-muted",
                          )}
                        >
                          <span>{opt.label}</span>
                          <TamilSubLabel show={tamil} text={opt.tamilLabel} />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={submitting}
                  className="min-h-12 w-full text-base font-bold"
                >
                  {submitting ? (
                    <>
                      <RoyalInlineSpinner /> Saving…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-5 w-5" />
                      {tamil ? `Confirm · ${TAMIL_HELPER_LABELS.confirmCollect}` : "Confirm"}
                    </>
                  )}
                </Button>
              </form>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
