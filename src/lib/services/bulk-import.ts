import { randomUUID } from "node:crypto";
import { prisma, withDbRetry } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { D, money, sumMoney } from "@/lib/money";
import {
  computeDefaultFirstDueDate,
  getIndiaTodayISO,
  indiaLocalInputToDate,
  isValidISODate,
} from "@/lib/dates";
import { normalizeMobile } from "@/lib/whatsapp";
import { formatCustomerCode, temporaryReference } from "@/lib/references";
import { writeAudit } from "@/lib/audit";
import { sanitizeText } from "@/lib/security";
import { createLoanInTransaction, ServiceError } from "@/lib/services/loans";
import { postPaymentInTx } from "@/lib/services/payments";
import { getActiveLoanCategoryPermissions } from "@/lib/services/feature-guard";
import { normalizeCustomerName } from "@/lib/services/customers";
import { buildMonthlyInterestSchedule } from "@/lib/vatti-engine";
import { buildWeeklyInterestSchedule } from "@/lib/run-vati-engine";
import {
  normalizeImportCategory,
  normalizeImportDate,
  normalizeImportFrequency,
  normalizeImportMoney,
  normalizeImportNonNegativeMoney,
  normalizeImportPaymentMode,
  normalizeImportPhone,
  validateThavanaiRowSchedule,
  type ImportCategory,
  type ImportFrequency,
  type ImportPaymentMode,
  type ImportPreviewResult,
  type ParsedImportPayload,
  type ValidatedImportLoanRow,
  type ValidatedImportPaymentRow,
} from "@/lib/bulk-import";

const MAX_IMPORT_LOANS = 500;
const MAX_IMPORT_PAYMENTS = 2000;

export interface ConfirmBulkImportLoanInput {
  rowNumber: number;
  customerName: string;
  phone: string;
  category: ImportCategory;
  frequency: ImportFrequency;
  amount: string;
  installmentAmount: string;
  installmentCount: number | null;
  startDate: string;
  firstDueDate: string;
  deductionAmount: string;
  interestRate: string;
  interestType: "FLAT_SIMPLE" | "REDUCING_BALANCE";
  notes: string;
}

export interface ConfirmBulkImportPaymentInput {
  rowNumber: number;
  customerName: string;
  phone: string;
  paidDate: string;
  amount: string;
  mode: ImportPaymentMode;
  notes: string;
  targetBatchLoanRowNumber: number | null;
  targetExistingLoanId: string | null;
}

export interface ConfirmBulkImportInput {
  loans: ConfirmBulkImportLoanInput[];
  payments: ConfirmBulkImportPaymentInput[];
  skipDuplicateLoans?: boolean;
}

export type BulkImportExecuteResult =
  | {
      ok: true;
      batchId: string;
      customersCreated: number;
      customersMatched: number;
      loansCreated: number;
      skippedDuplicateLoans: number;
      paymentsRecorded: number;
      skippedDuplicatePayments: number;
      loansCompleted: number;
    }
  | { ok: false; message: string };

function findExistingCustomer<
  T extends { id: string; code: string; fullName: string; mobile: string },
>(
  customers: T[],
  normalizedPhone: string | null,
  normalizedName: string,
): T | null {
  if (normalizedPhone) {
    const byPhone = customers.filter((c) => normalizeMobile(c.mobile) === normalizedPhone || c.mobile === normalizedPhone);
    if (byPhone.length === 1) return byPhone[0]!;
    if (byPhone.length > 1) {
      const exactName = byPhone.find((c) => normalizeCustomerName(c.fullName) === normalizedName);
      return exactName ?? byPhone[0]!;
    }
  }
  if (normalizedName.length >= 2) {
    const byName = customers.filter((c) => normalizeCustomerName(c.fullName) === normalizedName);
    if (byName.length === 1) return byName[0]!;
  }
  return null;
}

