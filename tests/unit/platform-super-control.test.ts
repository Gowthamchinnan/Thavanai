import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  getClientPrismaMock: vi.fn(),
  getActiveClientMetadataMock: vi.fn(),
  controlFindUniqueMock: vi.fn(),
  controlFindManyMock: vi.fn(),
  controlCredFindUniqueMock: vi.fn(),
  controlCredUpdateMock: vi.fn(),
  controlAuditCreateMock: vi.fn(),
  controlTxMock: vi.fn(),
  poolConnectMock: vi.fn(),
  poolEndMock: vi.fn(),
  validateDnsMock: vi.fn(),
  parseSyntaxMock: vi.fn(),
}));

vi.mock("@/auth", () => ({
  auth: mocks.authMock,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: vi.fn(), has: vi.fn(() => false), set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/client-db-manager", () => ({
  getClientPrisma: mocks.getClientPrismaMock,
  getActiveClientMetadata: mocks.getActiveClientMetadataMock,
  evictClientPrismaPool: vi.fn(),
}));

vi.mock("@/lib/control-db", () => ({
  isControlDbConfigured: () => true,
  getControlPrisma: () => ({
    client: {
      findUnique: mocks.controlFindUniqueMock,
      findMany: mocks.controlFindManyMock,
    },
    clientDatabaseCredential: {
      findUnique: mocks.controlCredFindUniqueMock,
      update: mocks.controlCredUpdateMock,
    },
    platformAuditLog: { create: mocks.controlAuditCreateMock },
    $transaction: mocks.controlTxMock,
  }),
}));

vi.mock("@neondatabase/serverless", () => ({
  neonConfig: {},
  Pool: vi.fn(() => ({
    connect: mocks.poolConnectMock,
    end: mocks.poolEndMock,
  })),
}));

vi.mock("@/lib/provisioning/url-validator", async () => {
  const actual = await vi.importActual<typeof import("@/lib/provisioning/url-validator")>(
    "@/lib/provisioning/url-validator",
  );
  return {
    ...actual,
    parseAndCheckTargetSyntax: mocks.parseSyntaxMock,
    validateDnsAndConnectionSecurity: mocks.validateDnsMock,
  };
});

import {
  appendToAdminAuditTrail,
  appendToErrorRingBuffer,
  assertTenantWritable,
  classifyHealthLatency,
  computeSubscriptionStatus,
  formatNeonStorageMb,
  isBroadcastActive,
  isClientInMaintenanceMode,
  maskDatabaseHost,
  maskDatabaseUrl,
  PRIMARY_VIRTUAL_CLIENT_ID,
  resetPlatformControlMemoryStore,
  resolvePrimaryDisplayName,
  saveDbConnectionTestProof,
  TenantWriteBlockedError,
  updateClientControlConfig,
  verifyDbConnectionTestProof,
} from "@/lib/platform-control";
import { resolveActiveAdmin } from "@/lib/auth-guard";
import { productionPrisma } from "@/lib/db";
import { assertLoanCategoryEnabled } from "@/lib/services/feature-guard";
import { runWithDbContext } from "@/lib/db-context";
import { FeatureDisabledError } from "@/lib/errors";
import { createCustomerAction } from "@/app/actions/customers";
import { recordPaymentAction } from "@/app/actions/payments";
import { GET as exportReportGet } from "@/app/api/reports/export/route";
import {
  DEMO_VIRTUAL_CLIENT_ID,
  getPlatformSuperControlData,
  pingAndRefreshClientHealth,
  rotateClientDatabaseUrl,
  testClientDatabaseConnection,
} from "@/lib/services/platform-fleet";
import { resetSlidingWindowRateLimits } from "@/lib/security";

