import fs from "node:fs";
import path from "node:path";

export function getCompiledMigrationDDL(): string {
  const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
  const folders = fs.readdirSync(migrationsDir).filter((f) => fs.statSync(path.join(migrationsDir, f)).isDirectory());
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

  return ddlStatements.join(";\n") + ";";
}
