import ExcelJS from "exceljs";
import { D, money } from "@/lib/money";
import { buildSchedule } from "@/lib/schedule";
import { computeDefaultFirstDueDate, getIndiaTodayISO, isValidISODate } from "@/lib/dates";

export type ImportCategory = "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
export type ImportFrequency = "DAILY" | "WEEKLY" | "MONTHLY";
export type ImportPaymentMode = "CASH" | "BANK_TRANSFER" | "UPI" | "OTHER";

export interface RawImportLoanRow {
  rowNumber: number;
  sheetName?: string;
  sheetRowNumber?: number;
  customerName: string;
  phone: string;
  category: string;
  frequency: string;
  amount: string;
  givenInHand?: string;
  installmentAmount: string;
  installmentCount: string;
  startDate: string;
  firstDueDate?: string;
  deductionAmount?: string;
  interestRate?: string;
  monthlyInterestAmount?: string;
  weeklyInterestAmount?: string;
  interestType?: string;
  notes?: string;
}

export interface RawImportPaymentRow {
  rowNumber: number;
  sheetName?: string;
  sheetRowNumber?: number;
  customerName: string;
  phone: string;
  paidDate: string;
  amount: string;
  mode: string;
  notes?: string;
}

export interface ParsedImportPayload {
  loans: RawImportLoanRow[];
  payments: RawImportPaymentRow[];
  fileErrors: string[];
}

export interface ValidatedImportLoanRow {
  rowNumber: number;
  sheetName?: string;
  sheetRowNumber?: number;
  customerName: string;
  phone: string;
  normalizedPhone: string | null;
  category: ImportCategory;
  frequency: ImportFrequency;
  amount: string;
  givenInHand: string | null;
  installmentAmount: string;
  installmentCount: number | null;
  computedInstallmentCount: number;
  startDate: string;
  firstDueDate: string;
  deductionAmount: string;
  interestRate: string;
  interestType: "FLAT_SIMPLE" | "REDUCING_BALANCE";
  notes: string;
  customerMatchStatus: "NEW" | "EXISTING";
  matchedCustomerId: string | null;
  matchedCustomerCode: string | null;
  matchedCustomerName: string | null;
  isDuplicateActiveLoan: boolean;
  duplicateLoanRef: string | null;
  errors: string[];
  warnings: string[];
}

export interface ValidatedImportPaymentRow {
  rowNumber: number;
  sheetName?: string;
  sheetRowNumber?: number;
  customerName: string;
  phone: string;
  normalizedPhone: string | null;
  paidDate: string;
  amount: string;
  mode: ImportPaymentMode;
  notes: string;
  targetSource: "BATCH_LOAN" | "EXISTING_LOAN" | "UNMATCHED";
  targetBatchLoanRowNumber: number | null;
  targetExistingLoanId: string | null;
  targetLoanLabel: string;
  isDuplicatePayment: boolean;
  errors: string[];
  warnings: string[];
}

export interface ImportPreviewResult {
  ok: boolean;
  fileErrors: string[];
  loans: ValidatedImportLoanRow[];
  payments: ValidatedImportPaymentRow[];
  summary: {
    totalLoans: number;
    validLoans: number;
    errorLoans: number;
    duplicateLoanWarnings: number;
    totalPayments: number;
    validPayments: number;
    errorPayments: number;
    duplicatePaymentWarnings: number;
    newCustomersCount: number;
    existingCustomersCount: number;
  };
}

/** Normalizes header strings so "Customer Name", "customerName", "Interest Rate %", and "customer_name" match. */
export function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

