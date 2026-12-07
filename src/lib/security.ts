import { NextResponse } from "next/server";

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SCRIPT_BLOCK_RE = /<script\b[^>]*>[\s\S]*?<\/script>/gi;
const STYLE_BLOCK_RE = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
const HTML_TAG_RE = /<\/?[a-zA-Z!][^>]*>/g;
const DANGEROUS_URI_RE = /\b(?:javascript|vbscript)\s*:|data\s*:\s*text\/html/gi;

/**
 * Strips HTML/script tags, dangerous URI schemes, and ASCII control characters from
 * plain-text user input while preserving normal punctuation and whitespace.
 */
export function sanitizeText(input: string): string {
  return input
    .replace(CONTROL_CHARS_RE, "")
    .replace(SCRIPT_BLOCK_RE, "")
    .replace(STYLE_BLOCK_RE, "")
    .replace(HTML_TAG_RE, "")
    .replace(DANGEROUS_URI_RE, "")
    .trim();
}

/**
 * Validates that a post-login or middleware redirect target is strictly a relative
 * internal path starting with a single `/` (blocking protocol-relative `//evil.com`,
 * backslashes, control characters, and external URLs).
 */
export function sanitizeRedirectPath(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001F\u007F\\]/.test(trimmed)) return fallback;

  try {
    const base = "http://localhost";
    const parsed = new URL(trimmed, base);
    if (parsed.origin !== base) return fallback;
    if (!parsed.pathname.startsWith("/")) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function tryOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "null") return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin.toLowerCase();
  } catch {
    return null;
  }
}

function collectAllowedOrigins(requestUrl: string, headers: Headers): Set<string> {
  const allowed = new Set<string>();

  const reqOrigin = tryOrigin(requestUrl);
  if (reqOrigin) allowed.add(reqOrigin);

  const forwardedHost = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || headers.get("host")?.split(",")[0]?.trim();
  const proto =
    headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (reqOrigin?.startsWith("https://") ? "https" : "http");

  if (host && !/[\s/@\\]/.test(host)) {
    const hostOrigin = tryOrigin(`${proto}://${host}`);
    if (hostOrigin) allowed.add(hostOrigin);
  }

  for (const envUrl of [process.env.NEXTAUTH_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    const envOrigin = tryOrigin(envUrl);
    if (envOrigin) allowed.add(envOrigin);
  }

  return allowed;
}

/**
 * Enforces strict same-origin checks on state-changing HTTP requests (`POST`, `PUT`,
 * `PATCH`, `DELETE`) and rejects cross-site/cross-origin requests with 403 Forbidden.
 */
export function verifySameOriginRequest(request: {
  method: string;
  url: string;
  headers: Headers;
}): { ok: true } | { ok: false; reason: string } {
  const method = request.method.toUpperCase();
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  const originHeader = request.headers.get("origin");
  const refererHeader = request.headers.get("referer");
  const allowedOrigins = collectAllowedOrigins(request.url, request.headers);

  if (method === "OPTIONS") {
    if (originHeader !== null) {
      const origin = tryOrigin(originHeader);
      if (!origin || !allowedOrigins.has(origin)) {
        return { ok: false, reason: "Cross-origin preflight blocked" };
      }
    }
    return { ok: true };
  }

  if (!STATE_CHANGING_METHODS.has(method)) {
    return { ok: true };
  }

  if (fetchSite === "cross-site") {
    return { ok: false, reason: "Cross-site state-changing request blocked" };
  }

  if (originHeader !== null) {
    const origin = tryOrigin(originHeader);
    if (!origin || !allowedOrigins.has(origin)) {
      return { ok: false, reason: "Cross-origin request blocked" };
    }
    return { ok: true };
  }

  if (refererHeader !== null) {
    const refererOrigin = tryOrigin(refererHeader);
    if (!refererOrigin || !allowedOrigins.has(refererOrigin)) {
      return { ok: false, reason: "Cross-origin referer blocked" };
    }
    return { ok: true };
  }

  return { ok: true };
}

export function forbiddenCrossOriginResponse(): NextResponse {
  return NextResponse.json(
    { error: "Forbidden: cross-origin request blocked." },
    { status: 403, headers: { "Cache-Control": "no-store", Vary: "Origin" } },
  );
}

const MAX_RATE_LIMIT_KEYS = 2000;
const globalForRateLimits = globalThis as unknown as {
  slidingWindowBuckets?: Map<string, number[]>;
};

function getBucketStore(): Map<string, number[]> {
  if (!globalForRateLimits.slidingWindowBuckets) {
    globalForRateLimits.slidingWindowBuckets = new Map<string, number[]>();
  }
  return globalForRateLimits.slidingWindowBuckets;
}

export interface SlidingWindowResult {
  limited: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Bounded in-memory sliding-window rate limiter keyed by `<bucket>:<identifier>`.
 */
export function checkSlidingWindowRateLimit(
  bucket: string,
  identifier: string | null | undefined,
  maxAttempts: number,
  windowMs: number,
  options?: { consume?: boolean; now?: number },
): SlidingWindowResult {
  const store = getBucketStore();
  const now = options?.now ?? Date.now();
  const consume = options?.consume ?? true;
  const cutoff = now - windowMs;
  const normalizedId = identifier?.trim().toLowerCase() || "unknown";
  const compositeKey = `${bucket}:${normalizedId}`;

  const existing = store.get(compositeKey) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= maxAttempts) {
    store.set(compositeKey, active);
    const oldest = active[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { limited: true, remaining: 0, retryAfterSeconds };
  }

  if (consume) {
    active.push(now);
  }

  if (active.length > 0) {
    if (store.size >= MAX_RATE_LIMIT_KEYS && !store.has(compositeKey)) {
      for (const [k, timestamps] of store.entries()) {
        if (timestamps.every((ts) => ts <= cutoff)) {
          store.delete(k);
        }
      }
      if (store.size >= MAX_RATE_LIMIT_KEYS) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) store.delete(oldestKey);
      }
    }
    store.set(compositeKey, active);
  } else {
    store.delete(compositeKey);
  }

  return {
    limited: false,
    remaining: Math.max(0, maxAttempts - active.length),
    retryAfterSeconds: 0,
  };
}

export function resetSlidingWindowRateLimits(bucketPrefix?: string): void {
  const store = getBucketStore();
  if (!bucketPrefix) {
    store.clear();
    return;
  }
  const prefix = `${bucketPrefix}:`;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}
