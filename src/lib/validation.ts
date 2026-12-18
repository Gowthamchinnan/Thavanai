import { z } from "zod";
import { isValidMoneyInput, D, MAX_AMOUNT, money } from "@/lib/money";
import { isValidISODate } from "@/lib/dates";
import { normalizeMobile } from "@/lib/whatsapp";
import { MAX_INSTALLMENTS, buildSchedule } from "@/lib/schedule";
import { sanitizeText } from "@/lib/security";

const positiveMoney = z
  .string()
  .trim()
  .min(1, "Amount is required")
  .refine(isValidMoneyInput, "Enter a valid amount greater than 0 with up to 2 decimals");

const nonNegativeMoney = z
  .string()
  .trim()
  .min(1, "Amount is required")
  .refine((value) => {
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(value)) return false;
    const d = D(value);
    return d.gte(0) && d.lte(MAX_AMOUNT);
  }, "Enter a valid amount of 0 or more with up to 2 decimals");

/**
 * Optional non-negative money field that normalizes blank values (`""`,
 * whitespace-only, `undefined`) to `"0"` before validation. This prevents an
 * empty hidden field from reaching `new Decimal("")`, which throws
 * `[DecimalError] Invalid argument:`.
 */
const blankToZeroMoney = z
  .string()
  .optional()
  .default("0")
  .transform((value) => (value.trim() === "" ? "0" : value.trim()))
  .pipe(nonNegativeMoney);

/**
 * Safely converts a money-ish value to a Decimal. Blank/missing values become
 * zero, and invalid numeric strings return `null` (never throw), so callers can
 * add a clean validation issue instead of crashing with a DecimalError.
 */
function toDecimalOrNull(value: string | null | undefined) {
  if (value === null || value === undefined) return D(0);
  const trimmed = value.trim();
  if (trimmed === "") return D(0);
  if (!/^\d{1,11}(\.\d{1,2})?$/.test(trimmed)) return null;
  try {
    return D(trimmed);
  } catch {
    return null;
  }
}

const optionalNonNegativeMoney = z
  .string()
  .trim()
  .optional()
  .default("")
  .refine((value) => {
    if (!value || value === "") return true;
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(value)) return false;
    const d = D(value);
    return d.gte(0) && d.lte(MAX_AMOUNT);
  }, "Enter a valid amount of 0 or more with up to 2 decimals");

const isoDate = z.string().trim().refine(isValidISODate, "Enter a valid date");

const optionalDate = z
  .string()
  .trim()
  .optional()
  .default("")
  .refine((value) => value === "" || isValidISODate(value), "Enter a valid date");

const sanitizedRequiredText = (min: number, minMessage: string, max: number) =>
  z
    .string()
    .transform(sanitizeText)
    .pipe(z.string().min(min, minMessage).max(max, `Maximum ${max} characters`));

const optionalText = (max: number) =>
  z
    .string()
    .optional()
    .default("")
    .transform((v) => sanitizeText(v))
    .pipe(z.string().max(max, `Maximum ${max} characters`));

