import { LOAN_CATEGORY_LABELS } from "@/lib/constants";

export function normalizeMobile(mobile: string): string | null {
  const digits = mobile.replace(/\D/g, "");
  let national = digits;
  if (national.length === 12 && national.startsWith("91")) national = national.slice(2);
  else if (national.length === 11 && national.startsWith("0")) national = national.slice(1);
  if (!/^[6-9]\d{9}$/.test(national)) return null;
  return national;
}

export function normalizeWhatsAppNumber(mobile: string): string | null {
  const national = normalizeMobile(mobile);
  if (!national) return null;
  return `91${national}`;
}

export function buildWhatsAppUrl(mobile: string, message: string): string | null {
  const number = normalizeWhatsAppNumber(mobile);
  if (!number) return null;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function buildTrackingWhatsAppMessage(trackingUrl: string): string {
  return `Hello! You can check your loan repayment status and payment history using this link: ${trackingUrl}`;
}

export interface InstantReceiptWhatsAppInput {
  businessName: string;
  customerName: string;
  loanReference: string;
  receiptNumber: string;
  amountPaid: string;
  remainingBalance: string;
  trackingUrl?: string | null;
  tamil?: boolean;
}

export function buildInstantReceiptWhatsAppMessage(input: InstantReceiptWhatsAppInput): string {
  if (input.tamil) {
    const lines = [
      `*${input.businessName}* — பணம் பெற்ற ரசீது`,
      `வணக்கம் ${input.customerName},`,
      `உங்கள் கடன் (${input.loanReference}) கணக்கில் *${input.amountPaid}* வசூல் செய்யப்பட்டது.`,
      ``,
      `ரசீது எண்: ${input.receiptNumber}`,
      `செலுத்திய தொகை: ${input.amountPaid}`,
      `மீதமுள்ள பாக்கி: ${input.remainingBalance}`,
    ];
    if (input.trackingUrl) {
      lines.push(``, `உங்கள் கடன் விவரத்தை பார்க்க: ${input.trackingUrl}`);
    }
    lines.push(``, `நன்றி.`);
    return lines.join("\n");
  }

  const lines = [
    `*${input.businessName}* — Payment Receipt`,
    `Dear ${input.customerName},`,
    `We received your payment of *${input.amountPaid}* for account *${input.loanReference}*.`,
    ``,
    `Receipt: ${input.receiptNumber}`,
    `Paid: ${input.amountPaid}`,
    `Remaining balance: ${input.remainingBalance}`,
  ];
  if (input.trackingUrl) {
    lines.push(``, `Track your loan status anytime: ${input.trackingUrl}`);
  }
  lines.push(``, `Thank you.`);
  return lines.join("\n");
}

export interface DueReminderWhatsAppInput {
  businessName: string;
  customerName: string;
  loanReference: string;
  dueAmount: string;
  dueDate: string;
  overdueDays?: number;
  trackingUrl?: string | null;
  tamil?: boolean;
}

export function buildDueReminderWhatsAppMessage(input: DueReminderWhatsAppInput): string {
  if (input.tamil) {
    const lines = [
      `*${input.businessName}* — தவணை நினைவூட்டல்`,
      `வணக்கம் ${input.customerName},`,
      input.overdueDays && input.overdueDays > 0
        ? `உங்கள் கடன் (${input.loanReference}) கணக்கில் ${input.overdueDays} நாள் தாமதமாக *${input.dueAmount}* பாக்கி உள்ளது.`
        : `உங்கள் கடன் (${input.loanReference}) கணக்கில் ${input.dueDate} அன்று செலுத்த வேண்டிய தொகை *${input.dueAmount}* ஆகும்.`,
      `தயவுசெய்து விரைவில் செலுத்தவும்.`,
    ];
    if (input.trackingUrl) {
      lines.push(``, `கணக்கு விவரம் பார்க்க: ${input.trackingUrl}`);
    }
    lines.push(``, `நன்றி.`);
    return lines.join("\n");
  }

  const lines = [
    `*${input.businessName}* — Payment Reminder`,
    `Dear ${input.customerName},`,
    input.overdueDays && input.overdueDays > 0
      ? `Gentle reminder: *${input.dueAmount}* is overdue by ${input.overdueDays} day(s) for loan *${input.loanReference}*.`
      : `Gentle reminder: *${input.dueAmount}* is due on ${input.dueDate} for loan *${input.loanReference}*.`,
    `Please arrange the payment at your convenience.`,
  ];
  if (input.trackingUrl) {
    lines.push(``, `View your loan status: ${input.trackingUrl}`);
  }
  lines.push(``, `Thank you.`);
  return lines.join("\n");
}

export interface PaymentMessageInput {
  businessName: string;
  customerName: string;
  loanReference: string;
  category?: string;
  receiptNumber: string;
  amount: string;
  principalAmount?: string | null;
  interestAmount?: string | null;
  paymentDate: string;
  totalPaid: string;
  remainingBalance: string;
  outstandingPrincipal?: string | null;
  pendingInterest?: string | null;
  nextDueAmount?: string | null;
  nextDueDate?: string | null;
}

export function buildPaymentWhatsAppMessage(input: PaymentMessageInput): string {
  const categoryLabel = input.category ? LOAN_CATEGORY_LABELS[input.category] ?? input.category : "Loan";
  const isVatti = input.category === "MONTHLY_VATTI" || input.category === "WEEKLY_RUN_VATI";

  const lines = [
    `*${input.businessName}* — Payment receipt`,
    `Dear ${input.customerName},`,
    `We have recorded your manual payment for ${categoryLabel} account *${input.loanReference}*.`,
    ``,
    `Receipt: ${input.receiptNumber}`,
    `Payment date: ${input.paymentDate}`,
    `Amount received: ${input.amount}`,
  ];

  if (isVatti && (input.principalAmount || input.interestAmount)) {
    lines.push(
      `Breakdown: Principal ${input.principalAmount ?? "₹0.00"} | Interest ${input.interestAmount ?? "₹0.00"}`,
      `Outstanding principal: ${input.outstandingPrincipal ?? "—"}`,
      `Pending interest: ${input.pendingInterest ?? "—"}`,
    );
  }

  lines.push(
    `Total paid to date: ${input.totalPaid}`,
    `Current remaining balance: ${input.remainingBalance}`,
  );

  if (input.nextDueAmount && input.nextDueDate) {
    lines.push(`Next due: ${input.nextDueAmount} on ${input.nextDueDate}`);
  } else if (input.remainingBalance === "₹0.00" || input.remainingBalance === "0.00") {
    lines.push(`The loan account is fully settled. Thank you.`);
  }

  lines.push(
    ``,
    `This is a manually recorded payment receipt. The detailed PDF receipt is attached/shared separately.`,
  );
  return lines.join("\n");
}

export interface StatementMessageInput {
  businessName: string;
  customerName: string;
  loanReference: string;
  category?: string;
  totalRepayment?: string;
  totalPaid: string;
  remainingBalance: string;
  outstandingPrincipal?: string | null;
  pendingInterest?: string | null;
  nextDueAmount?: string | null;
  nextDueDate?: string | null;
  loanStatus: string;
}

export function buildStatementWhatsAppMessage(input: StatementMessageInput): string {
  const categoryLabel = input.category ? LOAN_CATEGORY_LABELS[input.category] ?? input.category : "Loan";
  const isVatti = input.category === "MONTHLY_VATTI" || input.category === "WEEKLY_RUN_VATI";

  const lines = [
    `*${input.businessName}* — Account statement`,
    `Dear ${input.customerName},`,
    `Here is the latest statement for your ${categoryLabel} account *${input.loanReference}*.`,
    ``,
    `Account status: ${input.loanStatus}`,
  ];

  if (isVatti) {
    if (input.outstandingPrincipal) lines.push(`Outstanding principal: ${input.outstandingPrincipal}`);
    if (input.pendingInterest) lines.push(`Pending interest: ${input.pendingInterest}`);
  } else if (input.totalRepayment) {
    lines.push(`Contractual total repayment: ${input.totalRepayment}`);
  }

  lines.push(
    `Total collected to date: ${input.totalPaid}`,
    `Total remaining balance: ${input.remainingBalance}`,
  );

  if (input.nextDueAmount && input.nextDueDate) {
    lines.push(`Next due: ${input.nextDueAmount} on ${input.nextDueDate}`);
  }

  lines.push(
    ``,
    `The full PDF account statement is available and shared separately by the lender.`,
  );
  return lines.join("\n");
}
