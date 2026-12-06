import { describe, expect, it } from "vitest";
import { sessionFingerprint } from "@/lib/session-epoch";

describe("session epoch revocation", () => {
  it("changes sessionFingerprint whenever passwordHash changes", () => {
    const epochA = sessionFingerprint("$argon2id$hash_one");
    const epochB = sessionFingerprint("$argon2id$hash_two");
    expect(epochA).toHaveLength(16);
    expect(epochA).not.toBe(epochB);
    expect(epochA).toBe(sessionFingerprint("$argon2id$hash_one"));
  });
});
