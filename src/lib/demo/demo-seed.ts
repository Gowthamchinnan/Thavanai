import { getIndiaTodayISO, addDaysISO } from "@/lib/dates";

export function generateDemoSeedSQL(adminId: string): string {
  const today = getIndiaTodayISO();
  const year = today.slice(0, 4);

  const loan1StartISO = addDaysISO(today, -21);
  const loan1FirstDueISO = addDaysISO(today, -14);

  const loan2StartISO = addDaysISO(today, -60);
  const loan2Cycle1EndISO = addDaysISO(loan2StartISO, 30);
  const loan2Cycle2EndISO = addDaysISO(today, -5);

  const loan3StartISO = addDaysISO(today, -28);
  const loan3FirstDueISO = addDaysISO(loan3StartISO, 7);

  // Generate 10 installments for Loan 1
  const instValues: string[] = [
    `('demo_inst_1_1', 'demo_loan_1', 1, '${loan1FirstDueISO}', 1200.00, 1200.00, 'PAID')`,
    `('demo_inst_1_2', 'demo_loan_1', 2, '${addDaysISO(loan1FirstDueISO, 7)}', 1200.00, 1200.00, 'PAID')`,
    `('demo_inst_1_3', 'demo_loan_1', 3, '${today}', 1200.00, 0.00, 'DUE_TODAY')`,
  ];
  for (let i = 4; i <= 10; i++) {
    const due = addDaysISO(today, (i - 3) * 7);
    instValues.push(`('demo_inst_1_${i}', 'demo_loan_1', ${i}, '${due}', 1200.00, 0.00, 'UPCOMING')`);
  }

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
      "frequency", "startDate", "firstDueDate", "disbursementDate", "status",
      "notes", "createdById", "activatedAt", "createdAt", "updatedAt"
    ) VALUES (
      'demo_loan_1', 'TM-L${year}-00001', 'THAVANAI', 'demo_cust_1', 10000.00, 1000.00,
      9000.00, 12000.00, 1200.00, 10,
      'WEEKLY', '${loan1StartISO}', '${loan1FirstDueISO}', '${loan1StartISO}', 'ACTIVE',
      'Sample weekly installment loan.', '${adminId}', '${loan1StartISO}T00:00:00.000Z', NOW(), NOW()
    );

    INSERT INTO "Installment" ("id", "loanId", "sequence", "dueDate", "scheduledAmount", "paidAmount", "status")
    VALUES ${instValues.join(",\n")};

    INSERT INTO "Payment" (
      "id", "receiptNumber", "loanId", "customerId", "amount", "principalAmount",
      "interestAmount", "paidAt", "mode", "status", "notes", "createdById", "createdAt"
    ) VALUES
      ('demo_pay_1_1', 'TM-R${year}-00001', 'demo_loan_1', 'demo_cust_1', 1200.00, 1000.00, 200.00, '${loan1FirstDueISO}T00:00:00.000Z', 'CASH', 'POSTED', 'Week 1 installment payment in cash.', '${adminId}', NOW()),
      ('demo_pay_1_2', 'TM-R${year}-00002', 'demo_loan_1', 'demo_cust_1', 1200.00, 1000.00, 200.00, '${addDaysISO(loan1FirstDueISO, 7)}T00:00:00.000Z', 'UPI', 'POSTED', 'Week 2 installment payment via UPI.', '${adminId}', NOW());

    INSERT INTO "PaymentAllocation" ("id", "paymentId", "installmentId", "amount", "createdAt")
    VALUES
      ('demo_alloc_1_1', 'demo_pay_1_1', 'demo_inst_1_1', 1200.00, NOW()),
      ('demo_alloc_1_2', 'demo_pay_1_2', 'demo_inst_1_2', 1200.00, NOW());

    INSERT INTO "Loan" (
      "id", "reference", "category", "customerId", "nominalAmount", "deductionAmount",
      "netDisbursed", "totalRepayment", "installmentAmount", "installmentCount",
      "frequency", "interestRate", "collectionDay", "interestType",
      "startDate", "firstDueDate", "disbursementDate", "status",
      "notes", "createdById", "activatedAt", "createdAt", "updatedAt"
    ) VALUES (
      'demo_loan_2', 'TM-V${year}-00002', 'MONTHLY_VATTI', 'demo_cust_2', 50000.00, 1250.00,
      48750.00, 50000.00, 1250.00, 12,
      'MONTHLY', 2.500, 15, 'FLAT_SIMPLE',
      '${loan2StartISO}', '${loan2Cycle1EndISO}', '${loan2StartISO}', 'ACTIVE',
      'Monthly interest loan. 50k principal @ 2.5% p.m.', '${adminId}', '${loan2StartISO}T00:00:00.000Z', NOW(), NOW()
    );

    INSERT INTO "InterestPeriod" (
      "id", "loanId", "sequence", "fromDate", "dueDate", "principalBase",
      "interestRate", "scheduledAmount", "paidAmount", "status", "createdAt", "updatedAt"
    ) VALUES
      ('demo_ip_2_1', 'demo_loan_2', 1, '${loan2StartISO}', '${loan2Cycle1EndISO}', 50000.00, 2.500, 1250.00, 1250.00, 'PAID', NOW(), NOW()),
      ('demo_ip_2_2', 'demo_loan_2', 2, '${loan2Cycle1EndISO}', '${loan2Cycle2EndISO}', 50000.00, 2.500, 1250.00, 0.00, 'OVERDUE', NOW(), NOW());

    INSERT INTO "Payment" (
      "id", "receiptNumber", "loanId", "customerId", "amount", "principalAmount",
      "interestAmount", "paidAt", "mode", "status", "notes", "createdById", "createdAt"
    ) VALUES (
      'demo_pay_2_1', 'TM-R${year}-00003', 'demo_loan_2', 'demo_cust_2', 1250.00, 0.00, 1250.00, '${loan2Cycle1EndISO}T00:00:00.000Z', 'CASH', 'POSTED', 'Month 1 interest payment.', '${adminId}', NOW()
    );

    INSERT INTO "InterestAllocation" ("id", "paymentId", "interestPeriodId", "amount", "createdAt")
    VALUES ('demo_ia_2_1', 'demo_pay_2_1', 'demo_ip_2_1', 1250.00, NOW());

    INSERT INTO "Loan" (
      "id", "reference", "category", "customerId", "nominalAmount", "deductionAmount",
      "netDisbursed", "totalRepayment", "installmentAmount", "installmentCount",
      "frequency", "interestRate", "collectionDay", "interestType",
      "startDate", "firstDueDate", "disbursementDate", "status",
      "notes", "createdById", "activatedAt", "createdAt", "updatedAt"
    ) VALUES (
      'demo_loan_3', 'TM-RV${year}-00003', 'WEEKLY_RUN_VATI', 'demo_cust_3', 20000.00, 500.00,
      19500.00, 20000.00, 200.00, 52,
      'WEEKLY', 1.000, 2, 'REDUCING_BALANCE',
      '${loan3StartISO}', '${loan3FirstDueISO}', '${loan3StartISO}', 'ACTIVE',
      'Weekly Run Vati loan.', '${adminId}', '${loan3StartISO}T00:00:00.000Z', NOW(), NOW()
    );

    INSERT INTO "CustomerTrackingLink" ("id", "tokenHash", "encryptedToken", "customerId", "status", "createdAt", "updatedAt")
    VALUES ('demo_track_1', 'demo_hash_sample_murugan', 'demo_enc_sample_murugan', 'demo_cust_1', 'ACTIVE', NOW(), NOW());

    INSERT INTO "AuditLog" ("id", "actorId", "action", "entityType", "entityId", "summary", "metadata", "ipAddress", "createdAt")
    VALUES
      ('demo_audit_1', '${adminId}', 'CUSTOMER_CREATED', 'Customer', 'demo_cust_1', 'Created customer M. Murugan (TM-C0001)', '{"code":"TM-C0001","fullName":"M. Murugan"}'::jsonb, '127.0.0.1', '${loan1StartISO}T00:00:00.000Z'),
      ('demo_audit_2', '${adminId}', 'LOAN_CREATED', 'Loan', 'demo_loan_1', 'Created THAVANAI loan TM-L${year}-00001', '{"reference":"TM-L${year}-00001","nominalAmount":"10000.00"}'::jsonb, '127.0.0.1', '${loan1StartISO}T00:00:00.000Z'),
      ('demo_audit_3', '${adminId}', 'PAYMENT_RECORDED', 'Payment', 'demo_pay_1_1', 'Recorded cash payment TM-R${year}-00001', '{"receiptNumber":"TM-R${year}-00001","amount":"1200.00"}'::jsonb, '127.0.0.1', '${loan1FirstDueISO}T00:00:00.000Z');
  `;
}
