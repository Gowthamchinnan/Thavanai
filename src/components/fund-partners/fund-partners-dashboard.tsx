"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  Calculator,
  CheckCircle2,
  HandCoins,
  Landmark,
  Loader2,
  Plus,
  Trash2,
  UserCheck,
  UserPlus,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { IndianCurrencyInput } from "@/components/ui/indian-currency-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatDateISO, formatMonthKey, getIndiaTodayISO } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import {
  computeMonthlyProfitSplit,
  type CapitalEntryMode,
  type CapitalEntryType,
  type PartnerReturnModel,
  type PartnerRole,
} from "@/lib/fund-partners-calc";
import {
  createFundPartnerAction,
  deleteFundTransactionAction,
  loadFundPartnersMonthAction,
  recordFundTransactionAction,
  toggleFundPartnerStatusAction,
} from "@/app/actions/fund-partners";
import type { FundPartnersDashboardPayload } from "@/lib/services/fund-partners";
import { cn } from "@/lib/utils";

const ENTRY_TYPE_META: Record<
  CapitalEntryType,
  { label: string; shortLabel: string; badgeClass: string; prefix: string }
> = {
  CAPITAL_IN: {
    label: "+ Capital In",
    shortLabel: "Capital In",
    badgeClass: "bg-[#DAF1DE] text-[#163832] border-[#8EB69B] dark:bg-[#163832] dark:text-[#DAF1DE]",
    prefix: "+",
  },
  CAPITAL_OUT: {
    label: "- Capital Out",
    shortLabel: "Capital Out",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
    prefix: "-",
  },
  PROFIT_PAYOUT: {
    label: "₹ Profit Payout",
    shortLabel: "Profit Payout",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    prefix: "₹",
  },
};

const MODE_LABELS: Record<CapitalEntryMode, string> = {
  CASH: "Cash",
  UPI: "UPI",
  BANK_TRANSFER: "Bank Transfer",
};

