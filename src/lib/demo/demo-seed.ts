import type { PrismaClient } from "@prisma/client";
import { getIndiaTodayISO, isoToUtcMidnight, addDaysISO } from "@/lib/dates";

export async function seedDemoSessionData(prisma: PrismaClient, adminId: string): Promise<void> {
  const today = getIndiaTodayISO();
  const todayDate = isoToUtcMidnight(today);

  // 1. AppSettings
  await prisma.appSettings.upsert({
    where: { id: "singleton" },
    update: {},
    create: {
      id: "singleton",
      businessName: "Siva Thul Finance (Demo)",
      currency: "INR",
      timezone: "Asia/Kolkata",
      receiptHeader: "Thank you for your payment (Demo Environment).",
      receiptFooter: "This is a demonstration receipt generated with sample data.",
    },
  });

  // 2. Demo Administrator
  await prisma.admin.upsert({
    where: { id: adminId },
    update: {},
    create: {
      id: adminId,
      email: "demo@thavanai.local",
      name: "Demo Administrator",
      passwordHash: "$argon2id$v=19$m=65536,t=3,p=4$dummyhashnotusedfordemoauthentication",
      lastLoginAt: new Date(),
    },
  });

  // 3. Customers
  const customer1 = await prisma.customer.create({
    data: {
      id: "demo_cust_1",
      code: "TM-C0001",
      fullName: "M. Murugan",
      mobile: "9842112345",
      address: "45 Big Bazaar Street, Tiruchirappalli",
      notes: "Vegetable wholesale vendor. Regular weekly payer.",
    },
  });

  const customer2 = await prisma.customer.create({
    data: {
      id: "demo_cust_2",
      code: "TM-C0002",
      fullName: "K. Selvam",
      mobile: "9789023456",
      address: "12 Gandhi Road, Madurai",
      notes: "Textile retail shop owner. Monthly interest loan account.",
    },
  });

  const customer3 = await prisma.customer.create({
    data: {
      id: "demo_cust_3",
      code: "TM-C0003",
      fullName: "R. Anitha",
      mobile: "9655434567",
      address: "78 Cross Cut Road, Coimbatore",
      notes: "Grocery store owner. Weekly interest account.",
    },
  });

  await prisma.customer.create({
    data: {
      id: "demo_cust_4",
      code: "TM-C0004",
      fullName: "S. Kavitha",
      mobile: "9443245678",
      address: "10 South Masi Street, Madurai",
      notes: "Flower merchant. Daily installment borrower.",
    },
  });

  // 4. Loan 1: Thavanai Weekly Loan (Murugan)
  const loan1StartISO = addDaysISO(today, -21);
  const loan1FirstDueISO = addDaysISO(today, -14);
  const loan1Start = isoToUtcMidnight(loan1StartISO);
  const loan1FirstDue = isoToUtcMidnight(loan1FirstDueISO);

  const loan1 = await prisma.loan.create({
    data: {
      id: "demo_loan_1",
      reference: `TM-L${today.slice(0, 4)}-00001`,
      category: "THAVANAI",
      customerId: customer1.id,
      nominalAmount: "10000.00",
      deductionAmount: "1000.00",
      netDisbursed: "9000.00",
      totalRepayment: "12000.00",
      installmentAmount: "1200.00",
      installmentCount: 10,
      frequency: "WEEKLY",
      startDate: loan1Start,
      firstDueDate: loan1FirstDue,
      disbursementDate: loan1Start,
      status: "ACTIVE",
      notes: "Sample weekly installment loan.",
      createdById: adminId,
      activatedAt: loan1Start,
    },
  });

  // Installments for Loan 1
  const inst1_1 = await prisma.installment.create({
    data: {
      id: "demo_inst_1_1",
      loanId: loan1.id,
      sequence: 1,
      dueDate: loan1FirstDue,
      scheduledAmount: "1200.00",
      paidAmount: "1200.00",
      status: "PAID",
    },
  });

  const inst1_2 = await prisma.installment.create({
    data: {
      id: "demo_inst_1_2",
      loanId: loan1.id,
      sequence: 2,
      dueDate: isoToUtcMidnight(addDaysISO(loan1FirstDueISO, 7)),
      scheduledAmount: "1200.00",
      paidAmount: "1200.00",
      status: "PAID",
    },
  });

  // Due today
  await prisma.installment.create({
    data: {
      id: "demo_inst_1_3",
      loanId: loan1.id,
      sequence: 3,
      dueDate: todayDate,
      scheduledAmount: "1200.00",
      paidAmount: "0.00",
      status: "DUE_TODAY",
    },
  });

  // Remaining upcoming installments
  for (let i = 4; i <= 10; i++) {
    const dueISO = addDaysISO(today, (i - 3) * 7);
    await prisma.installment.create({
      data: {
        id: `demo_inst_1_${i}`,
        loanId: loan1.id,
        sequence: i,
        dueDate: isoToUtcMidnight(dueISO),
        scheduledAmount: "1200.00",
        paidAmount: "0.00",
        status: "UPCOMING",
      },
    });
  }

  // Posted payments for Loan 1
  const pay1_1 = await prisma.payment.create({
    data: {
      id: "demo_pay_1_1",
      receiptNumber: `TM-R${today.slice(0, 4)}-00001`,
      loanId: loan1.id,
      customerId: customer1.id,
      amount: "1200.00",
      principalAmount: "1000.00",
      interestAmount: "200.00",
      paidAt: loan1FirstDue,
      mode: "CASH",
      status: "POSTED",
      notes: "Week 1 installment payment in cash.",
      createdById: adminId,
    },
  });

  await prisma.paymentAllocation.create({
    data: {
      id: "demo_alloc_1_1",
      paymentId: pay1_1.id,
      installmentId: inst1_1.id,
      amount: "1200.00",
    },
  });

  const pay1_2 = await prisma.payment.create({
    data: {
      id: "demo_pay_1_2",
      receiptNumber: `TM-R${today.slice(0, 4)}-00002`,
      loanId: loan1.id,
      customerId: customer1.id,
      amount: "1200.00",
      principalAmount: "1000.00",
      interestAmount: "200.00",
      paidAt: isoToUtcMidnight(addDaysISO(loan1FirstDueISO, 7)),
      mode: "UPI",
      status: "POSTED",
      notes: "Week 2 installment payment via UPI.",
      createdById: adminId,
    },
  });

  await prisma.paymentAllocation.create({
    data: {
      id: "demo_alloc_1_2",
      paymentId: pay1_2.id,
      installmentId: inst1_2.id,
      amount: "1200.00",
    },
  });

  // 5. Loan 2: Monthly Vatti Loan (Selvam)
  const loan2StartISO = addDaysISO(today, -60);
  const loan2Start = isoToUtcMidnight(loan2StartISO);
  const loan2Cycle1EndISO = addDaysISO(loan2StartISO, 30);
  const loan2Cycle2EndISO = addDaysISO(today, -5);

  const loan2 = await prisma.loan.create({
    data: {
      id: "demo_loan_2",
      reference: `TM-V${today.slice(0, 4)}-00002`,
      category: "MONTHLY_VATTI",
      customerId: customer2.id,
      nominalAmount: "50000.00",
      deductionAmount: "1250.00",
      netDisbursed: "48750.00",
      totalRepayment: "50000.00",
      installmentAmount: "1250.00",
      installmentCount: 12,
      frequency: "MONTHLY",
      interestRate: "2.500",
      collectionDay: 15,
      interestType: "FLAT_SIMPLE",
      startDate: loan2Start,
      firstDueDate: isoToUtcMidnight(loan2Cycle1EndISO),
      disbursementDate: loan2Start,
      status: "ACTIVE",
      notes: "Monthly interest loan. 50k principal @ 2.5% p.m.",
      createdById: adminId,
      activatedAt: loan2Start,
    },
  });

  // Cycle 1: Paid
  const cycle1 = await prisma.interestPeriod.create({
    data: {
      id: "demo_ip_2_1",
      loanId: loan2.id,
      sequence: 1,
      fromDate: loan2Start,
      dueDate: isoToUtcMidnight(loan2Cycle1EndISO),
      principalBase: "50000.00",
      interestRate: "2.500",
      scheduledAmount: "1250.00",
      paidAmount: "1250.00",
      status: "PAID",
    },
  });

  // Cycle 2: Overdue (ended 5 days ago)
  await prisma.interestPeriod.create({
    data: {
      id: "demo_ip_2_2",
      loanId: loan2.id,
      sequence: 2,
      fromDate: isoToUtcMidnight(loan2Cycle1EndISO),
      dueDate: isoToUtcMidnight(loan2Cycle2EndISO),
      principalBase: "50000.00",
      interestRate: "2.500",
      scheduledAmount: "1250.00",
      paidAmount: "0.00",
      status: "OVERDUE",
    },
  });

  // Payment for cycle 1
  const pay2_1 = await prisma.payment.create({
    data: {
      id: "demo_pay_2_1",
      receiptNumber: `TM-R${today.slice(0, 4)}-00003`,
      loanId: loan2.id,
      customerId: customer2.id,
      amount: "1250.00",
      principalAmount: "0.00",
      interestAmount: "1250.00",
      paidAt: isoToUtcMidnight(loan2Cycle1EndISO),
      mode: "CASH",
      status: "POSTED",
      notes: "Month 1 interest payment.",
      createdById: adminId,
    },
  });

  await prisma.interestAllocation.create({
    data: {
      id: "demo_ia_2_1",
      paymentId: pay2_1.id,
      interestPeriodId: cycle1.id,
      amount: "1250.00",
    },
  });

  // 6. Loan 3: Weekly Run Vati Loan (Anitha)
  const loan3StartISO = addDaysISO(today, -28);
  const loan3Start = isoToUtcMidnight(loan3StartISO);

  await prisma.loan.create({
    data: {
      id: "demo_loan_3",
      reference: `TM-RV${today.slice(0, 4)}-00003`,
      category: "WEEKLY_RUN_VATI",
      customerId: customer3.id,
      nominalAmount: "20000.00",
      deductionAmount: "500.00",
      netDisbursed: "19500.00",
      totalRepayment: "20000.00",
      installmentAmount: "200.00",
      installmentCount: 52,
      frequency: "WEEKLY",
      interestRate: "1.000",
      collectionDay: 2,
      interestType: "REDUCING_BALANCE",
      startDate: loan3Start,
      firstDueDate: isoToUtcMidnight(addDaysISO(loan3StartISO, 7)),
      disbursementDate: loan3Start,
      status: "ACTIVE",
      notes: "Weekly Run Vati loan.",
      createdById: adminId,
      activatedAt: loan3Start,
    },
  });

  // 7. Tracking link for Customer 1
  await prisma.customerTrackingLink.create({
    data: {
      id: "demo_track_1",
      tokenHash: "demo_hash_sample_murugan",
      encryptedToken: "demo_enc_sample_murugan",
      customerId: customer1.id,
      status: "ACTIVE",
    },
  });

  // 8. Audit log entries
  await prisma.auditLog.createMany({
    data: [
      {
        id: "demo_audit_1",
        actorId: adminId,
        action: "CUSTOMER_CREATED",
        entityType: "Customer",
        entityId: customer1.id,
        summary: `Created customer ${customer1.fullName} (${customer1.code})`,
        metadata: { code: customer1.code, fullName: customer1.fullName },
        ipAddress: "127.0.0.1",
        createdAt: loan1Start,
      },
      {
        id: "demo_audit_2",
        actorId: adminId,
        action: "LOAN_CREATED",
        entityType: "Loan",
        entityId: loan1.id,
        summary: `Created THAVANAI loan ${loan1.reference}`,
        metadata: { reference: loan1.reference, nominalAmount: "10000.00" },
        ipAddress: "127.0.0.1",
        createdAt: loan1Start,
      },
      {
        id: "demo_audit_3",
        actorId: adminId,
        action: "PAYMENT_RECORDED",
        entityType: "Payment",
        entityId: pay1_1.id,
        summary: `Recorded cash payment ${pay1_1.receiptNumber}`,
        metadata: { receiptNumber: pay1_1.receiptNumber, amount: "1200.00" },
        ipAddress: "127.0.0.1",
        createdAt: loan1FirstDue,
      },
    ],
  });
}
