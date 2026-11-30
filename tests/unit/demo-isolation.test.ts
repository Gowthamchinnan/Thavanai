import { describe, expect, it } from "vitest";
import { isValidDemoSessionId, isDemoRateLimited, cleanupDemoSession } from "@/lib/demo/demo-engine";

describe("Demo Security and Session ID Validation", () => {
  it("validates session ID format strictly", () => {
    expect(isValidDemoSessionId("demo_1234567890abcdef1234")).toBe(true);
    expect(isValidDemoSessionId("demo_aabbccddeeff00112233")).toBe(true);

    // Invalid formats
    expect(isValidDemoSessionId("demo_invalid_characters_xyz")).toBe(false);
    expect(isValidDemoSessionId("demo_short")).toBe(false);
    expect(isValidDemoSessionId("admin_session")).toBe(false);
    expect(isValidDemoSessionId("'; DROP SCHEMA public CASCADE; --")).toBe(false);
    expect(isValidDemoSessionId("public")).toBe(false);
  });

  it("prevents dropping system and public schemas as defense-in-depth", async () => {
    // Should safely no-op without running any drop query
    await expect(cleanupDemoSession("public")).resolves.toBeUndefined();
    await expect(cleanupDemoSession("pg_catalog")).resolves.toBeUndefined();
    await expect(cleanupDemoSession("information_schema")).resolves.toBeUndefined();
  });

  it("enforces rate limits on demo creation per IP", () => {
    const testIp = "192.0.2.100";
    for (let i = 0; i < 10; i++) {
      expect(isDemoRateLimited(testIp)).toBe(false);
    }
    // 11th request within window must be rate limited
    expect(isDemoRateLimited(testIp)).toBe(true);
  });
});
