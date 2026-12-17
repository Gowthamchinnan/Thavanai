import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`) as Error & { digest?: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  }),
  controlPlatformAdminFindUniqueMock: vi.fn(),
  controlClientUpdateMock: vi.fn(),
  controlAuditCreateMock: vi.fn(),
  controlTxMock: vi.fn(),
  cookieGetMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirectMock,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ get: mocks.cookieGetMock, has: vi.fn(() => false), set: vi.fn(), delete: vi.fn() })),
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
      findUnique: vi.fn().mockResolvedValue({
        id: "client_1",
        legalName: "Maha Finance",
        branding: { businessDisplayName: "Maha Finance" },
      }),
      update: mocks.controlClientUpdateMock,
    },
    platformAuditLog: { create: mocks.controlAuditCreateMock },
    $transaction: mocks.controlTxMock,
  }),
}));

vi.mock("@/lib/client-db-manager", () => ({
  evictClientPrismaPool: vi.fn(),
  getActiveClientMetadata: vi.fn(),
  getClientPrisma: vi.fn(),
}));

import {
  DEFAULT_CLIENT_CONTROL,
  getClientControlConfig,
  PRIMARY_VIRTUAL_CLIENT_ID,
  resetPlatformControlMemoryStore,
  updateClientControlConfig,
} from "@/lib/platform-control";
import { isTamilHelperLabelsEnabled } from "@/lib/services/feature-guard";
import { runWithDbContext } from "@/lib/db-context";
import { resetSlidingWindowRateLimits } from "@/lib/security";
import {
  getTamilCategoryLabel,
  getTamilHelperLabel,
  TAMIL_HELPER_LABELS,
} from "@/lib/i18n/tamil-labels";
import { updateClientFeaturesAction } from "@/app/actions/platform-clients";
import { updateClientModulePresetsAction } from "@/app/actions/platform-super-control";

describe("Spoken Tamil Helper Labels & Per-Client Toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
    mocks.controlClientUpdateMock.mockResolvedValue({});
    mocks.controlAuditCreateMock.mockResolvedValue({});
    mocks.controlTxMock.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
  });

  afterEach(() => {
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
  });

  it("defaults tamilHelperLabels to false for tenants while Demo defaults ON with a cookie override", async () => {
    expect(DEFAULT_CLIENT_CONTROL.tamilHelperLabels).toBe(false);

    await runWithDbContext({ isDemo: false, clientId: "client_default" }, async () => {
      await expect(isTamilHelperLabelsEnabled()).resolves.toBe(false);
    });

    // Demo workspaces default ON so helpers are visible while exploring.
    await runWithDbContext({ isDemo: true, demoSessionId: "demo_1234567890abcdef1234" }, async () => {
      await expect(isTamilHelperLabelsEnabled()).resolves.toBe(true);
    });

    // The demo header toggle persists OFF in a cookie (no database write).
    mocks.cookieGetMock.mockReturnValueOnce({ value: "off" });
    await runWithDbContext({ isDemo: true, demoSessionId: "demo_1234567890abcdef1234" }, async () => {
      await expect(isTamilHelperLabelsEnabled()).resolves.toBe(false);
    });
  });

  it("maps everyday spoken Tamil terms and returns null when disabled", () => {
    expect(TAMIL_HELPER_LABELS.thavanai).toBe("வாரத் தவணை");
    expect(TAMIL_HELPER_LABELS.monthlyVatti).toBe("மாத வட்டி");
    expect(TAMIL_HELPER_LABELS.runVati).toBe("நாள் வட்டி");
    expect(TAMIL_HELPER_LABELS.loanAmount).toBe("கடன் தொகை");
    expect(TAMIL_HELPER_LABELS.deduction).toBe("முன் கழிவு");
    expect(TAMIL_HELPER_LABELS.netDisbursed).toBe("கையில் கொடுத்தது");
    expect(TAMIL_HELPER_LABELS.principal).toBe("அசல்");
    expect(TAMIL_HELPER_LABELS.interest).toBe("வட்டி");
    expect(TAMIL_HELPER_LABELS.collected).toBe("வசூல் ஆனது");
    expect(TAMIL_HELPER_LABELS.balance).toBe("பாக்கி");
    expect(TAMIL_HELPER_LABELS.dueToday).toBe("இன்று வசூல்");
    expect(TAMIL_HELPER_LABELS.overdue).toBe("தாமதம்");
    expect(TAMIL_HELPER_LABELS.netProfit).toBe("மொத்த லாபம்");
    expect(TAMIL_HELPER_LABELS.customers).toBe("வாடிக்கையாளர்கள்");
    expect(TAMIL_HELPER_LABELS.loans).toBe("கடன்கள்");

    expect(getTamilCategoryLabel("THAVANAI")).toBe("வாரத் தவணை");
    expect(getTamilCategoryLabel("MONTHLY_VATTI")).toBe("மாத வட்டி");
    expect(getTamilCategoryLabel("WEEKLY_RUN_VATI")).toBe("நாள் வட்டி");

    expect(getTamilHelperLabel(false, "dueToday")).toBeNull();
    expect(getTamilHelperLabel(true, "dueToday")).toBe("இன்று வசூல்");
  });

  it("persists per-client tamilHelperLabels isolation without affecting other clients", async () => {
    await updateClientControlConfig("client_tamil_on", { tamilHelperLabels: true });
    await updateClientControlConfig("client_tamil_off", { tamilHelperLabels: false });

    await runWithDbContext({ isDemo: false, clientId: "client_tamil_on" }, async () => {
      await expect(isTamilHelperLabelsEnabled()).resolves.toBe(true);
    });
    await runWithDbContext({ isDemo: false, clientId: "client_tamil_off" }, async () => {
      await expect(isTamilHelperLabelsEnabled()).resolves.toBe(false);
    });
    await runWithDbContext({ isDemo: false }, async () => {
      await expect(isTamilHelperLabelsEnabled()).resolves.toBe(false);
    });
  });

  it("updates tamilHelperLabels from platform-admin actions and rejects non-super-admin callers", async () => {
    mocks.authMock.mockResolvedValueOnce({
      user: { id: "u_1", email: "owner@client.com", role: "CLIENT_OWNER", clientId: "client_1" },
    });
    await expect(
      updateClientFeaturesAction("client_1", {
        enableThavanai: true,
        enableMonthlyVatti: true,
        enableWeeklyRunVati: true,
        tamilHelperLabels: true,
      }),
    ).rejects.toThrow(/NEXT_REDIRECT:\/dashboard/);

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

    const res1 = await updateClientFeaturesAction("client_1", {
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      tamilHelperLabels: true,
    });
    expect(res1.ok).toBe(true);
    await expect(getClientControlConfig("client_1")).resolves.toMatchObject({ tamilHelperLabels: true });

    const res2 = await updateClientModulePresetsAction(PRIMARY_VIRTUAL_CLIENT_ID, {
      enableThavanai: true,
      enableMonthlyVatti: true,
      enableWeeklyRunVati: true,
      enableCapitalLedger: false,
      runVatiFlexibleDays: true,
      tamilHelperLabels: true,
      allowedRunVatiFrequencies: ["DAILY", "WEEKLY"],
      defaultInterestRate: "0.30",
      quickFillAmounts: [10000, 20000],
    });
    expect(res2.ok).toBe(true);
    await expect(getClientControlConfig(PRIMARY_VIRTUAL_CLIENT_ID)).resolves.toMatchObject({
      tamilHelperLabels: true,
      runVatiFlexibleDays: true,
    });
  });
});
