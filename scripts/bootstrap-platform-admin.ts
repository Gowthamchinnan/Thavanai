import "dotenv/config";
import { getControlPrisma, getControlDatabaseUrl } from "../src/lib/control-db";
import { hashPassword } from "../src/lib/password";

function fail(message: string): never {
  console.error(`\n[platform:setup] ${message}\n`);
  process.exit(1);
}

async function main() {
  const controlUrl = getControlDatabaseUrl();
  if (!controlUrl) {
    fail("Set CONTROL_DATABASE_URL in .env before running npm run platform:setup.");
  }

  const useLocalDevPreset = process.argv.includes("--local-dev");
  const force = process.argv.includes("--force");

  const email = (
    process.env.PLATFORM_ADMIN_EMAIL?.trim() || (useLocalDevPreset ? "gowtham@admin" : "")
  ).toLowerCase();
  const name = process.env.PLATFORM_ADMIN_NAME?.trim() || "Gowtham (Platform Admin)";
  const password = process.env.PLATFORM_ADMIN_PASSWORD ?? (useLocalDevPreset ? "GOW@123" : "");

  if (!email || !/^[a-z0-9._%+-]+@[a-z0-9.-]+$/.test(email)) {
    fail("Set PLATFORM_ADMIN_EMAIL in .env (or pass --local-dev for local development setup).");
  }
  if (!password || password.length < 6) {
    fail("Set PLATFORM_ADMIN_PASSWORD in .env (or pass --local-dev for local development setup).");
  }

  if (useLocalDevPreset && process.env.NODE_ENV === "production") {
    fail("Refusing to seed local-dev temporary credentials when NODE_ENV=production.");
  }

  const control = getControlPrisma();
  const existing = await control.platformAdmin.findUnique({
    where: { emailNormalized: email },
    select: { id: true, emailNormalized: true, name: true },
  });

  if (existing && !force) {
    console.log(`[platform:setup] Platform Admin ${existing.emailNormalized} already exists (idempotent skip). Use --force to update password.`);
    return;
  }

  const passwordHash = await hashPassword(password);
  const saved = existing
    ? await control.platformAdmin.update({
        where: { id: existing.id },
        data: { name, passwordHash, isActive: true },
      })
    : await control.platformAdmin.create({
        data: { emailNormalized: email, name, passwordHash, isActive: true },
      });

  console.log(`[platform:setup] Platform Admin ${existing ? "updated" : "created"}: ${saved.emailNormalized} (${saved.name})`);
  if (useLocalDevPreset) {
    console.log("[platform:setup] WARNING: Change this temporary local password inside /platform-admin/settings before any production deployment.");
  }
}

main()
  .catch((error) => {
    console.error("[platform:setup] Failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      const control = getControlPrisma();
      await control.$disconnect();
    } catch {}
  });
