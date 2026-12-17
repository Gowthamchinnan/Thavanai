import { randomUUID } from "node:crypto";
import { getIndiaTodayISO, isValidISODate } from "@/lib/dates";
import { D } from "@/lib/money";
import { sanitizeText } from "@/lib/security";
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
  computeBorrowingSummary,
  createDemoBorrowingsState,
  EMPTY_BORROWINGS_STATE,
  normalizeLenderName,
  type BorrowingInstallmentFrequency,
  type BorrowingLender,
  type BorrowingPaymentMode,
  type BorrowingRecord,
  type BorrowingRepayment,
  type BorrowingRepaymentKind,
  type BorrowingRepaymentType,
  type BorrowingStatus,
  type BorrowingsStoreState,
} from "@/lib/borrowings-calc";

// Fresh namespace: old Fund & Partners JSON is never read, so it can't crash us.
const STORE_NAMESPACE = "outside_borrowings";

export class BorrowingsServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServiceError";
  }
}

export interface BorrowingsDashboardPayload {
  isDemo: boolean;
  today: string;
  lenders: BorrowingLender[];
  borrowings: BorrowingRecord[];
  repayments: BorrowingRepayment[];
}

export interface BorrowingInput {
  lenderId?: string;
  lenderName?: string;
  phone?: string;
  amount: string;
  borrowedDate?: string;
  reason?: string;
  repaymentType: BorrowingRepaymentType;
  interestRatePercent?: string;
  fixedInterestAmount?: string;
  installmentFrequency?: BorrowingInstallmentFrequency | null;
  installmentAmount?: string;
  dueDate?: string;
}

export interface BorrowingLenderInput {
  name: string;
  phone?: string;
}

export interface BorrowingRepaymentInput {
  borrowingId: string;
  amount: string;
  type: BorrowingRepaymentKind;
  mode: BorrowingPaymentMode;
  paidDate?: string;
  note?: string;
}

export function resolveBorrowingsScopeKey(ctx?: {
  isDemo?: boolean;
  demoSessionId?: string;
  clientId?: string;
}): string {
  if (ctx?.isDemo) return `demo:${ctx.demoSessionId?.trim() || "invalid"}`;
  if (ctx?.clientId) return `client:${ctx.clientId.trim()}`;
  return `primary:${PRIMARY_VIRTUAL_CLIENT_ID}`;
}

async function getCurrentTenantScope(): Promise<{ scopeKey: string; isDemo: boolean }> {
  const ctx = await resolveEffectiveDbContext();
  return { scopeKey: resolveBorrowingsScopeKey(ctx), isDemo: Boolean(ctx?.isDemo) };
}

/**
 * Feature gating and tenant-scope resolution are independent, so every
 * mutation resolves them together instead of paying two sequential
 * round trips (the flag may need a Control DB read).
 */
async function beginBorrowingMutation(): Promise<{ scopeKey: string; isDemo: boolean }> {
  const [, scope] = await Promise.all([assertFundPartnersEnabled(), getCurrentTenantScope()]);
  return scope;
}

function normalizeStore(value: Partial<BorrowingsStoreState> | null | undefined): BorrowingsStoreState {
  return {
    initialized: Boolean(value?.initialized),
    version: typeof value?.version === "number" ? value.version : 0,
    updatedAt: value?.updatedAt ?? null,
    lenders: Array.isArray(value?.lenders) ? value.lenders : [],
    borrowings: Array.isArray(value?.borrowings) ? value.borrowings : [],
    repayments: Array.isArray(value?.repayments) ? value.repayments : [],
  };
}