export async function previewBulkImport(parsed: ParsedImportPayload): Promise<ImportPreviewResult> {
  const fileErrors = [...parsed.fileErrors];
  if (parsed.loans.length > MAX_IMPORT_LOANS) {
    fileErrors.push(`Too many loan rows (${parsed.loans.length}). Maximum per import is ${MAX_IMPORT_LOANS}.`);
  }
  if (parsed.payments.length > MAX_IMPORT_PAYMENTS) {
    fileErrors.push(`Too many payment rows (${parsed.payments.length}). Maximum per import is ${MAX_IMPORT_PAYMENTS}.`);
  }
  if (parsed.loans.length === 0 && parsed.payments.length === 0 && fileErrors.length === 0) {
    fileErrors.push("No loan or payment rows were found in the uploaded file(s).");
  }

  const today = getIndiaTodayISO();
  const [permissions, existingCustomers, existingLoans] = await Promise.all([
    getActiveLoanCategoryPermissions(),
    prisma.customer.findMany({
      where: { archivedAt: null },
      select: { id: true, code: true, fullName: true, mobile: true },
    }),
    prisma.loan.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        reference: true,
        customerId: true,
        category: true,
        nominalAmount: true,
        totalRepayment: true,
        startDate: true,
        payments: {
          where: { status: "POSTED" },
          select: { amount: true, paidAt: true },
        },
      },
    }),
  ]);

  const activeLoansByCustomer = new Map<string, typeof existingLoans>();
  for (const loan of existingLoans) {
    const list = activeLoansByCustomer.get(loan.customerId) ?? [];
    list.push(loan);
    activeLoansByCustomer.set(loan.customerId, list);
  }

  const seenBatchCustomerKeys = new Set<string>();
  const seenBatchLoanKeys = new Map<string, number>();
  const validatedLoans: ValidatedImportLoanRow[] = [];

  for (const raw of parsed.loans) {
    const errors: string[] = [];
    const warnings: string[] = [];

    const customerName = sanitizeText(raw.customerName || "").trim();
    const rawPhone = normalizeImportPhone(raw.phone);
    const normalizedPhone = rawPhone ? normalizeMobile(rawPhone) : null;

    if (customerName.length < 2) errors.push("Customer name must be at least 2 characters.");
    if (!normalizedPhone) errors.push("Phone must be a valid 10-digit Indian mobile number.");

    const category = normalizeImportCategory(raw.category || "");
    if (!category) {
      errors.push(`Invalid category "${raw.category}". Use THAVANAI, MONTHLY_VATTI, or WEEKLY_RUN_VATI.`);
    } else {
      if (category === "THAVANAI" && !permissions.enableThavanai) {
        errors.push("Thavanai loans are disabled for this workspace.");
      } else if (category === "MONTHLY_VATTI" && !permissions.enableMonthlyVatti) {
        errors.push("Monthly Vatti loans are disabled for this workspace.");
      } else if (category === "WEEKLY_RUN_VATI" && !permissions.enableWeeklyRunVati) {
        errors.push("Run Vati loans are disabled for this workspace.");
      }
    }

    const effectiveCategory: ImportCategory = category ?? "THAVANAI";
    const defaultFrequency: ImportFrequency = effectiveCategory === "MONTHLY_VATTI" ? "MONTHLY" : "WEEKLY";
    const frequency = normalizeImportFrequency(raw.frequency || "", defaultFrequency);
    if (!frequency) {
      errors.push(`Invalid frequency "${raw.frequency}". Use DAILY, WEEKLY, or MONTHLY.`);
    }

    const amount = normalizeImportMoney(raw.amount);
    if (!amount) errors.push("Loan amount must be a positive number.");

    let givenInHand: string | null = null;
    let deductionAmount: string | null = null;
    if (raw.givenInHand?.trim()) {
      givenInHand = normalizeImportMoney(raw.givenInHand);
      if (!givenInHand) {
        errors.push("Amount Given in Hand must be a positive number.");
      } else if (amount) {
        if (D(givenInHand).gt(D(amount))) {
          errors.push(`Amount Given in Hand (₹${givenInHand}) cannot exceed Loan Amount (₹${amount}).`);
        } else {
          deductionAmount = money(D(amount).minus(D(givenInHand)));
        }
      }
    } else {
      deductionAmount = normalizeImportNonNegativeMoney(raw.deductionAmount);
      if (deductionAmount === null) {
        errors.push("Deduction amount must be 0 or a positive number.");
      } else if (amount && D(deductionAmount).gte(D(amount))) {
        errors.push("Deduction amount must be less than loan amount.");
      }
    }

    const startDate = normalizeImportDate(raw.startDate);
    if (!startDate) {
      errors.push("Start date must be a valid date (YYYY-MM-DD).");
    } else if (startDate > today) {
      errors.push(`Start date (${startDate}) cannot be in the future.`);
    }

    let firstDueDate = startDate && frequency ? computeDefaultFirstDueDate(startDate, frequency) : "";
    if (raw.firstDueDate?.trim()) {
      const parsedFirstDue = normalizeImportDate(raw.firstDueDate);
      if (!parsedFirstDue) {
        errors.push("First due date must be a valid date (YYYY-MM-DD).");
      } else {
        firstDueDate = parsedFirstDue;
      }
    }

    const effectiveFrequency: ImportFrequency = frequency ?? defaultFrequency;
    const rawCountStr = raw.installmentCount?.trim() || "";
    let parsedCount: number | null = null;
    if (rawCountStr) {
      const n = Number(rawCountStr);
      if (!Number.isInteger(n) || n < 1 || n > 1000) {
        errors.push("Installment count must be a whole number between 1 and 1000.");
      } else {
        parsedCount = n;
      }
    }

    let installmentAmount = "0.00";
    let computedInstallmentCount = 0;
    let interestRate = "";
    const rawInterestType = raw.interestType?.trim().toUpperCase().replace(/[\s-]+/g, "_");
    const interestType: "FLAT_SIMPLE" | "REDUCING_BALANCE" =
      rawInterestType === "REDUCING_BALANCE" ? "REDUCING_BALANCE" : "FLAT_SIMPLE";

    if (effectiveCategory === "THAVANAI") {
      const parsedInst = normalizeImportMoney(raw.installmentAmount);
      if (!parsedInst) {
        errors.push("Installment amount / Due amount must be a positive number for Thavanai loans.");
      } else {
        installmentAmount = parsedInst;
        if (amount && startDate && firstDueDate) {
          const sched = validateThavanaiRowSchedule({
            startDate,
            firstDueDate,
            frequency: effectiveFrequency,
            amount,
            installmentAmount: parsedInst,
            installmentCount: parsedCount,
          });
          if (!sched.ok) {
            errors.push(sched.errors[0] ?? "Installment schedule is invalid.");
          } else {
            computedInstallmentCount = sched.installmentCount;
          }
        }
      }
    } else {
      let rateStr = (raw.interestRate ?? "").trim().replace(/%$/, "").trim();
      if (!rateStr && amount) {
        const interestAmtRaw =
          effectiveCategory === "MONTHLY_VATTI"
            ? raw.monthlyInterestAmount || raw.weeklyInterestAmount
            : raw.weeklyInterestAmount || raw.monthlyInterestAmount;
        const parsedInterestAmt = interestAmtRaw?.trim() ? normalizeImportMoney(interestAmtRaw) : null;
        if (parsedInterestAmt) {
          rateStr = D(parsedInterestAmt).div(D(amount)).times(100).toDecimalPlaces(3).toString();
        }
      }
      const rateNum = Number(rateStr);
      if (!rateStr || !Number.isFinite(rateNum) || rateNum <= 0 || rateNum > 100) {
        errors.push("Interest Rate % (or Monthly/Weekly Interest Amount) is required for Vatti / Run Vati loans.");
      } else {
        interestRate = rateStr;
        if (amount && startDate) {
          const sched =
            effectiveCategory === "MONTHLY_VATTI"
              ? buildMonthlyInterestSchedule({
                  startDate,
                  principal: amount,
                  rate: rateStr,
                  method: interestType,
                })
              : buildWeeklyInterestSchedule({
                  startDate,
                  principal: amount,
                  rate: rateStr,
                  method: interestType,
                  frequency: effectiveFrequency,
                });
          if (!sched.ok) {
            errors.push(sched.errors[0] ?? "Interest schedule is invalid.");
          } else {
            computedInstallmentCount = sched.rows.length;
          }
        }
      }
    }

    const normName = normalizeCustomerName(customerName);
    const matchedCustomer = findExistingCustomer(existingCustomers, normalizedPhone, normName);
    const customerMatchStatus: "NEW" | "EXISTING" = matchedCustomer ? "EXISTING" : "NEW";

    if (matchedCustomer && normalizedPhone && normalizeCustomerName(matchedCustomer.fullName) !== normName) {
      warnings.push(
        `Phone matches existing customer "${matchedCustomer.fullName}" (${matchedCustomer.code}); loan will attach to existing customer.`,
      );
    }

    if (!matchedCustomer && normalizedPhone) {
      seenBatchCustomerKeys.add(normalizedPhone);
    }

    let isDuplicateActiveLoan = false;
    let duplicateLoanRef: string | null = null;
    if (matchedCustomer && startDate && amount) {
      const custLoans = activeLoansByCustomer.get(matchedCustomer.id) ?? [];
      const dup = custLoans.find(
        (l) => l.startDate.toISOString().slice(0, 10) === startDate && money(l.nominalAmount) === amount,
      );
      if (dup) {
        isDuplicateActiveLoan = true;
        duplicateLoanRef = dup.reference;
        warnings.push(
          `Duplicate warning: ${matchedCustomer.fullName} already has active loan ${dup.reference} starting ${startDate} for ₹${amount}.`,
        );
      }
    }

    const customerKey = matchedCustomer?.id ?? (normalizedPhone || normName);
    if (customerKey && startDate && amount) {
      const batchKey = `${customerKey}|${startDate}|${amount}`;
      const priorRow = seenBatchLoanKeys.get(batchKey);
      if (priorRow !== undefined) {
        isDuplicateActiveLoan = true;
        duplicateLoanRef = duplicateLoanRef ?? `Row #${priorRow}`;
        warnings.push(`Duplicate loan in file: matches row #${priorRow} (${startDate}, ₹${amount}).`);
      } else {
        seenBatchLoanKeys.set(batchKey, raw.rowNumber);
      }
    }

    validatedLoans.push({
      rowNumber: raw.rowNumber,
      ...(raw.sheetName ? { sheetName: raw.sheetName } : {}),
      ...(raw.sheetRowNumber !== undefined ? { sheetRowNumber: raw.sheetRowNumber } : {}),
      customerName,
      phone: rawPhone,
      normalizedPhone,
      category: effectiveCategory,
      frequency: effectiveFrequency,
      amount: amount ?? raw.amount,
      givenInHand,
      installmentAmount: installmentAmount === "0.00" && raw.installmentAmount ? raw.installmentAmount : installmentAmount,
      installmentCount: parsedCount,
      computedInstallmentCount,
      startDate: startDate ?? raw.startDate,
      firstDueDate,
      deductionAmount: deductionAmount ?? "0.00",
      interestRate,
      interestType,
      notes: sanitizeText(raw.notes ?? "").trim(),
      customerMatchStatus,
      matchedCustomerId: matchedCustomer?.id ?? null,
      matchedCustomerCode: matchedCustomer?.code ?? null,
      matchedCustomerName: matchedCustomer?.fullName ?? null,
      isDuplicateActiveLoan,
      duplicateLoanRef,
      errors,
      warnings,
    });
  }

  // Track cumulative projected payments per batch/existing loan to prevent overpayment
  const batchLoanRemaining = new Map<number, ReturnType<typeof D>>();
  for (const loan of validatedLoans) {
    if (loan.errors.length === 0 && loan.category === "THAVANAI") {
      batchLoanRemaining.set(loan.rowNumber, D(loan.amount));
    }
  }
  const existingLoanRemaining = new Map<string, ReturnType<typeof D>>();
  for (const loan of existingLoans) {
    if (loan.category === "THAVANAI") {
      const paid = sumMoney(loan.payments.map((p) => p.amount));
      existingLoanRemaining.set(loan.id, D(loan.totalRepayment).minus(paid).clamp(0, Infinity));
    }
  }

  // Sort payments chronologically for deterministic FIFO balance checking
  const indexedPayments = parsed.payments.map((raw, idx) => ({
    raw,
    idx,
    parsedDate: normalizeImportDate(raw.paidDate) ?? "9999-99-99",
  }));
  indexedPayments.sort((a, b) => {
    const cmp = a.parsedDate.localeCompare(b.parsedDate);
    return cmp !== 0 ? cmp : a.raw.rowNumber - b.raw.rowNumber;
  });

  const validatedPaymentsUnsorted: { idx: number; row: ValidatedImportPaymentRow }[] = [];

  for (const { raw, idx } of indexedPayments) {
    const errors: string[] = [];
    const warnings: string[] = [];

    const customerName = sanitizeText(raw.customerName || "").trim();
    const rawPhone = normalizeImportPhone(raw.phone);
    const normalizedPhone = rawPhone ? normalizeMobile(rawPhone) : null;

    if (customerName.length < 2 && !normalizedPhone) {
      errors.push("Customer name or valid 10-digit phone is required.");
    }
    if (rawPhone && !normalizedPhone) {
      errors.push("Phone must be a valid 10-digit Indian mobile number.");
    }

    const paidDate = normalizeImportDate(raw.paidDate);
    if (!paidDate) {
      errors.push("Paid date must be a valid date (YYYY-MM-DD).");
    } else if (paidDate > today) {
      errors.push(`Paid date (${paidDate}) cannot be in the future.`);
    }

    const amount = normalizeImportMoney(raw.amount);
    if (!amount) errors.push("Payment amount must be a positive number.");

    const mode = normalizeImportPaymentMode(raw.mode || "");
    if (!mode) errors.push(`Invalid payment mode "${raw.mode}". Use CASH, UPI, BANK_TRANSFER, or OTHER.`);

    const normName = normalizeCustomerName(customerName);

    // Match loan: 1) uploaded batch loans, 2) existing active DB loans
    const matchingBatchLoans = validatedLoans.filter((l) => {
      if (normalizedPhone && l.normalizedPhone) return l.normalizedPhone === normalizedPhone;
      return normName.length >= 2 && normalizeCustomerName(l.customerName) === normName;
    });

    const matchedDbCustomer = findExistingCustomer(existingCustomers, normalizedPhone, normName);
    const matchingDbLoans = matchedDbCustomer ? activeLoansByCustomer.get(matchedDbCustomer.id) ?? [] : [];

    let targetSource: ValidatedImportPaymentRow["targetSource"] = "UNMATCHED";
    let targetBatchLoanRowNumber: number | null = null;
    let targetExistingLoanId: string | null = null;
    let targetLoanLabel = "No matching loan";
    let isDuplicatePayment = false;

    if (matchingBatchLoans.length > 0) {
      // Pick first eligible batch loan (starts on or before paidDate and still has balance if Thavanai)
      let chosen = matchingBatchLoans[0]!;
      if (matchingBatchLoans.length > 1 && paidDate) {
        const eligible = matchingBatchLoans.find((l) => {
          const startedOk = !isValidISODate(l.startDate) || l.startDate <= paidDate;
          const rem = batchLoanRemaining.get(l.rowNumber);
          return startedOk && (!rem || !amount || rem.gte(D(amount)));
        });
        if (eligible) chosen = eligible;
      }

      if (chosen.errors.length > 0) {
        errors.push(`Linked loan row #${chosen.rowNumber} has validation errors.`);
      }

      if (chosen.isDuplicateActiveLoan && chosen.duplicateLoanRef?.startsWith("TM-") || chosen.duplicateLoanRef) {
        const existingDup = matchedDbCustomer
          ? (activeLoansByCustomer.get(matchedDbCustomer.id) ?? []).find((l) => l.reference === chosen.duplicateLoanRef)
          : undefined;
        if (existingDup) {
          targetSource = "EXISTING_LOAN";
          targetExistingLoanId = existingDup.id;
          targetBatchLoanRowNumber = chosen.rowNumber;
          targetLoanLabel = `${existingDup.reference} (Existing)`;
        } else {
          targetSource = "BATCH_LOAN";
          targetBatchLoanRowNumber = chosen.rowNumber;
          targetLoanLabel = `New Loan (Row #${chosen.rowNumber})`;
        }
      } else {
        targetSource = "BATCH_LOAN";
        targetBatchLoanRowNumber = chosen.rowNumber;
        targetLoanLabel = `New Loan (Row #${chosen.rowNumber})`;
      }

      if (paidDate && isValidISODate(chosen.startDate) && paidDate < chosen.startDate) {
        errors.push(`Paid date (${paidDate}) cannot be before loan start date (${chosen.startDate}).`);
      }

      if (targetSource === "BATCH_LOAN" && amount && chosen.category === "THAVANAI") {
        const rem = batchLoanRemaining.get(chosen.rowNumber);
        if (rem !== undefined) {
          if (D(amount).gt(rem)) {
            errors.push(`Payment ₹${amount} exceeds remaining loan balance of ₹${money(rem)}.`);
          } else {
            batchLoanRemaining.set(chosen.rowNumber, rem.minus(D(amount)));
          }
        }
      }
    } else if (matchingDbLoans.length > 0) {
      let chosenDb = matchingDbLoans[0]!;
      if (matchingDbLoans.length > 1) {
        if (paidDate && amount) {
          const candidates = matchingDbLoans.filter((l) => {
            const startIso = l.startDate.toISOString().slice(0, 10);
            const rem = existingLoanRemaining.get(l.id);
            return startIso <= paidDate && (!rem || rem.gte(D(amount)));
          });
          if (candidates.length === 1) {
            chosenDb = candidates[0]!;
          } else {
            errors.push(
              `Customer has ${matchingDbLoans.length} active loans; cannot determine which loan this payment belongs to.`,
            );
          }
        } else {
          errors.push(`Customer has ${matchingDbLoans.length} active loans.`);
        }
      }

      if (errors.length === 0) {
        targetSource = "EXISTING_LOAN";
        targetExistingLoanId = chosenDb.id;
        targetLoanLabel = `${chosenDb.reference} (Existing)`;

        const startIso = chosenDb.startDate.toISOString().slice(0, 10);
        if (paidDate && paidDate < startIso) {
          errors.push(`Paid date (${paidDate}) cannot be before loan start date (${startIso}).`);
        }

        if (amount && chosenDb.category === "THAVANAI") {
          const rem = existingLoanRemaining.get(chosenDb.id);
          if (rem !== undefined) {
            if (D(amount).gt(rem)) {
              errors.push(`Payment ₹${amount} exceeds remaining loan balance of ₹${money(rem)}.`);
            } else {
              existingLoanRemaining.set(chosenDb.id, rem.minus(D(amount)));
            }
          }
        }

        if (paidDate && amount) {
          const hasExistingSame = chosenDb.payments.some(
            (p) => p.paidAt.toISOString().slice(0, 10) === paidDate && money(p.amount) === amount,
          );
          if (hasExistingSame) {
            isDuplicatePayment = true;
            warnings.push(`Duplicate warning: ${chosenDb.reference} already has a ₹${amount} payment on ${paidDate}.`);
          }
        }
      }
    } else {
      errors.push("No matching loan in this file or active loan in the database for this customer.");
    }

    if (targetSource === "EXISTING_LOAN" && targetExistingLoanId && paidDate && amount && !isDuplicatePayment) {
      const existingTarget = existingLoans.find((l) => l.id === targetExistingLoanId);
      if (existingTarget) {
        const hasSame = existingTarget.payments.some(
          (p) => p.paidAt.toISOString().slice(0, 10) === paidDate && money(p.amount) === amount,
        );
        if (hasSame) {
          isDuplicatePayment = true;
          warnings.push(
            `Duplicate warning: ${existingTarget.reference} already has a ₹${amount} payment on ${paidDate}.`,
          );
        }
      }
    }

    validatedPaymentsUnsorted.push({
      idx,
      row: {
        rowNumber: raw.rowNumber,
        ...(raw.sheetName ? { sheetName: raw.sheetName } : {}),
        ...(raw.sheetRowNumber !== undefined ? { sheetRowNumber: raw.sheetRowNumber } : {}),
        customerName,
        phone: rawPhone,
        normalizedPhone,
        paidDate: paidDate ?? raw.paidDate,
        amount: amount ?? raw.amount,
        mode: mode ?? "CASH",
        notes: sanitizeText(raw.notes ?? "").trim(),
        targetSource,
        targetBatchLoanRowNumber,
        targetExistingLoanId,
        targetLoanLabel,
        isDuplicatePayment,
        errors,
        warnings,
      },
    });
  }

  validatedPaymentsUnsorted.sort((a, b) => a.idx - b.idx);
  const validatedPayments = validatedPaymentsUnsorted.map((x) => x.row);

  const errorLoans = validatedLoans.filter((l) => l.errors.length > 0).length;
  const errorPayments = validatedPayments.filter((p) => p.errors.length > 0).length;
  const duplicateLoanWarnings = validatedLoans.filter((l) => l.isDuplicateActiveLoan).length;
  const duplicatePaymentWarnings = validatedPayments.filter((p) => p.isDuplicatePayment).length;
  const existingCustomerIdsMatched = new Set(
    validatedLoans.map((l) => l.matchedCustomerId).filter((id): id is string => Boolean(id)),
  );

  return {
    ok: fileErrors.length === 0 && errorLoans === 0 && errorPayments === 0,
    fileErrors,
    loans: validatedLoans,
    payments: validatedPayments,
    summary: {
      totalLoans: validatedLoans.length,
      validLoans: validatedLoans.length - errorLoans,
      errorLoans,
      duplicateLoanWarnings,
      totalPayments: validatedPayments.length,
      validPayments: validatedPayments.length - errorPayments,
      errorPayments,
      duplicatePaymentWarnings,
      newCustomersCount: seenBatchCustomerKeys.size,
      existingCustomersCount: existingCustomerIdsMatched.size,
    },
  };
}

