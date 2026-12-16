import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseUnavailableError } from "@/lib/errors";

const { requireAdminMock, createCustomerMock, updateCustomerMock, archiveMock, nameMatchesMock, revalidatePathMock, getActionIpMock } =
  vi.hoisted(() => ({
    requireAdminMock: vi.fn(),
    createCustomerMock: vi.fn(),
    updateCustomerMock: vi.fn(),
    archiveMock: vi.fn(),
    nameMatchesMock: vi.fn(),
    revalidatePathMock: vi.fn(),
    getActionIpMock: vi.fn(),
  }));

vi.mock("@/lib/auth-guard", () => ({ requireAdmin: requireAdminMock }));
vi.mock("@/lib/services/customers", () => ({
  createCustomer: createCustomerMock,
  updateCustomer: updateCustomerMock,
  setCustomerArchived: archiveMock,
  findActiveCustomerNameMatches: nameMatchesMock,
}));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));
vi.mock("@/lib/request-ip", () => ({ getActionIp: getActionIpMock }));

import { checkCustomerNameAction, createCustomerAction, updateCustomerAction } from "@/app/actions/customers";

const validCustomer = { fullName: "Test Customer", mobile: "9876543210" };

describe("createCustomerAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminMock.mockResolvedValue({ id: "admin_1", email: "admin@example.com", name: "Admin" });
    getActionIpMock.mockResolvedValue("127.0.0.1");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("creates a customer and revalidates the list", async () => {
    createCustomerMock.mockResolvedValue({ id: "cus_1", code: "CUS-0001" });
    await expect(createCustomerAction(validCustomer)).resolves.toEqual({
      ok: true,
      id: "cus_1",
      message: "Customer CUS-0001 created.",
    });
    expect(createCustomerMock).toHaveBeenCalledWith(
      expect.objectContaining({ fullName: "Test Customer", mobile: "9876543210" }),
      "admin_1",
      "127.0.0.1",
    );
    expect(revalidatePathMock).toHaveBeenCalledWith("/customers");
    expect(revalidatePathMock).toHaveBeenCalledWith("/dashboard");
  });

  it("returns field errors for invalid input without calling the service", async () => {
    const result = await createCustomerAction({ fullName: "A", mobile: "123" });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toBe("Check the highlighted fields.");
      expect(result.fieldErrors?.fullName).toBeTruthy();
      expect(result.fieldErrors?.mobile).toBeTruthy();
    }
    expect(createCustomerMock).not.toHaveBeenCalled();
  });

  it("returns a safe message for database outages", async () => {
    createCustomerMock.mockRejectedValue(new DatabaseUnavailableError());
    const result = await createCustomerAction(validCustomer);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/temporarily unavailable/i);
  });

  it("keeps authored business error messages", async () => {
    const error = new Error("Cannot archive a customer with active loans.");
    error.name = "ServiceError";
    createCustomerMock.mockRejectedValue(error);
    const result = await createCustomerAction(validCustomer);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("Cannot archive a customer with active loans.");
  });

  it("does not leak raw Prisma messages", async () => {
    const error = new Error("Invalid `prisma.customer.create()` invocation") as Error & { code: string };
    error.name = "PrismaClientKnownRequestError";
    error.code = "P2002";
    createCustomerMock.mockRejectedValue(error);
    const result = await createCustomerAction(validCustomer);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toBe("A record with these details already exists.");
  });

  it("rethrows Next.js redirects", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/login;307",
    });
    requireAdminMock.mockRejectedValue(redirect);
    await expect(createCustomerAction(validCustomer)).rejects.toBe(redirect);
  });

  it("validates initial loan fields before calling the service", async () => {
    const result = await createCustomerAction({
      fullName: "Test Customer",
      mobile: "9876543210",
      createInitialLoan: true,
      initialLoanCategory: "THAVANAI",
      initialNominalAmount: "10000",
      initialDeductionAmount: "0",
      initialInstallmentAmount: "",
      initialFrequency: "WEEKLY",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors?.initialInstallmentAmount).toBeTruthy();
    }
    expect(createCustomerMock).not.toHaveBeenCalled();
  });

  it("maps updateCustomerAction transient DB failures safely", async () => {
    updateCustomerMock.mockRejectedValue(new DatabaseUnavailableError());
    const result = await updateCustomerAction("cus_1", validCustomer);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/temporarily unavailable/i);
  });

  it("returns active name matches for the live duplicate check", async () => {
    nameMatchesMock.mockResolvedValue([
      { id: "cus_2", fullName: "Test Customer", maskedMobile: "98••••••10", area: "Madurai" },
    ]);
    const result = await checkCustomerNameAction("Test Customer", "cus_1");
    expect(result.ok).toBe(true);
    expect(result.matches).toHaveLength(1);
    expect(nameMatchesMock).toHaveBeenCalledWith("Test Customer", "cus_1");
  });
});