async function readStore(scopeKey: string, isDemo: boolean): Promise<BorrowingsStoreState> {
  const existing = normalizeStore(
    await readTenantScopedValue<BorrowingsStoreState>(STORE_NAMESPACE, scopeKey, EMPTY_BORROWINGS_STATE),
  );
  if (existing.initialized || !isDemo) return existing;

  const seeded = createDemoBorrowingsState(getIndiaTodayISO());
  try {
    return normalizeStore(await writeTenantScopedValueCas(STORE_NAMESPACE, scopeKey, 0, seeded));
  } catch (error) {
    if (error instanceof ConcurrentModificationError) {
      return normalizeStore(
        await readTenantScopedValueFresh<BorrowingsStoreState>(STORE_NAMESPACE, scopeKey, EMPTY_BORROWINGS_STATE),
      );
    }
    throw error;
  }
}

async function saveStore(
  scopeKey: string,
  state: BorrowingsStoreState,
  expectedVersion: number,
): Promise<BorrowingsStoreState> {
  return normalizeStore(
    await writeTenantScopedValueCas(STORE_NAMESPACE, scopeKey, expectedVersion, {
      ...state,
      initialized: true,
      updatedAt: new Date().toISOString(),
    }),
  );
}

function parsePositiveMoney(value: string | undefined, label: string): string {
  const raw = (value ?? "").trim();
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(raw)) {
    throw new BorrowingsServiceError(`Enter a valid ${label}.`);
  }
  const amount = D(raw);
  if (amount.lte(0)) throw new BorrowingsServiceError(`Enter a valid ${label}.`);
  return amount.toFixed(2);
}

function parseDate(value: string | undefined, fallback: string): string {
  const raw = (value ?? "").trim();
  if (!raw) return fallback;
  if (!isValidISODate(raw)) throw new BorrowingsServiceError("Enter a valid date.");
  return raw;
}

function buildBorrowingRecord(
  id: string,
  input: BorrowingInput,
  lender: BorrowingLender,
  createdAt: string,
): BorrowingRecord {
  const today = getIndiaTodayISO();
  const isInterest = input.repaymentType === "INTEREST";
  const isInstallment = input.repaymentType === "INSTALLMENT";

  return {
    id,
    lenderId: lender.id,
    lenderName: lender.name,
    phone: lender.phone,
    amount: parsePositiveMoney(input.amount, "borrowed amount"),
    borrowedDate: parseDate(input.borrowedDate, today),
    reason: sanitizeText(input.reason ?? "").trim().slice(0, 200),
    repaymentType: input.repaymentType,
    interestRatePercent: isInterest ? (input.interestRatePercent ?? "").trim().slice(0, 6) : "",
    fixedInterestAmount: isInterest ? (input.fixedInterestAmount ?? "").trim().slice(0, 20) : "",
    installmentFrequency: isInstallment ? (input.installmentFrequency ?? "WEEKLY") : null,
    installmentAmount: isInstallment ? (input.installmentAmount ?? "").trim().slice(0, 20) : "",
    dueDate: parseDate(input.dueDate, ""),
    status: "ACTIVE",
    createdAt,
    updatedAt: createdAt,
  };
}

export async function getBorrowingsDashboardData(): Promise<BorrowingsDashboardPayload> {
  const { scopeKey, isDemo } = await getCurrentTenantScope();
  const store = await readStore(scopeKey, isDemo);
  return { isDemo, today: getIndiaTodayISO(), lenders: store.lenders, borrowings: store.borrowings, repayments: store.repayments };
}

