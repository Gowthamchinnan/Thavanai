import { createHash } from "node:crypto";

/** Computes a non-reversible fingerprint of passwordHash to invalidate stale JWT sessions on password reset. */
export function sessionFingerprint(passwordHash: string): string {
  return createHash("sha256").update(`session-epoch:${passwordHash}`).digest("hex").slice(0, 16);
}
