import { randomUUID } from "node:crypto";
import type {
  BorrowingLender as PrismaBorrowingLender,
  BorrowingRepayment as PrismaBorrowingRepayment,
  OutsideBorrowing as PrismaOutsideBorrowing,
  Prisma,
} from "@prisma/client";
import { getIndiaTodayISO, isValidISODate, isoToUtcMidnight, utcToISO } from "@/lib/dates";
import { D, money } from "@/lib/money";
import { sanitizeText } from "@/lib/security";
import { prisma, withDbRetry } from "@/lib/db";
import { resolveEffectiveDbContext } from "@/lib/effective-db-context";
import { assertFundPartnersEnabled } from "@/lib/services/feature-guard";
import {
  computeBorrowingSummary,
  createDemoBorrowingsState,
  normalizeLenderName,
  type BorrowingInstallmentFrequency,
  type BorrowingLender,
  type BorrowingPaymentMode,
  type BorrowingRecord,
  type BorrowingRepayment,
  type BorrowingRepaymentKind,
  type BorrowingRepaymentType,
  type BorrowingStatus,
} from "@/lib/borrowings-calc";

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

type BorrowingsDb = Pick<Prisma.TransactionClient, "borrowingLender" | "outsideBorrowing" | "borrowingRepayment">;

function mapLender(row: PrismaBorrowingLender): BorrowingLender {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone ?? "",
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapBorrowing(row: PrismaOutsideBorrowing): BorrowingRecord {
  const repaymentType =
    row.repaymentType === "INTEREST" || row.repaymentType === "INSTALLMENT"
      ? row.repaymentType
      : "HAND_LOAN";
  const status: BorrowingStatus = row.status === "SETTLED" ? "SETTLED" : "ACTIVE";
  const frequency =
    row.installmentFrequency === "DAILY" ||
    row.installmentFrequency === "WEEKLY" ||
    row.installmentFrequency === "MONTHLY"
      ? (row.installmentFrequency as BorrowingInstallmentFrequency)
      : null;

  return {
    id: row.id,
    lenderId: row.lenderId ?? undefined,
    lenderName: row.lenderName,
    phone: row.phone ?? "",
    amount: money(row.amount),
    borrowedDate: utcToISO(row.borrowedDate),
    reason: row.reason ?? "",
    repaymentType,
    interestRatePercent: row.interestRatePercent ?? "",
    fixedInterestAmount: row.fixedInterestAmount ?? "",
    installmentFrequency: frequency,
    installmentAmount: row.installmentAmount ?? "",
    dueDate: row.dueDate ?? "",
    status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapRepayment(row: PrismaBorrowingRepayment): BorrowingRepayment {
  const type: BorrowingRepaymentKind =
    row.type === "INTEREST" || row.type === "FULL_SETTLEMENT" ? row.type : "PRINCIPAL";
  const mode: BorrowingPaymentMode =
    row.mode === "UPI" || row.mode === "BANK_TRANSFER" ? row.mode : "CASH";

  return {
    id: row.id,
    borrowingId: row.borrowingId,
    amount: money(row.amount),
    type,
    mode,
    paidDate: utcToISO(row.paidDate),
    note: row.note ?? "",
    createdAt: row.createdAt.toISOString(),
  };
}

async function fetchDashboardState(
  client: BorrowingsDb,
): Promise<{ lenders: BorrowingLender[]; borrowings: BorrowingRecord[]; repayments: BorrowingRepayment[] }> {
  const [lenders, borrowings, repayments] = await Promise.all([
    client.borrowingLender.findMany({
      orderBy: [{ createdAt: "desc" }, { name: "asc" }],
    }),
    client.outsideBorrowing.findMany({
      orderBy: [{ createdAt: "desc" }],
    }),
    client.borrowingRepayment.findMany({
      orderBy: [{ paidDate: "desc" }, { createdAt: "desc" }],
    }),
  ]);
  return {
    lenders: lenders.map(mapLender),
    borrowings: borrowings.map(mapBorrowing),
    repayments: repayments.map(mapRepayment),
  };
}

async function seedDemoBorrowings(): Promise<void> {
  const seed = createDemoBorrowingsState(getIndiaTodayISO());
  if (seed.borrowings.length === 0 && seed.lenders.length === 0 && seed.repayments.length === 0) return;

  await prisma.$transaction(async (tx) => {
    const existing = await tx.outsideBorrowing.count();
    if (existing > 0) return;

    if (seed.lenders.length > 0) {
      await tx.borrowingLender.createMany({
        data: seed.lenders.map((lender) => ({
          id: lender.id,
          name: lender.name,
          phone: lender.phone,
          createdAt: new Date(lender.createdAt),
          updatedAt: new Date(lender.updatedAt),
        })),
      });
    }
    if (seed.borrowings.length > 0) {
      await tx.outsideBorrowing.createMany({
        data: seed.borrowings.map((borrowing) => ({
          id: borrowing.id,
          lenderId: borrowing.lenderId ?? null,
          lenderName: borrowing.lenderName,
          phone: borrowing.phone,
          amount: borrowing.amount,
          borrowedDate: isoToUtcMidnight(borrowing.borrowedDate),
          reason: borrowing.reason,
          repaymentType: borrowing.repaymentType,
          interestRatePercent: borrowing.interestRatePercent,
          fixedInterestAmount: borrowing.fixedInterestAmount,
          installmentFrequency: borrowing.installmentFrequency,
          installmentAmount: borrowing.installmentAmount,
          dueDate: borrowing.dueDate,
          status: borrowing.status,
          createdAt: new Date(borrowing.createdAt),
          updatedAt: new Date(borrowing.updatedAt),
        })),
      });
    }
    if (seed.repayments.length > 0) {
      await tx.borrowingRepayment.createMany({
        data: seed.repayments.map((repayment) => ({
          id: repayment.id,
          borrowingId: repayment.borrowingId,
          amount: repayment.amount,
          type: repayment.type,
          mode: repayment.mode,
          paidDate: isoToUtcMidnight(repayment.paidDate),
          note: repayment.note,
          createdAt: new Date(repayment.createdAt),
        })),
      });
    }
  });
}

export async function getBorrowingsDashboardData(): Promise<BorrowingsDashboardPayload> {
  const ctx = await resolveEffectiveDbContext();
  const isDemo = Boolean(ctx?.isDemo);
  let state = await withDbRetry(() => fetchDashboardState(prisma), { context: "fund-partners.read" });

  if (
    isDemo &&
    state.lenders.length === 0 &&
    state.borrowings.length === 0 &&
    state.repayments.length === 0
  ) {
    await seedDemoBorrowings();
    state = await withDbRetry(() => fetchDashboardState(prisma), { context: "fund-partners.read" });
  }

  return { isDemo, today: getIndiaTodayISO(), ...state };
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

function parseDateString(value: string | undefined, fallback: string): string {
  const raw = (value ?? "").trim();
  if (!raw) return fallback;
  if (!isValidISODate(raw)) throw new BorrowingsServiceError("Enter a valid date.");
  return raw;
}

function parseDateToUtc(value: string | undefined, fallbackISO: string): Date {
  const iso = parseDateString(value, fallbackISO);
  return isoToUtcMidnight(iso);
}

interface BorrowingFields {
  lenderId: string;
  lenderName: string;
  phone: string;
  amount: string;
  borrowedDate: Date;
  reason: string;
  repaymentType: BorrowingRepaymentType;
  interestRatePercent: string;
  fixedInterestAmount: string;
  installmentFrequency: BorrowingInstallmentFrequency | null;
  installmentAmount: string;
  dueDate: string;
}

function buildBorrowingFields(input: BorrowingInput, lender: BorrowingLender): BorrowingFields {
  const today = getIndiaTodayISO();
  const isInterest = input.repaymentType === "INTEREST";
  const isInstallment = input.repaymentType === "INSTALLMENT";

  return {
    lenderId: lender.id,
    lenderName: lender.name,
    phone: lender.phone,
    amount: parsePositiveMoney(input.amount, "borrowed amount"),
    borrowedDate: parseDateToUtc(input.borrowedDate, today),
    reason: sanitizeText(input.reason ?? "").trim().slice(0, 200),
    repaymentType: input.repaymentType,
    interestRatePercent: isInterest ? (input.interestRatePercent ?? "").trim().slice(0, 6) : "",
    fixedInterestAmount: isInterest ? (input.fixedInterestAmount ?? "").trim().slice(0, 20) : "",
    installmentFrequency: isInstallment ? (input.installmentFrequency ?? "WEEKLY") : null,
    installmentAmount: isInstallment ? (input.installmentAmount ?? "").trim().slice(0, 20) : "",
    dueDate: parseDateString(input.dueDate, ""),
  };
}

async function resolveLender(
  client: BorrowingsDb,
  input: { lenderId?: string | null; lenderName?: string; phone?: string },
): Promise<{ lender: BorrowingLender; lenderRow: PrismaBorrowingLender }> {
  if (input.lenderId) {
    const byId = await client.borrowingLender.findUnique({ where: { id: input.lenderId } });
    if (byId) return { lender: mapLender(byId), lenderRow: byId };
  }

  const name = sanitizeText(input.lenderName ?? "").trim().slice(0, 120);
  if (!name) throw new BorrowingsServiceError("Lender name is required.");
  const normalized = normalizeLenderName(name);
  const lenders = await client.borrowingLender.findMany();
  const byName = lenders.find((lender) => normalizeLenderName(lender.name) === normalized);
  if (byName) return { lender: mapLender(byName), lenderRow: byName };

  const now = new Date();
  const created = await client.borrowingLender.create({
    data: {
      id: randomUUID(),
      name,
      phone: sanitizeText(input.phone ?? "").trim().slice(0, 20),
      createdAt: now,
      updatedAt: now,
    },
  });
  return { lender: mapLender(created), lenderRow: created };
}

export async function createBorrowing(input: BorrowingInput): Promise<BorrowingRecord> {
  await assertFundPartnersEnabled();
  return prisma.$transaction(async (tx) => {
    const { lender } = await resolveLender(tx, input);
    const now = new Date();
    const fields = buildBorrowingFields(input, lender);
    const created = await tx.outsideBorrowing.create({
      data: {
        id: randomUUID(),
        ...fields,
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now,
      },
    });
    return mapBorrowing(created);
  });
}

export async function updateBorrowing(id: string, input: BorrowingInput): Promise<BorrowingRecord> {
  await assertFundPartnersEnabled();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.outsideBorrowing.findUnique({ where: { id } });
    if (!existing) throw new BorrowingsServiceError("Borrowing not found.");

    const { lender } = await resolveLender(tx, {
      lenderId: input.lenderId ?? existing.lenderId,
      lenderName: input.lenderName ?? existing.lenderName,
      phone: input.phone ?? existing.phone ?? undefined,
    });
    const fields = buildBorrowingFields(input, lender);
    const updated = await tx.outsideBorrowing.update({
      where: { id },
      data: {
        ...fields,
        status: existing.status,
        updatedAt: new Date(),
      },
    });
    return mapBorrowing(updated);
  });
}

export async function createBorrowingLender(input: BorrowingLenderInput): Promise<BorrowingLender> {
  await assertFundPartnersEnabled();
  return prisma.$transaction(async (tx) => {
    const name = sanitizeText(input.name).trim().slice(0, 120);
    if (!name) throw new BorrowingsServiceError("Lender name is required.");
    const normalized = normalizeLenderName(name);
    const all = await tx.borrowingLender.findMany();
    const existing = all.find((lender) => normalizeLenderName(lender.name) === normalized);
    if (existing) return mapLender(existing);

    const now = new Date();
    const created = await tx.borrowingLender.create({
      data: {
        id: randomUUID(),
        name,
        phone: sanitizeText(input.phone ?? "").trim().slice(0, 20),
        createdAt: now,
        updatedAt: now,
      },
    });

    // Adopt legacy rows with the same name so their history moves under the profile.
    const unlinked = await tx.outsideBorrowing.findMany({ where: { lenderId: null } });
    const adoptIds = unlinked
      .filter((borrowing) => normalizeLenderName(borrowing.lenderName) === normalized)
      .map((borrowing) => borrowing.id);
    if (adoptIds.length > 0) {
      await tx.outsideBorrowing.updateMany({
        where: { id: { in: adoptIds } },
        data: {
          lenderId: created.id,
          lenderName: created.name,
          phone: created.phone ?? "",
          updatedAt: now,
        },
      });
    }
    return mapLender(created);
  });
}

export async function updateBorrowingLender(id: string, input: BorrowingLenderInput): Promise<BorrowingLender> {
  await assertFundPartnersEnabled();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.borrowingLender.findUnique({ where: { id } });
    if (!existing) throw new BorrowingsServiceError("Lender not found.");
    const name = sanitizeText(input.name).trim().slice(0, 120);
    if (!name) throw new BorrowingsServiceError("Lender name is required.");

    const now = new Date();
    const updated = await tx.borrowingLender.update({
      where: { id },
      data: {
        name,
        phone: sanitizeText(input.phone ?? existing.phone ?? "").trim().slice(0, 20),
        updatedAt: now,
      },
    });
    await tx.outsideBorrowing.updateMany({
      where: { lenderId: id },
      data: {
        lenderName: updated.name,
        phone: updated.phone ?? "",
        updatedAt: now,
      },
    });
    return mapLender(updated);
  });
}