const LOAN_HEADER_ALIASES: Record<string, keyof RawImportLoanRow> = {
  customername: "customerName",
  fullname: "customerName",
  name: "customerName",
  borrower: "customerName",
  borrowername: "customerName",
  phone: "phone",
  mobile: "phone",
  mobilenumber: "phone",
  phonenumber: "phone",
  category: "category",
  loancategory: "category",
  loantype: "category",
  type: "category",
  frequency: "frequency",
  freq: "frequency",
  amount: "amount",
  loanamount: "amount",
  nominalamount: "amount",
  principal: "amount",
  amountgiveninhand: "givenInHand",
  giveninhand: "givenInHand",
  cashinhand: "givenInHand",
  netdisbursed: "givenInHand",
  disbursedamount: "givenInHand",
  installmentamount: "installmentAmount",
  installment: "installmentAmount",
  dueamount: "installmentAmount",
  emi: "installmentAmount",
  installmentcount: "installmentCount",
  installments: "installmentCount",
  totaldues: "installmentCount",
  dues: "installmentCount",
  count: "installmentCount",
  tenure: "installmentCount",
  startdate: "startDate",
  loandate: "startDate",
  disbursementdate: "startDate",
  firstduedate: "firstDueDate",
  deductionamount: "deductionAmount",
  deduction: "deductionAmount",
  upfrontdeduction: "deductionAmount",
  interestrate: "interestRate",
  interestratepercent: "interestRate",
  rate: "interestRate",
  ratepercent: "interestRate",
  monthlyinterestamount: "monthlyInterestAmount",
  monthlyinterest: "monthlyInterestAmount",
  weeklyinterestamount: "weeklyInterestAmount",
  weeklyinterest: "weeklyInterestAmount",
  interesttype: "interestType",
  notes: "notes",
  note: "notes",
};

const PAYMENT_HEADER_ALIASES: Record<string, keyof RawImportPaymentRow> = {
  customername: "customerName",
  fullname: "customerName",
  name: "customerName",
  borrower: "customerName",
  borrowername: "customerName",
  phone: "phone",
  mobile: "phone",
  mobilenumber: "phone",
  phonenumber: "phone",
  paiddate: "paidDate",
  paymentdate: "paidDate",
  paidat: "paidDate",
  date: "paidDate",
  amount: "amount",
  amountpaid: "amount",
  paidamount: "amount",
  paymentamount: "amount",
  mode: "mode",
  paymentmode: "mode",
  method: "mode",
  notes: "notes",
  note: "notes",
};

const LOAN_CLASSIFIER_KEYS = new Set([
  "startdate",
  "loandate",
  "disbursementdate",
  "loanamount",
  "nominalamount",
  "amountgiveninhand",
  "giveninhand",
  "dueamount",
  "installmentamount",
  "installmentcount",
  "totaldues",
  "loantype",
  "loancategory",
  "category",
  "interestrate",
  "interestratepercent",
  "monthlyinterestamount",
  "weeklyinterestamount",
]);

const PAYMENT_DATE_KEYS = new Set(["paiddate", "paymentdate", "paidat", "date"]);
const PAYMENT_AMOUNT_OR_MODE_KEYS = new Set([
  "amount",
  "amountpaid",
  "paidamount",
  "paymentamount",
  "mode",
  "paymentmode",
]);

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * Converts Excel cell values, ISO strings (`YYYY-MM-DD`, `YYYY/MM/DD`),
 * Indian slash/dash dates (`DD/MM/YYYY`, `DD-MM-YYYY`), or `DD-MMM-YYYY`
 * into a strict `YYYY-MM-DD` string, or `null` if invalid.
 */
export function normalizeImportDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    // ExcelJS parses date-only cells as UTC midnight.
    const iso = `${raw.getUTCFullYear()}-${pad2(raw.getUTCMonth() + 1)}-${pad2(raw.getUTCDate())}`;
    return isValidISODate(iso) ? iso : null;
  }

  if (typeof raw === "number" && Number.isFinite(raw) && raw > 1) {
    // Excel serial date (epoch 1899-12-30)
    const utcMs = Math.round((raw - 25569) * 86_400_000);
    const dt = new Date(utcMs);
    if (Number.isNaN(dt.getTime())) return null;
    const iso = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    return isValidISODate(iso) ? iso : null;
  }

  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD or YYYY/MM/DD (with optional time suffix)
  const isoPrefix = /^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s].*)?$/.exec(str);
  if (isoPrefix) {
    const iso = `${isoPrefix[1]}-${pad2(Number(isoPrefix[2]))}-${pad2(Number(isoPrefix[3]))}`;
    return isValidISODate(iso) ? iso : null;
  }

  // DD/MM/YYYY or DD-MM-YYYY (common in Indian Excel exports)
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(str);
  if (dmy) {
    const iso = `${dmy[3]}-${pad2(Number(dmy[2]))}-${pad2(Number(dmy[1]))}`;
    return isValidISODate(iso) ? iso : null;
  }

  // DD-MMM-YYYY or DD MMM YYYY (e.g. 05-Oct-2026)
  const dMonY = /^(\d{1,2})[\s\-]([A-Za-z]{3})[\s\-](\d{4})$/.exec(str);
  if (dMonY) {
    const mon = MONTH_NAME_MAP[dMonY[2]!.toLowerCase()];
    if (mon) {
      const iso = `${dMonY[3]}-${pad2(mon)}-${pad2(Number(dMonY[1]))}`;
      return isValidISODate(iso) ? iso : null;
    }
  }

  return null;
}

