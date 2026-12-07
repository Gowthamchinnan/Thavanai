import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  signInMock: vi.fn(),
  signOutMock: vi.fn(),
  cookiesMock: vi.fn(),
  headersMock: vi.fn(),
  getClientPrismaMock: vi.fn(),
  getActiveClientMetadataMock: vi.fn(),
  isDemoSessionActiveMock: vi.fn(),
  getDemoPrismaMock: vi.fn(),
  getControlPrismaMock: vi.fn(),
  isControlDbConfiguredMock: vi.fn(),
}));

vi.mock("@/auth", () => ({
  auth: mocks.authMock,
  signIn: mocks.signInMock,
  signOut: mocks.signOutMock,
}));

vi.mock("next/headers", () => ({
  cookies: mocks.cookiesMock,
  headers: mocks.headersMock,
}));

vi.mock("@/lib/client-db-manager", () => ({
  getClientPrisma: mocks.getClientPrismaMock,
  getActiveClientMetadata: mocks.getActiveClientMetadataMock,
  evictClientPrismaPool: vi.fn(),
}));

vi.mock("@/lib/demo/demo-engine", async () => {
  const actual = await vi.importActual<typeof import("@/lib/demo/demo-engine")>("@/lib/demo/demo-engine");
  return {
    ...actual,
    isDemoSessionActive: mocks.isDemoSessionActiveMock,
    getDemoPrisma: mocks.getDemoPrismaMock,
  };
});

vi.mock("@/lib/control-db", () => ({
  getControlPrisma: mocks.getControlPrismaMock,
  isControlDbConfigured: mocks.isControlDbConfiguredMock,
}));

import { DemoUnavailableError, TenantUnavailableError } from "@/lib/errors";
import { resolveActiveAdmin, resolvePlatformAdmin } from "@/lib/auth-guard";
import { resolveActivePrisma } from "@/lib/db";
import { isDemoRateLimited } from "@/lib/demo/demo-engine";
import {
  checkApiRateLimit,
  checkWriteRateLimit,
  isAuthIpRateLimited,
  recordAuthIpFailure,
} from "@/lib/rate-limit";
import {
  resetSlidingWindowRateLimits,
  sanitizeRedirectPath,
  sanitizeText,
  verifySameOriginRequest,
} from "@/lib/security";
import { isTrackingRateLimited, recordInvalidTrackingAttempt, resetTrackingRateLimits } from "@/lib/tracking";
import { customerInputSchema, loanInputSchema, paymentInputSchema, settingsSchema } from "@/lib/validation";
import { middleware } from "@/middleware";
import { loginAction } from "@/app/actions/auth";
import { GET as exportReportGet } from "@/app/api/reports/export/route";
import nextConfig from "../../next.config";

