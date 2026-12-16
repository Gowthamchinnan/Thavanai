import { describe, expect, it } from "vitest";
import {
  isValidDemoSessionId,
  isDemoRateLimited,
  cleanupDemoSession,
  validateDemoDatabaseUrl,
} from "@/lib/demo/demo-engine";
import { getErrorCode, isDemoSchemaMissingError, isTransientDbError } from "@/lib/errors";

describe("Demo Security and Session ID Validation", () => {
  it("validates session ID format strictly", () => {
    expect(isValidDemoSessionId("demo_1234567890abcdef1234")).toBe(true);
    expect(isValidDemoSessionId("demo_aabbccddeeff00112233")).toBe(true);

    // Invalid formats
    expect(isValidDemoSessionId("demo_invalid_characters_xyz")).toBe(false);
    expect(isValidDemoSessionId("demo_short")).toBe(false);
    expect(isValidDemoSessionId("admin_session")).toBe(false);
    expect(isValidDemoSessionId("'; DROP SCHEMA public CASCADE; --")).toBe(false);
    expect(isValidDemoSessionId("public")).toBe(false);
  });

  it("prevents dropping system and public schemas as defense-in-depth", async () => {
    // Should safely no-op without running any drop query
    await expect(cleanupDemoSession("public")).resolves.toBeUndefined();
    await expect(cleanupDemoSession("pg_catalog")).resolves.toBeUndefined();
    await expect(cleanupDemoSession("information_schema")).resolves.toBeUndefined();
  });

  it("enforces rate limits on demo creation per IP", () => {
    const testIp = "192.0.2.100";
    for (let i = 0; i < 10; i++) {
      expect(isDemoRateLimited(testIp)).toBe(false);
    }
    // 11th request within window must be rate limited
    expect(isDemoRateLimited(testIp)).toBe(true);
  });

  it("ignores NEXT_PUBLIC_DEMO_DATABASE_URL client-exposed env fallback", () => {
    const prevDemo = process.env.DEMO_DATABASE_URL;
    const prevNextPublic = process.env.NEXT_PUBLIC_DEMO_DATABASE_URL;
    try {
      delete process.env.DEMO_DATABASE_URL;
      process.env.NEXT_PUBLIC_DEMO_DATABASE_URL = "postgresql://user:pass@demo-host.neon.tech/neondb";
      expect(() => validateDemoDatabaseUrl()).toThrow(/DEMO_DATABASE_URL is not configured/i);
    } finally {
      if (prevDemo === undefined) delete process.env.DEMO_DATABASE_URL;
      else process.env.DEMO_DATABASE_URL = prevDemo;
      if (prevNextPublic === undefined) delete process.env.NEXT_PUBLIC_DEMO_DATABASE_URL;
      else process.env.NEXT_PUBLIC_DEMO_DATABASE_URL = prevNextPublic;
    }
  });
});

describe("Demo session expiry classification", () => {
  it("classifies a dropped demo schema as an expired demo, not a generic DB outage", () => {
    const prismaMissingTable = Object.assign(
      new Error("The table `public.Loan` does not exist in the current database."),
      { code: "P2021" },
    );
    expect(isDemoSchemaMissingError(prismaMissingTable)).toBe(true);

    const pgInvalidSchema = Object.assign(new Error("invalid schema name: demo_abc"), { code: "3F000" });
    expect(isDemoSchemaMissingError(pgInvalidSchema)).toBe(true);

    const connectionReset = Object.assign(new Error("Connection terminated unexpectedly"), { code: "P1017" });
    expect(isDemoSchemaMissingError(connectionReset)).toBe(false);
    expect(isTransientDbError(connectionReset)).toBe(true);

    // A WebSocket ErrorEvent is not an Error instance, but it is a transient connection failure.
    const wsErrorEvent = { type: "error", message: "", error: new Error("WebSocket connection closed") };
    expect(isDemoSchemaMissingError(wsErrorEvent)).toBe(false);
    expect(isTransientDbError(wsErrorEvent)).toBe(true);
    expect(getErrorCode(wsErrorEvent)).toBe("WS_CONNECTION_ERROR");
  });
});