export function normalizeImportMoney(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return money(raw);
  }
  const cleaned = String(raw).trim().replace(/[₹,\s]/g, "");
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(cleaned)) return null;
  try {
    const val = D(cleaned);
    return val.gt(0) ? money(val) : null;
  } catch {
    return null;
  }
}

export function normalizeImportNonNegativeMoney(raw: unknown): string | null {
  if (raw === null || raw === undefined || String(raw).trim() === "") return "0.00";
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return money(raw);
  }
  const cleaned = String(raw).trim().replace(/[₹,\s]/g, "");
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(cleaned)) return null;
  try {
    const val = D(cleaned);
    return val.gte(0) ? money(val) : null;
  } catch {
    return null;
  }
}

export function normalizeImportCategory(raw: string): ImportCategory | null {
  const clean = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!clean || clean === "THAVANAI") return "THAVANAI";
  if (clean === "MONTHLY_VATTI" || clean === "VATTI") return "MONTHLY_VATTI";
  if (
    clean === "WEEKLY_RUN_VATI" ||
    clean === "RUN_VATI" ||
    clean === "RUN_VATTI" ||
    clean === "WEEKLY_RUN_VATTI"
  ) {
    return "WEEKLY_RUN_VATI";
  }
  return null;
}

export function normalizeImportFrequency(raw: string, fallback: ImportFrequency = "WEEKLY"): ImportFrequency | null {
  const clean = raw.trim().toUpperCase();
  if (!clean) return fallback;
  if (clean === "DAILY" || clean === "DAY") return "DAILY";
  if (clean === "WEEKLY" || clean === "WEEK") return "WEEKLY";
  if (clean === "MONTHLY" || clean === "MONTH") return "MONTHLY";
  return null;
}

export function normalizeImportPaymentMode(raw: string): ImportPaymentMode | null {
  const clean = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!clean || clean === "CASH") return "CASH";
  if (clean === "UPI" || clean === "GPAY" || clean === "PHONEPE" || clean === "PAYTM") return "UPI";
  if (clean === "BANK_TRANSFER" || clean === "BANK" || clean === "NEFT" || clean === "IMPS" || clean === "RTGS") {
    return "BANK_TRANSFER";
  }
  if (clean === "OTHER") return "OTHER";
  return null;
}

export function normalizeImportPhone(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return String(Math.trunc(raw));
  }
  return String(raw).trim();
}

function cellValueToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return normalizeImportDate(value) ?? "";
  }
  if (typeof value === "object") {
    if ("result" in value && value.result !== undefined) {
      return cellValueToString(value.result as ExcelJS.CellValue);
    }
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("").trim();
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim();
    }
    if ("hyperlink" in value && typeof value.text === "string") {
      return value.text.trim();
    }
  }
  return String(value).trim();
}

/** RFC-4180 style CSV parser supporting quoted commas, newlines, and escaped quotes. */
export function parseCsvText(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i += 1) {
    const ch = cleanText[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField.trim());
      currentField = "";
    } else if (ch === "\r") {
      if (cleanText[i + 1] === "\n") i += 1;
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== "")) rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else if (ch === "\n") {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell !== "")) rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell !== "")) rows.push(currentRow);
  return rows;
}

