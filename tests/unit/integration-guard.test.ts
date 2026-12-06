import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.__INTEGRATION_GUARD_UNIT_TEST = "1";
});

import { assertSafeIntegrationDatabaseUrl } from "../integration/lifecycle.test";

describe("Integration test schema-aware safety guard", () => {
  it("accepts an explicit *_test schema such as schema=dev_test", () => {
    const res = assertSafeIntegrationDatabaseUrl(
      "postgresql://user:pass@ep-demo.neon.tech/neondb?schema=dev_test&sslmode=require",
      {
        demoUrl: "postgresql://user:pass@ep-demo.neon.tech/neondb?sslmode=require",
        controlUrl: "postgresql://user:pass@ep-demo.neon.tech/neondb?schema=dev_control&sslmode=require",
        prodUrl: "postgresql://user:pass@ep-demo.neon.tech/neondb?schema=dev_app&sslmode=require",
      },
    );
    expect(res.schema).toBe("dev_test");
    expect(res.hostname).toBe("ep-demo.neon.tech");
    expect(res.databasePath).toBe("neondb");
  });

  it("rejects schema=public even when host or database name contains _test", () => {
    expect(() =>
      assertSafeIntegrationDatabaseUrl(
        "postgresql://user:pass@ep-demo_test.neon.tech/thavanai_test?schema=public&sslmode=require",
      ),
    ).toThrow(/public/i);
  });

  it("rejects missing schema even when host or database name contains _test", () => {
    expect(() =>
      assertSafeIntegrationDatabaseUrl(
        "postgresql://user:pass@ep-demo_test.neon.tech/thavanai_test?sslmode=require",
      ),
    ).toThrow(/schema=/i);
  });

  it("rejects URLs containing _test only in hostname or database pathname when schema lacks _test", () => {
    expect(() =>
      assertSafeIntegrationDatabaseUrl(
        "postgresql://user:pass@ep-my_test.neon.tech/db_test?schema=dev_app&sslmode=require",
      ),
    ).toThrow(/_test/i);
  });

  it("rejects invalid or empty URLs", () => {
    expect(() => assertSafeIntegrationDatabaseUrl("not-a-valid-url")).toThrow(/valid URL/i);
    expect(() => assertSafeIntegrationDatabaseUrl("")).toThrow(/TEST_DATABASE_URL is required/i);
    expect(() => assertSafeIntegrationDatabaseUrl("https://ep-demo.neon.tech/neondb?schema=dev_test")).toThrow(
      /postgresql:\/\//i,
    );
  });

  it("rejects matching DEMO_DATABASE_URL, CONTROL_DATABASE_URL, or DATABASE_URL schemas", () => {
    expect(() =>
      assertSafeIntegrationDatabaseUrl(
        "postgresql://user:pass@ep-demo.neon.tech/neondb?schema=dev_test&sslmode=require",
        {
          controlUrl: "postgresql://user:pass@ep-demo.neon.tech/neondb?schema=dev_test&sslmode=require",
        },
      ),
    ).toThrow(/cannot match CONTROL_DATABASE_URL/i);
  });
});
