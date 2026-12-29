import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildImportTemplateCsv,
  buildImportTemplateXlsx,
  normalizeImportDate,
  normalizeImportMoney,
  parseCsvImportRows,
  parseXlsxImportBuffer,
} from "@/lib/bulk-import";
import { isoToUtcMidnight } from "@/lib/dates";

type MockCustomer = { id: string; seq: number; code: string; fullName: string; mobile: string; archivedAt: Date | null };
type MockLoan = {
  id: string;
  seq: number;
  reference: string;
  customerId: string;
  category: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  nominalAmount: string;
  deductionAmount: string;
  netDisbursed: string;
  totalRepayment: string;
  installmentAmount: string;
  installmentCount: number;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  startDate: Date;
  firstDueDate: Date | null;
  disbursementDate: Date | null;
  interestRate: string | null;
  interestType: "FLAT_SIMPLE" | "REDUCING_BALANCE" | null;
  collectionDay: number | null;
  maturityDate: Date | null;
  status: "ACTIVE" | "COMPLETED" | "DRAFT";
  closedAt: Date | null;
};
type MockInstallment = {
  id: string;
  loanId: string;
  sequence: number;
  dueDate: Date;
  scheduledAmount: string;
  paidAmount: string;
  status: string;
};
type MockPayment = {
  id: string;
  seq: number;
  receiptNumber: string;
  loanId: string;
  customerId: string;
  amount: string;
  principalAmount: string;
  interestAmount: string;
  paidAt: Date;
  mode: string;
  status: "POSTED" | "VOIDED";
  idempotencyKey: string | null;
};

const dbStore = vi.hoisted(() => ({
  customers: [] as MockCustomer[],
  loans: [] as MockLoan[],
  installments: [] as MockInstallment[],
  interestPeriods: [] as Array<{
    id: string;
    loanId: string;
    sequence: number;
    fromDate: Date;
    dueDate: Date;
    principalBase: string;
    interestRate: string;
    scheduledAmount: string;
    paidAmount: string;
    status: string;
  }>,
  payments: [] as MockPayment[],
  allocations: [] as Array<{ paymentId: string; installmentId: string; amount: string }>,
  audits: [] as Array<{ action: string }>,
  cusSeq: 0,
  loanSeq: 0,
  paySeq: 0,
}));

function resetDbStore() {
  dbStore.customers = [
    {
      id: "cus_existing",
      seq: 1,
      code: "TM-C0001",
      fullName: "Existing Murugan",
      mobile: "9999988888",
      archivedAt: null,
    },
  ];
  dbStore.loans = [
    {
      id: "loan_existing",
      seq: 1,
      reference: "TM-L2026-00001",
      customerId: "cus_existing",
      category: "THAVANAI",
      nominalAmount: "5000.00",
      deductionAmount: "0.00",
      netDisbursed: "5000.00",
      totalRepayment: "5000.00",
      installmentAmount: "1000.00",
      installmentCount: 5,
      frequency: "WEEKLY",
      startDate: isoToUtcMidnight("2026-10-01"),
      firstDueDate: isoToUtcMidnight("2026-10-08"),
      disbursementDate: isoToUtcMidnight("2026-10-01"),
      interestRate: null,
      interestType: "FLAT_SIMPLE",
      collectionDay: null,
      maturityDate: null,
      status: "ACTIVE",
      closedAt: null,
    },
  ];
  dbStore.installments = [1, 2, 3, 4, 5].map((seq) => ({
    id: `inst_ex_${seq}`,
    loanId: "loan_existing",
    sequence: seq,
    dueDate: isoToUtcMidnight(`2026-10-${String(1 + seq * 7).padStart(2, "0")}`),
    scheduledAmount: "1000.00",
    paidAmount: "0.00",
    status: "OVERDUE",
  }));
  dbStore.payments = [];
  dbStore.interestPeriods = [];
  dbStore.allocations = [];
  dbStore.audits = [];
  dbStore.cusSeq = 1;
  dbStore.loanSeq = 1;
  dbStore.paySeq = 0;
}

