import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authMock: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`) as Error & { digest?: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  }),
  controlFindUniqueClientMock: vi.fn(),
  controlPlatformAdminFindUniqueMock: vi.fn(),
  controlAuditCreateMock: vi.fn(),
  getClientPrismaMock: vi.fn(),
  prodAdminFindManyMock: vi.fn(),
  prodAdminFindUniqueMock: vi.fn(),
  prodAdminUpdateMock: vi.fn(),
  transientAdminFindManyMock: vi.fn(),
  transientAdminFindUniqueMock: vi.fn(),
  transientAdminUpdateMock: vi.fn(),
  transientConnectMock: vi.fn(),
  transientDisconnectMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirectMock,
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
    platformAdmin: {
      findUnique: mocks.controlPlatformAdminFindUniqueMock,
    },
    client: {
      findUnique: mocks.controlFindUniqueClientMock,
    },
    platformAuditLog: {
      create: mocks.controlAuditCreateMock,
    },
  }),
}));

vi.mock("@/lib/client-db-manager", () => ({
  getClientPrisma: mocks.getClientPrismaMock,
  evictClientPrismaPool: vi.fn(),
  getActiveClientMetadata: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  productionPrisma: {
    admin: {
      findMany: mocks.prodAdminFindManyMock,
      findUnique: mocks.prodAdminFindUniqueMock,
      update: mocks.prodAdminUpdateMock,
    },
  },
}));

vi.mock("@prisma/client", () => ({
  PrismaClient: vi.fn(() => ({
    $connect: mocks.transientConnectMock,
    $disconnect: mocks.transientDisconnectMock,
    admin: {
      findMany: mocks.transientAdminFindManyMock,
      findUnique: mocks.transientAdminFindUniqueMock,
      update: mocks.transientAdminUpdateMock,
    },
  })),
}));

import { resetClientUserPasswordSchema } from "@/lib/validation";
import { verifyPassword } from "@/lib/password";
import { encryptClientDatabaseUrl } from "@/lib/crypto/client-credentials";
import { PRIMARY_VIRTUAL_CLIENT_ID, resetPlatformControlMemoryStore } from "@/lib/platform-control";
import { resetSlidingWindowRateLimits } from "@/lib/security";
import { listClientUsersAction, resetClientUserPasswordAction } from "@/app/actions/platform-clients";

describe("Super-Admin Only Client User Password Reset", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPlatformControlMemoryStore();
    resetSlidingWindowRateLimits();
    mocks.controlAuditCreateMock.mockResolvedValue({});
    mocks.transientConnectMock.mockResolvedValue(undefined);
    mocks.transientDisconnectMock.mockResolvedValue(undefined);
  });

  function mockPlatformAdminSession() {
    mocks.authMock.mockResolvedValue({
      user: {
        id: "pa_1",
        email: "super@platform.local",
        name: "Platform Super Admin",
        role: "PLATFORM_ADMIN",
      },
    });
    mocks.controlPlatformAdminFindUniqueMock.mockResolvedValue({
      id: "pa_1",
      emailNormalized: "super@platform.local",
      name: "Platform Super Admin",
      passwordHash: "pa_hash",
      isActive: true,
    });
  }

  describe("1. Validation", () => {
    it("enforces minimum 8 characters and required clientId/userId", () => {
      expect(
        resetClientUserPasswordSchema.safeParse({
          clientId: "client_1",
          userId: "user_1",
          newPassword: "short",
        }).success,
      ).toBe(false);

      expect(
        resetClientUserPasswordSchema.safeParse({
          clientId: "",
          userId: "user_1",
          newPassword: "ValidPassword123",
        }).success,
      ).toBe(false);

      expect(
        resetClientUserPasswordSchema.safeParse({
          clientId: "client_1",
          userId: "user_1",
          newPassword: "ValidPassword123",
        }).success,
      ).toBe(true);
    });
  });

  describe("2. Strict Super-Admin Authorization", () => {
    it("rejects unauthenticated callers from listing users or resetting passwords", async () => {
      mocks.authMock.mockResolvedValue(null);

      await expect(listClientUsersAction("client_1")).rejects.toThrow(/NEXT_REDIRECT:\/login/);
      await expect(
        resetClientUserPasswordAction({
          clientId: "client_1",
          userId: "adm_1",
          newPassword: "NewSecurePassword1",
        }),
      ).rejects.toThrow(/NEXT_REDIRECT:\/login/);
      expect(mocks.getClientPrismaMock).not.toHaveBeenCalled();
    });

    it.each([
      { role: "CLIENT_OWNER", clientId: "client_1" },
      { role: "LEGACY_ADMIN", clientId: undefined },
      { role: "DEMO_GUEST", clientId: undefined, isDemo: true },
    ])("rejects non-super-admin role $role from resetting passwords", async (user) => {
      mocks.authMock.mockResolvedValue({
        user: { id: "u_1", email: "user@client.com", ...user },
      });

      await expect(listClientUsersAction("client_1")).rejects.toThrow(/NEXT_REDIRECT:\/dashboard/);
      await expect(
        resetClientUserPasswordAction({
          clientId: "client_1",
          userId: "adm_1",
          newPassword: "NewSecurePassword1",
        }),
      ).rejects.toThrow(/NEXT_REDIRECT:\/dashboard/);
      expect(mocks.getClientPrismaMock).not.toHaveBeenCalled();
      expect(mocks.prodAdminUpdateMock).not.toHaveBeenCalled();
    });
  });

  describe("3. Tenant User Listing & Argon2 Password Reset", () => {
    it("lists tenant users for an active client without selecting passwordHash", async () => {
      mockPlatformAdminSession();
      const findManyMock = vi.fn().mockResolvedValue([
        {
          id: "adm_1",
          email: "owner@maha.com",
          name: "Maha Owner",
          lastLoginAt: new Date("2026-12-10T10:00:00.000Z"),
          createdAt: new Date("2026-12-01T08:00:00.000Z"),
        },
      ]);

      mocks.controlFindUniqueClientMock.mockResolvedValue({
        id: "client_2",
        legalName: "Maha Finance",
        status: "ACTIVE",
        branding: { businessDisplayName: "Maha Lakshmi Finance" },
        databaseCredential: {
          encryptedUrl: "enc",
          iv: "iv",
          authTag: "tag",
          keyVersion: 1,
          reservationStatus: "ACTIVE",
        },
      });
      mocks.getClientPrismaMock.mockResolvedValue({
        admin: { findMany: findManyMock },
      });

      const res = await listClientUsersAction("client_2");
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.source).toBe("tenant_db");
        expect(res.users).toHaveLength(1);
        expect(res.users[0]).toEqual({
          id: "adm_1",
          email: "owner@maha.com",
          name: "Maha Owner",
          lastLoginAt: "2026-12-10T10:00:00.000Z",
          createdAt: "2026-12-01T08:00:00.000Z",
        });
      }
      expect(findManyMock).toHaveBeenCalledWith(
        expect.objectContaining({
          select: {
            id: true,
            email: true,
            name: true,
            lastLoginAt: true,
            createdAt: true,
          },
        }),
      );
    });

    it("hashes password with Argon2id, updates Admin.passwordHash on active client DB, and hides plaintext password", async () => {
      mockPlatformAdminSession();
      const findUniqueMock = vi.fn().mockResolvedValue({
        id: "adm_2",
        email: "owner@maha.com",
        name: "Maha Owner",
      });
      const updateMock = vi.fn().mockResolvedValue({ id: "adm_2" });

      mocks.controlFindUniqueClientMock.mockResolvedValue({
        id: "client_2",
        legalName: "Maha Finance",
        status: "ACTIVE",
        branding: { businessDisplayName: "Maha Lakshmi Finance" },
        databaseCredential: {
          encryptedUrl: "enc",
          iv: "iv",
          authTag: "tag",
          keyVersion: 1,
          reservationStatus: "ACTIVE",
        },
      });
      mocks.getClientPrismaMock.mockResolvedValue({
        admin: { findUnique: findUniqueMock, update: updateMock },
      });

      const plaintext = "SuperSecretReset#2026";
      const res = await resetClientUserPasswordAction({
        clientId: "client_2",
        userId: "adm_2",
        newPassword: plaintext,
      });

      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.message).toContain("owner@maha.com");
        expect(res.message).not.toContain(plaintext);
      }

      expect(updateMock).toHaveBeenCalledTimes(1);
      const updateCall = updateMock.mock.calls[0][0] as { where: { id: string }; data: { passwordHash: string } };
      expect(updateCall.where).toEqual({ id: "adm_2" });
      expect(updateCall.data.passwordHash).toMatch(/^\$argon2id\$/);
      expect(updateCall.data.passwordHash).not.toBe(plaintext);
      await expect(verifyPassword(updateCall.data.passwordHash, plaintext)).resolves.toBe(true);

      expect(mocks.controlAuditCreateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            platformAdminId: "pa_1",
            targetClientId: "client_2",
            metadata: expect.objectContaining({
              event: "CLIENT_USER_PASSWORD_RESET",
              targetUserId: "adm_2",
              targetUserEmail: "owner@maha.com",
            }),
          }),
        }),
      );
    });

    it("supports resetting password on suspended Control DB client using decrypted credentials", async () => {
      mockPlatformAdminSession();
      const encrypted = encryptClientDatabaseUrl(
        "postgresql://user:pass@ep-suspended.neon.tech/neondb?sslmode=require",
        "client_susp",
      );
      mocks.controlFindUniqueClientMock.mockResolvedValue({
        id: "client_susp",
        legalName: "Suspended Client",
        status: "SUSPENDED",
        branding: { businessDisplayName: "Suspended Client" },
        databaseCredential: {
          ...encrypted,
          reservationStatus: "ACTIVE",
        },
      });
      mocks.transientAdminFindUniqueMock.mockResolvedValue({
        id: "adm_susp",
        email: "owner@suspended.com",
        name: "Suspended Owner",
      });
      mocks.transientAdminUpdateMock.mockResolvedValue({ id: "adm_susp" });

      const res = await resetClientUserPasswordAction({
        clientId: "client_susp",
        userId: "adm_susp",
        newPassword: "RecoveredPassword99",
      });

      expect(res.ok).toBe(true);
      expect(mocks.transientAdminUpdateMock).toHaveBeenCalledTimes(1);
      expect(mocks.transientDisconnectMock).toHaveBeenCalledTimes(1);
    });

    it("supports resetting password on primary DATABASE_URL workspace (__primary__)", async () => {
      mockPlatformAdminSession();
      mocks.prodAdminFindUniqueMock.mockResolvedValue({
        id: "adm_primary",
        email: "admin@sivathul.local",
        name: "Primary Owner",
      });
      mocks.prodAdminUpdateMock.mockResolvedValue({ id: "adm_primary" });

      const res = await resetClientUserPasswordAction({
        clientId: PRIMARY_VIRTUAL_CLIENT_ID,
        userId: "adm_primary",
        newPassword: "PrimaryNewPassword1",
      });

      expect(res.ok).toBe(true);
      expect(mocks.prodAdminUpdateMock).toHaveBeenCalledTimes(1);
      const updatedHash = (mocks.prodAdminUpdateMock.mock.calls[0][0] as { data: { passwordHash: string } }).data
        .passwordHash;
      await expect(verifyPassword(updatedHash, "PrimaryNewPassword1")).resolves.toBe(true);
    });

    it("rejects password resets shorter than 8 characters, demo sandbox, and missing users", async () => {
      mockPlatformAdminSession();

      const shortRes = await resetClientUserPasswordAction({
        clientId: "client_2",
        userId: "adm_2",
        newPassword: "1234567",
      });
      expect(shortRes.ok).toBe(false);
      if (!shortRes.ok) {
        expect(shortRes.message).toMatch(/8 characters/i);
      }

      const demoRes = await resetClientUserPasswordAction({
        clientId: "__demo__",
        userId: "demo_admin_singleton",
        newPassword: "DemoPassword123",
      });
      expect(demoRes.ok).toBe(false);

      mocks.prodAdminFindUniqueMock.mockResolvedValueOnce(null);
      const missingRes = await resetClientUserPasswordAction({
        clientId: PRIMARY_VIRTUAL_CLIENT_ID,
        userId: "nonexistent",
        newPassword: "ValidPassword123",
      });
      expect(missingRes.ok).toBe(false);
      if (!missingRes.ok) {
        expect(missingRes.message).toMatch(/not found/i);
      }
    });
  });
});
