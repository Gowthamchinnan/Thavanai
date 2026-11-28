import { afterEach, describe, expect, it, vi } from "vitest";
import { withDbRetry } from "@/lib/db";

function transientError() {
  const error = new Error("Can't reach database server") as Error & { code?: string };
  error.code = "P1001";
  return error;
}

describe("withDbRetry", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retries transient connection failures and returns the result", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let attempts = 0;
    const result = await withDbRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) throw transientError();
        return "ok";
      },
      { attempts: 3, baseDelayMs: 1 },
    );
    expect(result).toBe("ok");
    expect(attempts).toBe(3);
  });

  it("does not retry non-transient failures", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let attempts = 0;
    const error = new Error("Unique constraint failed") as Error & { code?: string };
    error.code = "P2002";
    await expect(
      withDbRetry(
        async () => {
          attempts += 1;
          throw error;
        },
        { attempts: 3, baseDelayMs: 1 },
      ),
    ).rejects.toBe(error);
    expect(attempts).toBe(1);
  });

  it("stops after the configured number of attempts", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let attempts = 0;
    await expect(
      withDbRetry(
        async () => {
          attempts += 1;
          throw transientError();
        },
        { attempts: 2, baseDelayMs: 1 },
      ),
    ).rejects.toThrow("Can't reach database server");
    expect(attempts).toBe(2);
  });
});
