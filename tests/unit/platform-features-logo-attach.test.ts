import { describe, expect, it } from "vitest";
import { validateClientLogoDataUrl, validateClientLogoPngBuffer, MAX_CLIENT_LOGO_BYTES } from "@/lib/branding-logo";
import { attachExistingClientSchema, createClientSchema } from "@/lib/validation";
import { APP_NAME } from "@/lib/constants";

describe("Platform branding, PNG logo validation, and legacy attach validation", () => {
  it("uses THAINOVA Technologies as platform brand name", () => {
    expect(APP_NAME).toBe("THAINOVA Technologies");
  });

  it("validates genuine PNG buffer and rejects non-PNG or oversized buffers", () => {
    const validPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from("IHDR_DUMMY_CONTENT"),
    ]);
    const encoded = validateClientLogoPngBuffer(validPng);
    expect(encoded.mimeType).toBe("image/png");
    expect(encoded.sizeBytes).toBe(validPng.length);
    expect(encoded.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(validateClientLogoDataUrl(encoded.dataUrl).sha256).toBe(encoded.sha256);

    expect(() => validateClientLogoPngBuffer(Buffer.from("<svg><script>alert(1)</script></svg>"))).toThrow(
      /Only valid PNG/i,
    );
    expect(() => validateClientLogoPngBuffer(Buffer.alloc(0))).toThrow(/empty/i);
    expect(() =>
      validateClientLogoPngBuffer(
        Buffer.concat([
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
          Buffer.alloc(MAX_CLIENT_LOGO_BYTES + 1),
        ]),
      ),
    ).toThrow(/300 KB/i);
  });

  it("validates attachExistingClientSchema without requiring initial password", () => {
    const parsed = attachExistingClientSchema.safeParse({
      businessName: "Siva Thul Finance",
      databaseUrl: "postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require",
      ownerEmail: "",
      enableThavanai: true,
      enableMonthlyVatti: false,
      enableWeeklyRunVati: false,
    });
    expect(parsed.success).toBe(true);

    const invalidNoCategory = attachExistingClientSchema.safeParse({
      businessName: "Siva Thul Finance",
      databaseUrl: "postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require",
      enableThavanai: false,
      enableMonthlyVatti: false,
      enableWeeklyRunVati: false,
    });
    expect(invalidNoCategory.success).toBe(false);
  });

  it("accepts optional PNG logoDataUrl on createClientSchema", () => {
    const parsed = createClientSchema.safeParse({
      businessName: "Maha Finance",
      ownerName: "Maha Owner",
      ownerEmail: "owner@maha.test",
      ownerPassword: "StrongPassword123",
      databaseUrl: "postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require",
      logoDataUrl: "data:image/png;base64,iVBORw0KGgo=",
      enableThavanai: true,
      enableMonthlyVatti: false,
      enableWeeklyRunVati: false,
    });
    expect(parsed.success).toBe(true);
  });
});