export const customerInputSchema = z
  .object({
    fullName: sanitizedRequiredText(2, "Full name is required", 120),
    mobile: z
      .string()
      .trim()
      .min(1, "Mobile number is required")
      .refine((value) => normalizeMobile(value) !== null, "Enter a valid 10-digit Indian mobile number"),
    alternateMobile: z
      .string()
      .trim()
      .optional()
      .default("")
      .refine((value) => value === "" || normalizeMobile(value) !== null, "Enter a valid 10-digit mobile number"),
    address: optionalText(500),
    notes: optionalText(2000),
    reason: optionalText(500),
    idempotencyKey: z.string().trim().max(100).optional(),
    confirmDuplicateName: z.boolean().optional().default(false),
    // Optional initial loan creation:
    createInitialLoan: z.boolean().optional().default(false),
    initialLoanCategory: z.enum(["THAVANAI", "MONTHLY_VATTI", "WEEKLY_RUN_VATI"]).optional().default("THAVANAI"),
    initialNominalAmount: optionalText(20),
    initialDeductionAmount: optionalText(20),
    initialTotalRepayment: optionalText(20),
    initialInstallmentAmount: optionalText(20),
    initialFrequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]).optional().default("WEEKLY"),
    initialInterestRate: optionalText(10),
    initialInterestType: z.enum(["FLAT_SIMPLE", "REDUCING_BALANCE"]).optional().default("FLAT_SIMPLE"),
  })
  .superRefine((value, ctx) => {
    if (!value.createInitialLoan) return;

    if (!isValidMoneyInput(value.initialNominalAmount)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["initialNominalAmount"],
        message: "Enter a valid loan amount greater than 0",
      });
    }

    const deductionStr = value.initialDeductionAmount?.trim() || "0";
    if (!/^\d{1,11}(\.\d{1,2})?$/.test(deductionStr) || D(deductionStr).gt(MAX_AMOUNT)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["initialDeductionAmount"],
        message: "Enter a valid deduction amount of 0 or more",
      });
    } else if (isValidMoneyInput(value.initialNominalAmount) && D(deductionStr).gte(D(value.initialNominalAmount))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["initialDeductionAmount"],
        message: "Deduction must be less than the loan amount",
      });
    }

    if (value.initialLoanCategory === "THAVANAI") {
      if (!isValidMoneyInput(value.initialInstallmentAmount)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["initialInstallmentAmount"],
          message: "Installment amount is required",
        });
      } else if (isValidMoneyInput(value.initialNominalAmount)) {
        const schedule = buildSchedule({
          firstDueDate: "2026-01-01",
          frequency: value.initialFrequency,
          installmentAmount: value.initialInstallmentAmount,
          totalRepayment: value.initialNominalAmount,
          installmentCount: null,
        });
        if (!schedule.ok) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["initialInstallmentAmount"],
            message: schedule.errors[0] ?? "Installment schedule is invalid",
          });
        }
      }
    } else {
      const rate = Number(value.initialInterestRate);
      if (!value.initialInterestRate?.trim() || Number.isNaN(rate) || rate <= 0 || rate > 100) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["initialInterestRate"],
          message: "Enter a valid interest percentage between 0.01% and 100%",
        });
      }
    }
  });
export type CustomerInput = z.input<typeof customerInputSchema>;
export type CustomerParsed = z.infer<typeof customerInputSchema>;

const installmentCountField = z
  .string()
  .trim()
  .optional()
  .default("")
  .refine((value) => {
    if (value === "") return true;
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= MAX_INSTALLMENTS;
  }, `Enter a whole number between 1 and ${MAX_INSTALLMENTS}, or leave blank to derive it`);

