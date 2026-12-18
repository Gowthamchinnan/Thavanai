import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";

const mocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`) as Error & { digest?: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  }),
  controlPlatformAdminFindUniqueMock: vi.fn(),
  controlClientFindUniqueMock: vi.fn(),
  controlClientUpdateMock: vi.fn(),
  controlAuditCreateMock: vi.fn(),
  controlTxMock: vi.fn(),
  getActiveClientMetadataMock: vi.fn(),
  getSmartEntryContextMock: vi.fn(),
  recordPaymentMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirectMock,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: vi.fn(), has: vi.fn(() => false), set: vi.fn(), delete: vi.fn() })),
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/auth", () => ({
  auth: mocks.authMock,
  signIn: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/lib/control-db", () => ({
  isControlDbConfigured: () => true,
  getControlPrisma: () => ({
    platformAdmin: { findUnique: mocks.controlPlatformAdminFindUniqueMock },
    client: {
      findUnique: mocks.controlClientFindUniqueMock,
      update: mocks.controlClientUpdateMock,
    },
    platformAuditLog: { create: mocks.controlAuditCreateMock },
    $transaction: mocks.controlTxMock,
  }),
}));

vi.mock("@/lib/client-db-manager", () => ({
  evictClientPrismaPool: vi.fn(),
  getActiveClientMetadata: mocks.getActiveClientMetadataMock,
  getClientPrisma: vi.fn(),
}));

vi.mock("@/lib/services/smart-entry", () => ({
  getSmartEntryContext: mocks.getSmartEntryContextMock,
}));

vi.mock("@/lib/services/payments", () => ({
  recordPayment: mocks.recordPaymentMock,
  voidPayment: vi.fn(),
  correctPayment: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    admin: { findUnique: vi.fn() },
  },
  productionPrisma: {},
  withDbRetry: vi.fn((fn: () => Promise<unknown>) => fn()),
}));

import {
  DEFAULT_CLIENT_CONTROL,
  getClientControlConfig,
  PRIMARY_VIRTUAL_CLIENT_ID,
  resetPlatformControlMemoryStore,
  updateClientControlConfig,
} from "@/lib/platform-control";
import { runWithDbContext } from "@/lib/db-context";
import { FeatureDisabledError } from "@/lib/errors";
import { resetSlidingWindowRateLimits } from "@/lib/security";
import { assertSmartVoiceEnabled, isSmartVoiceEnabled } from "@/lib/services/feature-guard";
import { getSmartEntryContextAction } from "@/app/actions/smart-entry";
import { recordPaymentAction } from "@/app/actions/payments";
import { toggleClientSmartVoiceAction } from "@/app/actions/platform-super-control";
import { PATCH as smartVoicePatch } from "@/app/api/platform-admin/clients/[id]/smart-voice/route";
import { GET as smartVoiceContextGet } from "@/app/api/smart-voice/context/route";
import { SmartVoiceSwitch } from "@/components/platform-admin/smart-voice-switch";
import { detectSpeechEnvironment, formatSpeechErrorMessage } from "@/lib/smart-entry/speech";

describe("Per-tenant Smart Voice toggle & gating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
    mocks.controlClientUpdateMock.mockResolvedValue({});
    mocks.controlAuditCreateMock.mockResolvedValue({});
    mocks.controlTxMock.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
    mocks.controlClientFindUniqueMock.mockResolvedValue({
      id: "client_1",
      legalName: "Maha Finance",
      branding: { businessDisplayName: "Maha Finance" },
    });
    mocks.getSmartEntryContextMock.mockResolvedValue({
      today: "2026-12-18",
      customers: [],
      todayPayments: [],
    });
  });

  afterEach(() => {
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
    vi.unstubAllGlobals();
  });

  it("defaults smartVoiceEnabled to false for tenants and reads Control DB metadata", async () => {
    expect(DEFAULT_CLIENT_CONTROL.smartVoiceEnabled).toBe(false);

    mocks.getActiveClientMetadataMock.mockResolvedValue({
      id: "client_off",
      slug: "off",
      legalName: "Off Co",
      status: "ACTIVE",
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      smartVoiceEnabled: false,
      branding: null,
    });

    await runWithDbContext({ isDemo: false, clientId: "client_off" }, async () => {
      await expect(isSmartVoiceEnabled()).resolves.toBe(false);
      await expect(assertSmartVoiceEnabled()).rejects.toThrow(FeatureDisabledError);
    });

    mocks.getActiveClientMetadataMock.mockResolvedValue({
      id: "client_on",
      slug: "on",
      legalName: "On Co",
      status: "ACTIVE",
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      smartVoiceEnabled: true,
      branding: null,
    });

    await runWithDbContext({ isDemo: false, clientId: "client_on" }, async () => {
      await expect(isSmartVoiceEnabled()).resolves.toBe(true);
      await expect(assertSmartVoiceEnabled()).resolves.toBeUndefined();
    });

    // Primary virtual client defaults OFF until toggled ON
    await runWithDbContext({ isDemo: false }, async () => {
      await expect(isSmartVoiceEnabled()).resolves.toBe(false);
    });
    await updateClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID, { smartVoiceEnabled: true });
    await runWithDbContext({ isDemo: false }, async () => {
      await expect(isSmartVoiceEnabled()).resolves.toBe(true);
    });
  });

  it("blocks Smart Voice context API with 403 and blocks Smart Voice server actions when disabled", async () => {
    mocks.authMock.mockResolvedValue({
      user: { id: "demo_admin", email: "demo@thavanai.local", name: "Demo", role: "DEMO_GUEST", isDemo: true },
    });

    // Non-demo tenant with smartVoiceEnabled = false
    const { prisma } = await import("@/lib/db");
    vi.mocked(prisma.admin.findUnique).mockResolvedValue({
      id: "owner_1",
      email: "owner@maha.test",
      name: "Owner",
      passwordHash: "hash",
    } as never);
    mocks.authMock.mockResolvedValue({
      user: { id: "owner_1", email: "owner@maha.test", role: "CLIENT_OWNER", clientId: "client_1" },
    });
    mocks.getActiveClientMetadataMock.mockResolvedValue({
      id: "client_1",
      slug: "maha",
      legalName: "Maha Finance",
      status: "ACTIVE",
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      smartVoiceEnabled: false,
      branding: null,
    });

    const res403 = await smartVoiceContextGet(new Request("https://app.test/api/smart-voice/context"));
    expect(res403.status).toBe(403);
    const body403 = await res403.json();
    expect(body403.error).toMatch(/Smart Voice is disabled/i);

    const ctxResult = await getSmartEntryContextAction();
    expect(ctxResult).toMatchObject({ ok: false });

    const payResult = await recordPaymentAction({
      loanId: "loan_1",
      amount: "500",
      interestAmount: "0",
      principalAmount: "0",
      paymentType: "INSTALLMENT",
      paidAt: "2026-12-18T10:00",
      mode: "CASH",
      notes: "[Smart Entry]",
      idempotencyKey: "smart-entry-1234",
      source: "smart_voice",
    });
    expect(payResult.ok).toBe(false);
    if (!payResult.ok) {
      expect(payResult.message).toMatch(/Smart Voice is disabled/i);
    }
    expect(mocks.recordPaymentMock).not.toHaveBeenCalled();

    // When enabled, context API returns 200
    mocks.getActiveClientMetadataMock.mockResolvedValue({
      id: "client_1",
      slug: "maha",
      legalName: "Maha Finance",
      status: "ACTIVE",
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      smartVoiceEnabled: true,
      branding: null,
    });
    const res200 = await smartVoiceContextGet(new Request("https://app.test/api/smart-voice/context"));
    expect(res200.status).toBe(200);
  });

  it("requires Platform Admin auth for smart-voice toggle API and action, and updates Control DB", async () => {
    // Unauthenticated API call -> 401
    mocks.authMock.mockResolvedValueOnce(null);
    const unauthRes = await smartVoicePatch(
      new Request("https://app.test/api/platform-admin/clients/client_1/smart-voice", {
        method: "PATCH",
        body: JSON.stringify({ smartVoiceEnabled: true }),
      }),
      { params: Promise.resolve({ id: "client_1" }) },
    );
    expect(unauthRes.status).toBe(401);

    // Tenant owner trying to call platform-admin action -> redirected
    mocks.authMock.mockResolvedValueOnce({
      user: { id: "owner_1", email: "owner@maha.test", role: "CLIENT_OWNER", clientId: "client_1" },
    });
    await expect(toggleClientSmartVoiceAction("client_1", true)).rejects.toThrow(/NEXT_REDIRECT:\/dashboard/);

    // Authenticated Platform Admin
    mocks.authMock.mockResolvedValue({
      user: { id: "pa_1", email: "super@platform.local", name: "Super", role: "PLATFORM_ADMIN" },
    });
    mocks.controlPlatformAdminFindUniqueMock.mockResolvedValue({
      id: "pa_1",
      emailNormalized: "super@platform.local",
      name: "Super",
      passwordHash: "hash",
      isActive: true,
    });

    const patchRes = await smartVoicePatch(
      new Request("https://app.test/api/platform-admin/clients/client_1/smart-voice", {
        method: "PATCH",
        body: JSON.stringify({ smartVoiceEnabled: true }),
      }),
      { params: Promise.resolve({ id: "client_1" }) },
    );
    expect(patchRes.status).toBe(200);
    expect(mocks.controlClientUpdateMock).toHaveBeenCalledWith({
      where: { id: "client_1" },
      data: { smartVoiceEnabled: true },
    });
    expect(mocks.controlAuditCreateMock).toHaveBeenCalled();

    // Primary virtual client toggle via server action
    const actionRes = await toggleClientSmartVoiceAction(PRIMARY_VIRTUAL_CLIENT_ID, true);
    expect(actionRes.ok).toBe(true);
    await expect(getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID)).resolves.toMatchObject({
      smartVoiceEnabled: true,
    });
  });

  it("renders SmartVoiceSwitch with accessible ON/OFF state", () => {
    const htmlOff = renderToString(
      React.createElement(SmartVoiceSwitch, {
        clientId: "client_1",
        clientName: "Maha Finance",
        enabled: false,
      }),
    );
    expect(htmlOff).toContain('role="switch"');
    expect(htmlOff).toContain('aria-checked="false"');
    expect(htmlOff).toContain("OFF");

    const htmlOn = renderToString(
      React.createElement(SmartVoiceSwitch, {
        clientId: "client_1",
        clientName: "Maha Finance",
        enabled: true,
      }),
    );
    expect(htmlOn).toContain('aria-checked="true"');
    expect(htmlOn).toContain("ON");
  });
});

describe("SpeechRecognition environment checks & service-not-allowed handling", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("handles not-allowed vs service-not-allowed distinctly and tailors guidance per browser", () => {
    const baseEnv = {
      hasSpeechRecognition: true,
      isSecureContext: true,
      isIOS: false,
      isSafari: false,
      isPWA: false,
      isBrave: false,
      isFirefox: false,
    };

    const notAllowed = formatSpeechErrorMessage("not-allowed", baseEnv);
    expect(notAllowed).toMatch(/Microphone permission was denied/i);
    expect(notAllowed).toContain("error: not-allowed");

    const iosPwa = formatSpeechErrorMessage("service-not-allowed", {
      ...baseEnv,
      isIOS: true,
      isSafari: true,
      isPWA: true,
    });
    expect(iosPwa).toMatch(/PWA/i);
    expect(iosPwa).toMatch(/Enable Dictation/i);

    const safari = formatSpeechErrorMessage("service-not-allowed", {
      ...baseEnv,
      isSafari: true,
    });
    expect(safari).toMatch(/Safari\/iOS/i);
    expect(safari).toMatch(/Dictation/i);
    expect(safari).toMatch(/Chrome or Edge/i);

    const brave = formatSpeechErrorMessage("service-not-allowed", {
      ...baseEnv,
      isBrave: true,
    });
    expect(brave).toMatch(/Brave/i);

    const firefox = formatSpeechErrorMessage("service-not-allowed", {
      ...baseEnv,
      isFirefox: true,
    });
    expect(firefox).toMatch(/Firefox/i);

    const insecure = formatSpeechErrorMessage("service-not-allowed", {
      ...baseEnv,
      isSecureContext: false,
    });
    expect(insecure).toMatch(/HTTPS/i);
  });

  it("detects secure context, iOS Safari, Brave, and SpeechRecognition availability", () => {
    vi.stubGlobal("window", {
      isSecureContext: false,
      location: { hostname: "192.168.1.10" },
      webkitSpeechRecognition: function MockSpeech() {},
      matchMedia: () => ({ matches: true }),
    });
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      maxTouchPoints: 5,
    });

    const env = detectSpeechEnvironment();
    expect(env.hasSpeechRecognition).toBe(true);
    expect(env.isSecureContext).toBe(false);
    expect(env.isIOS).toBe(true);
    expect(env.isSafari).toBe(true);
    expect(env.isPWA).toBe(true);
  });
});
