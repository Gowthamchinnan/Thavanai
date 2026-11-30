import fs from "node:fs";
import path from "node:path";
import fallbackDdl from "./embedded-ddl.json";

export function getCompiledMigrationDDL(): string {
  try {
    const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
    if (!fs.existsSync(migrationsDir)) {
      return fallbackDdl;
    }

    const folders = fs.readdirSync(migrationsDir).filter((f) => {
      try {
        return fs.statSync(path.join(migrationsDir, f)).isDirectory();
      } catch {
        return false;
      }
    });

    if (folders.length === 0) {
      return fallbackDdl;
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
    return compiled.length > 100 ? compiled : fallbackDdl;
  } catch (error) {
    console.warn("[demo] Could not read migrations directory from filesystem; using embedded fallback DDL:", error);
    return fallbackDdl;
  }
}