export const loanInputSchema = z
  .object({
    customerId: z.string().trim().min(1, "Select a customer").max(100),
    category: z.enum(["THAVANAI", "MONTHLY_VATTI", "WEEKLY_RUN_VATI"]).default("THAVANAI"),
    nominalAmount: positiveMoney,
    deductionAmount: blankToZeroMoney,
    idempotencyKey: z.string().trim().max(100).optional(),

    // THAVANAI fields:
    totalRepayment: optionalNonNegativeMoney,
    installmentAmount: optionalNonNegativeMoney,
    frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]).default("WEEKLY"),
    firstDueDate: optionalDate,
    installmentCount: installmentCountField,

    // VATTI & RUN VATI fields:
    interestRate: z
      .string()
      .trim()
      .optional()
      .default("")
      .refine((val) => {
        if (!val) return true;
        const n = Number(val);
        return !isNaN(n) && n > 0 && n <= 100;
      }, "Enter a valid interest percentage between 0.01% and 100%"),
    interestType: z.enum(["FLAT_SIMPLE", "REDUCING_BALANCE"]).default("FLAT_SIMPLE"),
    collectionDay: z
      .string()
      .trim()
      .optional()
      .default("")
      .refine((val) => {
        if (!val) return true;
        const n = Number(val);
        return Number.isInteger(n) && n >= 0 && n <= 31;
      }, "Enter a valid collection day"),
    maturityDate: optionalDate,
    principalRepaymentArrangement: optionalText(1000),
    unpaidInterestHandling: optionalText(500),

    startDate: isoDate,
    disbursementDate: optionalDate,
    notes: optionalText(2000),
    terms: optionalText(5000),
    activate: z.boolean().default(true),
  })
  .superRefine((value, ctx) => {
    const nominalValid = isValidMoneyInput(value.nominalAmount);
    const deductionValid = /^\d{1,11}(\.\d{1,2})?$/.test(value.deductionAmount);
    if (nominalValid && deductionValid) {
      const nominal = D(value.nominalAmount);
      const deduction = D(value.deductionAmount);
      if (deduction.gte(nominal)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["deductionAmount"],
          message: "Deduction must be less than the nominal loan amount",
        });
      }
    }

    if (value.category === "THAVANAI") {
      if (!isValidMoneyInput(value.totalRepayment)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["totalRepayment"], message: "Total repayment is required" });
      } else if (nominalValid && !D(value.totalRepayment).eq(D(value.nominalAmount))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["totalRepayment"],
          message: "Repayment amount must equal the loan amount",
        });
      }
      if (!isValidMoneyInput(value.installmentAmount)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["installmentAmount"], message: "Installment amount is required" });
      }
      if (!value.firstDueDate || !isValidISODate(value.firstDueDate)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["firstDueDate"], message: "First due date is required" });
      }

      if (!isValidMoneyInput(value.totalRepayment) || !isValidMoneyInput(value.installmentAmount) || !value.firstDueDate || !isValidISODate(value.firstDueDate)) {
        return;
      }

      const providedCount = value.installmentCount === "" ? null : Number(value.installmentCount);
      const schedule = buildSchedule({
        firstDueDate: value.firstDueDate,
        frequency: value.frequency,
        installmentAmount: value.installmentAmount,
        totalRepayment: value.totalRepayment,
        installmentCount: providedCount,
      });
      if (!schedule.ok) {
        for (const error of schedule.errors) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["installmentCount"], message: error });
        }
      }
      if (schedule.installmentCount > 0 && providedCount == null) {
        const last = schedule.rows[schedule.rows.length - 1];
        if (last && D(last.scheduledAmount).lte(0)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["installmentCount"], message: "Schedule would end with a zero installment" });
        }
      }
    } else {
      // MONTHLY_VATTI or WEEKLY_RUN_VATI
      if (!value.interestRate || !value.interestRate.trim() || Number(value.interestRate) <= 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["interestRate"], message: "Interest percentage is required" });
      }
      if (value.maturityDate && value.maturityDate < value.startDate) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["maturityDate"], message: "Maturity date cannot be before the start date" });
      }
    }
  });
export type LoanInput = z.input<typeof loanInputSchema>;
export type LoanParsed = z.infer<typeof loanInputSchema>;

export const paymentInputSchema = z
  .object({
    loanId: z.string().trim().min(1, "Loan is required").max(100),
    amount: positiveMoney,
    paidAt: z
      .string()
      .trim()
      .refine((value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value), "Enter a valid payment date and time"),
    mode: z.enum(["CASH", "BANK_TRANSFER", "UPI", "OTHER"]).default("CASH"),
    notes: optionalText(1000),
    idempotencyKey: z.string().trim().min(8, "Invalid submission key").max(100).optional(),
    clientMutationId: z.string().trim().min(8, "Invalid client mutation id").max(100).optional(),
    /** ISO 8601 instant when the agent collected the payment (used by offline queue). */
    collectedAt: z
      .string()
      .trim()
      .max(40)
      .refine((val) => !val || !Number.isNaN(Date.parse(val)), "Invalid collection timestamp")
      .optional(),
    interestAmount: blankToZeroMoney,
    principalAmount: blankToZeroMoney,
    paymentType: z.preprocess(
      (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
      z.enum(["INSTALLMENT", "INTEREST_ONLY", "PRINCIPAL_ONLY", "COMBINED", "FULL_SETTLEMENT"]).optional(),
    ),
    /** Where the payment was captured from (e.g. "smart_voice", "offline_sync"); audit metadata only. */
    source: z.string().trim().max(40).optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.idempotencyKey && !val.clientMutationId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["idempotencyKey"],
        message: "Invalid submission key",
      });
    }
    const total = toDecimalOrNull(val.amount);
    const interest = toDecimalOrNull(val.interestAmount);
    const principal = toDecimalOrNull(val.principalAmount);
    // Invalid/blank amounts are already reported by the field validators above;
    // bail out cleanly instead of calling D() on a bad string and throwing.
    if (total === null || interest === null || principal === null) return;
    if (interest.gt(0) || principal.gt(0)) {
      if (!interest.plus(principal).eq(total)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["amount"],
          message: `Breakdown (Interest ₹${money(interest)} + Principal ₹${money(principal)}) must equal total payment of ₹${money(total)}`,
        });
      }
    }
  });