function classifyHeaderRow(cells: string[]): "LOANS" | "PAYMENTS" | null {
  const normalized = cells.map(normalizeHeaderKey).filter(Boolean);
  if (normalized.length < 3) return null;

  const hasCustomerOrPhone = normalized.some(
    (k) =>
      k === "customername" ||
      k === "fullname" ||
      k === "name" ||
      k === "borrower" ||
      k === "borrowername" ||
      k === "phone" ||
      k === "mobile" ||
      k === "mobilenumber" ||
      k === "phonenumber",
  );
  if (!hasCustomerOrPhone) return null;

  const hasLoanKey = normalized.some((k) => LOAN_CLASSIFIER_KEYS.has(k));
  const hasPaymentDate = normalized.some((k) => PAYMENT_DATE_KEYS.has(k));
  const hasPaymentAmtOrMode = normalized.some((k) => PAYMENT_AMOUNT_OR_MODE_KEYS.has(k));

  if (hasPaymentDate && hasPaymentAmtOrMode && !hasLoanKey) return "PAYMENTS";
  if (hasLoanKey) return "LOANS";
  return null;
}

function sheetCategoryHint(sheetName: string): ImportCategory | null {
  const clean = sheetName.trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (clean === "thavanai" || clean.includes("thavanai")) return "THAVANAI";
  if (clean === "monthlyvatti" || clean === "vatti" || clean.includes("monthlyvatti")) return "MONTHLY_VATTI";
  if (clean === "runvati" || clean === "runvatti" || clean === "weeklyrunvati" || clean.includes("runvat")) {
    return "WEEKLY_RUN_VATI";
  }
  return null;
}

function mapLoanRow(
  headers: string[],
  values: string[],
  rowNumber: number,
  options: { sheetName?: string; sheetRowNumber?: number; defaultCategory?: ImportCategory | null } = {},
): RawImportLoanRow {
  const row: RawImportLoanRow = {
    rowNumber,
    ...(options.sheetName ? { sheetName: options.sheetName } : {}),
    ...(options.sheetRowNumber !== undefined ? { sheetRowNumber: options.sheetRowNumber } : {}),
    customerName: "",
    phone: "",
    category: "",
    frequency: "",
    amount: "",
    installmentAmount: "",
    installmentCount: "",
    startDate: "",
  };
  headers.forEach((header, idx) => {
    const alias = LOAN_HEADER_ALIASES[normalizeHeaderKey(header)];
    if (!alias || alias === "rowNumber" || alias === "sheetName" || alias === "sheetRowNumber") return;
    row[alias] = (values[idx] ?? "").trim();
  });

  if (!row.category && options.defaultCategory) {
    row.category = options.defaultCategory;
  } else if (!row.category) {
    if (row.monthlyInterestAmount && !row.installmentAmount) {
      row.category = "MONTHLY_VATTI";
    } else if (row.weeklyInterestAmount && !row.installmentAmount) {
      row.category = "WEEKLY_RUN_VATI";
    }
  }

  return row;
}

function mapPaymentRow(
  headers: string[],
  values: string[],
  rowNumber: number,
  options: { sheetName?: string; sheetRowNumber?: number } = {},
): RawImportPaymentRow {
  const row: RawImportPaymentRow = {
    rowNumber,
    ...(options.sheetName ? { sheetName: options.sheetName } : {}),
    ...(options.sheetRowNumber !== undefined ? { sheetRowNumber: options.sheetRowNumber } : {}),
    customerName: "",
    phone: "",
    paidDate: "",
    amount: "",
    mode: "",
  };
  headers.forEach((header, idx) => {
    const alias = PAYMENT_HEADER_ALIASES[normalizeHeaderKey(header)];
    if (!alias || alias === "rowNumber" || alias === "sheetName" || alias === "sheetRowNumber") return;
    row[alias] = (values[idx] ?? "").trim();
  });
  return row;
}

function matchSectionMarker(cells: string[]): { section: "LOANS" | "PAYMENTS"; categoryHint: ImportCategory | null } | null {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length !== 1) return null;
  const clean = nonEmpty[0]!.toLowerCase().replace(/[\[\]:]/g, "").trim();
  if (clean === "loans") return { section: "LOANS", categoryHint: null };
  if (clean === "payments") return { section: "PAYMENTS", categoryHint: null };
  const catHint = sheetCategoryHint(clean);
  if (catHint) return { section: "LOANS", categoryHint: catHint };
  return null;
}

/**
 * Parses either a single multi-section CSV (`[Loans]` / `[Thavanai]` / `[Monthly Vatti]` / `[Run Vati]` and `[Payments]`)
 * or a single-purpose CSV.
 */
