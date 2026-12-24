import fs from "node:fs";
import path from "node:path";
import fallbackDdl from "./embedded-ddl.json";
import { logServerError } from "@/lib/errors";

/**
 * These tables are part of the tenant Prisma schema but may not exist in older
 * migration folders. Append idempotent DDL so every new demo schema has them.
 */
const BORROWING_TABLES_DDL = `
CREATE TABLE IF NOT EXISTS "BorrowingLender" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "OutsideBorrowing" (
    "id" TEXT NOT NULL,
    "lender_id" TEXT,
    "lender_name" TEXT NOT NULL,
    "phone" TEXT DEFAULT '',
    "amount" DECIMAL(12,2) NOT NULL,
    "borrowed_date" DATE NOT NULL,
    "reason" TEXT DEFAULT '',
    "repayment_type" TEXT NOT NULL,
    "interest_rate_percent" TEXT DEFAULT '',
    "fixed_interest_amount" TEXT DEFAULT '',
    "installment_frequency" TEXT,
    "installment_amount" TEXT DEFAULT '',
    "due_date" TEXT DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    PRIMARY KEY ("id"),
    CONSTRAINT "OutsideBorrowing_lender_id_fkey" FOREIGN KEY ("lender_id") REFERENCES "BorrowingLender"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE TABLE IF NOT EXISTS "BorrowingRepayment" (
    "id" TEXT NOT NULL,
    "borrowing_id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "type" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "paid_date" DATE NOT NULL,
    "note" TEXT DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("id"),
    CONSTRAINT "BorrowingRepayment_borrowing_id_fkey" FOREIGN KEY ("borrowing_id") REFERENCES "OutsideBorrowing"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "OutsideBorrowing_lender_id_idx" ON "OutsideBorrowing"("lender_id");
CREATE INDEX IF NOT EXISTS "BorrowingRepayment_borrowing_id_idx" ON "BorrowingRepayment"("borrowing_id");
`;

function withBorrowingTables(ddl: string): string {
  return `${ddl}\n${BORROWING_TABLES_DDL}`;
}

export function getCompiledMigrationDDL(): string {
  try {
    const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
    if (!fs.existsSync(migrationsDir)) {
      return withBorrowingTables(fallbackDdl);
    }

    const folders = fs.readdirSync(migrationsDir).filter((f) => {
      try {
        return fs.statSync(path.join(migrationsDir, f)).isDirectory();
      } catch {
        return false;
      }
    });

    if (folders.length === 0) {
      return withBorrowingTables(fallbackDdl);
    }

    folders.sort();

    const ddlStatements: string[] = [];

    for (const folder of folders) {
      const sqlFile = path.join(migrationsDir, folder, "migration.sql");
      if (!fs.existsSync(sqlFile)) continue;
      const sql = fs.readFileSync(sqlFile, "utf8");

      // Split statements
      const stmts = sql
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      for (const stmt of stmts) {
        if (stmt.toUpperCase().startsWith("CREATE TYPE")) {
          // Enums already exist in public, ignore
          continue;
        }
        ddlStatements.push(stmt);
      }
    }

    const compiled = ddlStatements.join(";\n") + ";";
    return compiled.length > 100 ? withBorrowingTables(compiled) : withBorrowingTables(fallbackDdl);
  } catch (error) {
    logServerError("demo.compiledDdl", error);
    return withBorrowingTables(fallbackDdl);
  }
}
