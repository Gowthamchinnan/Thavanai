import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseUnavailableError, LoginRateLimitError } from "@/lib/errors";

const { signInMock } = vi.hoisted(() => ({ signInMock: vi.fn() }));

vi.mock("@/auth", () => ({
  signIn: signInMock,
  signOut: vi.fn(),
}));

import { loginAction } from "@/app/actions/auth";

function loginForm(email = "admin@example.com", password = "secret") {
  const formData = new FormData();
  formData.set("email", email);
  formData.set("password", password);
  return formData;
}

describe("loginAction", () => {
  beforeEach(() => {
    signInMock.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("returns an empty state when sign-in succeeds", async () => {
    signInMock.mockResolvedValue(undefined);
    await expect(loginAction({}, loginForm())).resolves.toEqual({});
  });

  it("accepts both domainless platform identifiers (gowtham@admin) and standard emails", async () => {
    signInMock.mockResolvedValue(undefined);
    await expect(loginAction({}, loginForm("gowtham@admin", "GOW@123"))).resolves.toEqual({});
    expect(signInMock).toHaveBeenCalledWith(
      "credentials",
      expect.objectContaining({ email: "gowtham@admin", redirectTo: "/post-login" }),
    );
  });

  it("rejects invalid input before calling Auth.js", async () => {
    await expect(loginAction({}, loginForm("not-an-email", ""))).resolves.toEqual({
      error: "Enter a valid login email or identifier and password.",
    });
    expect(signInMock).not.toHaveBeenCalled();
  });

  it("maps invalid credentials", async () => {
    const error = new Error("bad credentials") as Error & { name: string };
    error.name = "CredentialsSignin";
    signInMock.mockRejectedValue(error);
    await expect(loginAction({}, loginForm())).resolves.toEqual({ error: "Invalid email or password." });
  });

  it("maps Auth.js CredentialsSignin when Webpack preserves type/code instead of name", async () => {
    const error = Object.assign(new Error("Read more at https://errors.authjs.dev#credentialssignin"), {
      name: "r",
      type: "CredentialsSignin",
      code: "credentials",
    });
    signInMock.mockRejectedValue(error);
    await expect(loginAction({}, loginForm())).resolves.toEqual({ error: "Invalid email or password." });
  });

  it("maps database outages", async () => {
    signInMock.mockRejectedValue(new DatabaseUnavailableError());
    const result = await loginAction({}, loginForm());
    expect(result.error).toMatch(/temporarily unavailable/i);
  });

  it("maps rate limiting", async () => {
    signInMock.mockRejectedValue(new LoginRateLimitError());
    const result = await loginAction({}, loginForm());
    expect(result.error).toMatch(/too many failed attempts/i);
  });

  it("maps out-of-date database schema errors", async () => {
    signInMock.mockRejectedValue(Object.assign(new Error("The table does not exist"), { code: "P2021" }));
    const result = await loginAction({}, loginForm());
    expect(result.error).toMatch(/schema is out of date/i);
  });

  it("rethrows Next.js redirects", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/dashboard;307",
    });
    signInMock.mockRejectedValue(redirect);
    await expect(loginAction({}, loginForm())).rejects.toBe(redirect);
  });

  it("returns a generic message for unexpected failures", async () => {
    signInMock.mockRejectedValue(new Error("boom"));
    const result = await loginAction({}, loginForm());
    expect(result.error).toMatch(/server error/i);
  });
});