export async function executeBulkImport(
  input: ConfirmBulkImportInput,
  adminId: string,
  ipAddress?: string | null,
): Promise<BulkImportExecuteResult> {
  if (input.loans.length > MAX_IMPORT_LOANS || input.payments.length > MAX_IMPORT_PAYMENTS) {
    return {
      ok: false,
      message: `Import size exceeds limits (max ${MAX_IMPORT_LOANS} loans and ${MAX_IMPORT_PAYMENTS} payments).`,
    };
  }
  if (input.loans.length === 0 && input.payments.length === 0) {
    return { ok: false, message: "No loans or payments to import." };
  }

  const batchId = randomUUID().slice(0, 8);
  const skipDuplicateLoans = input.skipDuplicateLoans ?? true;
  const today = getIndiaTodayISO();

  try {
    return await withDbRetry(
      () =>
        prisma.$transaction(
          async (tx) => {
            const existingCustomers = await tx.customer.findMany({
              where: { archivedAt: null },
              select: { id: true, code: true, fullName: true, mobile: true },
            });

            const existingActiveLoans = await tx.loan.findMany({
              where: { status: "ACTIVE" },
              select: {
                id: true,
                reference: true,
                customerId: true,
                category: true,
                nominalAmount: true,
                startDate: true,
                payments: {
                  where: { status: "POSTED" },
                  select: { amount: true, paidAt: true },
                },
              },
            });

            const customerPool = [...existingCustomers];
            const customerByBatchPhone = new Map<string, (typeof customerPool)[number]>();
            let customersCreated = 0;
            let customersMatched = 0;
            const matchedExistingIds = new Set<string>();

            async function resolveOrCreateCustomer(name: string, rawPhone: string) {
              const cleanName = sanitizeText(name).trim();
              const normalizedPhone = normalizeMobile(rawPhone);
              if (!normalizedPhone) {
                throw new ServiceError(`Invalid 10-digit phone number "${rawPhone}" for customer "${cleanName}".`);
              }

              const fromBatch = customerByBatchPhone.get(normalizedPhone);
              if (fromBatch) return fromBatch;

              const existing = findExistingCustomer(customerPool, normalizedPhone, normalizeCustomerName(cleanName));
              if (existing) {
                customerByBatchPhone.set(normalizedPhone, existing);
                if (!matchedExistingIds.has(existing.id)) {
                  matchedExistingIds.add(existing.id);
                  customersMatched += 1;
                }
                return existing;
              }

              if (cleanName.length < 2) {
                throw new ServiceError(`Customer name "${cleanName}" must be at least 2 characters.`);
              }

              const created = await tx.customer.create({
                data: {
                  code: temporaryReference("CUS"),
                  fullName: cleanName,
                  mobile: normalizedPhone,
                },
              });
              const updated = await tx.customer.update({
                where: { id: created.id },
                data: { code: formatCustomerCode(created.seq) },
                select: { id: true, code: true, fullName: true, mobile: true },
              });
              await writeAudit(tx, {
                actorId: adminId,
                action: "CUSTOMER_CREATED",
                entityType: "Customer",
                entityId: updated.id,
                summary: `Customer ${updated.code} (${updated.fullName}) created via bulk import`,
                metadata: { mobile: updated.mobile, importBatchId: batchId },
                ipAddress,
              });

              customerPool.push(updated);
              customerByBatchPhone.set(normalizedPhone, updated);
              customersCreated += 1;
              return updated;
            }

            const batchRowToLoanId = new Map<number, { id: string; category: ImportCategory }>();
            const seenBatchLoanKeys = new Map<string, string>();
            let loansCreated = 0;
            let skippedDuplicateLoans = 0;

            for (const row of input.loans) {
              if (!isValidISODate(row.startDate) || row.startDate > today) {
                throw new ServiceError(`Loan row #${row.rowNumber}: invalid start date "${row.startDate}".`);
              }

              const customer = await resolveOrCreateCustomer(row.customerName, row.phone);
              const nominal = money(row.amount);

              const existingDup = existingActiveLoans.find(
                (l) =>
                  l.customerId === customer.id &&
                  l.startDate.toISOString().slice(0, 10) === row.startDate &&
                  money(l.nominalAmount) === nominal,
              );
              const batchKey = `${customer.id}|${row.startDate}|${nominal}`;
              const batchDupLoanId = seenBatchLoanKeys.get(batchKey);

              if (existingDup || batchDupLoanId) {
                if (!skipDuplicateLoans) {
                  throw new ServiceError(
                    `Duplicate active loan for ${customer.fullName} starting ${row.startDate} for ₹${nominal}` +
                      (existingDup ? ` (${existingDup.reference}).` : "."),
                  );
                }
                skippedDuplicateLoans += 1;
                if (existingDup) {
                  batchRowToLoanId.set(row.rowNumber, {
                    id: existingDup.id,
                    category: existingDup.category as ImportCategory,
                  });
                } else if (batchDupLoanId) {
                  batchRowToLoanId.set(row.rowNumber, {
                    id: batchDupLoanId,
                    category: row.category,
                  });
                }
                continue;
              }

              const createdLoan = await createLoanInTransaction(
                tx,
                {
                  customerId: customer.id,
                  category: row.category,
                  nominalAmount: nominal,
                  deductionAmount: money(row.deductionAmount || "0"),
                  totalRepayment: nominal,
                  installmentAmount: row.category === "THAVANAI" ? money(row.installmentAmount) : "0",
                  frequency: row.frequency,
                  startDate: row.startDate,
                  firstDueDate:
                    row.category === "THAVANAI"
                      ? row.firstDueDate || computeDefaultFirstDueDate(row.startDate, row.frequency)
                      : "",
                  disbursementDate: row.startDate,
                  installmentCount: row.installmentCount != null ? String(row.installmentCount) : "",
                  interestRate: row.category === "THAVANAI" ? "" : row.interestRate,
                  interestType: row.interestType ?? "FLAT_SIMPLE",
                  collectionDay: "",
                  maturityDate: "",
                  principalRepaymentArrangement: "",
                  unpaidInterestHandling: "PENDING_ACCUMULATION",
                  notes: row.notes || "Imported via Bulk Import",
                  terms: "",
                  activate: true,
                  idempotencyKey: `import:${batchId}:l:${row.rowNumber}`,
                },
                customer,
                adminId,
                ipAddress,
              );

              batchRowToLoanId.set(row.rowNumber, { id: createdLoan.id, category: row.category });
              seenBatchLoanKeys.set(batchKey, createdLoan.id);
              loansCreated += 1;
            }

            // Record payments strictly in chronological order by paidDate
            const sortedPayments = [...input.payments].sort((a, b) => {
              const cmp = a.paidDate.localeCompare(b.paidDate);
              return cmp !== 0 ? cmp : a.rowNumber - b.rowNumber;
            });

            let paymentsRecorded = 0;
            let skippedDuplicatePayments = 0;
            let loansCompleted = 0;

            for (const row of sortedPayments) {
              if (!isValidISODate(row.paidDate) || row.paidDate > today) {
                throw new ServiceError(`Payment row #${row.rowNumber}: invalid paidDate "${row.paidDate}".`);
              }

              const paidAt = indiaLocalInputToDate(row.paidDate);
              if (!paidAt) {
                throw new ServiceError(`Payment row #${row.rowNumber}: could not parse paidDate "${row.paidDate}".`);
              }

              let loanId: string | null = null;
              let loanCategory: ImportCategory = "THAVANAI";

              if (row.targetBatchLoanRowNumber != null) {
                const mapped = batchRowToLoanId.get(row.targetBatchLoanRowNumber);
                if (mapped) {
                  loanId = mapped.id;
                  loanCategory = mapped.category;
                }
              }
              if (!loanId && row.targetExistingLoanId) {
                const existingLoan = existingActiveLoans.find((l) => l.id === row.targetExistingLoanId);
                if (existingLoan) {
                  loanId = existingLoan.id;
                  loanCategory = existingLoan.category as ImportCategory;
                }
              }

              if (!loanId) {
                throw new ServiceError(
                  `Payment row #${row.rowNumber} (${row.customerName}): target loan could not be resolved.`,
                );
              }

              const existingLoanRecord = existingActiveLoans.find((l) => l.id === loanId);
              if (skipDuplicateLoans && existingLoanRecord) {
                const payAmt = money(row.amount);
                const alreadyRecorded = existingLoanRecord.payments.some(
                  (p) => p.paidAt.toISOString().slice(0, 10) === row.paidDate && money(p.amount) === payAmt,
                );
                if (alreadyRecorded) {
                  skippedDuplicatePayments += 1;
                  continue;
                }
              }

              const amount = D(row.amount).toDecimalPlaces(2);
              const isVatti = loanCategory === "MONTHLY_VATTI" || loanCategory === "WEEKLY_RUN_VATI";
              const idemKey = `import:${batchId}:p:${row.rowNumber}`;

              const res = await postPaymentInTx(
                tx,
                {
                  loanId,
                  amount: money(amount),
                  paidAt: row.paidDate,
                  mode: row.mode,
                  notes: row.notes || "Imported via Bulk Import",
                  idempotencyKey: idemKey,
                  interestAmount: isVatti ? money(amount) : "0",
                  principalAmount: "0",
                  paymentType: isVatti ? "INTEREST_ONLY" : "INSTALLMENT",
                  source: "bulk_import",
                },
                paidAt,
                amount,
                idemKey,
                adminId,
                { ipAddress },
              );

              paymentsRecorded += 1;
              if (res.completed) loansCompleted += 1;
            }

            await writeAudit(tx, {
              actorId: adminId,
              action: "BULK_IMPORT_COMPLETED",
              entityType: "BulkImport",
              entityId: batchId,
              summary: `Bulk import completed: ${customersCreated} customers, ${loansCreated} loans, ${paymentsRecorded} payments`,
              metadata: {
                batchId,
                customersCreated,
                customersMatched,
                loansCreated,
                skippedDuplicateLoans,
                paymentsRecorded,
                skippedDuplicatePayments,
                loansCompleted,
              },
              ipAddress,
            });

            return {
              ok: true as const,
              batchId,
              customersCreated,
              customersMatched,
              loansCreated,
              skippedDuplicateLoans,
              paymentsRecorded,
              skippedDuplicatePayments,
              loansCompleted,
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15_000, timeout: 60_000 },
        ),
      { context: "executeBulkImport", retryOnConflict: true, baseDelayMs: 80 },
    );
  } catch (error) {
    if (error instanceof ServiceError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}
