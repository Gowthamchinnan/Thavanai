import { beforeEach, describe, expect, it, vi } from "vitest";

const { customerFindManyMock } = vi.hoisted(() => ({ customerFindManyMock: vi.fn() }));

vi.mock("@/lib/db", () => ({
  prisma: { customer: { findMany: customerFindManyMock } },
  withDbRetry: (op: () => Promise<unknown>) => op(),
}));

import {
  customerAreaLabel,
  findActiveCustomerNameMatches,
  maskCustomerMobile,
  normalizeCustomerName,
} from "@/lib/services/customers";

describe("customer name duplicate helpers", () => {
  it("normalizes case and whitespace", () => {
    expect(normalizeCustomerName("  Gowtham   K ")).toBe("gowtham k");
    expect(normalizeCustomerName("முருகன்")).toBe("முருகன்");
  });

  it("masks phone numbers and labels areas", () => {
    expect(maskCustomerMobile("9876543210")).toBe("98••••••10");
    expect(maskCustomerMobile("")).toBe("No phone");
    expect(customerAreaLabel("12 Gandhi Road, Madurai")).toBe("12 Gandhi Road");
    expect(customerAreaLabel(null)).toBe("No area");
  });
});

describe("findActiveCustomerNameMatches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("matches by normalized name, excludes the current customer, and masks the result", async () => {
    customerFindManyMock.mockResolvedValue([
      { id: "cus_2", fullName: "Gowtham  K", mobile: "9876543210", address: "12 Gandhi Road, Madurai" },
      { id: "cus_3", fullName: "Gowtham Kumar", mobile: "9876500011", address: null },
    ]);

    const matches = await findActiveCustomerNameMatches("Gowtham K", "cus_1");

    expect(customerFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ archivedAt: null, id: { not: "cus_1" } }),
      }),
    );
    expect(matches).toEqual([
      { id: "cus_2", fullName: "Gowtham  K", maskedMobile: "98••••••10", area: "12 Gandhi Road" },
    ]);
  });

  it("skips the lookup for blank names", async () => {
    expect(await findActiveCustomerNameMatches("  ")).toEqual([]);
    expect(customerFindManyMock).not.toHaveBeenCalled();
  });
});