describe("Full-Stack Security Hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSlidingWindowRateLimits();
    resetTrackingRateLimits();
    mocks.authMock.mockResolvedValue(null);
    mocks.headersMock.mockResolvedValue(new Headers());
    mocks.cookiesMock.mockResolvedValue({
      get: vi.fn(),
      has: vi.fn(() => false),
      set: vi.fn(),
      delete: vi.fn(),
    });
    mocks.isControlDbConfiguredMock.mockReturnValue(true);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  describe("1. Admin Auth & Multi-Tenant IDOR Isolation", () => {
    it("blocks PLATFORM_ADMIN from resolving tenant admins or tenant databases", async () => {
      mocks.authMock.mockResolvedValue({
        user: { id: "pa_1", email: "platform@admin", role: "PLATFORM_ADMIN" },
      });

      await expect(resolveActiveAdmin()).resolves.toBeNull();
      await expect(resolveActivePrisma()).rejects.toBeInstanceOf(TenantUnavailableError);
    });

    it("fails closed when CLIENT_OWNER session lacks clientId (prevents legacy DB fallback IDOR)", async () => {
      mocks.authMock.mockResolvedValue({
        user: { id: "adm_1", email: "owner@client.com", role: "CLIENT_OWNER" },
      });

      await expect(resolveActiveAdmin()).resolves.toBeNull();
      await expect(resolveActivePrisma()).rejects.toBeInstanceOf(TenantUnavailableError);
    });

    it("fails closed when DEMO_GUEST session lacks isDemo flag", async () => {
      mocks.authMock.mockResolvedValue({
        user: { id: "demo_admin_singleton", email: "demo@thavanai.local", role: "DEMO_GUEST", isDemo: false },
      });

      await expect(resolveActiveAdmin()).resolves.toBeNull();
      await expect(resolveActivePrisma()).rejects.toBeInstanceOf(DemoUnavailableError);
    });

    it("routes CLIENT_OWNER strictly to its assigned clientId Prisma client", async () => {
      const client2Prisma = { _tenant: "client_2" };
      mocks.authMock.mockResolvedValue({
        user: { id: "adm_2", email: "owner@maha.com", role: "CLIENT_OWNER", clientId: "client_2" },
      });
      mocks.getClientPrismaMock.mockResolvedValueOnce(client2Prisma);

      const resolved = await resolveActivePrisma();
      expect(resolved).toBe(client2Prisma);
      expect(mocks.getClientPrismaMock).toHaveBeenCalledWith("client_2");
    });

    it("rejects non-PLATFORM_ADMIN sessions in resolvePlatformAdmin", async () => {
      mocks.authMock.mockResolvedValueOnce({
        user: { id: "adm_1", email: "owner@client.com", role: "CLIENT_OWNER", clientId: "client_1" },
      });

      await expect(resolvePlatformAdmin()).resolves.toBeNull();
    });
  });

  describe("2. Sliding-Window Rate Limiting", () => {
    it("blocks IP-wide brute-force attempts across rotating email addresses", () => {
      const attackerIp = "203.0.113.42";
      expect(isAuthIpRateLimited(attackerIp)).toBe(false);

      for (let i = 0; i < 20; i++) {
        recordAuthIpFailure(attackerIp);
      }

      expect(isAuthIpRateLimited(attackerIp)).toBe(true);
      expect(isAuthIpRateLimited("203.0.113.99")).toBe(false);
    });

    it("enforces demo entry rate limiting even when caller IP is null", () => {
      for (let i = 0; i < 10; i++) {
        expect(isDemoRateLimited(null)).toBe(false);
      }
      expect(isDemoRateLimited(null)).toBe(true);
    });

    it("blocks public tracking token scraping via invalid-attempt and request limits", () => {
      const ip = "198.51.100.77";
      for (let i = 0; i < 25; i++) {
        recordInvalidTrackingAttempt(ip, 1_000_000 + i);
      }
      expect(isTrackingRateLimited(ip, 1_000_050)).toBe(true);
    });

    it("enforces tenant and platform write rate limits", () => {
      for (let i = 0; i < 60; i++) {
        expect(checkWriteRateLimit("platform-write", "pa_1", "198.51.100.1").limited).toBe(false);
      }
      expect(checkWriteRateLimit("platform-write", "pa_1", "198.51.100.1").limited).toBe(true);
    });

    it("returns 429 Too Many Requests when an authenticated API route exceeds its rate limit", async () => {
      mocks.authMock.mockResolvedValue({
        user: { id: "adm_rate", email: "owner@test.com", role: "CLIENT_OWNER", clientId: "client_1" },
      });
      mocks.getActiveClientMetadataMock.mockResolvedValue({ id: "client_1", status: "ACTIVE" });
      mocks.getClientPrismaMock.mockResolvedValue({
        admin: { findUnique: vi.fn().mockResolvedValue({ id: "adm_rate", email: "owner@test.com", name: "Owner", passwordHash: "hash" }) },
      });

      for (let i = 0; i < 30; i++) {
        checkApiRateLimit("reports-export", "adm_rate:198.51.100.9", 30);
      }

      const res = await exportReportGet(
        new Request("http://localhost:3000/api/reports/export?type=customers", {
          headers: { "x-forwarded-for": "198.51.100.9" },
        }),
      );
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBeTruthy();
    });
  });

  describe("3. Input Sanitization, XSS Prevention & Open-Redirect Blocking", () => {
    it("strips script/iframe/HTML tags and dangerous URIs while preserving normal business text", () => {
      expect(sanitizeText('<script>alert(1)</script>Ramesh & Sons')).toBe("Ramesh & Sons");
      expect(sanitizeText('<img src=x onerror="alert(1)">Note')).toBe("Note");
      expect(sanitizeText("javascript:alert(document.cookie)")).toBe("alert(document.cookie)");
    });

    it("sanitizes customer, settings, and payment text fields and rejects negative/oversized amounts", () => {
      const cust = customerInputSchema.parse({
        fullName: '<script>evil()</script>Siva Kumar',
        mobile: "9876543210",
        notes: '<iframe src="https://evil.com"></iframe>Good payer',
      });
      expect(cust.fullName).toBe("Siva Kumar");
      expect(cust.notes).toBe("Good payer");

      const settings = settingsSchema.parse({
        businessName: "<b>ThaiNova Finance</b>",
        receiptHeader: "<script>x</script>Thank you!",
        receiptFooter: "Manual receipt",
      });
      expect(settings.businessName).toBe("ThaiNova Finance");
      expect(settings.receiptHeader).toBe("Thank you!");

      expect(
        paymentInputSchema.safeParse({
          loanId: "loan_1",
          amount: "-500",
          paidAt: "2026-12-08T10:00",
          idempotencyKey: "key-12345678",
        }).success,
      ).toBe(false);

      expect(
        loanInputSchema.safeParse({
          customerId: "cus_1",
          category: "THAVANAI",
          nominalAmount: "Infinity",
          deductionAmount: "0",
          totalRepayment: "1000",
          installmentAmount: "100",
          startDate: "2026-12-08",
          firstDueDate: "2026-12-15",
        }).success,
      ).toBe(false);
    });

    it("blocks external, protocol-relative, backslash, and script open redirects", () => {
      expect(sanitizeRedirectPath("/dashboard?tab=1")).toBe("/dashboard?tab=1");
      expect(sanitizeRedirectPath("/customers/cus_1")).toBe("/customers/cus_1");

      expect(sanitizeRedirectPath("https://evil.com/phish")).toBe("/dashboard");
      expect(sanitizeRedirectPath("//evil.com/phish")).toBe("/dashboard");
      expect(sanitizeRedirectPath("/\\evil.com")).toBe("/dashboard");
      expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/dashboard");
      expect(sanitizeRedirectPath("/login\r\nSet-Cookie: a=b")).toBe("/dashboard");
    });

    it("rejects malicious callbackUrl in loginAction and defaults safely to /post-login", async () => {
      mocks.signInMock.mockResolvedValueOnce(undefined);
      const fd = new FormData();
      fd.set("email", "admin@example.com");
      fd.set("password", "StrongPass1");
      fd.set("callbackUrl", "//evil.com");

      await loginAction({}, fd);
      expect(mocks.signInMock).toHaveBeenCalledWith(
        "credentials",
        expect.objectContaining({ redirectTo: "/post-login" }),
      );
    });
  });

  describe("4. Strict CORS, Origin Verification & HTTP Security Headers", () => {
    it("blocks cross-origin POST/PUT/PATCH/DELETE and cross-site requests with 403 Forbidden", () => {
      const crossOriginPost = new NextRequest("https://app.thainova.in/api/reports/export", {
        method: "POST",
        headers: {
          host: "app.thainova.in",
          origin: "https://evil.example",
        },
      });
      const res = middleware(crossOriginPost);
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();

      const crossSiteSecFetch = verifySameOriginRequest({
        method: "DELETE",
        url: "https://app.thainova.in/api/loans/1/statement",
        headers: new Headers({
          host: "app.thainova.in",
          "sec-fetch-site": "cross-site",
        }),
      });
      expect(crossSiteSecFetch.ok).toBe(false);

      const crossOriginPreflight = middleware(
        new NextRequest("https://app.thainova.in/api/health", {
          method: "OPTIONS",
          headers: {
            host: "app.thainova.in",
            origin: "https://evil.example",
          },
        }),
      );
      expect(crossOriginPreflight.status).toBe(403);
      expect(crossOriginPreflight.headers.get("Access-Control-Allow-Origin")).toBeNull();
    });

    it("allows same-origin state-changing requests and leaves API GETs for route auth without wildcard CORS", () => {
      const sameOriginPost = new NextRequest("https://app.thainova.in/api/auth/callback/credentials", {
        method: "POST",
        headers: {
          host: "app.thainova.in",
          origin: "https://app.thainova.in",
          "sec-fetch-site": "same-origin",
        },
      });
      const postRes = middleware(sameOriginPost);
      expect(postRes.status).toBe(200);
      expect(postRes.headers.get("Access-Control-Allow-Origin")).toBeNull();

      const apiGet = new NextRequest("https://app.thainova.in/api/reports/export", {
        method: "GET",
        headers: { host: "app.thainova.in" },
      });
      const getRes = middleware(apiGet);
      expect(getRes.status).toBe(200);
    });

    it("configures global security headers and strict tracking headers in next.config.ts", async () => {
      const headerRules = await nextConfig.headers?.();
      expect(headerRules).toBeDefined();

      const globalRule = headerRules?.find((r) => r.source === "/(.*)");
      expect(globalRule).toBeDefined();
      const map = new Map(globalRule!.headers.map((h) => [h.key, h.value]));

      expect(map.get("X-Frame-Options")).toBe("DENY");
      expect(map.get("X-Content-Type-Options")).toBe("nosniff");
      expect(map.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
      expect(map.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
      expect(map.get("Strict-Transport-Security")).toBe("max-age=63072000; includeSubDomains; preload");
      expect(map.get("Content-Security-Policy")).toContain("default-src 'self'");
      expect(map.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
      expect(map.get("Content-Security-Policy")).toContain("img-src 'self' data: blob:");

      const trackRule = headerRules?.find((r) => r.source === "/track/:path*");
      expect(trackRule).toBeDefined();
      const trackMap = new Map(trackRule!.headers.map((h) => [h.key, h.value]));
      expect(trackMap.get("Referrer-Policy")).toBe("no-referrer");
    });
  });
});