export function parseCsvImportRows(
  text: string,
  forcedSection?: "LOANS" | "PAYMENTS",
): ParsedImportPayload {
  const rows = parseCsvText(text);
  const loans: RawImportLoanRow[] = [];
  const payments: RawImportPaymentRow[] = [];
  const fileErrors: string[] = [];

  if (rows.length === 0) {
    fileErrors.push("The uploaded CSV file is empty.");
    return { loans, payments, fileErrors };
  }

  let currentSection: "LOANS" | "PAYMENTS" | null = null;
  let currentCategoryHint: ImportCategory | null = null;
  let currentHeaders: string[] | null = null;

  for (let i = 0; i < rows.length; i += 1) {
    const cells = rows[i]!;
    const marker = matchSectionMarker(cells);
    if (marker) {
      currentSection = marker.section;
      currentCategoryHint = marker.categoryHint;
      currentHeaders = null;
      continue;
    }

    const detectedHeaderType = classifyHeaderRow(cells);
    if (detectedHeaderType && (!currentHeaders || detectedHeaderType !== currentSection)) {
      currentSection = forcedSection ?? detectedHeaderType;
      currentHeaders = cells;
      continue;
    }

    if (!currentHeaders) {
      if (forcedSection) {
        currentSection = forcedSection;
        currentHeaders = cells;
        continue;
      }
      continue;
    }

    if (currentSection === "LOANS") {
      loans.push(mapLoanRow(currentHeaders, cells, i + 1, { defaultCategory: currentCategoryHint }));
    } else if (currentSection === "PAYMENTS") {
      payments.push(mapPaymentRow(currentHeaders, cells, i + 1));
    }
  }

  return { loans, payments, fileErrors };
}

function sheetRowsToMatrix(sheet: ExcelJS.Worksheet): { rowNumber: number; values: string[] }[] {
  const matrix: { rowNumber: number; values: string[] }[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, excelRowNumber) => {
    const values: string[] = [];
    const maxCol = row.cellCount;
    for (let c = 1; c <= maxCol; c += 1) {
      const cell = row.getCell(c);
      values.push(cellValueToString(cell.value));
    }
    if (values.some((v) => v !== "")) {
      matrix.push({ rowNumber: excelRowNumber, values });
    }
  });
  return matrix;
}

/**
 * Parses an `.xlsx` workbook containing `Loans` and/or separate loan-type sheets
 * (`Thavanai`, `Monthly Vatti`, `Run Vati`) plus `Payments`.
 */
