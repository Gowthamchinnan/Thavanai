import { execSync } from "node:child_process";
import dotenv from "dotenv";

dotenv.config();

const demoUrl = process.env.DEMO_DATABASE_URL;
const prodUrl = process.env.DATABASE_URL;

if (!demoUrl) {
  throw new Error("DEMO_DATABASE_URL is not set!");
}

if (prodUrl && demoUrl === prodUrl) {
  throw new Error("CRITICAL SAFETY ERROR: DEMO_DATABASE_URL is identical to DATABASE_URL!");
}

const parsedDemo = new URL(demoUrl);
if (!parsedDemo.hostname.includes("ep-twilight-glitter")) {
  throw new Error(`CRITICAL SAFETY ERROR: Demo host (${parsedDemo.hostname}) is not the dedicated Demo project!`);
}

console.log("[migrate-demo] Safe validation passed.");
console.log(`[migrate-demo] Target Host: ${parsedDemo.hostname}`);
console.log(`[migrate-demo] Target DB: ${parsedDemo.pathname}`);
console.log("[migrate-demo] Applying Prisma migrations to Demo database...");

execSync("npx prisma migrate deploy", {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: demoUrl,
  },
});

console.log("[migrate-demo] Migrations successfully applied to Demo database.");