export async function deleteBorrowing(
  id: string,
  options: { confirmCascade?: boolean } = {},
): Promise<{ deletedRepayments: number }> {
  await assertFundPartnersEnabled();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.outsideBorrowing.findUnique({ where: { id } });
    if (!existing) throw new BorrowingsServiceError("Borrowing not found.");

    const linked = await tx.borrowingRepayment.count({ where: { borrowingId: id } });
    if (linked > 0 && !options.confirmCascade) {
      throw new BorrowingsServiceError(
        `This borrowing has ${linked} repayment(s). Delete them too to remove the borrowing.`,
      );
    }
    if (linked > 0) {
      await tx.borrowingRepayment.deleteMany({ where: { borrowingId: id } });
    }
    await tx.outsideBorrowing.delete({ where: { id } });
    return { deletedRepayments: linked };
  });
}

export async function setBorrowingStatus(id: string, status: BorrowingStatus): Promise<BorrowingRecord> {
  await assertFundPartnersEnabled();
  const existing = await prisma.outsideBorrowing.findUnique({ where: { id } });
  if (!existing) throw new BorrowingsServiceError("Borrowing not found.");
  const updated = await prisma.outsideBorrowing.update({
    where: { id },
    data: { status, updatedAt: new Date() },
  });
  return mapBorrowing(updated);
}

