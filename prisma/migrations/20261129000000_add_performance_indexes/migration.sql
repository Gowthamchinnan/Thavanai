-- CreateIndex
CREATE INDEX IF NOT EXISTS "Payment_loanId_status_idx" ON "Payment"("loanId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_action_entityType_createdAt_idx" ON "AuditLog"("action", "entityType", "createdAt");
