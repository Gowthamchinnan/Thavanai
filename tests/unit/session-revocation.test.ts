import { describe, expect, it } from "vitest";
import { sessionFingerprint } from "@/lib/session-epoch";
import { consolidateAdminsSchema } from "@/lib/validation";

describe("session epoch revocation and single-admin governance schema", () => {
  it("changes sessionFingerprint whenever passwordHash changes", () => {
    const epochA = sessionFingerprint("$argon2id$hash_one");
    const epochB = sessionFingerprint("$argon2id$hash_two");
    expect(epochA).toHaveLength(16);
    expect(epochA).not.toBe(epochB);
    expect(epochA).toBe(sessionFingerprint("$argon2id$hash_one"));
  });

  it("requires explicit confirmation phrase and matching strong password", () => {
    const badPhrase = consolidateAdminsSchema.safeParse({
      retainAdminId: "adm_1",
      newPassword: "StrongPassword123",
      confirmPassword: "StrongPassword123",
      confirmationText: "wrong",
    });
    expect(badPhrase.success).toBe(false);

    const mismatch = consolidateAdminsSchema.safeParse({
      retainAdminId: "adm_1",
      newPassword: "StrongPassword123",
      confirmPassword: "OtherPassword123",
      confirmationText: "RETAIN ONE ADMIN",
    });
    expect(mismatch.success).toBe(false);

    const valid = consolidateAdminsSchema.safeParse({
      retainAdminId: "adm_1",
      newPassword: "StrongPassword123",
      confirmPassword: "StrongPassword123",
      confirmationText: "RETAIN ONE ADMIN",
    });
    expect(valid.success).toBe(true);
  });
});