export async function parseXlsxImportBuffer(buffer: ArrayBuffer | Uint8Array): Promise<ParsedImportPayload> {
  const workbook = new ExcelJS.Workbook();
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(bytes as any);

  const loans: RawImportLoanRow[] = [];
  const payments: RawImportPaymentRow[] = [];
  const fileErrors: string[] = [];

  if (workbook.worksheets.length === 0) {
    fileErrors.push("The uploaded Excel workbook contains no worksheets.");
    return { loans, payments, fileErrors };
  }

  const usedLoanRowNumbers = new Set<number>();
  let nextLoanFallbackRow = 1;
  const usedPaymentRowNumbers = new Set<number>();
  let nextPaymentFallbackRow = 1;

  const allocLoanRowNum = (preferred: number) => {
    if (!usedLoanRowNumbers.has(preferred)) {
      usedLoanRowNumbers.add(preferred);
      nextLoanFallbackRow = Math.max(nextLoanFallbackRow, preferred + 1);
      return preferred;
    }
    while (usedLoanRowNumbers.has(nextLoanFallbackRow)) {
      nextLoanFallbackRow += 1;
    }
    const chosen = nextLoanFallbackRow;
    usedLoanRowNumbers.add(chosen);
    nextLoanFallbackRow += 1;
    return chosen;
  };

  const allocPaymentRowNum = (preferred: number) => {
    if (!usedPaymentRowNumbers.has(preferred)) {
      usedPaymentRowNumbers.add(preferred);
      nextPaymentFallbackRow = Math.max(nextPaymentFallbackRow, preferred + 1);
      return preferred;
    }
    while (usedPaymentRowNumbers.has(nextPaymentFallbackRow)) {
      nextPaymentFallbackRow += 1;
    }
    const chosen = nextPaymentFallbackRow;
    usedPaymentRowNumbers.add(chosen);
    nextPaymentFallbackRow += 1;
    return chosen;
  };

  for (const sheet of workbook.worksheets) {
    const matrix = sheetRowsToMatrix(sheet);
    if (matrix.length === 0) continue;

    const sheetName = sheet.name.trim();
    const sheetNameLower = sheetName.toLowerCase();
    const catHint = sheetCategoryHint(sheetName);

    let headerIdx = matrix.findIndex((r) => classifyHeaderRow(r.values) !== null);
    let section: "LOANS" | "PAYMENTS" | null = headerIdx >= 0 ? classifyHeaderRow(matrix[headerIdx]!.values) : null;

    if (!section) {
      if (sheetNameLower.includes("loan") || catHint !== null) {
        section = "LOANS";
        headerIdx = 0;
      } else if (sheetNameLower.includes("payment")) {
        section = "PAYMENTS";
        headerIdx = 0;
      }
    }

    if (!section || headerIdx < 0) continue;

    // If the sheet is named "Thavanai" / "Monthly Vatti" / "Run Vati", keep section as LOANS.
    if (catHint !== null) {
      section = "LOANS";
    }

    const headers = matrix[headerIdx]!.values;
    for (let i = headerIdx + 1; i < matrix.length; i += 1) {
      const entry = matrix[i]!;
      // Skip any repeated header rows or instructional banner lines
      if (classifyHeaderRow(entry.values) !== null) continue;
      if (section === "LOANS") {
        const uniqueRowNumber = allocLoanRowNum(entry.rowNumber);
        loans.push(
          mapLoanRow(headers, entry.values, uniqueRowNumber, {
            sheetName,
            sheetRowNumber: entry.rowNumber,
            defaultCategory: catHint,
          }),
        );
      } else {
        const uniqueRowNumber = allocPaymentRowNum(entry.rowNumber);
        payments.push(
          mapPaymentRow(headers, entry.values, uniqueRowNumber, {
            sheetName,
            sheetRowNumber: entry.rowNumber,
          }),
        );
      }
    }
  }

  if (loans.length === 0 && payments.length === 0) {
    fileErrors.push(
      "Could not find Loans or Payments rows. Use the downloadable template with 'Thavanai', 'Monthly Vatti', 'Run Vati' (or 'Loans'), and 'Payments' sheets.",
    );
  }

  return { loans, payments, fileErrors };
}

