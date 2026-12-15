import { addDaysISO, addMonthsClampedISO, getIndiaTodayISO } from "@/lib/dates";

/** Fixed 2-decimal money text for the seed SQL. */
const m = (value: number): string => value.toFixed(2);

interface DemoLoanSeed {
  id: string;
  reference: string;
  category: "THAVANAI" | "MONTHLY_VATTI" | "WEEKLY_RUN_VATI";
  customerId: string;
  nominalAmount: string;
  deductionAmount: string;
  netDisbursed: string;
  totalRepayment: string;
  installmentAmount: string;
  installmentCount: number;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  firstDueDate: string | null;
  interestRate: string | null;
  interestType: "FLAT_SIMPLE" | "REDUCING_BALANCE" | null;
  collectionDay: number | null;
  startDate: string;
  status: "ACTIVE" | "COMPLETED";
  notes: string;
  closedAt?: string | null;
}

function loanValues(o: DemoLoanSeed, adminId: string): string {
  const quote = (v: string | null) => (v === null ? "NULL" : `'${v}'`);
  const closedAt = o.closedAt ? `'${o.closedAt}T00:00:00.000Z'` : "NULL";
  return `('${o.id}', '${o.reference}', '${o.category}', '${o.customerId}', ${o.nominalAmount}, ${o.deductionAmount}, ${o.netDisbursed}, ${o.totalRepayment}, ${o.installmentAmount}, ${o.installmentCount}, '${o.frequency}', ${quote(o.firstDueDate)}, ${o.interestRate ?? "NULL"}, ${quote(o.interestType)}, ${o.collectionDay ?? "NULL"}, '${o.startDate}', '${o.startDate}', '${o.status}', '${o.notes}', '${adminId}', '${o.startDate}T00:00:00.000Z', ${closedAt}, NOW(), NOW())`;
}

function installmentValues(
  loanId: string,
  seq: number,
  dueDate: string,
  scheduled: string,
  paid: string,
  status: string,
): string {
  return `('${loanId}_i${seq}', '${loanId}', ${seq}, '${dueDate}', ${scheduled}, ${paid}, '${status}')`;
}

function periodValues(
  loanId: string,
  seq: number,
  fromDate: string,
  dueDate: string,
  principalBase: string,
  rate: string,
  scheduled: string,
  paid: string,
  status: string,
): string {
  return `('${loanId}_p${seq}', '${loanId}', ${seq}, '${fromDate}', '${dueDate}', ${principalBase}, ${rate}, ${scheduled}, ${paid}, '${status}', NOW(), NOW())`;
}

interface DemoPaymentSeed {
  id: string;
  receipt: string;
  loanId: string;
  customerId: string;
  amount: string;
  principal: string;
  interest: string;
  paidAt: string;
  mode: "CASH" | "UPI" | "BANK_TRANSFER" | "OTHER";
  notes: string;
}

function paymentValues(o: DemoPaymentSeed, adminId: string): string {
  return `('${o.id}', '${o.receipt}', '${o.loanId}', '${o.customerId}', ${o.amount}, ${o.principal}, ${o.interest}, '${o.paidAt}T00:00:00.000Z', '${o.mode}', 'POSTED', '${o.notes}', '${adminId}', NOW())`;
}

function allocationValues(paymentId: string, installmentId: string, amount: string): string {
  return `('pa_${paymentId}_${installmentId}', '${paymentId}', '${installmentId}', ${amount}, NOW())`;
}

function interestAllocationValues(paymentId: string, periodId: string, amount: string): string {
  return `('ia_${paymentId}_${periodId}', '${paymentId}', '${periodId}', ${amount}, NOW())`;
}