export type PaymentInput = z.input<typeof paymentInputSchema>;
export type PaymentParsed = z.infer<typeof paymentInputSchema>;

export const voidPaymentSchema = z.object({
  paymentId: z.string().trim().min(1).max(100),
  reason: sanitizedRequiredText(5, "Give a clear reason (at least 5 characters)", 500),
});

export const correctPaymentSchema = z
  .object({
    paymentId: z.string().trim().min(1, "Payment is required").max(100),
    reason: sanitizedRequiredText(5, "Give a clear reason (at least 5 characters)", 500),
    amount: positiveMoney,
    paidAt: z
      .string()
      .trim()
      .refine((value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value), "Enter a valid payment date and time"),
    mode: z.enum(["CASH", "BANK_TRANSFER", "UPI", "OTHER"]).default("CASH"),
    notes: optionalText(1000),
    interestAmount: blankToZeroMoney,
    principalAmount: blankToZeroMoney,
  })
  .superRefine((val, ctx) => {
    const total = toDecimalOrNull(val.amount);
    const interest = toDecimalOrNull(val.interestAmount);
    const principal = toDecimalOrNull(val.principalAmount);
    if (total === null || interest === null || principal === null) return;
    if (interest.gt(0) || principal.gt(0)) {
      if (!interest.plus(principal).eq(total)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["amount"],
          message: `Breakdown (Interest ₹${money(interest)} + Principal ₹${money(principal)}) must equal total payment of ₹${money(total)}`,
        });
      }
    }
  });
export type CorrectPaymentInput = z.input<typeof correctPaymentSchema>;

export const loanUpdateSchema = z.object({
  loanId: z.string().trim().min(1, "Loan is required").max(100),
  reason: sanitizedRequiredText(5, "Give a clear reason (at least 5 characters)", 500),
  nominalAmount: positiveMoney.optional(),
  deductionAmount: nonNegativeMoney.optional(),
  installmentAmount: nonNegativeMoney.optional(),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY"]).optional(),
  firstDueDate: optionalDate,
  installmentCount: installmentCountField,
  interestRate: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((val) => {
      if (!val) return true;
      const n = Number(val);
      return !isNaN(n) && n > 0 && n <= 100;
    }, "Enter a valid interest percentage between 0.01% and 100%"),
  interestType: z.enum(["FLAT_SIMPLE", "REDUCING_BALANCE"]).optional(),
  collectionDay: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((val) => {
      if (!val) return true;
      const n = Number(val);
      return Number.isInteger(n) && n >= 0 && n <= 31;
    }, "Enter a valid collection day"),
  maturityDate: optionalDate,
  startDate: optionalDate,
  disbursementDate: optionalDate,
  notes: optionalText(2000),
  terms: optionalText(5000),
});
export type LoanUpdateInput = z.input<typeof loanUpdateSchema>;

export const writeOffSchema = z.object({
  loanId: z.string().trim().min(1).max(100),
  reason: sanitizedRequiredText(5, "Give a clear reason (at least 5 characters)", 500),
});

export const deleteLoanSchema = z.object({
  loanId: z.string().trim().min(1, "Loan is required").max(100),
  confirmReference: z.string().trim().min(1, "Type the loan reference to confirm").max(100),
  reason: sanitizedRequiredText(5, "Give a clear reason (at least 5 characters)", 500),
});
export type DeleteLoanInput = z.infer<typeof deleteLoanSchema>;

