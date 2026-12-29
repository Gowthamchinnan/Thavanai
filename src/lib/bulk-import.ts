import ExcelJS from "exceljs";
import { D, money } from "@/lib/money";
import { buildSchedule } from "@/lib/schedule";
import { computeDefaultFirstDueDate, getIndiaTodayISO, isValidISODate } from "@/lib/dates";

export type ImportCategory = "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
export type ImportFrequency = "DAILY" | "WEEKLY" | "MONTHLY";
export type ImportPaymentMode = "CASH" | "BANK_TRANSFER" | "UPI" | "OTHER";

export interface RawImportLoanRow {
  rowNumber: number;
  customerName: string;
  phone: string;
  category: string;
  frequency: string;
  amount: string;
  installmentAmount: string;
  installmentCount: string;
  startDate: string;
  firstDueDate?: string;
  deductionAmount?: string;
  interestRate?: string;
  interestType?: string;
  notes?: string;
}

export interface RawImportPaymentRow {
  rowNumber: number;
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
  customerName: string;
  phone: string;
  normalizedPhone: string | null;
  category: ImportCategory;
  frequency: ImportFrequency;
  amount: string;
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

/** Normalizes header strings so "Customer Name", "customerName", and "customer_name" match. */
export function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

const LOAN_HEADER_ALIASES: Record<string, keyof RawImportLoanRow> = {
  customername: "customerName",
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
  installmentamount: "installmentAmount",
  installment: "installmentAmount",
  dueamount: "installmentAmount",
  emi: "installmentAmount",
  installmentcount: "installmentCount",
  installments: "installmentCount",
  count: "installmentCount",
  tenure: "installmentCount",
  startdate: "startDate",
  loandate: "startDate",
  disbursementdate: "startDate",
  firstduedate: "firstDueDate",
  deductionamount: "deductionAmount",
  deduction: "deductionAmount",
  interestrate: "interestRate",
  rate: "interestRate",
  interesttype: "interestType",
  notes: "notes",
  note: "notes",
};

const PAYMENT_HEADER_ALIASES: Record<string, keyof RawImportPaymentRow> = {
  customername: "customerName",
  name: "customerName",
  borrower: "customerName",
  borrowername: "customerName",
  phone: "phone",
  mobile: "phone",
  mobilenumber: "phone",
  phonenumber: "phone",
  paiddate: "paidDate",
  paymentdate: "paidDate",
  date: "paidDate",
  amount: "amount",
  paidamount: "amount",
  paymentamount: "amount",
  mode: "mode",
  paymentmode: "mode",
  method: "mode",
  notes: "notes",
  note: "notes",
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Converts Excel cell values, ISO strings (`YYYY-MM-DD`), or Indian slash/dash dates (`DD/MM/YYYY`, `DD-MM-YYYY`)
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

  // YYYY-MM-DD or YYYY-MM-DDTHH:mm...
  const isoPrefix = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(str);
  if (isoPrefix) {
    const iso = `${isoPrefix[1]}-${isoPrefix[2]}-${isoPrefix[3]}`;
    return isValidISODate(iso) ? iso : null;
  }

  // DD/MM/YYYY or DD-MM-YYYY (common in Indian Excel exports)
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(str);
  if (dmy) {
    const iso = `${dmy[3]}-${pad2(Number(dmy[2]))}-${pad2(Number(dmy[1]))}`;
    return isValidISODate(iso) ? iso : null;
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
  if (clean === "WEEKLY_RUN_VATI" || clean === "RUN_VATI" || clean === "RUN_VATTI") return "WEEKLY_RUN_VATI";
  return null;
}

export function normalizeImportFrequency(raw: string): ImportFrequency | null {
  const clean = raw.trim().toUpperCase();
  if (!clean) return "WEEKLY";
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
  const hasPaidDate = normalized.some((k) => k === "paiddate" || k === "paymentdate");
  const hasStartOrInstallment = normalized.some(
    (k) => k === "startdate" || k === "installmentamount" || k === "installmentcount" || k === "category",
  );
  if (hasPaidDate && !hasStartOrInstallment) return "PAYMENTS";
  if (hasStartOrInstallment) return "LOANS";
  return null;
}

function mapLoanRow(headers: string[], values: string[], rowNumber: number): RawImportLoanRow {
  const row: RawImportLoanRow = {
    rowNumber,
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
    if (!alias || alias === "rowNumber") return;
    row[alias] = (values[idx] ?? "").trim();
  });
  return row;
}

function mapPaymentRow(headers: string[], values: string[], rowNumber: number): RawImportPaymentRow {
  const row: RawImportPaymentRow = {
    rowNumber,
    customerName: "",
    phone: "",
    paidDate: "",
    amount: "",
    mode: "",
  };
  headers.forEach((header, idx) => {
    const alias = PAYMENT_HEADER_ALIASES[normalizeHeaderKey(header)];
    if (!alias || alias === "rowNumber") return;
    row[alias] = (values[idx] ?? "").trim();
  });
  return row;
}

function isSectionMarker(cells: string[], marker: "loans" | "payments"): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length !== 1) return false;
  const clean = nonEmpty[0]!.toLowerCase().replace(/[\[\]:]/g, "").trim();
  return clean === marker;
}

