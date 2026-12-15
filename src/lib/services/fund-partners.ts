import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import {
  addDaysISO,
  daysInMonth,
  getIndiaTodayISO,
  indiaDayRangeUTC,
  isValidISODate,
  toISODate,
} from "@/lib/dates";
import { D, money } from "@/lib/money";
import { sanitizeText } from "@/lib/security";
import { isDatabaseUnavailableError, logServerError } from "@/lib/errors";
import { resolveEffectiveDbContext } from "@/lib/effective-db-context";
import {
  ConcurrentModificationError,
  PRIMARY_VIRTUAL_CLIENT_ID,
  readTenantScopedValue,
  readTenantScopedValueFresh,
  writeTenantScopedValueCas,
} from "@/lib/platform-control";
import { assertFundPartnersEnabled } from "@/lib/services/feature-guard";
import {
  computeFundHealthMetrics,
  computeMonthlyProfitSplit,
  computePartnerSummaries,
  computePortfolioFinanceFromRecords,
  EMPTY_FUND_PARTNERS_STATE,
  type CapitalEntryMode,
  type CapitalEntryType,
  type FundCapitalTransaction,
  type FundHealthSummary,
  type FundPartnerRecord,
  type FundPartnersStoreState,
  type PartnerComputedSummary,
  type PartnerReturnModel,
  type PartnerRole,
  type PartnerStatus,
  type ProfitSplitPreview,
} from "@/lib/fund-partners-calc";

const STORE_NAMESPACE = "fund_partners";

export class FundPartnersServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServiceError";
  }
}

export interface FundPartnersDashboardPayload {
  isDemo: boolean;
  selectedMonth: string;
  health: FundHealthSummary;
  partners: PartnerComputedSummary[];
  transactions: FundCapitalTransaction[];
  profitSplit: ProfitSplitPreview;
}

export function resolveFundPartnersScopeKey(ctx?: {
  isDemo?: boolean;
  demoSessionId?: string;
  clientId?: string;
}): string {
  if (ctx?.isDemo) {
    return `demo:${ctx.demoSessionId?.trim() || "invalid"}`;
  }
  if (ctx?.clientId) {
    return `client:${ctx.clientId.trim()}`;
  }
  return `primary:${PRIMARY_VIRTUAL_CLIENT_ID}`;
}

async function getCurrentTenantScope(): Promise<{ scopeKey: string; isDemo: boolean }> {
  const ctx = await resolveEffectiveDbContext();
  return {
    scopeKey: resolveFundPartnersScopeKey(ctx),
    isDemo: Boolean(ctx?.isDemo),
  };
}