function withEnvUrls(
  vars: { DEMO_DATABASE_URL?: string; DATABASE_URL?: string },
  fn: () => void,
) {
  const prevDemo = process.env.DEMO_DATABASE_URL;
  const prevDb = process.env.DATABASE_URL;
  try {
    if (vars.DEMO_DATABASE_URL === undefined) delete process.env.DEMO_DATABASE_URL;
    else process.env.DEMO_DATABASE_URL = vars.DEMO_DATABASE_URL;

    if (vars.DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = vars.DATABASE_URL;

    fn();
  } finally {
    if (prevDemo === undefined) delete process.env.DEMO_DATABASE_URL;
    else process.env.DEMO_DATABASE_URL = prevDemo;

    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  }
}

describe("Demo schema-aware URL isolation guard", () => {
  it("rejects same host + same database + schema=public for application DB", () => {
    withEnvUrls(
      {
        DEMO_DATABASE_URL: "postgresql://demo:pass@ep-demo.neon.tech/neondb?sslmode=require",
        DATABASE_URL: "postgresql://app:pass@ep-demo.neon.tech/neondb?schema=public&sslmode=require",
      },
      () => {
        expect(() => validateDemoDatabaseUrl()).toThrow(/Demo public schema/i);
      },
    );
  });

  it("allows same host + same database when application DB uses non-public schema=dev_app", () => {
    const expectedDemo = "postgresql://demo:pass@ep-demo.neon.tech/neondb?sslmode=require";
    withEnvUrls(
      {
        DEMO_DATABASE_URL: expectedDemo,
        DATABASE_URL: "postgresql://app:pass@ep-demo.neon.tech/neondb?schema=dev_app&sslmode=require",
      },
      () => {
        expect(validateDemoDatabaseUrl()).toBe(expectedDemo);
      },
    );
  });

  it("treats missing schema as public and rejects matching host + database without explicit schema", () => {
    withEnvUrls(
      {
        DEMO_DATABASE_URL: "postgresql://demo:pass@ep-demo.neon.tech/neondb?schema=public&sslmode=require",
        DATABASE_URL: "postgresql://app:pass@ep-demo.neon.tech/neondb?sslmode=require",
      },
      () => {
        expect(() => validateDemoDatabaseUrl()).toThrow(/Demo public schema/i);
      },
    );
  });

  it("fails closed when DEMO_DATABASE_URL or DATABASE_URL is an invalid URL or DEMO schema is non-public", () => {
    withEnvUrls(
      {
        DEMO_DATABASE_URL: "not-a-valid-postgres-url",
        DATABASE_URL: "postgresql://app:pass@ep-prod.neon.tech/neondb?sslmode=require",
      },
      () => {
        expect(() => validateDemoDatabaseUrl()).toThrow(/demo-isolation/i);
      },
    );

    withEnvUrls(
      {
        DEMO_DATABASE_URL: "postgresql://demo:pass@ep-demo.neon.tech/neondb?sslmode=require",
        DATABASE_URL: "not-a-valid-database-url",
      },
      () => {
        expect(() => validateDemoDatabaseUrl()).toThrow(/demo-isolation/i);
      },
    );

    withEnvUrls(
      {
        DEMO_DATABASE_URL: "postgresql://demo:pass@ep-demo.neon.tech/neondb?schema=dev_app",
        DATABASE_URL: "postgresql://app:pass@ep-prod.neon.tech/neondb",
      },
      () => {
        expect(() => validateDemoDatabaseUrl()).toThrow(/Demo public schema/i);
      },
    );
  });

  it("accepts distinct database hosts/names while failing closed on URL syntax errors", () => {
    const validDemo = "postgresql://demo:pass@ep-demo.neon.tech/neondb?sslmode=require";
    withEnvUrls(
      {
        DEMO_DATABASE_URL: validDemo,
        DATABASE_URL: "postgresql://prod:pass@ep-prod.neon.tech/neondb?sslmode=require",
      },
      () => {
        expect(validateDemoDatabaseUrl()).toBe(validDemo);
      },
    );

    withEnvUrls(
      {
        DEMO_DATABASE_URL: "http://ep-demo.neon.tech/neondb",
        DATABASE_URL: "postgresql://prod:pass@ep-prod.neon.tech/neondb?sslmode=require",
      },
      () => {
        expect(() => validateDemoDatabaseUrl()).toThrow(/demo-isolation/i);
      },
    );
  });
});