/**
 * Parses either a single 2-section CSV (`[Loans]` and `[Payments]`) or a single-purpose CSV.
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
  let currentHeaders: string[] | null = null;

  for (let i = 0; i < rows.length; i += 1) {
    const cells = rows[i]!;
    if (isSectionMarker(cells, "loans")) {
      currentSection = "LOANS";
      currentHeaders = null;
      continue;
    }
    if (isSectionMarker(cells, "payments")) {
      currentSection = "PAYMENTS";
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
      loans.push(mapLoanRow(currentHeaders, cells, i + 1));
    } else if (currentSection === "PAYMENTS") {
      payments.push(mapPaymentRow(currentHeaders, cells, i + 1));
    }
  }

  return { loans, payments, fileErrors };
}

function sheetRowsToMatrix(sheet: ExcelJS.Worksheet): string[][] {
  const matrix: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values: string[] = [];
    const maxCol = row.cellCount;
    for (let c = 1; c <= maxCol; c += 1) {
      const cell = row.getCell(c);
      values.push(cellValueToString(cell.value));
    }
    if (values.some((v) => v !== "")) {
      matrix.push(values);
    }
  });
  return matrix;
}

/**
 * Parses an `.xlsx` workbook containing `Loans` and `Payments` sheets (or auto-detects headers).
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

  for (const sheet of workbook.worksheets) {
    const matrix = sheetRowsToMatrix(sheet);
    if (matrix.length === 0) continue;

    const sheetNameLower = sheet.name.trim().toLowerCase();
    let headerIndex = matrix.findIndex((r) => classifyHeaderRow(r) !== null);
    let section: "LOANS" | "PAYMENTS" | null = headerIndex >= 0 ? classifyHeaderRow(matrix[headerIndex]!) : null;

    if (!section) {
      if (sheetNameLower.includes("loan")) {
        section = "LOANS";
        headerIndex = 0;
      } else if (sheetNameLower.includes("payment")) {
        section = "PAYMENTS";
        headerIndex = 0;
      }
    }

    if (!section || headerIndex < 0) continue;
    const headers = matrix[headerIndex]!;
    for (let i = headerIndex + 1; i < matrix.length; i += 1) {
      const rowValues = matrix[i]!;
      if (section === "LOANS") {
        loans.push(mapLoanRow(headers, rowValues, i + 1));
      } else {
        payments.push(mapPaymentRow(headers, rowValues, i + 1));
      }
    }
  }

  if (loans.length === 0 && payments.length === 0) {
    fileErrors.push(
      "Could not find Loans or Payments rows. Use the downloadable template with 'Loans' and 'Payments' sheets.",
    );
  }

  return { loans, payments, fileErrors };
}

export async function buildImportTemplateXlsx(businessName: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = businessName;
  workbook.created = new Date();

  const loansSheet = workbook.addWorksheet("Loans");
  loansSheet.columns = [
    { header: "customerName", key: "customerName", width: 24 },
    { header: "phone", key: "phone", width: 16 },
    { header: "category", key: "category", width: 14 },
    { header: "frequency", key: "frequency", width: 12 },
    { header: "amount", key: "amount", width: 14 },
    { header: "installmentAmount", key: "installmentAmount", width: 18 },
    { header: "installmentCount", key: "installmentCount", width: 16 },
    { header: "startDate", key: "startDate", width: 14 },
  ];
  loansSheet.addRow({
    customerName: "R. Selvam",
    phone: "9876543210",
    category: "THAVANAI",
    frequency: "WEEKLY",
    amount: 10000,
    installmentAmount: 1000,
    installmentCount: 10,
    startDate: "2026-10-05",
  });
  loansSheet.addRow({
    customerName: "K. Meena",
    phone: "9876543211",
    category: "THAVANAI",
    frequency: "DAILY",
    amount: 5000,
    installmentAmount: 500,
    installmentCount: 10,
    startDate: "2026-11-01",
  });
  loansSheet.getRow(1).font = { bold: true };
  loansSheet.views = [{ state: "frozen", ySplit: 1 }];

  const paymentsSheet = workbook.addWorksheet("Payments");
  paymentsSheet.columns = [
    { header: "customerName", key: "customerName", width: 24 },
    { header: "phone", key: "phone", width: 16 },
    { header: "paidDate", key: "paidDate", width: 14 },
    { header: "amount", key: "amount", width: 14 },
    { header: "mode", key: "mode", width: 12 },
  ];
  paymentsSheet.addRow({
    customerName: "R. Selvam",
    phone: "9876543210",
    paidDate: "2026-10-12",
    amount: 1000,
    mode: "CASH",
  });
  paymentsSheet.addRow({
    customerName: "R. Selvam",
    phone: "9876543210",
    paidDate: "2026-10-19",
    amount: 1000,
    mode: "UPI",
  });
  paymentsSheet.addRow({
    customerName: "K. Meena",
    phone: "9876543211",
    paidDate: "2026-11-02",
    amount: 500,
    mode: "CASH",
  });
  paymentsSheet.getRow(1).font = { bold: true };
  paymentsSheet.views = [{ state: "frozen", ySplit: 1 }];

  const buf = await workbook.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export function buildImportTemplateCsv(): string {
  return [
    "[Loans]",
    "customerName,phone,category,frequency,amount,installmentAmount,installmentCount,startDate",
    "R. Selvam,9876543210,THAVANAI,WEEKLY,10000,1000,10,2026-10-05",
    "K. Meena,9876543211,THAVANAI,DAILY,5000,500,10,2026-11-01",
    "",
    "[Payments]",
    "customerName,phone,paidDate,amount,mode",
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
