import { describe, expect, it, vi } from "vitest";
import {
  DatabaseUnavailableError,
  DemoUnavailableError,
  LoginRateLimitError,
  classifyServerError,
  getErrorCode,
  isDatabaseUnavailableError,
  isBenignConnectionCloseMessage,
  isDemoUnavailableError,
  isLoginRateLimitError,
  isNextRedirectError,
  isTransientDbError,
  logServerError,
  sanitizeLogMessage,
  toSafeErrorMessage,
} from "@/lib/errors";

function prismaError(code: string, message = "Database error") {
  const error = new Error(message) as Error & { code: string };
  error.name = "PrismaClientKnownRequestError";
  error.code = code;
  return error;
}

describe("database error classification", () => {
  it("detects transient Prisma connection codes", () => {
    expect(isTransientDbError(prismaError("P1001"))).toBe(true);
    expect(isTransientDbError(prismaError("P1017"))).toBe(true);
    expect(isTransientDbError(prismaError("P2002", "Unique constraint failed"))).toBe(false);
  });

  it("detects connection failures by message", () => {
    expect(isTransientDbError(new Error("Can't reach database server at db.example.com"))).toBe(true);
    expect(isTransientDbError(new Error("Server has closed the connection"))).toBe(true);
  });

  it("treats idle Neon socket closes as transient but not as log-worthy errors", () => {
    const idleClose = new Error("Error { kind: Closed, cause: None }");
    expect(isTransientDbError(idleClose)).toBe(true);
    expect(isDatabaseUnavailableError(idleClose)).toBe(true);
    expect(isBenignConnectionCloseMessage(idleClose.message)).toBe(true);
    expect(isBenignConnectionCloseMessage("Unique constraint failed on the fields: (`code`)")).toBe(false);
  });

  it("walks nested NextAuth callback causes", () => {
    const original = prismaError("P1001", "Can't reach database server");
    const wrapped = new Error("Callback error", { cause: { err: original } });
    expect(isDatabaseUnavailableError(wrapped)).toBe(true);
    expect(isTransientDbError(wrapped)).toBe(true);
    expect(getErrorCode(wrapped)).toBe("P1001");
  });

  it("recognises our explicit error classes", () => {
    expect(isDatabaseUnavailableError(new DatabaseUnavailableError())).toBe(true);
    expect(isDemoUnavailableError(new DemoUnavailableError())).toBe(true);
    expect(isLoginRateLimitError(new LoginRateLimitError())).toBe(true);
    expect(isLoginRateLimitError(new Error("Too many failed attempts."))).toBe(false);
  });
});

describe("safe user messages", () => {
  it("returns a retry message for database and demo outages", () => {
    expect(toSafeErrorMessage(prismaError("P1001"), "fallback")).toMatch(/temporarily unavailable/i);
    expect(toSafeErrorMessage(new DemoUnavailableError(), "fallback")).toMatch(/demo session is unavailable/i);
  });

  it("maps common Prisma errors without leaking details", () => {
    expect(toSafeErrorMessage(prismaError("P2002", "Unique constraint failed on the fields: (`email`)"), "fallback")).toBe(
      "A record with these details already exists.",
    );
    expect(toSafeErrorMessage(prismaError("P2025", "Record not found"), "fallback")).toBe(
      "The record was not found. Refresh the page and try again.",
    );
    expect(toSafeErrorMessage(prismaError("P2021", "Table does not exist"), "fallback")).toMatch(/schema is out of date/i);
  });

  it("keeps business errors but hides raw Prisma messages", () => {
    const serviceError = new Error("Cannot archive a customer with active loans.");
    serviceError.name = "ServiceError";
    expect(toSafeErrorMessage(serviceError, "fallback")).toBe("Cannot archive a customer with active loans.");

    expect(toSafeErrorMessage(new Error("Invalid `prisma.customer.create()` invocation"), "fallback")).toBe("fallback");
    expect(toSafeErrorMessage(new Error("Connection string is invalid"), "fallback")).toBe("fallback");
  });
});

describe("redirect detection", () => {
  it("recognises Next.js redirect and not-found digests", () => {
    expect(isNextRedirectError({ digest: "NEXT_REDIRECT;replace;/dashboard;307" })).toBe(true);
    expect(isNextRedirectError({ digest: "NEXT_NOT_FOUND" })).toBe(true);
    expect(isNextRedirectError(new Error("NEXT_REDIRECT"))).toBe(true);
    expect(isNextRedirectError(new Error("normal error"))).toBe(false);
  });
});

describe("classification and log scrubbing", () => {
  it("recognises Postgres connection SQLSTATE codes as transient", () => {
    expect(isTransientDbError(prismaError("57P01", "terminating connection due to administrator command"))).toBe(true);
    expect(isTransientDbError(prismaError("57P03", "the database system is starting up"))).toBe(true);
    expect(isTransientDbError(prismaError("08006", "connection failure"))).toBe(true);
  });

  it("classifies errors cleanly and redacts database URLs from logs", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const err = new Error("Failed connecting to postgresql://user:secretpass@db.example.com:5432/prod?sslmode=require");
    const requestId = logServerError("testContext", err);
    expect(requestId).toBeTruthy();
    expect(classifyServerError(prismaError("P1001"))).toBe("database_unavailable");
    expect(classifyServerError(prismaError("P2002"))).toBe("conflict");
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("[redacted-db-url]"));
    expect(spy).not.toHaveBeenCalledWith(expect.stringContaining("secretpass"));
    expect(sanitizeLogMessage("Authorization: Bearer super_secret_token password=topsecret")).toBe(
      "Authorization: Bearer [redacted-token] password=[redacted]",
    );
    spy.mockRestore();
  });
});