export function generateDemoSeedSQL(adminId: string): string {
  const today = getIndiaTodayISO();
  const year = today.slice(0, 4);

  const loans: string[] = [];
  const installments: string[] = [];
  const periods: string[] = [];
  const payments: string[] = [];
  const paymentAllocations: string[] = [];
  const interestAllocations: string[] = [];

  let receiptSeq = 0;
  const nextReceipt = () => `TM-R${year}-${String(++receiptSeq).padStart(5, "0")}`;

  // ------------------------------------------------------------------
  // Loan 1 - Thavanai DAILY, 100-day standard (₹10,000 → ₹100 × 100)
  // ------------------------------------------------------------------
  const l1Start = addDaysISO(today, -20);
  const l1FirstDue = addDaysISO(today, -2);
  loans.push(
    loanValues(
      {
        id: "demo_loan_1",
        reference: `TM-L${year}-00001`,
        category: "THAVANAI",
        customerId: "demo_cust_1",
        nominalAmount: m(10000),
        deductionAmount: m(1000),
        netDisbursed: m(9000),
        totalRepayment: m(10000),
        installmentAmount: m(100),
        installmentCount: 100,
        frequency: "DAILY",
        firstDueDate: l1FirstDue,
        interestRate: null,
        interestType: null,
        collectionDay: null,
        startDate: l1Start,
        status: "ACTIVE",
        notes: "100-day standard daily loan: ₹100 × 100 days.",
      },
      adminId,
    ),
  );
  for (let seq = 1; seq <= 100; seq += 1) {
    installments.push(
      installmentValues(
        "demo_loan_1",
        seq,
        addDaysISO(l1FirstDue, seq - 1),
        m(100),
        seq <= 2 ? m(100) : m(0),
        seq <= 2 ? "PAID" : seq === 3 ? "DUE_TODAY" : "UPCOMING",
      ),
    );
  }
  const l1Receipts = [nextReceipt(), nextReceipt()];
  payments.push(
    paymentValues(
      {
        id: "demo_pay_1_1",
        receipt: l1Receipts[0],
        loanId: "demo_loan_1",
        customerId: "demo_cust_1",
        amount: m(100),
        principal: m(100),
        interest: m(0),
        paidAt: l1FirstDue,
        mode: "CASH",
        notes: "Day 1 installment in cash.",
      },
      adminId,
    ),
    paymentValues(
      {
        id: "demo_pay_1_2",
        receipt: l1Receipts[1],
        loanId: "demo_loan_1",
        customerId: "demo_cust_1",
        amount: m(100),
        principal: m(100),
        interest: m(0),
        paidAt: addDaysISO(l1FirstDue, 1),
        mode: "UPI",
        notes: "Day 2 installment via UPI.",
      },
      adminId,
    ),
  );
  paymentAllocations.push(
    allocationValues("demo_pay_1_1", "demo_loan_1_i1", m(100)),
    allocationValues("demo_pay_1_2", "demo_loan_1_i2", m(100)),
  );

  // ------------------------------------------------------------------
  // Loan 4 - Thavanai WEEKLY, 100-day standard (₹14,000 → ₹1,000 × 14)
  // One partially paid and one overdue installment.
  // ------------------------------------------------------------------
  const l4Start = addDaysISO(today, -28);
  const l4FirstDue = addDaysISO(today, -21);
  loans.push(
    loanValues(
      {
        id: "demo_loan_4",
        reference: `TM-L${year}-00004`,
        category: "THAVANAI",
        customerId: "demo_cust_2",
        nominalAmount: m(14000),
        deductionAmount: m(1000),
        netDisbursed: m(13000),
        totalRepayment: m(14000),
        installmentAmount: m(1000),
        installmentCount: 14,
        frequency: "WEEKLY",
        firstDueDate: l4FirstDue,
        interestRate: null,
        interestType: null,
        collectionDay: null,
        startDate: l4Start,
        status: "ACTIVE",
        notes: "100-day standard weekly loan: ₹1,000 × 14 weeks.",
      },
      adminId,
    ),
  );
  for (let seq = 1; seq <= 14; seq += 1) {
    installments.push(
      installmentValues(
        "demo_loan_4",
        seq,
        addDaysISO(l4FirstDue, (seq - 1) * 7),
        m(1000),
        seq === 1 ? m(1000) : seq === 2 ? m(400) : m(0),
        seq === 1 ? "PAID" : seq === 2 ? "PARTIALLY_PAID" : seq === 3 ? "OVERDUE" : "UPCOMING",
      ),
    );
  }
  const l4Receipts = [nextReceipt(), nextReceipt()];
  payments.push(
    paymentValues(
      {
        id: "demo_pay_4_1",
        receipt: l4Receipts[0],
        loanId: "demo_loan_4",
        customerId: "demo_cust_2",
        amount: m(1000),
        principal: m(1000),
        interest: m(0),
        paidAt: l4FirstDue,
        mode: "CASH",
        notes: "Week 1 installment in cash.",
      },
      adminId,
    ),
    paymentValues(
      {
        id: "demo_pay_4_2",
        receipt: l4Receipts[1],
        loanId: "demo_loan_4",
        customerId: "demo_cust_2",
        amount: m(400),
        principal: m(400),
        interest: m(0),
        paidAt: addDaysISO(l4FirstDue, 7),
        mode: "BANK_TRANSFER",
        notes: "Partial week 2 payment.",
      },
      adminId,
    ),
  );
  paymentAllocations.push(
    allocationValues("demo_pay_4_1", "demo_loan_4_i1", m(1000)),
    allocationValues("demo_pay_4_2", "demo_loan_4_i2", m(400)),
  );

  // ------------------------------------------------------------------
  // Loan 5 - Thavanai MONTHLY, 100-day standard (₹12,000 → ₹4,000 × 3), COMPLETED
  // ------------------------------------------------------------------
  const l5Start = addDaysISO(today, -120);
  const l5FirstDue = addDaysISO(today, -90);
  loans.push(
    loanValues(
      {
        id: "demo_loan_5",
        reference: `TM-L${year}-00005`,
        category: "THAVANAI",
        customerId: "demo_cust_4",
        nominalAmount: m(12000),
        deductionAmount: m(1000),
        netDisbursed: m(11000),
        totalRepayment: m(12000),
        installmentAmount: m(4000),
        installmentCount: 3,
        frequency: "MONTHLY",
        firstDueDate: l5FirstDue,
        interestRate: null,
        interestType: null,
        collectionDay: null,
        startDate: l5Start,
        status: "COMPLETED",
        notes: "100-day standard monthly loan, fully repaid: ₹4,000 × 3.",
        closedAt: addDaysISO(today, -30),
      },
      adminId,
    ),
  );
  for (let seq = 1; seq <= 3; seq += 1) {
    installments.push(
      installmentValues("demo_loan_5", seq, addDaysISO(l5FirstDue, (seq - 1) * 30), m(4000), m(4000), "PAID"),
    );
    const receipt = nextReceipt();
    payments.push(
      paymentValues(
        {
          id: `demo_pay_5_${seq}`,
          receipt,
          loanId: "demo_loan_5",
          customerId: "demo_cust_4",
          amount: m(4000),
          principal: m(4000),
          interest: m(0),
          paidAt: addDaysISO(l5FirstDue, (seq - 1) * 30),
          mode: "CASH",
          notes: `Month ${seq} installment.`,
        },
        adminId,
      ),
    );
    paymentAllocations.push(allocationValues(`demo_pay_5_${seq}`, `demo_loan_5_i${seq}`, m(4000)));
  }

  // ------------------------------------------------------------------
  // Loan 2 - Monthly Vatti ₹1,00,000 @ 2% FLAT_SIMPLE.
  // ₹50,000 principal already repaid, yet future periods stay ₹2,000/mo.
  // ------------------------------------------------------------------
  const l2Start = addMonthsClampedISO(today, -3);
  const l2Day = Number(l2Start.slice(8, 10));
  const l2Due = (months: number) => addMonthsClampedISO(l2Start, months);
  loans.push(
    loanValues(
      {
        id: "demo_loan_2",
        reference: `TM-V${year}-00002`,
        category: "MONTHLY_VATTI",
        customerId: "demo_cust_1",
        nominalAmount: m(100000),
        deductionAmount: m(1000),
        netDisbursed: m(99000),
        totalRepayment: m(100000),
        installmentAmount: m(2000),
        installmentCount: 5,
        frequency: "MONTHLY",
        firstDueDate: l2Due(1),
        interestRate: "2.000",
        interestType: "FLAT_SIMPLE",
        collectionDay: l2Day,
        startDate: l2Start,
        status: "ACTIVE",
        notes: "Interest on original amount: ₹2,000/mo even after ₹50,000 principal repaid.",
      },
      adminId,
    ),
  );
  for (let seq = 1; seq <= 5; seq += 1) {
    periods.push(
      periodValues(
        "demo_loan_2",
        seq,
        l2Due(seq - 1),
        l2Due(seq),
        m(100000),
        "2.000",
        m(2000),
        seq <= 2 ? m(2000) : m(0),
        seq <= 2 ? "PAID" : seq === 3 ? "DUE_TODAY" : "UPCOMING",
      ),
    );
  }
  const l2Receipts = [nextReceipt(), nextReceipt(), nextReceipt()];
  payments.push(
    paymentValues(
      {
        id: "demo_pay_2_1",
        receipt: l2Receipts[0],
        loanId: "demo_loan_2",
        customerId: "demo_cust_1",
        amount: m(2000),
        principal: m(0),
        interest: m(2000),
        paidAt: l2Due(1),
        mode: "CASH",
        notes: "Month 1 interest payment.",
      },
      adminId,
    ),
    paymentValues(
      {
        id: "demo_pay_2_2",
        receipt: l2Receipts[1],
        loanId: "demo_loan_2",
        customerId: "demo_cust_1",
        amount: m(2000),
        principal: m(0),
        interest: m(2000),
        paidAt: l2Due(2),
        mode: "UPI",
        notes: "Month 2 interest payment.",
      },
      adminId,
    ),
    paymentValues(
      {
        id: "demo_pay_2_3",
        receipt: l2Receipts[2],
        loanId: "demo_loan_2",
        customerId: "demo_cust_1",
        amount: m(50000),
        principal: m(50000),
        interest: m(0),
        paidAt: addDaysISO(today, -15),
        mode: "BANK_TRANSFER",
        notes: "Partial principal repayment of ₹50,000.",
      },
      adminId,
    ),
  );
  interestAllocations.push(
    interestAllocationValues("demo_pay_2_1", "demo_loan_2_p1", m(2000)),
    interestAllocationValues("demo_pay_2_2", "demo_loan_2_p2", m(2000)),
  );

  // ------------------------------------------------------------------
  // Loan 6 - Monthly Vatti ₹50,000 @ 3% REDUCING_BALANCE.
  // ₹20,000 principal repaid, future periods re-based to ₹900/mo.
  // ------------------------------------------------------------------
  const l6Start = addMonthsClampedISO(today, -2);
  const l6Day = Number(l6Start.slice(8, 10));
  const l6Due = (months: number) => addMonthsClampedISO(l6Start, months);
  loans.push(
    loanValues(
      {
        id: "demo_loan_6",
        reference: `TM-V${year}-00006`,
        category: "MONTHLY_VATTI",
        customerId: "demo_cust_2",
        nominalAmount: m(50000),
        deductionAmount: m(1000),
        netDisbursed: m(49000),
        totalRepayment: m(50000),
        installmentAmount: m(1500),
        installmentCount: 3,
        frequency: "MONTHLY",
        firstDueDate: l6Due(1),
        interestRate: "3.000",
        interestType: "REDUCING_BALANCE",
        collectionDay: l6Day,
        startDate: l6Start,
        status: "ACTIVE",
        notes: "Interest on remaining amount: re-bases after principal repayment.",
      },
      adminId,
    ),
  );
  periods.push(
    periodValues("demo_loan_6", 1, l6Due(0), l6Due(1), m(50000), "3.000", m(1500), m(1500), "PAID"),
    periodValues("demo_loan_6", 2, l6Due(1), l6Due(2), m(30000), "3.000", m(900), m(0), "DUE_TODAY"),
    periodValues("demo_loan_6", 3, l6Due(2), l6Due(3), m(30000), "3.000", m(900), m(0), "UPCOMING"),
  );
  const l6Receipts = [nextReceipt(), nextReceipt()];
  payments.push(
    paymentValues(
      {
        id: "demo_pay_6_1",
        receipt: l6Receipts[0],
        loanId: "demo_loan_6",
        customerId: "demo_cust_2",
        amount: m(1500),
        principal: m(0),
        interest: m(1500),
        paidAt: l6Due(1),
        mode: "CASH",
        notes: "First month interest at ₹1,500.",
      },
      adminId,
    ),
    paymentValues(
      {
        id: "demo_pay_6_2",
        receipt: l6Receipts[1],
        loanId: "demo_loan_6",
        customerId: "demo_cust_2",
        amount: m(20000),
        principal: m(20000),
        interest: m(0),
        paidAt: addDaysISO(today, -10),
        mode: "UPI",
        notes: "₹20,000 principal repayment.",
      },
      adminId,
    ),
  );
  interestAllocations.push(interestAllocationValues("demo_pay_6_1", "demo_loan_6_p1", m(1500)));

  // ------------------------------------------------------------------
  // Loan 7 - Monthly Vatti ₹20,000 @ 5%, COMPLETED (principal + interest settled)
  // ------------------------------------------------------------------
  const l7Start = addMonthsClampedISO(today, -3);
  const l7Day = Number(l7Start.slice(8, 10));
  const l7Due = (months: number) => addMonthsClampedISO(l7Start, months);
  loans.push(
    loanValues(
      {
        id: "demo_loan_7",
        reference: `TM-V${year}-00007`,
        category: "MONTHLY_VATTI",
        customerId: "demo_cust_4",
        nominalAmount: m(20000),
        deductionAmount: m(1000),
        netDisbursed: m(19000),
        totalRepayment: m(20000),
        installmentAmount: m(1000),
        installmentCount: 2,
        frequency: "MONTHLY",
        firstDueDate: l7Due(1),
        interestRate: "5.000",
        interestType: "FLAT_SIMPLE",
        collectionDay: l7Day,
        startDate: l7Start,
        status: "COMPLETED",
        notes: "Settled monthly Vatti loan.",
        closedAt: l7Due(2),
      },
      adminId,
    ),
  );
  periods.push(
    periodValues("demo_loan_7", 1, l7Due(0), l7Due(1), m(20000), "5.000", m(1000), m(1000), "PAID"),
    periodValues("demo_loan_7", 2, l7Due(1), l7Due(2), m(20000), "5.000", m(1000), m(1000), "PAID"),
  );
  const l7Receipts = [nextReceipt(), nextReceipt()];
  payments.push(
    paymentValues(
      {
        id: "demo_pay_7_1",
        receipt: l7Receipts[0],
        loanId: "demo_loan_7",
        customerId: "demo_cust_4",
        amount: m(1000),
        principal: m(0),
        interest: m(1000),
        paidAt: l7Due(1),
        mode: "CASH",
        notes: "Month 1 interest.",
      },
      adminId,
    ),
    paymentValues(
      {
        id: "demo_pay_7_2",
        receipt: l7Receipts[1],
        loanId: "demo_loan_7",
        customerId: "demo_cust_4",
        amount: m(21000),
        principal: m(20000),
        interest: m(1000),
        paidAt: l7Due(2),
        mode: "BANK_TRANSFER",
        notes: "Final settlement: ₹1,000 interest + ₹20,000 principal.",
      },
      adminId,
    ),
  );
  interestAllocations.push(
    interestAllocationValues("demo_pay_7_1", "demo_loan_7_p1", m(1000)),
    interestAllocationValues("demo_pay_7_2", "demo_loan_7_p2", m(1000)),
  );

  // ------------------------------------------------------------------
  // Loan 3 - Run Vati DAILY ₹10,000 @ 2% per day = ₹200/day
  // ------------------------------------------------------------------
  const l3Start = addDaysISO(today, -10);
  loans.push(
    loanValues(
      {
        id: "demo_loan_3",
        reference: `TM-RV${year}-00003`,
        category: "WEEKLY_RUN_VATI",
        customerId: "demo_cust_3",
        nominalAmount: m(10000),
        deductionAmount: m(1000),
        netDisbursed: m(9000),
        totalRepayment: m(10000),
        installmentAmount: m(200),
        installmentCount: 15,
        frequency: "DAILY",
        firstDueDate: l3Start,
        interestRate: "2.000",
        interestType: "FLAT_SIMPLE",
        collectionDay: null,
        startDate: l3Start,
        status: "ACTIVE",
        notes: "Daily Run Vati at ₹200/day per-day rate.",
      },
      adminId,
    ),
  );
  for (let seq = 1; seq <= 15; seq += 1) {
    const due = addDaysISO(l3Start, seq - 1);
    periods.push(
      periodValues(
        "demo_loan_3",
        seq,
        due,
        due,
        m(10000),
        "2.000",
        m(200),
        seq === 1 ? m(200) : m(0),
        seq === 1 ? "PAID" : due < today ? "OVERDUE" : due === today ? "DUE_TODAY" : "UPCOMING",
      ),
    );
  }
  const l3Receipt = nextReceipt();
  payments.push(
    paymentValues(
      {
        id: "demo_pay_3_1",
        receipt: l3Receipt,
        loanId: "demo_loan_3",
        customerId: "demo_cust_3",
        amount: m(200),
        principal: m(0),
        interest: m(200),
        paidAt: l3Start,
        mode: "CASH",
        notes: "First day interest.",
      },
      adminId,
    ),
  );
  interestAllocations.push(interestAllocationValues("demo_pay_3_1", "demo_loan_3_p1", m(200)));

  // ------------------------------------------------------------------
  // Loan 8 - Run Vati WEEKLY ₹20,000 @ 1% per day = ₹1,400/week
  // ------------------------------------------------------------------
  const l8Start = addDaysISO(today, -21);
  const l8Weekday = new Date(`${l8Start}T00:00:00.000Z`).getUTCDay();
  loans.push(
    loanValues(
      {
        id: "demo_loan_8",
        reference: `TM-RV${year}-00008`,
        category: "WEEKLY_RUN_VATI",
        customerId: "demo_cust_1",
        nominalAmount: m(20000),
        deductionAmount: m(1000),
        netDisbursed: m(19000),
        totalRepayment: m(20000),
        installmentAmount: m(1400),
        installmentCount: 6,
        frequency: "WEEKLY",
        firstDueDate: addDaysISO(l8Start, 6),
        interestRate: "1.000",
        interestType: "FLAT_SIMPLE",
        collectionDay: l8Weekday,
        startDate: l8Start,
        status: "ACTIVE",
        notes: "Weekly Run Vati per-day rate with a partial payment.",
      },
      adminId,
    ),
  );
  for (let seq = 1; seq <= 6; seq += 1) {
    const from = addDaysISO(l8Start, (seq - 1) * 7);
    const due = addDaysISO(from, 6);
    periods.push(
      periodValues(
        "demo_loan_8",
        seq,
        from,
        due,
        m(20000),
        "1.000",
        m(1400),
        seq === 1 ? m(1400) : seq === 2 ? m(700) : m(0),
        seq === 1 ? "PAID" : seq === 2 ? "PARTIALLY_PAID" : due < today ? "OVERDUE" : due === today ? "DUE_TODAY" : "UPCOMING",
      ),
    );
  }
  const l8Receipts = [nextReceipt(), nextReceipt()];
  payments.push(
    paymentValues(
      {
        id: "demo_pay_8_1",
        receipt: l8Receipts[0],
        loanId: "demo_loan_8",
        customerId: "demo_cust_1",
        amount: m(1400),
        principal: m(0),
        interest: m(1400),
        paidAt: addDaysISO(l8Start, 6),
        mode: "CASH",
        notes: "Week 1 interest.",
      },
      adminId,
    ),
    paymentValues(
      {
        id: "demo_pay_8_2",
        receipt: l8Receipts[1],
        loanId: "demo_loan_8",
        customerId: "demo_cust_1",
        amount: m(700),
        principal: m(0),
        interest: m(700),
        paidAt: addDaysISO(l8Start, 13),
        mode: "UPI",
        notes: "Partial week 2 interest.",
      },
      adminId,
    ),
  );
  interestAllocations.push(
    interestAllocationValues("demo_pay_8_1", "demo_loan_8_p1", m(1400)),
    interestAllocationValues("demo_pay_8_2", "demo_loan_8_p2", m(700)),
  );

  // ------------------------------------------------------------------
  // Loan 9 - Run Vati MONTHLY ₹10,000 @ 3% plain monthly = ₹300/mo
  // ------------------------------------------------------------------
  const l9Start = addMonthsClampedISO(today, -2);
  const l9Day = Number(l9Start.slice(8, 10));
  const l9Due = (months: number) => addMonthsClampedISO(l9Start, months);
  loans.push(
    loanValues(
      {
        id: "demo_loan_9",
        reference: `TM-RV${year}-00009`,
        category: "WEEKLY_RUN_VATI",
        customerId: "demo_cust_2",
        nominalAmount: m(10000),
        deductionAmount: m(1000),
        netDisbursed: m(9000),
        totalRepayment: m(10000),
        installmentAmount: m(300),
        installmentCount: 3,
        frequency: "MONTHLY",
        firstDueDate: l9Due(1),
        interestRate: "3.000",
        interestType: "FLAT_SIMPLE",
        collectionDay: l9Day,
        startDate: l9Start,
        status: "ACTIVE",
        notes: "Monthly Run Vati with a plain monthly rate.",
      },
      adminId,
    ),
  );
  periods.push(
    periodValues("demo_loan_9", 1, l9Due(0), l9Due(1), m(10000), "3.000", m(300), m(300), "PAID"),
    periodValues("demo_loan_9", 2, l9Due(1), l9Due(2), m(10000), "3.000", m(300), m(0), "DUE_TODAY"),
    periodValues("demo_loan_9", 3, l9Due(2), l9Due(3), m(10000), "3.000", m(300), m(0), "UPCOMING"),
  );
  const l9Receipt = nextReceipt();
  payments.push(
    paymentValues(
      {
        id: "demo_pay_9_1",
        receipt: l9Receipt,
        loanId: "demo_loan_9",
        customerId: "demo_cust_2",
        amount: m(300),
        principal: m(0),
        interest: m(300),
        paidAt: l9Due(1),
        mode: "CASH",
        notes: "Month 1 interest.",
      },
      adminId,
    ),
  );
  interestAllocations.push(interestAllocationValues("demo_pay_9_1", "demo_loan_9_p1", m(300)));

  return `
    INSERT INTO "AppSettings" ("id", "businessName", "currency", "timezone", "receiptHeader", "receiptFooter", "updatedAt")
    VALUES ('singleton', 'THAINOVA Technologies (Demo)', 'INR', 'Asia/Kolkata', 'Thank you for your payment (Demo Environment).', 'This is a demonstration receipt generated with sample data.', NOW())
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "Admin" ("id", "email", "name", "passwordHash", "lastLoginAt", "createdAt", "updatedAt")
    VALUES ('${adminId}', 'demo@thavanai.local', 'Demo Administrator', '$argon2id$v=19$m=65536,t=3,p=4$dummyhashnotusedfordemoauthentication', NOW(), NOW(), NOW())
    ON CONFLICT ("id") DO NOTHING;

    INSERT INTO "Customer" ("id", "code", "fullName", "mobile", "address", "notes", "createdAt", "updatedAt")
    VALUES
      ('demo_cust_1', 'TM-C0001', 'M. Murugan', '9842112345', '45 Big Bazaar Street, Tiruchirappalli', 'Vegetable wholesale vendor. Regular weekly payer.', NOW(), NOW()),
      ('demo_cust_2', 'TM-C0002', 'K. Selvam', '9789023456', '12 Gandhi Road, Madurai', 'Textile retail shop owner. Monthly interest loan account.', NOW(), NOW()),
      ('demo_cust_3', 'TM-C0003', 'R. Anitha', '9655434567', '78 Cross Cut Road, Coimbatore', 'Grocery store owner. Weekly interest account.', NOW(), NOW()),
      ('demo_cust_4', 'TM-C0004', 'S. Kavitha', '9443245678', '10 South Masi Street, Madurai', 'Flower merchant. Daily installment borrower.', NOW(), NOW());

    INSERT INTO "Loan" (
      "id", "reference", "category", "customerId", "nominalAmount", "deductionAmount",
      "netDisbursed", "totalRepayment", "installmentAmount", "installmentCount",
      "frequency", "firstDueDate", "interestRate", "interestType", "collectionDay",
      "startDate", "disbursementDate", "status", "notes", "createdById",
      "activatedAt", "closedAt", "createdAt", "updatedAt"
    ) VALUES
      ${loans.join(",\n      ")};

    INSERT INTO "Installment" ("id", "loanId", "sequence", "dueDate", "scheduledAmount", "paidAmount", "status")
    VALUES
      ${installments.join(",\n      ")};

    INSERT INTO "InterestPeriod" (
      "id", "loanId", "sequence", "fromDate", "dueDate", "principalBase",
      "interestRate", "scheduledAmount", "paidAmount", "status", "createdAt", "updatedAt"
    ) VALUES
      ${periods.join(",\n      ")};

    INSERT INTO "Payment" (
      "id", "receiptNumber", "loanId", "customerId", "amount", "principalAmount",
      "interestAmount", "paidAt", "mode", "status", "notes", "createdById", "createdAt"
    ) VALUES
      ${payments.join(",\n      ")};

    INSERT INTO "PaymentAllocation" ("id", "paymentId", "installmentId", "amount", "createdAt")
    VALUES
      ${paymentAllocations.join(",\n      ")};

    INSERT INTO "InterestAllocation" ("id", "paymentId", "interestPeriodId", "amount", "createdAt")
    VALUES
      ${interestAllocations.join(",\n      ")};

    INSERT INTO "CustomerTrackingLink" ("id", "tokenHash", "encryptedToken", "customerId", "status", "createdAt", "updatedAt")
    VALUES ('demo_track_1', 'demo_hash_sample_murugan', 'demo_enc_sample_murugan', 'demo_cust_1', 'ACTIVE', NOW(), NOW());

    INSERT INTO "AuditLog" ("id", "actorId", "action", "entityType", "entityId", "summary", "metadata", "ipAddress", "createdAt")
    VALUES
      ('demo_audit_1', '${adminId}', 'CUSTOMER_CREATED', 'Customer', 'demo_cust_1', 'Created customer M. Murugan (TM-C0001)', '{"code":"TM-C0001","fullName":"M. Murugan"}'::jsonb, '127.0.0.1', '${l1Start}T00:00:00.000Z'),
      ('demo_audit_2', '${adminId}', 'LOAN_CREATED', 'Loan', 'demo_loan_1', 'Created THAVANAI loan TM-L${year}-00001', '{"reference":"TM-L${year}-00001","nominalAmount":"10000.00"}'::jsonb, '127.0.0.1', '${l1Start}T00:00:00.000Z'),
      ('demo_audit_3', '${adminId}', 'PAYMENT_RECORDED', 'Payment', 'demo_pay_1_1', 'Recorded cash payment ${l1Receipts[0]}', '{"receiptNumber":"${l1Receipts[0]}","amount":"100.00"}'::jsonb, '127.0.0.1', '${l1FirstDue}T00:00:00.000Z');
  `;
}
