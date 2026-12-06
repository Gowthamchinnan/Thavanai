import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "@neondatabase/serverless";
import ws from "ws";
import { neonConfig } from "@neondatabase/serverless";

if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

export interface BundledMigration {
  name: string;
  sql: string;
  checksum: string;
}

export function loadBundledClientMigrations(): BundledMigration[] {
  const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
  if (!fs.existsSync(migrationsDir)) {
    throw new Error("Client schema migrations directory (prisma/migrations) was not found.");
  }

  const folders = fs
    .readdirSync(migrationsDir)
    .filter((entry) => fs.statSync(path.join(migrationsDir, entry)).isDirectory())
    .sort();

  const list: BundledMigration[] = [];
  for (const folder of folders) {
    const filePath = path.join(migrationsDir, folder, "migration.sql");
    if (!fs.existsSync(filePath)) continue;
    const sql = fs.readFileSync(filePath, "utf8");
    const checksum = crypto.createHash("sha256").update(sql, "utf8").digest("hex");
    list.push({ name: folder, sql, checksum });
  }

  if (list.length === 0) {
    throw new Error("No client migration SQL files were found under prisma/migrations.");
  }
  return list;
}

function splitSqlStatements(sql: string): string[] {
  const cleanedLines = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  return cleanedLines
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Executes bundled Prisma client migrations sequentially in exact directory order against a
 * target PostgreSQL database/schema and records Prisma-compatible `_prisma_migrations` checksums.
 */
export async function applyClientMigrations(
  pool: Pool,
  targetSchema = "public",
): Promise<{ appliedCount: number; totalCount: number }> {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(targetSchema)) {
    throw new Error("Invalid target schema identifier.");
  }

  const migrations = loadBundledClientMigrations();
  const client = await pool.connect();
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${targetSchema}"`);
    await client.query(`SET search_path TO "${targetSchema}"`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS "${targetSchema}"."_prisma_migrations" (
        "id" VARCHAR(36) NOT NULL,
        "checksum" VARCHAR(64) NOT NULL,
        "finished_at" TIMESTAMPTZ,
        "migration_name" VARCHAR(255) NOT NULL,
        "logs" TEXT,
        "rolled_back_at" TIMESTAMPTZ,
        "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "applied_steps_count" INTEGER NOT NULL DEFAULT 0,
        CONSTRAINT "_prisma_migrations_pkey" PRIMARY KEY ("id")
      );
    `);

    const existingRes = await client.query<{ migration_name: string; checksum: string; finished_at: Date | null }>(
      `SELECT migration_name, checksum, finished_at FROM "${targetSchema}"."_prisma_migrations" WHERE rolled_back_at IS NULL`,
    );
    const appliedMap = new Map(existingRes.rows.map((r) => [r.migration_name, r]));

    let appliedCount = 0;

    for (const migration of migrations) {
      const existing = appliedMap.get(migration.name);
      if (existing?.finished_at) {
        if (existing.checksum !== migration.checksum) {
          throw new Error(`Migration checksum mismatch detected for ${migration.name}.`);
        }
        continue;
      }

      const statements = splitSqlStatements(migration.sql);
      const runNonTransactional = /\bCONCURRENTLY\b/i.test(migration.sql);
      const id = crypto.randomUUID();
      const startedAt = new Date();

      await client.query(
        `INSERT INTO "${targetSchema}"."_prisma_migrations" ("id", "checksum", "migration_name", "started_at", "applied_steps_count") VALUES ($1, $2, $3, $4, 0)`,
        [id, migration.checksum, migration.name, startedAt],
      );

      if (runNonTransactional) {
        for (const stmt of statements) {
          await client.query(stmt);
        }
      } else {
        await client.query("BEGIN");
        try {
          await client.query(`SET LOCAL search_path TO "${targetSchema}"`);
          for (const stmt of statements) {
            await client.query(stmt);
          }
          await client.query("COMMIT");
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          throw err;
        }
      }

      await client.query(
        `UPDATE "${targetSchema}"."_prisma_migrations" SET "finished_at" = now(), "applied_steps_count" = $1 WHERE "id" = $2`,
        [statements.length, id],
      );
      appliedCount += 1;
    }

    return { appliedCount, totalCount: migrations.length };
  } finally {
    client.release();
  }
}
