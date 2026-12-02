-- CreateTable
CREATE TABLE IF NOT EXISTS "WrittenOffLoanArchive" (
    "id" TEXT NOT NULL,
    "originalLoanId" TEXT NOT NULL,
    "loanReference" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerCode" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "category" "LoanCategory" NOT NULL,
    "reason" TEXT NOT NULL,
    "writtenOffById" TEXT,
    "writtenOffByName" TEXT,
    "writtenOffAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nominalAmount" DECIMAL(14,2) NOT NULL,
    "netDisbursed" DECIMAL(14,2) NOT NULL,
    "totalCollected" DECIMAL(14,2) NOT NULL,
    "principalPaid" DECIMAL(14,2) NOT NULL,
    "interestPaid" DECIMAL(14,2) NOT NULL,
    "remainingAtWriteOff" DECIMAL(14,2) NOT NULL,
    "archivedPaymentsCount" INTEGER NOT NULL DEFAULT 0,
    "loanSnapshot" JSONB NOT NULL,
    "paymentsArchive" JSONB NOT NULL,
    "schedulesArchive" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WrittenOffLoanArchive_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WrittenOffLoanArchive_originalLoanId_key" ON "WrittenOffLoanArchive"("originalLoanId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WrittenOffLoanArchive_customerId_writtenOffAt_idx" ON "WrittenOffLoanArchive"("customerId", "writtenOffAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WrittenOffLoanArchive_loanReference_idx" ON "WrittenOffLoanArchive"("loanReference");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WrittenOffLoanArchive_writtenOffAt_idx" ON "WrittenOffLoanArchive"("writtenOffAt");