export const settingsSchema = z.object({
  businessName: sanitizedRequiredText(2, "Business display name is required", 100),
  receiptHeader: optionalText(500),
  receiptFooter: optionalText(500),
});

export const profileSchema = z.object({
  name: sanitizedRequiredText(2, "Name is required", 100),
  email: z.string().trim().email("Enter a valid email address").max(200),
});

export const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(200)
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/\d/, "Include at least one number"),
    confirmPassword: z.string().min(1, "Confirm the new password"),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from the current password",
  });

const LOGIN_IDENTIFIER_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+$/;

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(3, "Enter a valid login email or identifier")
    .max(160)
    .regex(LOGIN_IDENTIFIER_REGEX, "Enter a valid login email or identifier"),
  password: z.string().min(1, "Password is required"),
});

export const createClientSchema = z
  .object({
    businessName: sanitizedRequiredText(2, "Business name is required", 120),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]*$/, "Use lowercase letters, numbers, and hyphens only")
      .max(48)
      .optional(),
    ownerName: sanitizedRequiredText(2, "Owner name is required", 120),
    ownerEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email("Enter a valid owner email address")
      .max(160),
    ownerPassword: z
      .string()
      .min(8, "Use at least 8 characters")
      .max(200)
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/\d/, "Include at least one number"),
    databaseUrl: z.string().trim().min(15, "PostgreSQL database connection URL is required").max(500),
    supportPhone: z.string().transform(sanitizeText).pipe(z.string().max(30)).optional().or(z.literal("")),
    supportEmail: z.string().trim().email("Enter a valid support email").optional().or(z.literal("")),
    address: z.string().transform(sanitizeText).pipe(z.string().max(250)).optional().or(z.literal("")),
    primaryColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use hex format #rrggbb")
      .default("#0f766e"),
    secondaryColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use hex format #rrggbb")
      .default("#0b1f26"),
    receiptHeader: z.string().transform(sanitizeText).pipe(z.string().max(240)).optional().or(z.literal("")),
    receiptFooter: z.string().transform(sanitizeText).pipe(z.string().max(300)).optional().or(z.literal("")),
    logoDataUrl: z.string().trim().max(460_000, "Logo PNG must be 300 KB or smaller").optional().or(z.literal("")),
    enableThavanai: z.boolean().default(true),
    enableMonthlyVatti: z.boolean().default(true),
    enableWeeklyRunVati: z.boolean().default(true),
    activateOnCompletion: z.boolean().default(true),
    idempotencyKey: z.string().trim().max(120).optional(),
  })
  .refine(
    (v) => v.enableThavanai || v.enableMonthlyVatti || v.enableWeeklyRunVati,
    { path: ["enableThavanai"], message: "Enable at least one loan category for the client." },
  );

export const attachExistingClientSchema = z
  .object({
    businessName: sanitizedRequiredText(2, "Business display name is required", 120),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]*$/, "Use lowercase letters, numbers, and hyphens only")
      .max(48)
      .optional(),
    ownerEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email("Enter a valid owner email address")
      .max(160)
      .optional()
      .or(z.literal("")),
    databaseUrl: z.string().trim().min(15, "PostgreSQL database connection URL is required").max(500),
    supportPhone: z.string().transform(sanitizeText).pipe(z.string().max(30)).optional().or(z.literal("")),
    supportEmail: z.string().trim().email("Enter a valid support email").optional().or(z.literal("")),
    address: z.string().transform(sanitizeText).pipe(z.string().max(250)).optional().or(z.literal("")),
    primaryColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use hex format #rrggbb")
      .default("#0f766e"),
    secondaryColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use hex format #rrggbb")
      .default("#0b1f26"),
    receiptHeader: z.string().transform(sanitizeText).pipe(z.string().max(240)).optional().or(z.literal("")),
    receiptFooter: z.string().transform(sanitizeText).pipe(z.string().max(300)).optional().or(z.literal("")),
    logoDataUrl: z.string().trim().max(460_000, "Logo PNG must be 300 KB or smaller").optional().or(z.literal("")),
    enableThavanai: z.boolean().default(true),
    enableMonthlyVatti: z.boolean().default(true),
    enableWeeklyRunVati: z.boolean().default(true),
  })
  .refine(
    (v) => v.enableThavanai || v.enableMonthlyVatti || v.enableWeeklyRunVati,
    { path: ["enableThavanai"], message: "Enable at least one loan category for the client." },
  );