vi.mock("@/lib/services/feature-guard", () => ({
  getActiveLoanCategoryPermissions: async () => ({
    enableThavanai: true,
    enableMonthlyVatti: true,
    enableWeeklyRunVati: true,
  }),
  assertLoanCategoryEnabled: async () => {},
  isRunVatiFlexibleDaysEnabled: async () => false,
}));

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");

  const makeClient = () => ({
    $queryRaw: async (_strings: TemplateStringsArray, id: string) => {
      const loan = dbStore.loans.find((l) => l.id === id);
      return loan ? [{ id: loan.id, status: loan.status, category: loan.category }] : [];
    },
    customer: {
      findMany: async () => dbStore.customers.filter((c) => !c.archivedAt).map((c) => ({ ...c })),
      create: async ({ data }: { data: { code: string; fullName: string; mobile: string } }) => {
        dbStore.cusSeq += 1;
        const row: MockCustomer = {
          id: `cus_${dbStore.cusSeq}`,
          seq: dbStore.cusSeq,
          code: data.code,
          fullName: data.fullName,
          mobile: data.mobile,
          archivedAt: null,
        };
        dbStore.customers.push(row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MockCustomer> }) => {
        const row = dbStore.customers.find((c) => c.id === where.id)!;
        Object.assign(row, data);
        return { ...row };
      },
    },
    loan: {
      findMany: async ({ where }: { where?: { status?: string } }) =>
        dbStore.loans
          .filter((l) => !where?.status || l.status === where.status)
          .map((l) => ({
            ...l,
            payments: dbStore.payments.filter((p) => p.loanId === l.id && p.status === "POSTED"),
          })),
      findUnique: async ({ where }: { where: { id: string } }) => {
        const loan = dbStore.loans.find((l) => l.id === where.id);
        if (!loan) return null;
        return {
          ...loan,
          installments: dbStore.installments
            .filter((i) => i.loanId === loan.id)
            .sort((a, b) => a.sequence - b.sequence)
            .map((i) => ({ ...i })),
          interestPeriods: dbStore.interestPeriods
            .filter((ip) => ip.loanId === loan.id)
            .sort((a, b) => a.sequence - b.sequence)
            .map((ip) => ({ ...ip })),
          customer: dbStore.customers.find((c) => c.id === loan.customerId)!,
        };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        dbStore.loanSeq += 1;
        const row: MockLoan = {
          id: `loan_${dbStore.loanSeq}`,
          seq: dbStore.loanSeq,
          reference: String(data.reference),
          customerId: String(data.customerId),
          category: data.category as MockLoan["category"],
          nominalAmount: String(data.nominalAmount),
          deductionAmount: String(data.deductionAmount ?? "0.00"),
          netDisbursed: String(data.netDisbursed),
          totalRepayment: String(data.totalRepayment),
          installmentAmount: String(data.installmentAmount),
          installmentCount: Number(data.installmentCount),
          frequency: data.frequency as MockLoan["frequency"],
          startDate: data.startDate as Date,
          firstDueDate: (data.firstDueDate as Date | null) ?? null,
          disbursementDate: (data.disbursementDate as Date | null) ?? null,
          interestRate: (data.interestRate as string | null) ?? null,
          interestType: (data.interestType as MockLoan["interestType"]) ?? "FLAT_SIMPLE",
          collectionDay: null,
          maturityDate: null,
          status: (data.status as MockLoan["status"]) ?? "ACTIVE",
          closedAt: null,
        };
        dbStore.loans.push(row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MockLoan> }) => {
        const row = dbStore.loans.find((l) => l.id === where.id)!;
        Object.assign(row, data);
        return { ...row };
      },
    },
    installment: {
      createMany: async ({ data }: { data: Array<Omit<MockInstallment, "id">> }) => {
        data.forEach((d, idx) => {
          dbStore.installments.push({
            id: `inst_${dbStore.installments.length + idx + 1}`,
            ...d,
          });
        });
        return { count: data.length };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MockInstallment> }) => {
        const row = dbStore.installments.find((i) => i.id === where.id)!;
        Object.assign(row, data);
        return { ...row };
      },
    },
    interestPeriod: {
      findMany: async ({ where }: { where?: { loanId?: string } }) =>
        dbStore.interestPeriods.filter((ip) => !where?.loanId || ip.loanId === where.loanId),
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        data.forEach((d, idx) => {
          dbStore.interestPeriods.push({
            id: `ip_${dbStore.interestPeriods.length + idx + 1}`,
            loanId: String(d.loanId),
            sequence: Number(d.sequence),
            fromDate: d.fromDate as Date,
            dueDate: d.dueDate as Date,
            principalBase: String(d.principalBase),
            interestRate: String(d.interestRate),
            scheduledAmount: String(d.scheduledAmount),
            paidAmount: String(d.paidAmount ?? "0.00"),
            status: String(d.status ?? "UPCOMING"),
          });
        });
        return { count: data.length };
      },
      deleteMany: async () => ({ count: 0 }),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = dbStore.interestPeriods.find((ip) => ip.id === where.id)!;
        Object.assign(row, data);
        return { ...row };
      },
    },
    interestAllocation: {
      create: async ({ data }: { data: Record<string, unknown> }) => data,
    },
    payment: {
      findUnique: async ({ where }: { where: { idempotencyKey?: string } }) =>
        dbStore.payments.find((p) => p.idempotencyKey === where.idempotencyKey) ?? null,
      findMany: async ({ where }: { where?: { loanId?: string; status?: string } }) =>
        dbStore.payments.filter(
          (p) => (!where?.loanId || p.loanId === where.loanId) && (!where?.status || p.status === where.status),
        ),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        dbStore.paySeq += 1;
        const row: MockPayment = {
          id: `pay_${dbStore.paySeq}`,
          seq: dbStore.paySeq,
          receiptNumber: String(data.receiptNumber),
          loanId: String(data.loanId),
          customerId: String(data.customerId),
          amount: String(data.amount),
          principalAmount: String(data.principalAmount),
          interestAmount: String(data.interestAmount),
          paidAt: data.paidAt as Date,
          mode: String(data.mode),
          status: "POSTED",
          idempotencyKey: (data.idempotencyKey as string | null) ?? null,
        };
        dbStore.payments.push(row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MockPayment> }) => {
        const row = dbStore.payments.find((p) => p.id === where.id)!;
        Object.assign(row, data);
        return { ...row };
      },
    },
    paymentAllocation: {
      createMany: async ({ data }: { data: Array<{ paymentId: string; installmentId: string; amount: string }> }) => {
        dbStore.allocations.push(...data);
        return { count: data.length };
      },
    },
    auditLog: {
      create: async ({ data }: { data: { action: string } }) => {
        dbStore.audits.push(data);
        return data;
      },
    },
  });

  const base = makeClient();
  return {
    ...actual,
    prisma: {
      ...base,
      $transaction: async (fn: (tx: ReturnType<typeof makeClient>) => Promise<unknown>) => fn(makeClient()),
    },
    withDbRetry: (op: () => Promise<unknown>) => op(),
  };
});

