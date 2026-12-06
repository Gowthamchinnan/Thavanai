import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Prisma config for the Platform Control database.
 *
 * The control schema and its migrations live outside the default
 * `prisma/migrations` folder, so the path must be declared explicitly.
 * Use with:
 *   npx prisma migrate deploy --config=prisma/control.config.ts
 */
export default defineConfig({
  // Paths are resolved relative to this config file.
  schema: "control.prisma",
  migrations: {
    path: "control-migrations",
  },
});