function styleTemplateHeaderRow(sheet: ExcelJS.Worksheet) {
  const header = sheet.getRow(1);
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF004643" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
  header.height = 22;
  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

export async function buildImportTemplateXlsx(businessName: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = businessName;
  workbook.created = new Date();

  const thavanaiSheet = workbook.addWorksheet("Thavanai");
  thavanaiSheet.columns = [
    { header: "Customer Name", key: "customerName", width: 24 },
    { header: "Mobile", key: "mobile", width: 16 },
    { header: "Loan Amount", key: "loanAmount", width: 15 },
    { header: "Amount Given in Hand", key: "givenInHand", width: 22 },
    { header: "Frequency", key: "frequency", width: 13 },
    { header: "Due Amount", key: "dueAmount", width: 14 },
    { header: "Total Dues", key: "totalDues", width: 13 },
    { header: "Start Date", key: "startDate", width: 14 },
  ];
  thavanaiSheet.addRow({
    customerName: "R. Selvam",
    mobile: "9876543210",
    loanAmount: 10000,
    givenInHand: 9000,
    frequency: "WEEKLY",
    dueAmount: 1000,
    totalDues: 10,
    startDate: "2026-10-05",
  });
  thavanaiSheet.addRow({
    customerName: "K. Meena",
    mobile: "9876543211",
    loanAmount: 5000,
    givenInHand: 5000,
    frequency: "DAILY",
    dueAmount: 500,
    totalDues: 10,
    startDate: "2026-11-01",
  });
  styleTemplateHeaderRow(thavanaiSheet);

  const monthlyVattiSheet = workbook.addWorksheet("Monthly Vatti");
  monthlyVattiSheet.columns = [
    { header: "Customer Name", key: "customerName", width: 24 },
    { header: "Mobile", key: "mobile", width: 16 },
    { header: "Loan Amount", key: "loanAmount", width: 15 },
    { header: "Amount Given in Hand", key: "givenInHand", width: 22 },
    { header: "Interest Rate %", key: "interestRate", width: 16 },
    { header: "Monthly Interest Amount", key: "monthlyInterest", width: 24 },
    { header: "Start Date", key: "startDate", width: 14 },
  ];
  monthlyVattiSheet.addRow({
    customerName: "M. Karthik",
    mobile: "9876543212",
    loanAmount: 50000,
    givenInHand: 48500,
    interestRate: 3,
    monthlyInterest: 1500,
    startDate: "2026-10-01",
  });
  styleTemplateHeaderRow(monthlyVattiSheet);

  const runVatiSheet = workbook.addWorksheet("Run Vati");
  runVatiSheet.columns = [
    { header: "Customer Name", key: "customerName", width: 24 },
    { header: "Mobile", key: "mobile", width: 16 },
    { header: "Loan Amount", key: "loanAmount", width: 15 },
    { header: "Amount Given in Hand", key: "givenInHand", width: 22 },
    { header: "Frequency", key: "frequency", width: 13 },
    { header: "Interest Rate %", key: "interestRate", width: 16 },
    { header: "Weekly Interest Amount", key: "weeklyInterest", width: 24 },
    { header: "Start Date", key: "startDate", width: 14 },
  ];
  runVatiSheet.addRow({
    customerName: "S. Lakshmi",
    mobile: "9876543213",
    loanAmount: 25000,
    givenInHand: 24500,
    frequency: "WEEKLY",
    interestRate: 2,
    weeklyInterest: 500,
    startDate: "2026-10-10",
  });
  styleTemplateHeaderRow(runVatiSheet);

  const paymentsSheet = workbook.addWorksheet("Payments");
  paymentsSheet.columns = [
    { header: "Customer Name", key: "customerName", width: 24 },
    { header: "Mobile", key: "mobile", width: 16 },
    { header: "Paid Date", key: "paidDate", width: 14 },
    { header: "Amount Paid", key: "amountPaid", width: 15 },
    { header: "Mode", key: "mode", width: 13 },
  ];
  paymentsSheet.addRow({
    customerName: "R. Selvam",
    mobile: "9876543210",
    paidDate: "2026-10-12",
    amountPaid: 1000,
    mode: "CASH",
  });
  paymentsSheet.addRow({
    customerName: "R. Selvam",
    mobile: "9876543210",
    paidDate: "2026-10-19",
    amountPaid: 1000,
    mode: "UPI",
  });
  paymentsSheet.addRow({
    customerName: "K. Meena",
    mobile: "9876543211",
    paidDate: "2026-11-02",
    amountPaid: 500,
    mode: "CASH",
  });
  styleTemplateHeaderRow(paymentsSheet);

  const buf = await workbook.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export function buildImportTemplateCsv(): string {
  return [
    "[Loans]",
    "Customer Name,Mobile,Loan Type,Frequency,Loan Amount,Amount Given in Hand,Due Amount,Total Dues,Start Date",
    "R. Selvam,9876543210,THAVANAI,WEEKLY,10000,9000,1000,10,2026-10-05",
    "K. Meena,9876543211,THAVANAI,DAILY,5000,5000,500,10,2026-11-01",
    "",
    "[Payments]",
    "Customer Name,Mobile,Paid Date,Amount Paid,Mode",
    "R. Selvam,9876543210,2026-10-12,1000,CASH",
    "R. Selvam,9876543210,2026-10-19,1000,UPI",
    "K. Meena,9876543211,2026-11-02,500,CASH",
    "",
  ].join("\n");
}

/**
 * Helper used during both preview and transactional import to verify a Thavanai loan row's schedule.
 */
export function validateThavanaiRowSchedule(params: {
  startDate: string;
  firstDueDate?: string;
  frequency: ImportFrequency;
  amount: string;
  installmentAmount: string;
  installmentCount: number | null;
}) {
  const effectiveFirstDue = params.firstDueDate || computeDefaultFirstDueDate(params.startDate, params.frequency);
  return buildSchedule({
    firstDueDate: effectiveFirstDue,
    frequency: params.frequency,
    installmentAmount: params.installmentAmount,
    totalRepayment: params.amount,
    installmentCount: params.installmentCount,
  });
}

export function defaultTodayISOForImport(): string {
  return getIndiaTodayISO();
}