export const updateClientFeaturesSchema = z
  .object({
    enableThavanai: z.boolean(),
    enableMonthlyVatti: z.boolean(),
    enableWeeklyRunVati: z.boolean(),
    smartVoiceEnabled: z.boolean().optional(),
    enableCapitalLedger: z.boolean().optional(),
    tamilHelperLabels: z.boolean().optional(),
    enableOfflineMode: z.boolean().optional(),
  })
  .refine(
    (v) => v.enableThavanai || v.enableMonthlyVatti || v.enableWeeklyRunVati,
    { path: ["enableThavanai"], message: "Keep at least one loan category enabled." },
  );

export const updateSmartVoiceSchema = z.object({
  smartVoiceEnabled: z.boolean(),
});

export const updateClientBrandingSchema = z.object({
  businessDisplayName: sanitizedRequiredText(2, "Display name is required", 120),
  tagline: z.string().transform(sanitizeText).pipe(z.string().max(160)).optional().or(z.literal("")),
  primaryColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use hex format #rrggbb"),
  secondaryColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, "Use hex format #rrggbb"),
  supportPhone: z.string().transform(sanitizeText).pipe(z.string().max(30)).optional().or(z.literal("")),
  supportEmail: z.string().trim().email("Enter a valid support email").optional().or(z.literal("")),
  address: z.string().transform(sanitizeText).pipe(z.string().max(250)).optional().or(z.literal("")),
  receiptHeader: z.string().transform(sanitizeText).pipe(z.string().max(240)).optional().or(z.literal("")),
  receiptFooter: z.string().transform(sanitizeText).pipe(z.string().max(300)).optional().or(z.literal("")),
});

export const changePlatformPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(200)
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/\d/, "Include at least one number"),
    confirmPassword: z.string().min(1, "Confirm the new password"),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "New password must differ from current password",
  });

export const resetClientUserPasswordSchema = z.object({
  clientId: z.string().trim().min(1, "Client ID is required").max(100),
  userId: z.string().trim().min(1, "User ID is required").max(100),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(200, "Maximum 200 characters"),
});

export const createFundPartnerSchema = z.object({
  name: sanitizedRequiredText(2, "Partner name is required", 80),
  phone: optionalText(20),
  role: z.enum(["OWNER", "PARTNER"]),
  returnModel: z.enum(["PROFIT_SHARE", "FIXED_MONTHLY"]),
  ratePercent: z
    .string()
    .trim()
    .min(1, "Percentage is required")
    .refine((val) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0.1 && n <= 100;
    }, "Percentage must be between 0.1 and 100"),
  initialCapital: optionalNonNegativeMoney,
  initialMode: z.enum(["CASH", "UPI", "BANK_TRANSFER"]).default("BANK_TRANSFER"),
});
export type CreateFundPartnerInput = z.input<typeof createFundPartnerSchema>;

export const toggleFundPartnerStatusSchema = z.object({
  partnerId: z.string().trim().min(1, "Partner ID is required").max(80),
  status: z.enum(["ACTIVE", "SETTLED"]),
});

export const recordFundTransactionSchema = z.object({
  partnerId: z.string().trim().min(1, "Select a partner").max(80),
  type: z.enum(["CAPITAL_IN", "CAPITAL_OUT", "PROFIT_PAYOUT"]),
  amount: positiveMoney,
  mode: z.enum(["CASH", "UPI", "BANK_TRANSFER"]).default("CASH"),
  entryDate: isoDate,
  note: optionalText(300),
});
export type RecordFundTransactionInput = z.input<typeof recordFundTransactionSchema>;
