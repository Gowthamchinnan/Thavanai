import { beforeEach, describe, expect, it, vi } from "vitest";
import { customerInputSchema } from "@/lib/validation";

const {
  auditLogFindFirstMock,
  customerFindFirstMock,
  customerFindManyMock,
  customerFindUniqueMock,
  customerCreateMock,
  customerUpdateMock,
  auditLogCreateMock,
  loanCreateMock,
  loanUpdateMock,
  installmentCreateManyMock,
  transactionMock,
} = vi.hoisted(() => ({
  auditLogFindFirstMock: vi.fn(),
  customerFindFirstMock: vi.fn(),
  customerFindManyMock: vi.fn(),
  customerFindUniqueMock: vi.fn(),
  customerCreateMock: vi.fn(),
  customerUpdateMock: vi.fn(),
  auditLogCreateMock: vi.fn(),
  loanCreateMock: vi.fn(),
  loanUpdateMock: vi.fn(),
  installmentCreateManyMock: vi.fn(),
  transactionMock: vi.fn(),
}));

vi.mock("@/lib/db", async () => {
  const actual = await vi.importActual<typeof import("@/lib/db")>("@/lib/db");
  const mockPrisma = {
    auditLog: { findFirst: auditLogFindFirstMock, create: auditLogCreateMock },
    customer: { findFirst: customerFindFirstMock, findMany: customerFindManyMock, findUnique: customerFindUniqueMock, create: customerCreateMock, update: customerUpdateMock },
    loan: { findFirst: vi.fn(), findUnique: vi.fn(), create: loanCreateMock, update: loanUpdateMock },
    installment: { createMany: installmentCreateManyMock },
    $transaction: transactionMock,
  };
  return {
    prisma: mockPrisma,
    withDbRetry: (op: () => Promise<unknown>, opts?: { attempts?: number; baseDelayMs?: number; context?: string }) =>
      actual.withDbRetry(op, { ...opts, baseDelayMs: 1 }),
  };
});

import { createCustomer } from "@/lib/services/customers";

describe("createCustomer resilience and atomic guarantees", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    auditLogFindFirstMock.mockResolvedValue(null);
    customerFindFirstMock.mockResolvedValue(null);
    customerFindManyMock.mockResolvedValue([]);
    auditLogCreateMock.mockResolvedValue({});
    transactionMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        customer: { create: customerCreateMock, update: customerUpdateMock, findUnique: customerFindUniqueMock },
        loan: { create: loanCreateMock, update: loanUpdateMock },
        installment: { createMany: installmentCreateManyMock },
        interestPeriod: { createMany: vi.fn() },
        auditLog: { create: auditLogCreateMock },
      }),
    );
  });

  it("retries transient connection failure on transaction start and creates customer", async () => {
    const transient = Object.assign(new Error("Server has closed the connection"), { code: "P1017" });
    transactionMock
      .mockRejectedValueOnce(transient)
      .mockImplementationOnce(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          customer: { create: customerCreateMock, update: customerUpdateMock },
          auditLog: { create: auditLogCreateMock },
        }),
      );
    customerCreateMock.mockResolvedValue({ id: "cus_1", seq: 11, fullName: "Devi", mobile: "9003480578" });
    customerUpdateMock.mockResolvedValue({ id: "cus_1", seq: 11, code: "TM-C0011", fullName: "Devi", mobile: "9003480578" });

    const created = await createCustomer({ fullName: "Devi", mobile: "9003480578" }, "admin_1", "127.0.0.1");
    expect(created.code).toBe("TM-C0011");
    expect(transactionMock).toHaveBeenCalledTimes(2);
  });

  it("returns existing customer when idempotencyKey already committed", async () => {
    auditLogFindFirstMock.mockResolvedValue({ entityId: "cus_existing" });
    customerFindUniqueMock.mockResolvedValue({ id: "cus_existing", code: "TM-C0008", fullName: "Sujan", mobile: "6369381317" });

    const result = await createCustomer({ fullName: "Sujan", mobile: "6369381317", idempotencyKey: "key-12345" }, "admin_1");
    expect(result.id).toBe("cus_existing");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("does not block two distinct customers who share the same family mobile number", async () => {
    customerCreateMock.mockResolvedValue({ id: "cus_2", seq: 12, fullName: "Abishek", mobile: "9003480578" });
    customerUpdateMock.mockResolvedValue({ id: "cus_2", seq: 12, code: "TM-C0012", fullName: "Abishek", mobile: "9003480578" });

    await createCustomer({ fullName: "Abishek", mobile: "9003480578" }, "admin_1");
    expect(customerFindFirstMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          fullName: { equals: "Abishek", mode: "insensitive" },
          mobile: "9003480578",
        }),
      }),
    );
  });

  it("validates initial Vatti rate inside customerInputSchema", () => {
    const bad = customerInputSchema.safeParse({
      fullName: "Ravi",
      mobile: "9876543210",
      createInitialLoan: true,
      initialLoanCategory: "MONTHLY_VATTI",
      initialNominalAmount: "50000",
      initialInterestRate: "0",
    });
    expect(bad.success).toBe(false);
  });
});