function createDemoSeedState(): FundPartnersStoreState {
  const today = getIndiaTodayISO();
  const prevMonthDate = addDaysISO(today, -32);
  const nowIso = new Date().toISOString();

  const ownerId = `ptr_demo_owner`;
  const partnerId = `ptr_demo_partner`;

  const partners: FundPartnerRecord[] = [
    {
      id: ownerId,
      name: "Siva (Managing Owner)",
      phone: "98422 11001",
      role: "OWNER",
      returnModel: "PROFIT_SHARE",
      ratePercent: "60",
      status: "ACTIVE",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: partnerId,
      name: "Karthik (Capital Partner)",
      phone: "98422 22002",
      role: "PARTNER",
      returnModel: "PROFIT_SHARE",
      ratePercent: "40",
      status: "ACTIVE",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const transactions: FundCapitalTransaction[] = [
    {
      id: `ftx_demo_3`,
      partnerId: partnerId,
      type: "PROFIT_PAYOUT",
      amount: "8000.00",
      mode: "UPI",
      entryDate: today,
      note: "Monthly profit share settlement",
      createdAt: nowIso,
      createdBy: "demo@thavanai.local",
    },
    {
      id: `ftx_demo_2`,
      partnerId: partnerId,
      type: "CAPITAL_IN",
      amount: "300000.00",
      mode: "BANK_TRANSFER",
      entryDate: prevMonthDate,
      note: "Partner opening capital contribution",
      createdAt: nowIso,
      createdBy: "demo@thavanai.local",
    },
    {
      id: `ftx_demo_1`,
      partnerId: ownerId,
      type: "CAPITAL_IN",
      amount: "500000.00",
      mode: "BANK_TRANSFER",
      entryDate: prevMonthDate,
      note: "Owner base capital deposit",
      createdAt: nowIso,
      createdBy: "demo@thavanai.local",
    },
  ];

  return {
    initialized: true,
    partners,
    transactions,
    updatedAt: nowIso,
  };
}

async function readStore(
  scopeKey: string,
  isDemo: boolean,
  options?: { fresh?: boolean },
): Promise<FundPartnersStoreState> {
  const existing = options?.fresh
    ? await readTenantScopedValueFresh<FundPartnersStoreState>(STORE_NAMESPACE, scopeKey, EMPTY_FUND_PARTNERS_STATE)
    : await readTenantScopedValue<FundPartnersStoreState>(STORE_NAMESPACE, scopeKey, EMPTY_FUND_PARTNERS_STATE);
  if (!existing.initialized && isDemo) {
    const seeded = createDemoSeedState();
    try {
      return await writeTenantScopedValueCas(STORE_NAMESPACE, scopeKey, 0, seeded);
    } catch (err) {
      if (err instanceof ConcurrentModificationError) {
        const latest = await readTenantScopedValueFresh<FundPartnersStoreState>(
          STORE_NAMESPACE,
          scopeKey,
          EMPTY_FUND_PARTNERS_STATE,
        );
        return {
          initialized: latest.initialized ?? false,
          partners: Array.isArray(latest.partners) ? latest.partners : [],
          transactions: Array.isArray(latest.transactions) ? latest.transactions : [],
          updatedAt: latest.updatedAt ?? null,
          version: typeof latest.version === "number" ? latest.version : 0,
        };
      }
      throw err;
    }
  }
  return {
    initialized: existing.initialized ?? false,
    partners: Array.isArray(existing.partners) ? existing.partners : [],
    transactions: Array.isArray(existing.transactions) ? existing.transactions : [],
    updatedAt: existing.updatedAt ?? null,
    version: typeof existing.version === "number" ? existing.version : 0,
  };
}

async function saveStore(
  scopeKey: string,
  state: FundPartnersStoreState,
  expectedVersion: number,
): Promise<FundPartnersStoreState> {
  return writeTenantScopedValueCas(STORE_NAMESPACE, scopeKey, expectedVersion, {
    ...state,
    initialized: true,
    updatedAt: new Date().toISOString(),
  });
}

export function resolveMonthWindowIndia(monthParam?: string | null): {
  selectedMonth: string;
  monthStart: Date;
  monthEnd: Date;
} {
  const fallbackMonth = getIndiaTodayISO().slice(0, 7);
  const candidate = monthParam?.trim() ?? "";
  let selectedMonth = fallbackMonth;

  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(candidate)) {
    selectedMonth = candidate;
  }

  const [yStr, mStr] = selectedMonth.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const from = toISODate(year, month, 1);
  const to = toISODate(year, month, daysInMonth(year, month));
  return {
    selectedMonth,
    monthStart: indiaDayRangeUTC(from).start,
    monthEnd: indiaDayRangeUTC(to).end,
  };
}

async function fetchTenantPortfolioMetrics(selectedMonth?: string | null): Promise<{
  selectedMonth: string;
  deployedInMarket: string;
  totalCollectedInterestProfit: string;
  monthCollectedInterestProfit: string;
}> {
  const { selectedMonth: monthKey, monthStart, monthEnd } = resolveMonthWindowIndia(selectedMonth);

  try {
    const [loans, payments, writtenOffLoans] = await Promise.all([
      prisma.loan.findMany({
        where: { status: { in: ["ACTIVE", "COMPLETED"] } },
        select: {
          id: true,
          category: true,
          status: true,
          nominalAmount: true,
          netDisbursed: true,
          deductionAmount: true,
          totalRepayment: true,
        },
      }),
      prisma.payment.findMany({
        where: {
          status: "POSTED",
          loan: { status: { in: ["ACTIVE", "COMPLETED"] } },
        },
        select: {
          loanId: true,
          amount: true,
          principalAmount: true,
          interestAmount: true,
          paidAt: true,
        },
      }),
      typeof prisma.writtenOffLoanArchive?.findMany === "function"
        ? prisma.writtenOffLoanArchive.findMany({
            select: {
              category: true,
              nominalAmount: true,
              netDisbursed: true,
              totalCollected: true,
              principalPaid: true,
              interestPaid: true,
              remainingAtWriteOff: true,
              writtenOffAt: true,
              paymentsArchive: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const metrics = computePortfolioFinanceFromRecords({
      loans,
      payments,
      monthStart,
      monthEnd,
      writtenOffLoans,
    });

    return {
      selectedMonth: monthKey,
      ...metrics,
    };
  } catch (error) {
    if (isDatabaseUnavailableError(error)) throw error;
    logServerError("fund-partners.fetchTenantPortfolioMetrics", error);
    return {
      selectedMonth: monthKey,
      deployedInMarket: "0.00",
      totalCollectedInterestProfit: "0.00",
      monthCollectedInterestProfit: "0.00",
    };
  }
}

function validateProfitShareCapacity(
  partners: FundPartnerRecord[],
  candidateModel: PartnerReturnModel,
  candidateRatePercent: string,
  excludePartnerId?: string,
): void {
  if (candidateModel !== "PROFIT_SHARE") return;
  const currentActiveShare = partners
    .filter((p) => p.status === "ACTIVE" && p.returnModel === "PROFIT_SHARE" && p.id !== excludePartnerId)
    .reduce((acc, p) => acc.plus(D(p.ratePercent)), D(0));

  if (currentActiveShare.plus(D(candidateRatePercent)).gt(100)) {
    throw new FundPartnersServiceError(
      `Total active Profit Share percentage cannot exceed 100% (currently ${currentActiveShare.toFixed(1)}% allocated).`,
    );
  }
}

export async function getFundPartnersDashboardData(options?: {
  month?: string | null;
  customProfitOverride?: string | null;
}): Promise<FundPartnersDashboardPayload> {
  await assertFundPartnersEnabled();
  const { scopeKey, isDemo } = await getCurrentTenantScope();

  const [store, portfolio] = await Promise.all([
    readStore(scopeKey, isDemo),
    fetchTenantPortfolioMetrics(options?.month),
  ]);

  const partnerSummaries = computePartnerSummaries(store.partners, store.transactions);
  const health = computeFundHealthMetrics({
    partnerSummaries,
    transactions: store.transactions,
    deployedInMarket: portfolio.deployedInMarket,
    totalCollectedInterestProfit: portfolio.totalCollectedInterestProfit,
  });
  const profitSplit = computeMonthlyProfitSplit({
    selectedMonth: portfolio.selectedMonth,
    collectedProfitForMonth: portfolio.monthCollectedInterestProfit,
    distributableProfitOverride: options?.customProfitOverride ?? null,
    partnerSummaries,
  });

  const sortedTransactions = [...store.transactions].sort((a, b) => {
    if (a.entryDate !== b.entryDate) return a.entryDate < b.entryDate ? 1 : -1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });

  return {
    isDemo,
    selectedMonth: portfolio.selectedMonth,
    health,
    partners: partnerSummaries,
    transactions: sortedTransactions,
    profitSplit,
  };
}

export async function createFundPartner(
  input: {
    name: string;
    phone?: string;
    role: PartnerRole;
    returnModel: PartnerReturnModel;
    ratePercent: string | number;
    initialCapital?: string;
    initialMode?: CapitalEntryMode;
  },
  actorEmail: string,
): Promise<{ partner: FundPartnerRecord; openingTransaction: FundCapitalTransaction | null }> {
  await assertFundPartnersEnabled();
  const { scopeKey, isDemo } = await getCurrentTenantScope();
  const store = await readStore(scopeKey, isDemo, { fresh: true });

  const cleanName = sanitizeText(input.name).slice(0, 80);
  if (cleanName.length < 2) {
    throw new FundPartnersServiceError("Partner name must be at least 2 characters.");
  }
  const cleanPhone = input.phone ? sanitizeText(input.phone).slice(0, 20) : "";

  const rate = Number(input.ratePercent);
  if (!Number.isFinite(rate) || rate < 0.1 || rate > 100) {
    throw new FundPartnersServiceError("Share/rate percentage must be between 0.1% and 100%.");
  }
  const normalizedRate = Number(rate.toFixed(2)).toString();

  validateProfitShareCapacity(store.partners, input.returnModel, normalizedRate);

  const nowIso = new Date().toISOString();
  const partner: FundPartnerRecord = {
    id: `ptr_${randomUUID().slice(0, 12)}`,
    name: cleanName,
    phone: cleanPhone,
    role: input.role,
    returnModel: input.returnModel,
    ratePercent: normalizedRate,
    status: "ACTIVE",
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let openingTransaction: FundCapitalTransaction | null = null;
  const initialAmtStr = input.initialCapital?.trim() ?? "";
  if (initialAmtStr && D(initialAmtStr).gt(0)) {
    openingTransaction = {
      id: `ftx_${randomUUID().slice(0, 12)}`,
      partnerId: partner.id,
      type: "CAPITAL_IN",
      amount: money(initialAmtStr),
      mode: input.initialMode ?? "BANK_TRANSFER",
      entryDate: getIndiaTodayISO(),
      note: `Opening capital by ${cleanName}`,
      createdAt: nowIso,
      createdBy: sanitizeText(actorEmail).slice(0, 120),
    };
  }

  await saveStore(
    scopeKey,
    {
      ...store,
      partners: [partner, ...store.partners],
      transactions: openingTransaction ? [openingTransaction, ...store.transactions] : store.transactions,
    },
    store.version ?? 0,
  );

  return { partner, openingTransaction };
}

export async function setFundPartnerStatus(
  partnerId: string,
  status: PartnerStatus,
): Promise<FundPartnerRecord> {
  await assertFundPartnersEnabled();
  const { scopeKey, isDemo } = await getCurrentTenantScope();
  const store = await readStore(scopeKey, isDemo, { fresh: true });

  const target = store.partners.find((p) => p.id === partnerId);
  if (!target) {
    throw new FundPartnersServiceError("Partner not found in this business workspace.");
  }

  if (status === "ACTIVE" && target.status !== "ACTIVE") {
    validateProfitShareCapacity(store.partners, target.returnModel, target.ratePercent, target.id);
  }

  const updatedPartner: FundPartnerRecord = {
    ...target,
    status,
    updatedAt: new Date().toISOString(),
  };

  await saveStore(
    scopeKey,
    {
      ...store,
      partners: store.partners.map((p) => (p.id === partnerId ? updatedPartner : p)),
    },
    store.version ?? 0,
  );

  return updatedPartner;
}

export async function recordFundCapitalTransaction(
  input: {
    partnerId: string;
    type: CapitalEntryType;
    amount: string;
    mode: CapitalEntryMode;
    entryDate: string;
    note?: string;
  },
  actorEmail: string,
): Promise<FundCapitalTransaction> {
  await assertFundPartnersEnabled();
  const { scopeKey, isDemo } = await getCurrentTenantScope();
  const store = await readStore(scopeKey, isDemo, { fresh: true });

  const partner = store.partners.find((p) => p.id === input.partnerId);
  if (!partner) {
    throw new FundPartnersServiceError("Selected partner was not found in this workspace.");
  }
  if (!isValidISODate(input.entryDate)) {
    throw new FundPartnersServiceError("Enter a valid entry date (YYYY-MM-DD).");
  }

  const amt = D(input.amount);
  if (!amt.isFinite() || amt.lte(0)) {
    throw new FundPartnersServiceError("Amount must be greater than zero.");
  }

  if (input.type === "CAPITAL_OUT") {
    const summaries = computePartnerSummaries(store.partners, store.transactions);
    const partnerSummary = summaries.find((s) => s.partner.id === partner.id);
    const availableNet = D(partnerSummary?.netInvestedCapital ?? "0.00");
    if (amt.gt(availableNet)) {
      throw new FundPartnersServiceError(
        `Withdrawal of ₹${money(amt)} exceeds ${partner.name}'s net invested capital of ₹${money(availableNet)}.`,
      );
    }
  }

  const tx: FundCapitalTransaction = {
    id: `ftx_${randomUUID().slice(0, 12)}`,
    partnerId: partner.id,
    type: input.type,
    amount: money(amt),
    mode: input.mode,
    entryDate: input.entryDate,
    note: input.note ? sanitizeText(input.note).slice(0, 300) : "",
    createdAt: new Date().toISOString(),
    createdBy: sanitizeText(actorEmail).slice(0, 120),
  };

  await saveStore(
    scopeKey,
    {
      ...store,
      transactions: [tx, ...store.transactions],
    },
    store.version ?? 0,
  );

  return tx;
}

export async function deleteFundCapitalTransaction(transactionId: string): Promise<void> {
  await assertFundPartnersEnabled();
  const { scopeKey, isDemo } = await getCurrentTenantScope();
  const store = await readStore(scopeKey, isDemo, { fresh: true });

  const target = store.transactions.find((t) => t.id === transactionId);
  if (!target) {
    throw new FundPartnersServiceError("Ledger entry not found in this workspace.");
  }

  const remaining = store.transactions.filter((t) => t.id !== transactionId);
  if (target.type === "CAPITAL_IN") {
    const afterSummaries = computePartnerSummaries(store.partners, remaining);
    const afterPartner = afterSummaries.find((s) => s.partner.id === target.partnerId);
    if (afterPartner && D(afterPartner.netInvestedCapital).lt(0)) {
      throw new FundPartnersServiceError(
        "Cannot delete this Capital In entry because subsequent Capital Out withdrawals rely on it.",
      );
    }
  }

  await saveStore(
    scopeKey,
    {
      ...store,
      transactions: remaining,
    },
    store.version ?? 0,
  );
}
