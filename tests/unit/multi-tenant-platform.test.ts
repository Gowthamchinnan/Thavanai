import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeatureDisabledError, TenantUnavailableError } from "@/lib/errors";
import {
  computeConnectionFingerprint,
  decryptClientDatabaseUrl,
  encryptClientDatabaseUrl,
} from "@/lib/crypto/client-credentials";
import { isForbiddenIpAddress, parseAndCheckTargetSyntax } from "@/lib/provisioning/url-validator";
import { loginSchema } from "@/lib/validation";
import { runWithDbContext } from "@/lib/db-context";

const controlMock = vi.hoisted(() => ({
  client: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
  clientOwnerIndex: {
    create: vi.fn(),
    delete: vi.fn(),
  },
  clientDatabaseCredential: {
    create: vi.fn(),
    delete: vi.fn(),
    findUnique: vi.fn(),
  },
  clientBranding: {
    create: vi.fn(),
  },
  platformAuditLog: {
    create: vi.fn(),
  },
  $transaction: vi.fn(),
}));

const authMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/control-db", () => ({
  getControlPrisma: () => controlMock,
  isControlDbConfigured: () => true,
  getControlDatabaseUrl: () => "postgresql://ctrl:pass@ep-ctrl.neon.tech/control?sslmode=require",
}));