function resolveLender(
  lenders: BorrowingLender[],
  input: { lenderId?: string; lenderName?: string; phone?: string },
): { lender: BorrowingLender; lenders: BorrowingLender[] } {
  const byId = input.lenderId ? lenders.find((lender) => lender.id === input.lenderId) : undefined;
  if (byId) return { lender: byId, lenders };

  const name = sanitizeText(input.lenderName ?? "").trim().slice(0, 120);
  if (!name) throw new BorrowingsServiceError("Lender name is required.");
  const normalized = normalizeLenderName(name);
  const byName = lenders.find((lender) => normalizeLenderName(lender.name) === normalized);
  if (byName) return { lender: byName, lenders };

  const nowIso = new Date().toISOString();
  const lender: BorrowingLender = {
    id: randomUUID(),
    name,
    phone: sanitizeText(input.phone ?? "").trim().slice(0, 20),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return { lender, lenders: [...lenders, lender] };
}

export async function createBorrowing(input: BorrowingInput): Promise<BorrowingRecord> {
  const { scopeKey, isDemo } = await beginBorrowingMutation();
  const store = await readStore(scopeKey, isDemo);
  const { lender, lenders } = resolveLender(store.lenders, input);
  const record = buildBorrowingRecord(randomUUID(), input, lender, new Date().toISOString());
  await saveStore(scopeKey, { ...store, lenders, borrowings: [record, ...store.borrowings] }, store.version ?? 0);
  return record;
}

export async function updateBorrowing(id: string, input: BorrowingInput): Promise<BorrowingRecord> {
  const { scopeKey, isDemo } = await beginBorrowingMutation();
  const store = await readStore(scopeKey, isDemo);
  const existing = store.borrowings.find((borrowing) => borrowing.id === id);
  if (!existing) throw new BorrowingsServiceError("Borrowing not found.");

  const { lender, lenders } = resolveLender(store.lenders, {
    lenderId: input.lenderId ?? existing.lenderId,
    lenderName: input.lenderName ?? existing.lenderName,
    phone: input.phone ?? existing.phone,
  });
  const rebuilt = buildBorrowingRecord(existing.id, input, lender, existing.createdAt);
  const updated: BorrowingRecord = { ...rebuilt, status: existing.status, updatedAt: new Date().toISOString() };
  await saveStore(
    scopeKey,
    {
      ...store,
      lenders,
      borrowings: store.borrowings.map((borrowing) => (borrowing.id === id ? updated : borrowing)),
    },
    store.version ?? 0,
  );
  return updated;
}

export async function createBorrowingLender(input: BorrowingLenderInput): Promise<BorrowingLender> {
  const { scopeKey, isDemo } = await beginBorrowingMutation();
  const store = await readStore(scopeKey, isDemo);
  const name = sanitizeText(input.name).trim().slice(0, 120);
  if (!name) throw new BorrowingsServiceError("Lender name is required.");
  const normalized = normalizeLenderName(name);
  const existing = store.lenders.find((lender) => normalizeLenderName(lender.name) === normalized);
  if (existing) return existing;

  const nowIso = new Date().toISOString();
  const lender: BorrowingLender = {
    id: randomUUID(),
    name,
    phone: sanitizeText(input.phone ?? "").trim().slice(0, 20),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  // Adopt legacy rows with the same name so their history moves under the profile.
  const borrowings = store.borrowings.map((borrowing) =>
    !borrowing.lenderId && normalizeLenderName(borrowing.lenderName) === normalized
      ? { ...borrowing, lenderId: lender.id, lenderName: lender.name, phone: borrowing.phone || lender.phone }
      : borrowing,
  );
  await saveStore(scopeKey, { ...store, lenders: [...store.lenders, lender], borrowings }, store.version ?? 0);
  return lender;
}

export async function updateBorrowingLender(id: string, input: BorrowingLenderInput): Promise<BorrowingLender> {
  const { scopeKey, isDemo } = await beginBorrowingMutation();
  const store = await readStore(scopeKey, isDemo);
  const existing = store.lenders.find((lender) => lender.id === id);
  if (!existing) throw new BorrowingsServiceError("Lender not found.");
  const name = sanitizeText(input.name).trim().slice(0, 120);
  if (!name) throw new BorrowingsServiceError("Lender name is required.");

  const updated: BorrowingLender = {
    ...existing,
    name,
    phone: sanitizeText(input.phone ?? existing.phone).trim().slice(0, 20),
    updatedAt: new Date().toISOString(),
  };
  const borrowings = store.borrowings.map((borrowing) =>
    borrowing.lenderId === id
      ? { ...borrowing, lenderName: updated.name, phone: updated.phone, updatedAt: updated.updatedAt }
      : borrowing,
  );
  await saveStore(
    scopeKey,
    { ...store, lenders: store.lenders.map((lender) => (lender.id === id ? updated : lender)), borrowings },
    store.version ?? 0,
  );
  return updated;
}

export async function deleteBorrowing(
  id: string,
  options: { confirmCascade?: boolean } = {},
): Promise<{ deletedRepayments: number }> {
  const { scopeKey, isDemo } = await beginBorrowingMutation();
  const store = await readStore(scopeKey, isDemo);
  if (!store.borrowings.some((borrowing) => borrowing.id === id)) {
    throw new BorrowingsServiceError("Borrowing not found.");
  }
  const linked = store.repayments.filter((repayment) => repayment.borrowingId === id);
  if (linked.length > 0 && !options.confirmCascade) {
    throw new BorrowingsServiceError(
      `This borrowing has ${linked.length} repayment(s). Delete them too to remove the borrowing.`,
    );
  }
  await saveStore(
    scopeKey,
    {
      ...store,
      borrowings: store.borrowings.filter((borrowing) => borrowing.id !== id),
      repayments: store.repayments.filter((repayment) => repayment.borrowingId !== id),
    },
    store.version ?? 0,
  );
  return { deletedRepayments: linked.length };
}

export async function setBorrowingStatus(id: string, status: BorrowingStatus): Promise<BorrowingRecord> {
  const { scopeKey, isDemo } = await beginBorrowingMutation();
  const store = await readStore(scopeKey, isDemo);
  const existing = store.borrowings.find((borrowing) => borrowing.id === id);
  if (!existing) throw new BorrowingsServiceError("Borrowing not found.");
  const updated: BorrowingRecord = { ...existing, status, updatedAt: new Date().toISOString() };
  await saveStore(
    scopeKey,
    {
      ...store,
      borrowings: store.borrowings.map((borrowing) => (borrowing.id === id ? updated : borrowing)),
    },
    store.version ?? 0,
  );
  return updated;
}

export async function recordBorrowingRepayment(input: BorrowingRepaymentInput): Promise<BorrowingRepayment> {
  const { scopeKey, isDemo } = await beginBorrowingMutation();
  const store = await readStore(scopeKey, isDemo);
  if (!store.borrowings.some((borrowing) => borrowing.id === input.borrowingId)) {
    throw new BorrowingsServiceError("Borrowing not found.");
  }
  const repayment: BorrowingRepayment = {
    id: randomUUID(),
    borrowingId: input.borrowingId,
    amount: parsePositiveMoney(input.amount, "repayment amount"),
    type: input.type,
    mode: input.mode,
    paidDate: parseDate(input.paidDate, getIndiaTodayISO()),
    note: sanitizeText(input.note ?? "").trim().slice(0, 300),
    createdAt: new Date().toISOString(),
  };
  const nextRepayments = [repayment, ...store.repayments];
  const borrowing = store.borrowings.find((record) => record.id === input.borrowingId)!;
  const summary = computeBorrowingSummary(borrowing, nextRepayments);
  // Auto-settle once the principal balance is cleared.
  const borrowings = D(summary.balanceRemaining).lte(0)
    ? store.borrowings.map((record) =>
        record.id === borrowing.id
          ? { ...record, status: "SETTLED" as const, updatedAt: new Date().toISOString() }
          : record,
      )
    : store.borrowings;
  await saveStore(scopeKey, { ...store, borrowings, repayments: nextRepayments }, store.version ?? 0);
  return repayment;
}

export async function deleteBorrowingRepayment(id: string): Promise<void> {
  const { scopeKey, isDemo } = await beginBorrowingMutation();
  const store = await readStore(scopeKey, isDemo);
  if (!store.repayments.some((repayment) => repayment.id === id)) {
    throw new BorrowingsServiceError("Repayment not found.");
  }
  await saveStore(
    scopeKey,
    { ...store, repayments: store.repayments.filter((repayment) => repayment.id !== id) },
    store.version ?? 0,
  );
}
