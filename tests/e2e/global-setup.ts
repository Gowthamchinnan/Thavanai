import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";

export const E2E_EMAIL = "e2e@thavanai.test";
export const E2E_PASSWORD = "e2e-password1";

function assertSafeE2EDatabaseUrl(url: string): void {
  const parsed = new URL(url);
  const schema = parsed.searchParams.get("schema")?.trim() || "public";
  const prodUrl = process.env.DATABASE_URL?.trim();
  const demoUrl = process.env.DEMO_DATABASE_URL?.trim();
  for (const [label, forbidden] of [
    ["DATABASE_URL", prodUrl],
    ["DEMO_DATABASE_URL", demoUrl],
  ] as const) {
    if (!forbidden) continue;
    if (forbidden === url) {
      throw new Error(`[e2e-safety] Refusing to run E2E setup: E2E_DATABASE_URL equals ${label}.`);
    }
    try {
      const forbiddenParsed = new URL(forbidden);
      const forbiddenSchema = forbiddenParsed.searchParams.get("schema")?.trim() || "public";
      if (
        forbiddenParsed.hostname.toLowerCase() === parsed.hostname.toLowerCase() &&
        forbiddenParsed.pathname === parsed.pathname &&
        forbiddenSchema === schema
      ) {
        throw new Error(
          `[e2e-safety] Refusing to run E2E setup: E2E_DATABASE_URL targets same DB+schema (${schema}) as ${label}.`,
        );
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("[e2e-safety]")) throw error;
    }
  }
  const hasMarker =
    parsed.pathname.includes("_e2e") || parsed.pathname.includes("_test") || schema.includes("_e2e");
  if (!hasMarker) {
    throw new Error(
      "[e2e-safety] E2E_DATABASE_URL database or schema name must include '_e2e' (or '_test').",
    );
  }
}

export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is required.");
  assertSafeE2EDatabaseUrl(url);

  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: url,
      PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: "true",
    },
  });

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await prisma.paymentReversal.deleteMany();
    await prisma.paymentAllocation.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.installment.deleteMany();
    await prisma.loan.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.loginAttempt.deleteMany();
    await prisma.admin.deleteMany();

    await prisma.admin.create({
      data: {
        email: E2E_EMAIL,
        name: "E2E Administrator",
        passwordHash: await hash(E2E_PASSWORD, {
          memoryCost: 19_456,
          timeCost: 2,
          parallelism: 1,
          outputLen: 32,
        }),
      },
    });
  } finally {
    await prisma.$disconnect();
  }
}