vi.mock("@/auth", () => ({
  auth: authMock,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

import { assertLoanCategoryEnabled } from "@/lib/services/feature-guard";
import { onboardNewClient } from "@/lib/provisioning/state-machine";
import { resolveActivePrisma } from "@/lib/db";

describe("Multi-Tenant Control Plane & Isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    controlMock.$transaction.mockImplementation(async (fnOrArr: unknown) => {
      if (typeof fnOrArr === "function") {
        return (fnOrArr as (tx: typeof controlMock) => Promise<unknown>)(controlMock);
      }
      return Promise.all(fnOrArr as Promise<unknown>[]);
    });
  });

  describe("Client credential encryption vault (AES-256-GCM + clientId AAD)", () => {
    it("encrypts and decrypts DB URLs with clientId AAD and rejects tampered clientId swap", () => {
      const url = "postgresql://owner:secret_pass@ep-client2.neon.tech/client2_db?sslmode=require";
      const payload = encryptClientDatabaseUrl(url, "client_abc");

      expect(payload.encryptedUrl).not.toContain("secret_pass");
      expect(payload.encryptedUrl).not.toContain("ep-client2.neon.tech");
      expect(decryptClientDatabaseUrl(payload, "client_abc")).toBe(url);

      // Cross-client AAD swap must fail authentication tag check
      expect(() => decryptClientDatabaseUrl(payload, "client_other")).toThrow();
    });

    it("produces consistent deterministic HMAC-SHA256 connection fingerprints", () => {
      const fp1 = computeConnectionFingerprint({
        host: "ep-a.neon.tech",
        port: "5432",
        database: "neondb",
        schema: "public",
      });
      const fp2 = computeConnectionFingerprint({
        host: "EP-A.NEON.TECH",
        port: "5432",
        database: "neondb",
        schema: "public",
      });
      const fp3 = computeConnectionFingerprint({
        host: "ep-a.neon.tech",
        port: "5432",
        database: "neondb",
        schema: "dev_client2",
      });
      expect(fp1).toBe(fp2);
      expect(fp1).not.toBe(fp3);
    });
  });

  describe("Database URL SSRF & target protection", () => {
    it("blocks private, loopback, link-local, metadata, CGNAT, and reserved IPs", () => {
      expect(isForbiddenIpAddress("127.0.0.1")).toBe(true);
      expect(isForbiddenIpAddress("10.0.1.5")).toBe(true);
      expect(isForbiddenIpAddress("172.16.0.1")).toBe(true);
      expect(isForbiddenIpAddress("192.168.1.10")).toBe(true);
      expect(isForbiddenIpAddress("169.254.169.254")).toBe(true);
      expect(isForbiddenIpAddress("100.64.0.1")).toBe(true);
      expect(isForbiddenIpAddress("::1")).toBe(true);
      expect(isForbiddenIpAddress("fe80::1")).toBe(true);
      expect(isForbiddenIpAddress("::ffff:127.0.0.1")).toBe(true);
      expect(isForbiddenIpAddress("8.8.8.8")).toBe(false);
    });

    it("rejects insecure sslmode, localhost hosts, and Demo DB public schema reuse", () => {
      expect(() =>
        parseAndCheckTargetSyntax("postgresql://user:pass@localhost:5432/db?sslmode=require"),
      ).toThrow(/Loopback/i);
      expect(() =>
        parseAndCheckTargetSyntax("postgresql://user:pass@ep-host.neon.tech/neondb?sslmode=disable"),
      ).toThrow(/TLS\/SSL/i);

      const prevDemo = process.env.DEMO_DATABASE_URL;
      process.env.DEMO_DATABASE_URL = "postgresql://demo:pass@ep-demo.neon.tech/neondb?sslmode=require";
      try {
        expect(() =>
          parseAndCheckTargetSyntax("postgresql://user:pass@ep-demo.neon.tech/neondb?sslmode=require"),
        ).toThrow(/cannot match DEMO_DATABASE_URL/i);
      } finally {
        if (prevDemo === undefined) delete process.env.DEMO_DATABASE_URL;
        else process.env.DEMO_DATABASE_URL = prevDemo;
      }
    });
  });

  describe("Reservation-first duplicate rejection", () => {
    it("rejects duplicate owner email globally before performing external provisioning", async () => {
      controlMock.client.findUnique.mockResolvedValueOnce(null);
      controlMock.clientOwnerIndex.create.mockRejectedValueOnce(
        Object.assign(new Error("Unique constraint failed"), {
          code: "P2002",
          meta: { target: ["emailNormalized"] },
        }),
      );

      const result = await onboardNewClient({
        businessName: "Second Finance",
        ownerName: "Owner",
        ownerEmail: "duplicate@business.com",
        ownerPassword: "Password123",
        databaseUrl: "postgresql://u:p@ep-valid-remote.neon.tech/neondb?sslmode=require",
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
        platformAdminId: "pa_1",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.message).toMatch(/already registered or reserved/i);
      }
    });
  });

  describe("Role isolation, feature guards & identifier syntax", () => {
    it("accepts gowtham@admin and standard emails in loginSchema while rejecting malformed inputs", () => {
      expect(loginSchema.safeParse({ email: "gowtham@admin", password: "GOW@123" }).success).toBe(true);
      expect(loginSchema.safeParse({ email: "owner@maha.com", password: "Pass1234" }).success).toBe(true);
      expect(loginSchema.safeParse({ email: "invalid-user", password: "Pass1234" }).success).toBe(false);
    });

    it("blocks PLATFORM_ADMIN sessions from resolving any tenant DB via prisma proxy", async () => {
      authMock.mockResolvedValueOnce({
        user: { id: "pa_1", email: "gowtham@admin", role: "PLATFORM_ADMIN" },
      });

      await expect(resolveActivePrisma()).rejects.toBeInstanceOf(TenantUnavailableError);
    });

    it("enforces disabled loan categories per client while permitting active ones", async () => {
      controlMock.client.findUnique.mockResolvedValue({
        id: "client_2",
        slug: "maha",
        legalName: "Maha Client 2",
        status: "ACTIVE",
        enableThavanai: true,
        enableMonthlyVatti: false,
        enableWeeklyRunVati: true,
        branding: null,
      });

      await runWithDbContext({ isDemo: false, clientId: "client_2" }, async () => {
        await expect(assertLoanCategoryEnabled("THAVANAI")).resolves.toBeUndefined();
        await expect(assertLoanCategoryEnabled("MONTHLY_VATTI")).rejects.toBeInstanceOf(FeatureDisabledError);
      });
    });
  });
});