export function FundPartnersDashboard({
  initialData,
  isReadOnly = false,
}: {
  initialData: FundPartnersDashboardPayload;
  isReadOnly?: boolean;
}) {
  const router = useRouter();
  const [data, setData] = React.useState<FundPartnersDashboardPayload>(initialData);

  React.useEffect(() => {
    setData(initialData);
  }, [initialData]);

  // Month & custom profit split state
  const [selectedMonth, setSelectedMonth] = React.useState(initialData.selectedMonth);
  const [customProfitOverride, setCustomProfitOverride] = React.useState("");
  const [loadingMonth, setLoadingMonth] = React.useState(false);

  // Ledger filters
  const [filterPartnerId, setFilterPartnerId] = React.useState<string>("ALL");
  const [filterEntryType, setFilterEntryType] = React.useState<CapitalEntryType | "ALL">("ALL");

  // Modals
  const [partnerModalOpen, setPartnerModalOpen] = React.useState(false);
  const [txModalOpen, setTxModalOpen] = React.useState(false);
  const [deleteTxId, setDeleteTxId] = React.useState<string | null>(null);
  const [deletingTx, setDeletingTx] = React.useState(false);
  const [togglingPartnerId, setTogglingPartnerId] = React.useState<string | null>(null);

  // Add Partner Form state
  const [pName, setPName] = React.useState("");
  const [pPhone, setPPhone] = React.useState("");
  const [pRole, setPRole] = React.useState<PartnerRole>("PARTNER");
  const [pModel, setPModel] = React.useState<PartnerReturnModel>("PROFIT_SHARE");
  const [pRate, setPRate] = React.useState("50");
  const [pInitialCapital, setPInitialCapital] = React.useState("");
  const [pInitialMode, setPInitialMode] = React.useState<CapitalEntryMode>("BANK_TRANSFER");
  const [savingPartner, setSavingPartner] = React.useState(false);

  // Record Transaction Form state
  const [txType, setTxType] = React.useState<CapitalEntryType>("CAPITAL_IN");
  const [txPartnerId, setTxPartnerId] = React.useState(initialData.partners[0]?.partner.id ?? "");
  const [txAmount, setTxAmount] = React.useState("");
  const [txMode, setTxMode] = React.useState<CapitalEntryMode>("CASH");
  const [txDate, setTxDate] = React.useState(getIndiaTodayISO());
  const [txNote, setTxNote] = React.useState("");
  const [savingTx, setSavingTx] = React.useState(false);

  const partnerNameMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const s of data.partners) map.set(s.partner.id, s.partner.name);
    return map;
  }, [data.partners]);

  const liveProfitSplit = React.useMemo(
    () =>
      computeMonthlyProfitSplit({
        selectedMonth,
        collectedProfitForMonth: data.profitSplit.collectedProfitForMonth,
        distributableProfitOverride: customProfitOverride.trim() ? customProfitOverride : null,
        partnerSummaries: data.partners,
      }),
    [selectedMonth, data.profitSplit.collectedProfitForMonth, customProfitOverride, data.partners],
  );

  const filteredTransactions = React.useMemo(() => {
    return data.transactions.filter((tx) => {
      if (filterPartnerId !== "ALL" && tx.partnerId !== filterPartnerId) return false;
      if (filterEntryType !== "ALL" && tx.type !== filterEntryType) return false;
      return true;
    });
  }, [data.transactions, filterPartnerId, filterEntryType]);

  async function refreshDashboardData(monthToLoad = selectedMonth) {
    const res = await loadFundPartnersMonthAction(monthToLoad, customProfitOverride.trim() || null);
    if (res.ok && res.data) {
      setData(res.data);
    }
    router.refresh();
  }

  async function handleMonthChange(nextMonth: string) {
    setSelectedMonth(nextMonth);
    setLoadingMonth(true);
    try {
      const res = await loadFundPartnersMonthAction(nextMonth, customProfitOverride.trim() || null);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      if (res.data) setData(res.data);
    } finally {
      setLoadingMonth(false);
    }
  }

  function openTransactionModal(opts: {
    type: CapitalEntryType;
    partnerId?: string;
    amount?: string;
    note?: string;
  }) {
    if (data.partners.length === 0) {
      toast.info("Add a Partner or Owner first before recording capital entries.");
      setPartnerModalOpen(true);
      return;
    }
    setTxType(opts.type);
    setTxPartnerId(opts.partnerId || data.partners[0]?.partner.id || "");
    setTxAmount(opts.amount ?? "");
    setTxMode("CASH");
    setTxDate(getIndiaTodayISO());
    setTxNote(opts.note ?? "");
    setTxModalOpen(true);
  }

  async function handleCreatePartner(e: React.FormEvent) {
    e.preventDefault();
    setSavingPartner(true);
    try {
      const res = await createFundPartnerAction({
        name: pName,
        phone: pPhone,
        role: pRole,
        returnModel: pModel,
        ratePercent: pRate,
        initialCapital: pInitialCapital,
        initialMode: pInitialMode,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Partner added.");
      setPartnerModalOpen(false);
      setPName("");
      setPPhone("");
      setPRate(pModel === "PROFIT_SHARE" ? "50" : "2");
      setPInitialCapital("");
      await refreshDashboardData();
    } finally {
      setSavingPartner(false);
    }
  }

  async function handleRecordTransaction(e: React.FormEvent) {
    e.preventDefault();
    setSavingTx(true);
    try {
      const res = await recordFundTransactionAction({
        partnerId: txPartnerId,
        type: txType,
        amount: txAmount,
        mode: txMode,
        entryDate: txDate,
        note: txNote,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Transaction recorded.");
      setTxModalOpen(false);
      setTxAmount("");
      setTxNote("");
      await refreshDashboardData();
    } finally {
      setSavingTx(false);
    }
  }

  async function handleTogglePartnerStatus(partnerId: string, currentStatus: "ACTIVE" | "SETTLED") {
    const nextStatus = currentStatus === "ACTIVE" ? "SETTLED" : "ACTIVE";
    setTogglingPartnerId(partnerId);
    try {
      const res = await toggleFundPartnerStatusAction(partnerId, nextStatus);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Partner status updated.");
      await refreshDashboardData();
    } finally {
      setTogglingPartnerId(null);
    }
  }

  async function handleDeleteTransaction() {
    if (!deleteTxId) return;
    setDeletingTx(true);
    try {
      const res = await deleteFundTransactionAction(deleteTxId);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message ?? "Entry deleted.");
      setDeleteTxId(null);
      await refreshDashboardData();
    } finally {
      setDeletingTx(false);
    }
  }

  const selectedPartnerForTx = data.partners.find((p) => p.partner.id === txPartnerId);

  return (
    <div className="space-y-5 overflow-x-hidden">
      {/* Header + Quick Action Buttons */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#8EB69B]/35 bg-gradient-to-br from-[#051F20] via-[#0B2B26] to-[#163832] p-4 text-[#DAF1DE] shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#235347] text-[#DAF1DE]">
                <Landmark className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h1 className="truncate text-lg font-bold tracking-tight text-white sm:text-xl">
                  Fund &amp; Partners
                </h1>
                <p className="text-xs text-[#8EB69B]">
                  Capital pool, partner equity &amp; monthly profit-split ledger
                </p>
              </div>
            </div>
          </div>

          {data.isDemo ? (
            <Badge className="border-amber-400/40 bg-amber-500/20 text-[11px] text-amber-200 hover:bg-amber-500/20">
              Demo Sandbox Sample Data
            </Badge>
          ) : null}
        </div>

        {/* Mobile-first Quick Action Strip (>=44px tap targets) */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button
            type="button"
            disabled={isReadOnly}
            onClick={() => openTransactionModal({ type: "CAPITAL_IN" })}
            className="min-h-[44px] bg-[#235347] text-xs font-semibold text-white hover:bg-[#8EB69B] hover:text-[#051F20]"
          >
            <ArrowDownCircle className="h-4 w-4" /> + Capital In
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isReadOnly}
            onClick={() => openTransactionModal({ type: "CAPITAL_OUT" })}
            className="min-h-[44px] border-[#8EB69B]/40 bg-[#0B2B26]/80 text-xs font-semibold text-[#DAF1DE] hover:bg-[#163832] hover:text-white"
          >
            <ArrowUpCircle className="h-4 w-4" /> - Capital Out
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isReadOnly}
            onClick={() => openTransactionModal({ type: "PROFIT_PAYOUT" })}
            className="min-h-[44px] border-[#8EB69B]/40 bg-[#0B2B26]/80 text-xs font-semibold text-[#DAF1DE] hover:bg-[#163832] hover:text-white"
          >
            <HandCoins className="h-4 w-4" /> ₹ Profit Payout
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={isReadOnly}
            onClick={() => setPartnerModalOpen(true)}
            className="min-h-[44px] bg-[#DAF1DE] text-xs font-semibold text-[#051F20] hover:bg-white"
          >
            <UserPlus className="h-4 w-4" /> Add Partner
          </Button>
        </div>
      </div>

      {/* 1. Top Fund Health Summary Cards (2x2 mobile / 4-col desktop) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="border-[#8EB69B]/35 bg-[#F6FBF7] dark:border-[#163832] dark:bg-[#0B2B26]">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] font-medium text-[#235347] dark:text-[#8EB69B]">Total Invested Fund</p>
              <Wallet className="h-4 w-4 shrink-0 text-[#235347] dark:text-[#8EB69B]" />
            </div>
            <p className="num mt-1.5 text-base font-bold text-[#051F20] dark:text-[#DAF1DE] sm:text-xl">
              {formatINR(data.health.totalInvestedFund, { decimals: false })}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">Active partners net equity</p>
          </CardContent>
        </Card>

        <Card className="border-[#8EB69B]/35 bg-[#F6FBF7] dark:border-[#163832] dark:bg-[#0B2B26]">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] font-medium text-[#235347] dark:text-[#8EB69B]">Deployed in Market</p>
              <Banknote className="h-4 w-4 shrink-0 text-[#235347] dark:text-[#8EB69B]" />
            </div>
            <p className="num mt-1.5 text-base font-bold text-[#051F20] dark:text-[#DAF1DE] sm:text-xl">
              {formatINR(data.health.deployedInMarket, { decimals: false })}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">Live principal in active loans</p>
          </CardContent>
        </Card>

        <Card className="border-[#8EB69B]/35 bg-[#DAF1DE]/45 dark:border-[#235347] dark:bg-[#163832]/70">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] font-semibold text-[#163832] dark:text-[#DAF1DE]">Available Cash-in-Hand</p>
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#235347] dark:text-[#8EB69B]" />
            </div>
            <p
              className={cn(
                "num mt-1.5 text-base font-bold sm:text-xl",
                Number(data.health.availableCashInHand) < 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-[#051F20] dark:text-white",
              )}
            >
              {formatINR(data.health.availableCashInHand, { decimals: false })}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              Fund + Profit − Deployed − Payouts
            </p>
          </CardContent>
        </Card>

        <Card className="border-[#8EB69B]/35 bg-[#F6FBF7] dark:border-[#163832] dark:bg-[#0B2B26]">
          <CardContent className="p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] font-medium text-[#235347] dark:text-[#8EB69B]">Total Profit Distributed</p>
              <HandCoins className="h-4 w-4 shrink-0 text-[#235347] dark:text-[#8EB69B]" />
            </div>
            <p className="num mt-1.5 text-base font-bold text-[#051F20] dark:text-[#DAF1DE] sm:text-xl">
              {formatINR(data.health.totalProfitDistributed, { decimals: false })}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              Earned profit: {formatINR(data.health.totalCollectedInterestProfit, { decimals: false })}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* 2. Partners / Owners Master Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#163832] dark:text-[#DAF1DE]">
            Partners &amp; Owners ({data.partners.length})
          </h2>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isReadOnly}
            onClick={() => setPartnerModalOpen(true)}
            className="min-h-[44px] border-[#8EB69B]/50 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" /> Add Partner / Owner
          </Button>
        </div>

        {data.partners.length === 0 ? (
          <Card className="border-dashed border-[#8EB69B]/50">
            <CardContent className="flex flex-col items-center gap-2 py-8 text-center">
              <UserPlus className="h-7 w-7 text-[#235347] dark:text-[#8EB69B]" />
              <p className="text-sm font-semibold">No Partners or Owners Added Yet</p>
              <p className="max-w-md text-xs text-muted-foreground">
                Add owners and capital partners with their profit share % or fixed monthly % rate to track invested capital and monthly profit splits.
              </p>
              <Button
                type="button"
                disabled={isReadOnly}
                onClick={() => setPartnerModalOpen(true)}
                className="mt-2 min-h-[44px] bg-[#235347] text-xs text-white hover:bg-[#163832]"
              >
                <Plus className="h-4 w-4" /> Add First Partner / Owner
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {data.partners.map((item) => {
              const p = item.partner;
              const isSettled = p.status === "SETTLED";
              return (
                <Card
                  key={p.id}
                  className={cn(
                    "border-[#8EB69B]/35 transition-opacity dark:border-[#163832]",
                    isSettled && "opacity-75",
                  )}
                >
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-sm font-bold text-[#051F20] dark:text-[#DAF1DE]">
                            {p.name}
                          </h3>
                          <Badge
                            variant="outline"
                            className="border-[#235347]/35 text-[10px] font-semibold text-[#235347] dark:border-[#8EB69B]/40 dark:text-[#8EB69B]"
                          >
                            {p.role === "OWNER" ? "Owner" : "Partner"}
                          </Badge>
                        </div>
                        {p.phone ? (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{p.phone}</p>
                        ) : null}
                      </div>

                      <Badge
                        className={cn(
                          "shrink-0 text-[10px]",
                          isSettled
                            ? "bg-muted text-muted-foreground hover:bg-muted"
                            : "bg-[#DAF1DE] text-[#163832] hover:bg-[#DAF1DE] dark:bg-[#163832] dark:text-[#DAF1DE]",
                        )}
                      >
                        {isSettled ? "Settled" : "Active"}
                      </Badge>
                    </div>

                    <div className="rounded-xl bg-[#F6FBF7] px-3 py-2 text-xs font-medium text-[#163832] dark:bg-[#051F20]/70 dark:text-[#8EB69B]">
                      {p.returnModel === "PROFIT_SHARE"
                        ? `${p.ratePercent}% Profit Share`
                        : `${p.ratePercent}% / month Fixed Return`}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl border border-border px-3 py-2">
                        <p className="text-[10px] text-muted-foreground">Net Invested</p>
                        <p className="num mt-0.5 font-bold text-[#051F20] dark:text-[#DAF1DE]">
                          {formatINR(item.netInvestedCapital, { decimals: false })}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border px-3 py-2">
                        <p className="text-[10px] text-muted-foreground">Total Profit Paid</p>
                        <p className="num mt-0.5 font-bold text-[#235347] dark:text-[#8EB69B]">
                          {formatINR(item.totalProfitPaid, { decimals: false })}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isReadOnly}
                        onClick={() => openTransactionModal({ type: "CAPITAL_IN", partnerId: p.id })}
                        className="min-h-[44px] flex-1 border-[#8EB69B]/40 text-xs font-semibold"
                      >
                        + Cap In
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={isReadOnly || togglingPartnerId === p.id}
                        onClick={() => handleTogglePartnerStatus(p.id, p.status)}
                        className="min-h-[44px] text-xs font-medium text-muted-foreground hover:text-foreground"
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        {togglingPartnerId === p.id
                          ? "Updating…"
                          : isSettled
                            ? "Reactivate"
                            : "Mark Settled"}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Monthly Profit Split Calculator & 1-Tap Record Payout */}
      <Card className="border-[#8EB69B]/40">
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <CardTitle className="flex items-center gap-2 text-base">
                <Calculator className="h-4 w-4 text-[#235347] dark:text-[#8EB69B]" />
                Profit Split Preview
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Synced from {formatMonthKey(selectedMonth)} interest &amp; Thavanai collections
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="split-month" className="sr-only">
                Select Month
              </Label>
              <Input
                id="split-month"
                type="month"
                value={selectedMonth}
                onChange={(e) => void handleMonthChange(e.target.value)}
                className="min-h-[44px] w-44 text-xs"
              />
              {loadingMonth ? <Loader2 className="h-4 w-4 animate-spin text-[#235347]" /> : null}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-3 rounded-2xl border border-[#8EB69B]/30 bg-[#F6FBF7] p-3.5 dark:border-[#163832] dark:bg-[#051F20]/70 sm:grid-cols-3">
            <div>
              <p className="text-[11px] text-muted-foreground">Collected Interest ({formatMonthKey(selectedMonth)})</p>
              <p className="num mt-0.5 text-base font-bold text-[#051F20] dark:text-[#DAF1DE]">
                {formatINR(liveProfitSplit.collectedProfitForMonth)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Custom Net Profit Override (Optional)</p>
              <IndianCurrencyInput
                value={customProfitOverride}
                onValueChange={setCustomProfitOverride}
                placeholder="Auto from collections"
                className="mt-1 min-h-[44px] bg-background text-xs"
                aria-label="Custom net profit override"
              />
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Distributable Share Pool</p>
              <p className="num mt-0.5 text-base font-bold text-[#235347] dark:text-[#8EB69B]">
                {formatINR(liveProfitSplit.remainingSharePool)}
              </p>
              {Number(liveProfitSplit.totalFixedMonthlyCommitment) > 0 ? (
                <p className="text-[10px] text-muted-foreground">
                  After {formatINR(liveProfitSplit.totalFixedMonthlyCommitment)} fixed monthly commitment
                </p>
              ) : null}
            </div>
          </div>

          {liveProfitSplit.rows.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              Add active partners above to preview monthly profit splits.
            </p>
          ) : (
            <div className="space-y-2">
              {liveProfitSplit.rows.map((row) => (
                <div
                  key={row.partnerId}
                  className="flex flex-col gap-2.5 rounded-xl border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#051F20] dark:text-[#DAF1DE]">
                        {row.partnerName}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {row.returnModel === "PROFIT_SHARE"
                          ? `${row.ratePercent}% Share`
                          : `${row.ratePercent}% / mo on ${formatINR(row.netInvestedCapital, { decimals: false })}`}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <div className="text-left sm:text-right">
                      <p className="text-[10px] text-muted-foreground">Calculated Share</p>
                      <p className="num text-sm font-bold text-[#235347] dark:text-[#8EB69B]">
                        {formatINR(row.calculatedShare)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isReadOnly || Number(row.calculatedShare) <= 0}
                      onClick={() =>
                        openTransactionModal({
                          type: "PROFIT_PAYOUT",
                          partnerId: row.partnerId,
                          amount: row.calculatedShare,
                          note: `Profit split for ${formatMonthKey(selectedMonth)}`,
                        })
                      }
                      className="min-h-[44px] bg-[#235347] text-xs font-semibold text-white hover:bg-[#163832]"
                    >
                      <HandCoins className="h-3.5 w-3.5" /> Record Payout
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4. Fund Transactions Ledger (Filterable; Mobile Cards + Desktop Table) */}
      <Card className="border-[#8EB69B]/35">
        <CardHeader className="space-y-3 pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">Fund Transactions Ledger ({filteredTransactions.length})</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by partner"
                value={filterPartnerId}
                onChange={(e) => setFilterPartnerId(e.target.value)}
                className="min-h-[44px] rounded-md border border-input bg-background px-3 text-xs"
              >
                <option value="ALL">All Partners</option>
                {data.partners.map((s) => (
                  <option key={s.partner.id} value={s.partner.id}>
                    {s.partner.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(["ALL", "CAPITAL_IN", "CAPITAL_OUT", "PROFIT_PAYOUT"] as const).map((typeKey) => {
              const active = filterEntryType === typeKey;
              const label = typeKey === "ALL" ? "All Entries" : ENTRY_TYPE_META[typeKey].label;
              return (
                <button
                  key={typeKey}
                  type="button"
                  onClick={() => setFilterEntryType(typeKey)}
                  className={cn(
                    "min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition-colors",
                    active
                      ? "border-[#235347] bg-[#235347] text-white"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </CardHeader>

        <CardContent>
          {filteredTransactions.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              No fund ledger transactions match the selected filters.
            </p>
          ) : (
            <>
              {/* Mobile Cards (360px - 767px) */}
              <div className="space-y-2.5 md:hidden">
                {filteredTransactions.map((tx) => {
                  const meta = ENTRY_TYPE_META[tx.type];
                  const partnerName = partnerNameMap.get(tx.partnerId) ?? "Partner";
                  return (
                    <div key={tx.id} className="rounded-xl border border-border p-3 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <Badge variant="outline" className={cn("text-[10px]", meta.badgeClass)}>
                            {meta.label}
                          </Badge>
                          <p className="truncate text-sm font-semibold">{partnerName}</p>
                        </div>
                        <div className="text-right">
                          <p className="num text-sm font-bold text-[#051F20] dark:text-[#DAF1DE]">
                            {meta.prefix}
                            {formatINR(tx.amount)}
                          </p>
                          <p className="text-[10px] text-muted-foreground">{MODE_LABELS[tx.mode]}</p>
                        </div>
                      </div>
                      {tx.note ? <p className="mt-2 break-words text-muted-foreground">{tx.note}</p> : null}
                      <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-2">
                        <span className="text-[11px] text-muted-foreground">{formatDateISO(tx.entryDate)}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isReadOnly}
                          onClick={() => setDeleteTxId(tx.id)}
                          className="min-h-[44px] px-2.5 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Void / Delete
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="py-2.5 pr-3">Date</th>
                      <th className="py-2.5 pr-3">Partner</th>
                      <th className="py-2.5 pr-3">Type</th>
                      <th className="py-2.5 pr-3">Mode</th>
                      <th className="py-2.5 pr-3">Note</th>
                      <th className="py-2.5 pr-3 text-right">Amount</th>
                      <th className="py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {filteredTransactions.map((tx) => {
                      const meta = ENTRY_TYPE_META[tx.type];
                      const partnerName = partnerNameMap.get(tx.partnerId) ?? "Partner";
                      return (
                        <tr key={tx.id}>
                          <td className="whitespace-nowrap py-3 pr-3">{formatDateISO(tx.entryDate)}</td>
                          <td className="py-3 pr-3 font-medium">{partnerName}</td>
                          <td className="py-3 pr-3">
                            <Badge variant="outline" className={cn("text-[10px]", meta.badgeClass)}>
                              {meta.label}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap py-3 pr-3 text-muted-foreground">{MODE_LABELS[tx.mode]}</td>
                          <td className="max-w-xs truncate py-3 pr-3 text-muted-foreground">{tx.note || "—"}</td>
                          <td className="num whitespace-nowrap py-3 pr-3 text-right font-bold">
                            {formatINR(tx.amount)}
                          </td>
                          <td className="py-3 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isReadOnly}
                              onClick={() => setDeleteTxId(tx.id)}
                              className="h-8 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Add Partner / Owner Dialog */}
      <Dialog open={partnerModalOpen} onOpenChange={setPartnerModalOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Partner / Owner</DialogTitle>
            <DialogDescription>
              Configure equity or monthly return terms. Optional opening capital records an automatic Capital In entry.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreatePartner} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="partner-name">Partner / Owner Name</Label>
              <Input
                id="partner-name"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="e.g., Siva / Karthik Finance"
                required
                className="min-h-[44px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="partner-phone">Phone (Optional)</Label>
                <Input
                  id="partner-phone"
                  value={pPhone}
                  onChange={(e) => setPPhone(e.target.value)}
                  placeholder="98765 43210"
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="partner-role">Role</Label>
                <select
                  id="partner-role"
                  value={pRole}
                  onChange={(e) => setPRole(e.target.value as PartnerRole)}
                  className="min-h-[44px] w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="OWNER">Owner</option>
                  <option value="PARTNER">Partner</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="partner-model">Return Model</Label>
                <select
                  id="partner-model"
                  value={pModel}
                  onChange={(e) => {
                    const next = e.target.value as PartnerReturnModel;
                    setPModel(next);
                    setPRate(next === "PROFIT_SHARE" ? "50" : "2");
                  }}
                  className="min-h-[44px] w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="PROFIT_SHARE">Profit Share %</option>
                  <option value="FIXED_MONTHLY">Fixed Monthly %</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="partner-rate">
                  {pModel === "PROFIT_SHARE" ? "Share %" : "Monthly Rate %"}
                </Label>
                <Input
                  id="partner-rate"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="100"
                  value={pRate}
                  onChange={(e) => setPRate(e.target.value)}
                  required
                  className="min-h-[44px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="partner-init-cap">Initial Capital (₹, Optional)</Label>
                <IndianCurrencyInput
                  id="partner-init-cap"
                  value={pInitialCapital}
                  onValueChange={setPInitialCapital}
                  placeholder="₹0"
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="partner-init-mode">Opening Mode</Label>
                <select
                  id="partner-init-mode"
                  value={pInitialMode}
                  onChange={(e) => setPInitialMode(e.target.value as CapitalEntryMode)}
                  className="min-h-[44px] w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPartnerModalOpen(false)}
                className="min-h-[44px]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingPartner}
                className="min-h-[44px] bg-[#235347] text-white hover:bg-[#163832]"
              >
                {savingPartner ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Save Partner
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Fund Transaction Dialog */}
      <Dialog open={txModalOpen} onOpenChange={setTxModalOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{ENTRY_TYPE_META[txType].label}</DialogTitle>
            <DialogDescription>
              Record a partner capital deposit, principal withdrawal, or profit payout in your isolated cashbook.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleRecordTransaction} className="space-y-3.5">
            <div className="grid grid-cols-3 gap-1.5">
              {(["CAPITAL_IN", "CAPITAL_OUT", "PROFIT_PAYOUT"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTxType(t)}
                  className={cn(
                    "min-h-[44px] rounded-xl border px-2 text-xs font-semibold transition-colors",
                    txType === t
                      ? "border-[#235347] bg-[#235347] text-white"
                      : "border-border bg-background text-muted-foreground",
                  )}
                >
                  {ENTRY_TYPE_META[t].shortLabel}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tx-partner">Partner / Owner</Label>
              <select
                id="tx-partner"
                value={txPartnerId}
                onChange={(e) => setTxPartnerId(e.target.value)}
                required
                className="min-h-[44px] w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {data.partners.map((s) => (
                  <option key={s.partner.id} value={s.partner.id}>
                    {s.partner.name} ({formatINR(s.netInvestedCapital, { decimals: false })})
                  </option>
                ))}
              </select>
              {txType === "CAPITAL_OUT" && selectedPartnerForTx ? (
                <p className="text-[11px] text-muted-foreground">
                  Available net invested capital:{" "}
                  <span className="font-semibold text-foreground">
                    {formatINR(selectedPartnerForTx.netInvestedCapital)}
                  </span>
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="tx-amount">Amount (₹)</Label>
                <IndianCurrencyInput
                  id="tx-amount"
                  value={txAmount}
                  onValueChange={setTxAmount}
                  placeholder="₹10,000"
                  required
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tx-mode">Payment Mode</Label>
                <select
                  id="tx-mode"
                  value={txMode}
                  onChange={(e) => setTxMode(e.target.value as CapitalEntryMode)}
                  className="min-h-[44px] w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tx-date">Entry Date</Label>
              <Input
                id="tx-date"
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                required
                className="min-h-[44px]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tx-note">Note (Optional)</Label>
              <Input
                id="tx-note"
                value={txNote}
                onChange={(e) => setTxNote(e.target.value)}
                placeholder="Reference or remarks"
                maxLength={300}
                className="min-h-[44px]"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setTxModalOpen(false)}
                className="min-h-[44px]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingTx}
                className="min-h-[44px] bg-[#235347] text-white hover:bg-[#163832]"
              >
                {savingTx ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save Entry
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Void / Delete Confirmation */}
      <AlertDialog open={deleteTxId !== null} onOpenChange={(open) => !open && !deletingTx && setDeleteTxId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Fund Ledger Entry?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the entry from your Fund &amp; Partners ledger and immediately updates partner balances and cash-in-hand.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingTx} className="min-h-[44px]">
              Keep Entry
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingTx}
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteTransaction();
              }}
              className="min-h-[44px] bg-rose-600 text-white hover:bg-rose-700"
            >
              {deletingTx ? "Deleting…" : "Delete Entry"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