import { executeBulkImport, previewBulkImport } from "@/lib/services/bulk-import";

describe("Bulk Import parsing, templates, validation, and transactional execution", () => {
  beforeEach(() => {
    resetDbStore();
  });

  it("generates valid 4-sheet client-friendly Excel and CSV templates that round-trip cleanly", async () => {
    const xlsxBuf = await buildImportTemplateXlsx("Siva Thul Finance");
    const parsedXlsx = await parseXlsxImportBuffer(xlsxBuf);
    expect(parsedXlsx.fileErrors).toEqual([]);
    expect(parsedXlsx.loans).toHaveLength(4);
    expect(parsedXlsx.payments).toHaveLength(3);
    expect(parsedXlsx.loans.map((l) => [l.sheetName, l.category])).toEqual([
      ["Thavanai", "THAVANAI"],
      ["Thavanai", "THAVANAI"],
      ["Monthly Vatti", "MONTHLY_VATTI"],
      ["Run Vati", "WEEKLY_RUN_VATI"],
    ]);
    expect(parsedXlsx.loans[0]?.customerName).toBe("R. Selvam");
    expect(parsedXlsx.loans[0]?.givenInHand).toBe("9000");
    expect(parsedXlsx.loans[0]?.startDate).toBe("2026-10-05");
    expect(parsedXlsx.payments[0]?.paidDate).toBe("2026-10-12");

    // Unique rowNumbers across multiple sheets
    expect(new Set(parsedXlsx.loans.map((l) => l.rowNumber)).size).toBe(4);

    const preview = await previewBulkImport(parsedXlsx);
    expect(preview.ok).toBe(true);
    expect(preview.loans[0]?.deductionAmount).toBe("1000.00");
    expect(preview.loans[2]?.deductionAmount).toBe("1500.00");
    expect(preview.loans[2]?.frequency).toBe("MONTHLY");
    expect(preview.loans[3]?.deductionAmount).toBe("500.00");

    const csvText = buildImportTemplateCsv();
    const parsedCsv = parseCsvImportRows(csvText);
    expect(parsedCsv.fileErrors).toEqual([]);
    expect(parsedCsv.loans).toHaveLength(2);
    expect(parsedCsv.payments).toHaveLength(3);
  });

  it("supports all flexible header aliases, standard Loans sheet, separate loan-type sheets, and given-in-hand deduction", async () => {
    const wb = new ExcelJS.Workbook();
    const loansSheet = wb.addWorksheet("Loans");
    loansSheet.addRow([
      " Full Name ",
      "Mobile",
      "Loan Type",
      "Frequency",
      "Loan Amount",
      "Amount Given in Hand",
      "Due Amount",
      "Total Dues",
      "Start Date",
    ]);
    loansSheet.addRow(["A. Arul", "9876501111", "THAVANAI", "WEEKLY", "10000", "8500", "1000", "10", "2026-10-01"]);

    const vattiSheet = wb.addWorksheet("Monthly Vatti");
    vattiSheet.addRow([
      "Customer Name",
      "Mobile",
      "Loan Amount",
      "Amount Given in Hand",
      "Interest Rate %",
      "Monthly Interest Amount",
      "Start Date",
    ]);
    // Leave Interest Rate % blank so Monthly Interest Amount derives rate = 2000 / 100000 * 100 = 2%
    vattiSheet.addRow(["B. Bala", "9876502222", "100000", "95000", "", "2000", "2026-10-01"]);

    const runVatiSheet = wb.addWorksheet("Run Vati");
    runVatiSheet.addRow([
      "Customer Name",
      "Mobile",
      "Loan Amount",
      "Frequency",
      "Interest Rate %",
      "Weekly Interest Amount",
      "Start Date",
    ]);
    runVatiSheet.addRow(["C. Chitra", "9876503333", "20000", "WEEKLY", "", "400", "2026-10-05"]);

    const paySheet = wb.addWorksheet("Payments");
    paySheet.addRow(["Full Name", "Mobile", "PaidAt", "Amount Paid", "Mode"]);
    paySheet.addRow(["A. Arul", "9876501111", "2026-10-08", "1000", "UPI"]);
    paySheet.addRow(["B. Bala", "9876502222", "2026-11-01", "2000", "CASH"]);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseXlsxImportBuffer(buf);
    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.loans).toHaveLength(3);
    expect(parsed.payments).toHaveLength(2);

    const preview = await previewBulkImport(parsed);
    expect(preview.ok).toBe(true);
    expect(preview.loans[0]?.deductionAmount).toBe("1500.00");
    expect(preview.loans[1]?.category).toBe("MONTHLY_VATTI");
    expect(preview.loans[1]?.deductionAmount).toBe("5000.00");
    expect(preview.loans[1]?.interestRate).toBe("2");
    expect(preview.loans[2]?.category).toBe("WEEKLY_RUN_VATI");
    expect(preview.loans[2]?.interestRate).toBe("2");
    expect(preview.payments[0]?.paidDate).toBe("2026-10-08");
    expect(preview.payments[0]?.amount).toBe("1000.00");

    // Verify invalid Amount Given in Hand > Loan Amount produces a clear error
    const badPreview = await previewBulkImport({
      fileErrors: [],
      loans: [
        {
          rowNumber: 2,
          customerName: "Bad Row",
          phone: "9876504444",
          category: "THAVANAI",
          frequency: "WEEKLY",
          amount: "5000",
          givenInHand: "6000",
          installmentAmount: "500",
          installmentCount: "10",
          startDate: "2026-10-01",
        },
      ],
      payments: [],
    });
    expect(badPreview.ok).toBe(false);
    expect(badPreview.loans[0]?.errors[0]).toMatch(/cannot exceed Loan Amount/i);

    // Also verify alternate CSV payment header aliases ("Date", "Paid Amount", "Customer Name")
    const altCsv = parseCsvImportRows(
      ["Customer Name,Phone,Date,Paid Amount,Mode", "A. Arul,9876501111,2026-10-15,500,CASH"].join("\n"),
    );
    expect(altCsv.payments).toHaveLength(1);
    expect(altCsv.payments[0]?.paidDate).toBe("2026-10-15");
    expect(altCsv.payments[0]?.amount).toBe("500");
  });

  it("normalizes Indian dates and formatted money strings safely", () => {
    expect(normalizeImportDate("2026-11-05")).toBe("2026-11-05");
    expect(normalizeImportDate("05/11/2026")).toBe("2026-11-05");
    expect(normalizeImportDate("05-11-2026")).toBe("2026-11-05");
    expect(normalizeImportDate(new Date("2026-11-05T00:00:00.000Z"))).toBe("2026-11-05");
    expect(normalizeImportDate("30/02/2026")).toBeNull();

    expect(normalizeImportMoney("₹ 10,000.50")).toBe("10000.50");
    expect(normalizeImportMoney(5000)).toBe("5000.00");
    expect(normalizeImportMoney("0")).toBeNull();
  });

  it("flags validation errors and duplicate active loans during preview", async () => {
    const preview = await previewBulkImport({
      fileErrors: [],
      loans: [
        {
          rowNumber: 2,
          customerName: "Existing Murugan",
          phone: "9999988888",
          category: "THAVANAI",
          frequency: "WEEKLY",
          amount: "5000",
          installmentAmount: "1000",
          installmentCount: "5",
          startDate: "2026-10-01", // matches existing active loan!
        },
        {
          rowNumber: 3,
          customerName: "A",
          phone: "123",
          category: "THAVANAI",
          frequency: "WEEKLY",
          amount: "-100",
          installmentAmount: "500",
          installmentCount: "2",
          startDate: "2099-01-01",
        },
      ],
      payments: [
        {
          rowNumber: 2,
          customerName: "Unknown Person",
          phone: "9876500000",
          paidDate: "2026-11-01",
          amount: "500",
          mode: "CASH",
        },
      ],
    });

    expect(preview.ok).toBe(false);
    expect(preview.loans[0]?.isDuplicateActiveLoan).toBe(true);
    expect(preview.loans[0]?.duplicateLoanRef).toBe("TM-L2026-00001");
    expect(preview.summary.duplicateLoanWarnings).toBe(1);
    expect(preview.loans[1]?.errors.length).toBeGreaterThanOrEqual(4);
    expect(preview.payments[0]?.errors).toContain(
      "No matching loan in this file or active loan in the database for this customer.",
    );
  });

  it("imports customers, loans, and out-of-order backdated payments chronologically with FIFO and exact IST paidAt", async () => {
    const parsed = parseCsvImportRows(`
[Loans]
customerName,phone,category,frequency,amount,installmentAmount,installmentCount,startDate
R. Selvam,9876543210,THAVANAI,WEEKLY,3000,1000,3,2026-10-01

[Payments]
customerName,phone,paidDate,amount,mode
R. Selvam,9876543210,2026-10-15,1000,UPI
R. Selvam,9876543210,2026-10-08,1000,CASH
`);
    const preview = await previewBulkImport(parsed);
    expect(preview.ok).toBe(true);
    expect(preview.summary.newCustomersCount).toBe(1);

    const execRes = await executeBulkImport(
      {
        skipDuplicateLoans: true,
        loans: preview.loans.map((l) => ({
          rowNumber: l.rowNumber,
          customerName: l.customerName,
          phone: l.normalizedPhone ?? l.phone,
          category: l.category,
          frequency: l.frequency,
          amount: l.amount,
          installmentAmount: l.installmentAmount,
          installmentCount: l.installmentCount,
          startDate: l.startDate,
          firstDueDate: l.firstDueDate,
          deductionAmount: l.deductionAmount,
          interestRate: l.interestRate,
          interestType: l.interestType,
          notes: l.notes,
        })),
        payments: preview.payments.map((p) => ({
          rowNumber: p.rowNumber,
          customerName: p.customerName,
          phone: p.normalizedPhone ?? p.phone,
          paidDate: p.paidDate,
          amount: p.amount,
          mode: p.mode,
          notes: p.notes,
          targetBatchLoanRowNumber: p.targetBatchLoanRowNumber,
          targetExistingLoanId: p.targetExistingLoanId,
        })),
      },
      "admin_1",
      "127.0.0.1",
    );

    expect(execRes).toMatchObject({
      ok: true,
      customersCreated: 1,
      loansCreated: 1,
      paymentsRecorded: 2,
    });

    const newLoan = dbStore.loans.find((l) => l.customerId !== "cus_existing")!;
    expect(newLoan.startDate.toISOString().slice(0, 10)).toBe("2026-10-01");

    // Recorded chronologically: 2026-10-08 (CASH) first, then 2026-10-15 (UPI)
    expect(dbStore.payments).toHaveLength(2);
    expect(dbStore.payments[0]?.paidAt.toISOString()).toBe("2026-10-08T06:30:00.000Z"); // 12:00 IST
    expect(dbStore.payments[0]?.mode).toBe("CASH");
    expect(dbStore.payments[1]?.paidAt.toISOString()).toBe("2026-10-15T06:30:00.000Z"); // 12:00 IST
    expect(dbStore.payments[1]?.mode).toBe("UPI");

    // Installments 1 & 2 should be PAID via FIFO, installment 3 still unpaid
    const newInsts = dbStore.installments.filter((i) => i.loanId === newLoan.id);
    expect(newInsts).toHaveLength(3);
    expect(newInsts[0]?.paidAmount).toBe("1000.00");
    expect(newInsts[0]?.status).toBe("PAID");
    expect(newInsts[1]?.paidAmount).toBe("1000.00");
    expect(newInsts[1]?.status).toBe("PAID");
    expect(newInsts[2]?.paidAmount).toBe("0.00");
  });

  it("blocks duplicate active loans when skipDuplicateLoans is false and skips them when true", async () => {
    const dupInput = {
      loans: [
        {
          rowNumber: 2,
          customerName: "Existing Murugan",
          phone: "9999988888",
          category: "THAVANAI" as const,
          frequency: "WEEKLY" as const,
          amount: "5000.00",
          installmentAmount: "1000.00",
          installmentCount: 5,
          startDate: "2026-10-01",
          firstDueDate: "2026-10-08",
          deductionAmount: "0.00",
          interestRate: "",
          interestType: "FLAT_SIMPLE" as const,
          notes: "",
        },
      ],
      payments: [],
    };

    const blocked = await executeBulkImport({ ...dupInput, skipDuplicateLoans: false }, "admin_1");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.message).toMatch(/Duplicate active loan/i);
    }

    const skipped = await executeBulkImport({ ...dupInput, skipDuplicateLoans: true }, "admin_1");
    expect(skipped).toMatchObject({
      ok: true,
      loansCreated: 0,
      skippedDuplicateLoans: 1,
    });
  });
});