export async function recordBorrowingRepayment(input: BorrowingRepaymentInput): Promise<BorrowingRepayment> {
  await assertFundPartnersEnabled();
  return prisma.$transaction(async (tx) => {
    const borrowingRow = await tx.outsideBorrowing.findUnique({ where: { id: input.borrowingId } });
    if (!borrowingRow) throw new BorrowingsServiceError("Borrowing not found.");

    const now = new Date();
    const repaymentRow = await tx.borrowingRepayment.create({
      data: {
        id: randomUUID(),
        borrowingId: input.borrowingId,
        amount: parsePositiveMoney(input.amount, "repayment amount"),
        type: input.type,
        mode: input.mode,
        paidDate: parseDateToUtc(input.paidDate, getIndiaTodayISO()),
        note: sanitizeText(input.note ?? "").trim().slice(0, 300),
        createdAt: now,
      },
    });

    const repaymentRows = await tx.borrowingRepayment.findMany({ where: { borrowingId: input.borrowingId } });
    const summary = computeBorrowingSummary(mapBorrowing(borrowingRow), repaymentRows.map(mapRepayment));
    if (D(summary.balanceRemaining).lte(0) && borrowingRow.status !== "SETTLED") {
      await tx.outsideBorrowing.update({
        where: { id: input.borrowingId },
        data: { status: "SETTLED", updatedAt: now },
      });
    }
    return mapRepayment(repaymentRow);
  });
}

export async function deleteBorrowingRepayment(id: string): Promise<void> {
  await assertFundPartnersEnabled();
  await prisma.$transaction(async (tx) => {
    const repayment = await tx.borrowingRepayment.findUnique({ where: { id } });
    if (!repayment) throw new BorrowingsServiceError("Repayment not found.");

    const borrowingRow = await tx.outsideBorrowing.findUnique({ where: { id: repayment.borrowingId } });
    await tx.borrowingRepayment.delete({ where: { id } });

    if (borrowingRow && borrowingRow.status === "SETTLED") {
      const remaining = await tx.borrowingRepayment.findMany({
        where: { borrowingId: borrowingRow.id },
      });
      const summary = computeBorrowingSummary(mapBorrowing(borrowingRow), remaining.map(mapRepayment));
      if (D(summary.balanceRemaining).gt(0)) {
        await tx.outsideBorrowing.update({
          where: { id: borrowingRow.id },
          data: { status: "ACTIVE", updatedAt: new Date() },
        });
      }
    }
  });
}