describe("Phase 1 — Platform Super-Control", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
    mocks.poolEndMock.mockResolvedValue(undefined);
    mocks.controlTxMock.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
  });

  describe("1. Health Ping Latency Classification, Storage Formatting & Masking", () => {
    it("classifies healthy (<800ms), slow (>=800ms), and offline DB pings accurately", () => {
      expect(classifyHealthLatency(120, true)).toBe("HEALTHY");
      expect(classifyHealthLatency(799, true)).toBe("HEALTHY");
      expect(classifyHealthLatency(800, true)).toBe("SLOW");
      expect(classifyHealthLatency(1950, true)).toBe("SLOW");
      expect(classifyHealthLatency(100, false)).toBe("OFFLINE");
      expect(classifyHealthLatency(null, true)).toBe("OFFLINE");
    });

    it("formats Neon database bytes cleanly against the 512 MB tier cap", () => {
      expect(formatNeonStorageMb(0)).toEqual({
        usedMb: 0,
        limitMb: 512,
        percent: 0,
        label: "0.0 MB / 512 MB",
      });
      expect(formatNeonStorageMb(256 * 1024 * 1024)).toEqual({
        usedMb: 256,
        limitMb: 512,
        percent: 50,
        label: "256.0 MB / 512 MB",
      });
      expect(formatNeonStorageMb(600 * 1024 * 1024).percent).toBe(100);
    });

    it("masks Neon database hosts and credentials safely", () => {
      expect(maskDatabaseHost("ep-twilight-glitter-1234.us-east-2.aws.neon.tech")).toBe("ep-****.neon.tech");
      const masked = maskDatabaseUrl("postgresql://admin:topsecret@ep-cool-sky-999.us-east-2.aws.neon.tech/neondb?sslmode=require");
      expect(masked).not.toContain("topsecret");
      expect(masked).not.toContain("ep-cool-sky-999");
      expect(masked).toContain("ep-****.neon.tech");
    });
  });

  describe("2. Maintenance Mode, Billing Hold, Force Logout & Run Vati Frequency Enforcement", () => {
    it("blocks tenant writes and reports maintenance mode when maintenanceMode is enabled", async () => {
      await updateClientControlConfig("client_1", {
        maintenanceMode: true,
        maintenanceNotice: "Database upgrade until 11:45 PM IST.",
      });

      const maint = await isClientInMaintenanceMode("client_1");
      expect(maint.maintenanceMode).toBe(true);
      expect(maint.maintenanceNotice).toContain("Database upgrade");

      await expect(assertTenantWritable("client_1")).rejects.toBeInstanceOf(TenantWriteBlockedError);

      mocks.authMock.mockResolvedValue({
        user: { id: "adm_1", email: "owner@siva.com", role: "CLIENT_OWNER", clientId: "client_1" },
      });
      mocks.getActiveClientMetadataMock.mockResolvedValue({
        id: "client_1",
        status: "ACTIVE",
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
      });
      mocks.getClientPrismaMock.mockResolvedValue({
        admin: {
          findUnique: vi.fn().mockResolvedValue({
            id: "adm_1",
            email: "owner@siva.com",
            name: "Owner",
            passwordHash: "hash",
          }),
        },
      });

      const apiRes = await exportReportGet(new Request("http://localhost:3000/api/reports/export?type=customers"));
      expect(apiRes.status).toBe(503);
    });

    it("blocks write mutations under Billing Hold while permitting read-only access and exports", async () => {
      await updateClientControlConfig("client_2", {
        maintenanceMode: false,
        billingHold: true,
      });

      mocks.authMock.mockResolvedValue({
        user: { id: "adm_2", email: "owner@maha.com", role: "CLIENT_OWNER", clientId: "client_2" },
      });
      mocks.getActiveClientMetadataMock.mockResolvedValue({
        id: "client_2",
        status: "ACTIVE",
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
      });
      mocks.getClientPrismaMock.mockResolvedValue({
        admin: {
          findUnique: vi.fn().mockResolvedValue({
            id: "adm_2",
            email: "owner@maha.com",
            name: "Maha Owner",
            passwordHash: "hash",
          }),
        },
      });

      const custRes = await createCustomerAction({ fullName: "Test User", mobile: "9876543210" });
      expect(custRes.ok).toBe(false);
      if (!custRes.ok) {
        expect(custRes.message).toMatch(/Billing Hold/i);
      }

      const payRes = await recordPaymentAction({
        loanId: "loan_1",
        amount: "500",
        paidAt: "2026-12-08T10:00",
        mode: "CASH",
        idempotencyKey: "key-12345678",
      });
      expect(payRes.ok).toBe(false);
      if (!payRes.ok) {
        expect(payRes.message).toMatch(/Billing Hold/i);
      }

      // Read-only report export still permitted (no 503 maintenance block; proceeds to validation)
      const exportRes = await exportReportGet(new Request("http://localhost:3000/api/reports/export?type=unknown"));
      expect(exportRes.status).toBe(400);
    });

    it("invalidates active sessions issued before forceLogoutBefore while allowing newer logins", async () => {
      const logoutTimestamp = 1_700_000_000_000;
      await updateClientControlConfig("client_3", { forceLogoutBefore: logoutTimestamp });

      mocks.getActiveClientMetadataMock.mockResolvedValue({ id: "client_3", status: "ACTIVE" });
      mocks.getClientPrismaMock.mockResolvedValue({
        admin: {
          findUnique: vi.fn().mockResolvedValue({
            id: "adm_3",
            email: "owner@c3.com",
            name: "Client 3",
            passwordHash: "hash",
          }),
        },
      });

      // Stale session issued BEFORE forceLogoutBefore must be rejected
      mocks.authMock.mockResolvedValueOnce({
        user: {
          id: "adm_3",
          email: "owner@c3.com",
          role: "CLIENT_OWNER",
          clientId: "client_3",
          sessionIssuedAt: logoutTimestamp - 5000,
        },
      });
      await expect(resolveActiveAdmin()).resolves.toBeNull();

      // Fresh session issued AFTER forceLogoutBefore succeeds
      mocks.authMock.mockResolvedValueOnce({
        user: {
          id: "adm_3",
          email: "owner@c3.com",
          role: "CLIENT_OWNER",
          clientId: "client_3",
          sessionIssuedAt: logoutTimestamp + 5000,
        },
      });
      const active = await resolveActiveAdmin();
      expect(active?.id).toBe("adm_3");
      expect(active?.clientId).toBe("client_3");
    });

    it("enforces allowed Run Vati frequencies configured in client controls", async () => {
      mocks.getActiveClientMetadataMock.mockResolvedValue({
        id: "client_2",
        status: "ACTIVE",
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
      });
      await updateClientControlConfig("client_2", {
        allowedRunVatiFrequencies: ["WEEKLY"],
      });

      await runWithDbContext({ isDemo: false, clientId: "client_2" }, async () => {
        await expect(assertLoanCategoryEnabled("WEEKLY_RUN_VATI", "WEEKLY")).resolves.toBeUndefined();
        await expect(assertLoanCategoryEnabled("WEEKLY_RUN_VATI", "DAILY")).rejects.toBeInstanceOf(
          FeatureDisabledError,
        );
      });
    });

    it("computes subscription status pills accurately for active, expiring soon, expired, and billing hold", () => {
      const now = new Date("2026-12-08T00:00:00.000Z");
      expect(computeSubscriptionStatus({ billingHold: true, subscriptionExpiresAt: "2027-01-01" }, now).status).toBe(
        "BILLING_HOLD",
      );
      expect(computeSubscriptionStatus({ billingHold: false, subscriptionExpiresAt: "2026-12-12" }, now).status).toBe(
        "EXPIRING_SOON",
      );
      expect(computeSubscriptionStatus({ billingHold: false, subscriptionExpiresAt: "2026-12-01" }, now).status).toBe(
        "EXPIRED",
      );
      expect(computeSubscriptionStatus({ billingHold: false, subscriptionExpiresAt: "2027-02-01" }, now).status).toBe(
        "ACTIVE",
      );
    });
  });

  describe("3. Safe DB URL Test-Before-Save Gate", () => {
    it("rejects saving rotated DB URL unless a passing SELECT 1 test proof exists for that exact URL", async () => {
      const candidateUrl = "postgresql://user:pass@ep-new-host.neon.tech/neondb?sslmode=require";
      mocks.parseSyntaxMock.mockReturnValue({
        normalizedUrl: candidateUrl,
        hostSanitized: "ep-new-host.neon.tech",
        portSanitized: "5432",
        databaseNameSanitized: "neondb",
        schemaSanitized: "public",
        connectionFingerprint: "fp_new",
      });

      const unverified = await rotateClientDatabaseUrl("client_1", candidateUrl, {
        id: "pa_1",
        email: "admin@platform.local",
        name: "Platform Admin",
      });
      expect(unverified.ok).toBe(false);
      expect(unverified.message).toMatch(/Test Connection/i);
      expect(mocks.controlCredUpdateMock).not.toHaveBeenCalled();
    });

    it("rejects unreachable or invalid-schema DB URLs during Test Connection and accepts valid ones", async () => {
      const targetUrl = "postgresql://user:pass@ep-valid-new.neon.tech/neondb?sslmode=require";
      mocks.validateDnsMock.mockResolvedValue({
        normalizedUrl: targetUrl,
        hostSanitized: "ep-valid-new.neon.tech",
        portSanitized: "5432",
        databaseNameSanitized: "neondb",
        schemaSanitized: "public",
        connectionFingerprint: "fp_valid",
        resolvedIps: ["34.120.0.1"],
      });
      mocks.parseSyntaxMock.mockReturnValue({
        normalizedUrl: targetUrl,
        hostSanitized: "ep-valid-new.neon.tech",
        portSanitized: "5432",
        databaseNameSanitized: "neondb",
        schemaSanitized: "public",
        connectionFingerprint: "fp_valid",
      });
      mocks.controlCredFindUniqueMock.mockResolvedValue(null);

      // Missing finance tables should fail Test Connection
      const queryMock = vi
        .fn()
        .mockResolvedValueOnce({ rows: [] }) // SET statement_timeout
        .mockResolvedValueOnce({ rows: [{ ok: 1 }] }) // SELECT 1
        .mockResolvedValueOnce({ rows: [{ cnt: 1 }] }); // Missing tables
      mocks.poolConnectMock.mockResolvedValueOnce({
        query: queryMock,
        release: vi.fn(),
      });

      await expect(testClientDatabaseConnection("client_1", targetUrl)).rejects.toThrow(/required finance tables/i);

      // Valid DB with all 3 tables succeeds and records proof
      const okQueryMock = vi
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ ok: 1 }] })
        .mockResolvedValueOnce({ rows: [{ cnt: 3 }] });
      mocks.poolConnectMock.mockResolvedValueOnce({
        query: okQueryMock,
        release: vi.fn(),
      });

      const testRes = await testClientDatabaseConnection("client_1", targetUrl);
      expect(testRes.ok).toBe(true);
      await expect(verifyDbConnectionTestProof("client_1", targetUrl)).resolves.toBe(true);

      // Proof expires cleanly after 10 minutes
      await saveDbConnectionTestProof("client_1", targetUrl, 45, "ep-****.neon.tech");
      await expect(verifyDbConnectionTestProof("client_1", targetUrl, Date.now() + 11 * 60_000)).resolves.toBe(false);
    });
  });

  describe("4. Global Broadcast Active/Expiry, Error Ring Buffer & Activity Trail", () => {
    it("evaluates global broadcast active flag and expiry timestamp accurately", () => {
      const now = new Date("2026-12-08T10:00:00.000Z");
      expect(
        isBroadcastActive(
          {
            active: false,
            severity: "INFO",
            message: "Hello",
            expiresAt: null,
            updatedAt: null,
            updatedBy: null,
          },
          now,
        ),
      ).toBe(false);

      expect(
        isBroadcastActive(
          {
            active: true,
            severity: "MAINTENANCE",
            message: "Maintenance tonight",
            expiresAt: "2026-12-08T09:00:00.000Z", // Expired
            updatedAt: null,
            updatedBy: null,
          },
          now,
        ),
      ).toBe(false);

      expect(
        isBroadcastActive(
          {
            active: true,
            severity: "FEATURE_UPDATE",
            message: "New Run Vati receipts live",
            expiresAt: "2026-12-09T10:00:00.000Z",
            updatedAt: null,
            updatedBy: null,
          },
          now,
        ),
      ).toBe(true);
    });

    it("caps client error ring buffer at 5 sanitized entries and admin audit trail at 25 entries", () => {
      let errors = [] as ReturnType<typeof appendToErrorRingBuffer>;
      for (let i = 1; i <= 7; i++) {
        errors = appendToErrorRingBuffer(errors, {
          routeOrAction: `action_${i}`,
          message: `Failed postgresql://user:secret@host/db <script>x</script> #${i}`,
        });
      }
      expect(errors).toHaveLength(5);
      expect(errors[0].routeOrAction).toBe("action_7");
      expect(errors[0].message).toContain("[redacted-db-url]");
      expect(errors[0].message).not.toContain("<script>");

      let trail = [] as ReturnType<typeof appendToAdminAuditTrail>;
      for (let i = 1; i <= 30; i++) {
        trail = appendToAdminAuditTrail(trail, {
          actorEmail: "admin@platform.local",
          actorName: "Platform Admin",
          targetClientId: "client_1",
          targetClientName: "SIVA_Client 1",
          action: `ACTION_${i}`,
          summary: `Event ${i}`,
        });
      }
      expect(trail).toHaveLength(25);
      expect(trail[0].action).toBe("ACTION_30");
    });
  });

  describe("5. Fleet Aggregation, Demo Separation, Primary Name Resolution & Auto-Telemetry", () => {
    it("excludes Demo Sandbox from Total Clients, separates demoSandbox, and avoids duplicates", async () => {
      const prevDb = process.env.DATABASE_URL;
      const prevDemo = process.env.DEMO_DATABASE_URL;
      const prevCtrl = process.env.CONTROL_DATABASE_URL;
      process.env.DATABASE_URL = "postgresql://u:p@ep-siva-1.neon.tech/neondb?schema=dev_app&sslmode=require";
      process.env.DEMO_DATABASE_URL = "postgresql://d:p@ep-demo-box.neon.tech/neondb?schema=public&sslmode=require";
      process.env.CONTROL_DATABASE_URL = "postgresql://c:p@ep-ctrl-box.neon.tech/neondb?schema=dev_control&sslmode=require";

      try {
        // Case A: Primary DATABASE_URL workspace is NOT in Control DB; Maha lakshimi (ACTIVE) & VAP FINANCE (SUSPENDED) are in Control DB
        mocks.controlFindManyMock.mockResolvedValueOnce([
          {
            id: "client_2",
            slug: "maha-lakshimi",
            legalName: "Maha lakshimi",
            status: "ACTIVE",
            isLegacyProduction: false,
            enableThavanai: true,
            enableMonthlyVatti: true,
            enableWeeklyRunVati: true,
            ownerIndex: { emailNormalized: "maha@example.com", ownerName: "Maha" },
            branding: { businessDisplayName: "Maha lakshimi" },
            databaseCredential: {
              connectionFingerprint: "fp_maha",
              hostSanitized: "ep-maha-2.neon.tech",
              databaseNameSanitized: "neondb",
              schemaSanitized: "public",
              lastValidatedAt: null,
            },
          },
          {
            id: "client_3",
            slug: "vap-finance",
            legalName: "VAP FINANCE",
            status: "SUSPENDED",
            isLegacyProduction: false,
            enableThavanai: true,
            enableMonthlyVatti: false,
            enableWeeklyRunVati: true,
            ownerIndex: { emailNormalized: "vap@example.com", ownerName: "VAP" },
            branding: { businessDisplayName: "VAP FINANCE" },
            databaseCredential: {
              connectionFingerprint: "fp_vap",
              hostSanitized: "ep-vap-3.neon.tech",
              databaseNameSanitized: "neondb",
              schemaSanitized: "public",
              lastValidatedAt: null,
            },
          },
        ]);

        const fleet = await getPlatformSuperControlData({ includeLiveTelemetry: false });
        expect(fleet.clients.map((c) => c.id)).toEqual([PRIMARY_VIRTUAL_CLIENT_ID, "client_2", "client_3"]);
        expect(fleet.clients.map((c) => c.name)).toEqual([
          "Siva Thul Finance",
          "Maha lakshimi",
          "VAP FINANCE",
        ]);
        expect(fleet.clients.find((c) => c.id === "client_3")?.status).toBe("SUSPENDED");
        expect(fleet.fleetSummary.totalClients).toBe(3);
        expect(fleet.demoSandbox?.id).toBe(DEMO_VIRTUAL_CLIENT_ID);
        expect(fleet.demoSandbox?.isDemoSandbox).toBe(true);

        // Case B: Primary workspace IS attached in Control DB (same host/db/schema) -> must NOT duplicate
        mocks.controlFindManyMock.mockResolvedValueOnce([
          {
            id: "client_1_attached",
            slug: "siva-thul-finance",
            legalName: "Siva Thul Finance",
            status: "ACTIVE",
            isLegacyProduction: true,
            enableThavanai: true,
            enableMonthlyVatti: true,
            enableWeeklyRunVati: true,
            ownerIndex: { emailNormalized: "siva@example.com", ownerName: "Siva" },
            branding: { businessDisplayName: "Siva Thul Finance" },
            databaseCredential: {
              connectionFingerprint: "fp_siva",
              hostSanitized: "ep-siva-1.neon.tech",
              databaseNameSanitized: "neondb",
              schemaSanitized: "dev_app",
              lastValidatedAt: null,
            },
          },
          {
            id: "client_2",
            slug: "maha-lakshimi",
            legalName: "Maha lakshimi",
            status: "ACTIVE",
            isLegacyProduction: false,
            enableThavanai: true,
            enableMonthlyVatti: true,
            enableWeeklyRunVati: true,
            ownerIndex: { emailNormalized: "maha@example.com", ownerName: "Maha" },
            branding: { businessDisplayName: "Maha lakshimi" },
            databaseCredential: {
              connectionFingerprint: "fp_maha",
              hostSanitized: "ep-maha-2.neon.tech",
              databaseNameSanitized: "neondb",
              schemaSanitized: "public",
              lastValidatedAt: null,
            },
          },
        ]);

        const deduped = await getPlatformSuperControlData({ includeLiveTelemetry: false });
        expect(deduped.clients.map((c) => c.id)).toEqual(["client_1_attached", "client_2"]);
        expect(deduped.fleetSummary.totalClients).toBe(2);
        expect(deduped.clients.filter((c) => c.name === "Siva Thul Finance")).toHaveLength(1);
      } finally {
        if (prevDb === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = prevDb;
        if (prevDemo === undefined) delete process.env.DEMO_DATABASE_URL;
        else process.env.DEMO_DATABASE_URL = prevDemo;
        if (prevCtrl === undefined) delete process.env.CONTROL_DATABASE_URL;
        else process.env.CONTROL_DATABASE_URL = prevCtrl;
      }
    });

    it("resolves primary business name priority (control override > DB AppSettings > Siva Thul Finance) and auto-loads live telemetry", async () => {
      expect(resolvePrimaryDisplayName(null, null)).toBe("Siva Thul Finance");
      expect(resolvePrimaryDisplayName(null, "Siva Sakthi Finance")).toBe("Siva Sakthi Finance");
      expect(resolvePrimaryDisplayName("Custom Primary Label", "Siva Sakthi Finance")).toBe("Custom Primary Label");

      const prevDb = process.env.DATABASE_URL;
      const prevDemo = process.env.DEMO_DATABASE_URL;
      process.env.DATABASE_URL = "postgresql://u:p@ep-siva-1.neon.tech/neondb?schema=dev_app&sslmode=require";
      process.env.DEMO_DATABASE_URL = "postgresql://d:p@ep-demo-box.neon.tech/neondb?schema=public&sslmode=require";

      try {
        mocks.controlFindManyMock.mockResolvedValueOnce([]);

        const queryMock = vi.fn().mockImplementation(async (sql: string) => {
          if (sql.includes("SELECT 1")) return { rows: [{ ping: 1 }] };
          if (sql.includes("pg_database_size")) return { rows: [{ bytes: 25_165_824 }] }; // 24.0 MB
          if (sql.includes('"dev_app"."Customer"') && sql.includes('"archivedAt" IS NULL')) {
            return { rows: [{ cnt: 18 }] };
          }
          if (sql.includes('"dev_app"."Loan"') && sql.includes(`"status" = 'ACTIVE'`)) {
            return { rows: [{ cnt: 9 }] };
          }
          if (sql.includes('"dev_app"."Payment"') && sql.includes(`"status" = 'POSTED'`)) {
            return { rows: [{ cnt: 120 }] };
          }
          if (sql.includes('"dev_app"."AppSettings"')) {
            return { rows: [{ businessName: "Siva Finance Live" }] };
          }
          return { rows: [] };
        });

        mocks.poolConnectMock.mockResolvedValueOnce({
          query: queryMock,
          release: vi.fn(),
        });

        const fleet = await getPlatformSuperControlData();
        expect(fleet.fleetSummary.totalClients).toBe(1);
        expect(fleet.fleetSummary.healthyDbs).toBe(1);

        const primaryCard = fleet.clients[0];
        expect(primaryCard.id).toBe(PRIMARY_VIRTUAL_CLIENT_ID);
        expect(primaryCard.schemaName).toBe("dev_app");
        expect(primaryCard.name).toBe("Siva Finance Live");
        expect(primaryCard.health.status).toBe("HEALTHY");
        expect(primaryCard.storage.usedMb).toBe(24);
        expect(primaryCard.health.customerCount).toBe(18);
        expect(primaryCard.health.activeLoanCount).toBe(9);
        expect(primaryCard.health.paymentCount).toBe(120);

        // Control override wins over DB AppSettings businessName
        await updateClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID, { displayNameOverride: "Siva Custom Override" });
        mocks.controlFindManyMock.mockResolvedValueOnce([]);
        const overridden = await getPlatformSuperControlData();
        expect(overridden.clients[0].name).toBe("Siva Custom Override");
      } finally {
        if (prevDb === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = prevDb;
        if (prevDemo === undefined) delete process.env.DEMO_DATABASE_URL;
        else process.env.DEMO_DATABASE_URL = prevDemo;
      }
    });

    it("supports read-only health ping and billing-hold/feature controls for primary workspace (__primary__)", async () => {
      const prevDb = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgresql://u:p@ep-siva-1.neon.tech/neondb?schema=dev_app&sslmode=require";

      try {
        const queryMock = vi
          .fn()
          .mockResolvedValueOnce({ rows: [] }) // SET statement_timeout
          .mockResolvedValueOnce({ rows: [{ ping: 1 }] }) // SELECT 1
          .mockResolvedValueOnce({ rows: [{ bytes: 12_582_912 }] }) // pg_database_size
          .mockResolvedValueOnce({ rows: [{ cnt: 42 }] }) // Customer count
          .mockResolvedValueOnce({ rows: [{ cnt: 19 }] }) // Active Loan count
          .mockResolvedValueOnce({ rows: [{ cnt: 310 }] }) // Posted Payment count
          .mockResolvedValueOnce({ rows: [{ businessName: "Siva Thul Finance" }] }); // AppSettings
        mocks.poolConnectMock.mockResolvedValueOnce({
          query: queryMock,
          release: vi.fn(),
        });

        const pingRes = await pingAndRefreshClientHealth(PRIMARY_VIRTUAL_CLIENT_ID, {
          id: "pa_1",
          email: "platform@admin",
          name: "Platform Admin",
        });
        expect(pingRes.ok).toBe(true);
        expect(pingRes.health.status).toBe("HEALTHY");
        expect(pingRes.health.customerCount).toBe(42);
        expect(pingRes.health.activeLoanCount).toBe(19);
        expect(pingRes.health.paymentCount).toBe(310);
        expect(pingRes.resolvedName).toBe("Siva Thul Finance");

        // Enforce Billing Hold on __primary__ for LEGACY_ADMIN
        await updateClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID, { billingHold: true });
        mocks.authMock.mockResolvedValue({
          user: { id: "legacy_adm", email: "siva@example.com", role: "LEGACY_ADMIN", isDemo: false },
        });
        const adminFindSpy = vi.spyOn(productionPrisma.admin, "findUnique").mockResolvedValue({
          id: "legacy_adm",
          email: "siva@example.com",
          name: "Siva",
          passwordHash: "hash",
        } as never);
        try {
          const custRes = await createCustomerAction({ fullName: "Legacy Customer", mobile: "9876543210" });
          expect(custRes.ok).toBe(false);
          if (!custRes.ok) {
            expect(custRes.message).toMatch(/Billing Hold/i);
          }
        } finally {
          adminFindSpy.mockRestore();
          mocks.authMock.mockReset();
        }
      } finally {
        if (prevDb === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = prevDb;
      }
    });

    it("isolates individual metric query failures and logs sanitized diagnostics without dropping valid counts", async () => {
      const prevDb = process.env.DATABASE_URL;
      process.env.DATABASE_URL = "postgresql://u:p@ep-siva-1.neon.tech/neondb?schema=dev_app&sslmode=require";

      try {
        const queryMock = vi.fn().mockImplementation(async (sql: string) => {
          if (sql.includes("SELECT 1")) return { rows: [{ ping: 1 }] };
          if (sql.includes("pg_database_size")) return { rows: [{ bytes: 12_582_912 }] }; // 12.0 MB
          if (sql.includes('"dev_app"."Customer"')) return { rows: [{ cnt: 25 }] };
          if (sql.includes('"dev_app"."Loan"')) {
            throw new Error('relation "dev_app"."Loan" query failed postgresql://secret:pw@ep-host/db');
          }
          if (sql.includes('"dev_app"."Payment"')) return { rows: [{ cnt: 77 }] };
          if (sql.includes('"dev_app"."AppSettings"')) return { rows: [{ businessName: "Siva Thul Finance" }] };
          return { rows: [] };
        });

        mocks.poolConnectMock.mockResolvedValueOnce({
          query: queryMock,
          release: vi.fn(),
        });

        const res = await pingAndRefreshClientHealth(PRIMARY_VIRTUAL_CLIENT_ID, {
          id: "pa_1",
          email: "platform@admin",
          name: "Platform Admin",
        });

        expect(res.ok).toBe(true);
        expect(res.health.status).toBe("HEALTHY");
        expect(res.storage.usedMb).toBe(12);
        expect(res.health.customerCount).toBe(25);
        expect(res.health.activeLoanCount).toBeNull();
        expect(res.health.paymentCount).toBe(77);
        expect(res.errorLogs).toHaveLength(1);
        expect(res.errorLogs[0].routeOrAction).toBe("telemetry-probe");
        expect(res.errorLogs[0].message).toContain("Active Loan count");
        expect(res.errorLogs[0].message).toContain("[redacted-db-url]");
        expect(res.errorLogs[0].message).not.toContain("secret:pw");
      } finally {
        if (prevDb === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = prevDb;
      }
    });
  });
});
