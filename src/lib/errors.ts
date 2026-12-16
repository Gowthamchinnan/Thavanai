export class DatabaseUnavailableError extends Error {
  constructor(message = "Database temporarily unavailable.", cause?: unknown) {
    super(message);
    this.name = "DatabaseUnavailableError";
    if (cause !== undefined) this.cause = cause;
  }
}

export class DemoUnavailableError extends Error {
  constructor(message = "Demo session is unavailable or expired.", cause?: unknown) {
    super(message);
    this.name = "DemoUnavailableError";
    if (cause !== undefined) this.cause = cause;
  }
}

export class TenantUnavailableError extends Error {
  constructor(message = "Business workspace is currently unavailable or suspended.", cause?: unknown) {
    super(message);
    this.name = "TenantUnavailableError";
    if (cause !== undefined) this.cause = cause;
  }
}

export class ControlDatabaseUnavailableError extends Error {
  constructor(message = "Platform control database is unavailable.", cause?: unknown) {
    super(message);
    this.name = "ControlDatabaseUnavailableError";
    if (cause !== undefined) this.cause = cause;
  }
}

export class FeatureDisabledError extends Error {
  constructor(message = "This loan category is currently disabled for your business.") {
    super(message);
    this.name = "FeatureDisabledError";
  }
}

export class LoginRateLimitError extends Error {
  constructor(message = "Too many failed attempts.") {
    super(message);
    this.name = "LoginRateLimitError";
  }
}

const TRANSIENT_DB_CODES = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
  "P2037",
  "08000",
  "08003",
  "08006",
  "53300",
  "57P01",
  "57P02",
  "57P03",
]);
const TRANSACTION_CONFLICT_CODES = new Set(["P2034", "40001", "40P01"]);
const TRANSACTION_CONFLICT_MESSAGE =
  /write conflict or a deadlock|could not serialize access|deadlock detected/i;
const WS_CONNECTION_ERROR_CODE = "WS_CONNECTION_ERROR";
const DB_UNAVAILABLE_CODES = new Set([...TRANSIENT_DB_CODES, "P2028"]);

/**
 * WebSocket failures (e.g. from the Neon serverless driver) arrive as an
 * `ErrorEvent`, which is not an `Error`. Detect them so they are treated as
 * transient connection errors instead of `"[object ErrorEvent]"`.
 */
function isWebSocketErrorEvent(error: unknown): boolean {
  if (typeof error !== "object" || error === null || error instanceof Error) return false;
  if (Object.prototype.toString.call(error) === "[object ErrorEvent]") return true;
  return (error as { type?: unknown }).type === "error";
}

const TRANSIENT_DB_MESSAGE =
  /can'?t reach database server|server has closed the connection|connection (?:refused|reset|closed|timed out|terminated)|timed out fetching a new connection|timed out during query execution|too many connections|remaining connection slots|database system is starting up|terminating connection due to administrator command|engine is not yet connected|socket hang up|client network socket disconnected|unexpected eof|closed in the middle of processing|kind:\s*(?:Closed|ConnectionClosed)|ECONNRESET|ECONNABORTED|EPIPE|ETIMEDOUT|ENOTFOUND|EAI_AGAIN/i;

const BENIGN_CONNECTION_CLOSE_MESSAGE =
  /kind:\s*(?:Closed|ConnectionClosed)|connection (?:closed|reset)|server has closed the connection|ECONNRESET/i;

/**
 * True for expected idle-connection closes (Neon serverless drops idle sockets).
 * These are retried/classified as transient and are not worth logging as errors.
 */
export function isBenignConnectionCloseMessage(message: string): boolean {
  return BENIGN_CONNECTION_CLOSE_MESSAGE.test(message);
}

function walkErrorChain(
  error: unknown,
  predicate: (error: Error & { code?: unknown }) => boolean,
  seen = new Set<unknown>(),
  depth = 0,
): boolean {
  if (error === null || error === undefined || depth > 8) return false;
  if (seen.has(error)) return false;
  seen.add(error);

  if (error instanceof Error) {
    if (predicate(error as Error & { code?: unknown })) return true;
  } else if (typeof error === "object") {
    // Non-Error failures (e.g. WebSocket ErrorEvent) can still describe a
    // connection problem, so let predicates inspect them too.
    if (predicate(error as Error & { code?: unknown })) return true;
  }

  if (typeof error !== "object") return false;

  const candidate = error as { cause?: unknown; err?: unknown; error?: unknown };
  if (candidate.cause !== undefined && walkErrorChain(candidate.cause, predicate, seen, depth + 1)) return true;
  if (candidate.err !== undefined && walkErrorChain(candidate.err, predicate, seen, depth + 1)) return true;
  if (candidate.error !== undefined && walkErrorChain(candidate.error, predicate, seen, depth + 1)) return true;
  return false;
}

export function isTransientDbError(error: unknown): boolean {
  return walkErrorChain(error, (candidate) => {
    if (isWebSocketErrorEvent(candidate)) return true;
    const code = typeof candidate.code === "string" ? candidate.code : undefined;
    if (code && TRANSIENT_DB_CODES.has(code)) return true;
    if (candidate.name === "PrismaClientInitializationError" || candidate.name === "PrismaClientRustPanicError") {
      return true;
    }
    return TRANSIENT_DB_MESSAGE.test(candidate.message ?? "");
  });
}

export function isRetryableTransactionConflictError(error: unknown): boolean {
  return walkErrorChain(error, (candidate) => {
    const code = typeof candidate.code === "string" ? candidate.code : undefined;
    if (code && TRANSACTION_CONFLICT_CODES.has(code)) return true;
    return TRANSACTION_CONFLICT_MESSAGE.test(candidate.message ?? "");
  });
}

export function isDatabaseUnavailableError(error: unknown): boolean {
  if (error instanceof DatabaseUnavailableError) return true;
  return walkErrorChain(error, (candidate) => {
    if (isWebSocketErrorEvent(candidate)) return true;
    const code = typeof candidate.code === "string" ? candidate.code : undefined;
    if (code && DB_UNAVAILABLE_CODES.has(code)) return true;
    if (candidate.name === "PrismaClientInitializationError" || candidate.name === "PrismaClientRustPanicError") {
      return true;
    }
    return TRANSIENT_DB_MESSAGE.test(candidate.message ?? "");
  });
}

export function isDemoUnavailableError(error: unknown): boolean {
  if (error instanceof DemoUnavailableError) return true;
  return walkErrorChain(error, (candidate) => candidate.name === "DemoUnavailableError");
}

export function isTenantUnavailableError(error: unknown): boolean {
  if (error instanceof TenantUnavailableError) return true;
  return walkErrorChain(error, (candidate) => candidate.name === "TenantUnavailableError");
}

export function isControlDatabaseUnavailableError(error: unknown): boolean {
  if (error instanceof ControlDatabaseUnavailableError) return true;
  return walkErrorChain(error, (candidate) => candidate.name === "ControlDatabaseUnavailableError");
}

/**
 * True when the error indicates the demo schema/table no longer exists, which
 * happens when the demo session expired and its schema was cleaned up.
 */
export function isDemoSchemaMissingError(error: unknown): boolean {
  const code = getErrorCode(error);
  if (code === "P2021" || code === "P2022") return true;
  return walkErrorChain(error, (candidate) => {
    const message = typeof candidate.message === "string" ? candidate.message : "";
    return /invalid schema|3F000|42P01|does not exist in the current database/i.test(message);
  });
}

export function isLoginRateLimitError(error: unknown): boolean {
  if (error instanceof LoginRateLimitError) return true;
  return walkErrorChain(error, (candidate) => candidate.name === "LoginRateLimitError");
}

export function getErrorCode(error: unknown): string | undefined {
  let found: string | undefined;
  walkErrorChain(error, (candidate) => {
    if (isWebSocketErrorEvent(candidate)) {
      found = WS_CONNECTION_ERROR_CODE;
      return true;
    }
    if (typeof candidate.code === "string" && candidate.code) {
      found = candidate.code;
      return true;
    }
    return false;
  });
  return found;
}

export function isNextRedirectError(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  if (typeof digest === "string" && (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_NOT_FOUND"))) {
    return true;
  }
  return error instanceof Error && (error.message.includes("NEXT_REDIRECT") || error.message.includes("NEXT_NOT_FOUND"));
}

function isSafeBusinessMessage(message: string): boolean {
  if (!message || message.length > 400) return false;
  if (/\n\s*at\s/.test(message)) return false;
  if (/prisma|postgres|database server|connection string|sqlstate|query engine|\bcolumn\b|\brelation\b/i.test(message)) {
    return false;
  }
  return true;
}

/**
 * Converts unknown server errors into short, user-safe messages. Raw Prisma and SQL
 * details are never returned to the browser.
 */
export function toSafeErrorMessage(error: unknown, fallback: string): string {
  if (isDemoUnavailableError(error)) {
    return "Demo session is unavailable or expired. Please start a new demo session.";
  }
  if (isTenantUnavailableError(error)) {
    return error instanceof Error && error.message ? error.message.slice(0, 200) : "Workspace unavailable or suspended.";
  }
  if (isControlDatabaseUnavailableError(error)) {
    return "Platform service is temporarily unavailable. Please try again.";
  }
  if (isDatabaseUnavailableError(error)) {
    return "Database is temporarily unavailable. Please try again in a moment.";
  }

  const code = getErrorCode(error);
  if (code === "P2002") return "A record with these details already exists.";
  if (code === "P2003") return "This record is linked to other data and cannot be changed right now.";
  if (code === "P2025") return "The record was not found. Refresh the page and try again.";
  if (code === "P2021" || code === "P2022") {
    return "The database schema is out of date. Please contact the administrator.";
  }
  if (code === "P2028") return "The operation timed out. Please try again.";
  if (code && /^P\d{4}$/.test(code)) return fallback;

  if (error instanceof FeatureDisabledError) {
    return error.message;
  }
  if (error instanceof Error) {
    const message = error.message.trim();
    if (error.name === "ServiceError" && message) return message.slice(0, 240);
    if (error.name === "FeatureDisabledError" && message) return message.slice(0, 240);
    if (error.name.startsWith("Prisma")) return fallback;
    if (isSafeBusinessMessage(message)) return message.slice(0, 240);
  }

  return fallback;
}

function createRequestId(): string {
  const cryptoObject = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (typeof cryptoObject?.randomUUID === "function") {
    return cryptoObject.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

export type ErrorCategory =
  | "database_unavailable"
  | "rate_limited"
  | "auth"
  | "validation"
  | "conflict"
  | "not_found"
  | "business_rule"
  | "internal";

export function classifyServerError(error: unknown): ErrorCategory {
  if (isDemoUnavailableError(error)) return "database_unavailable";
  if (isDatabaseUnavailableError(error)) return "database_unavailable";
  if (isLoginRateLimitError(error)) return "rate_limited";
  const candidate = error as { name?: unknown; type?: unknown; code?: unknown; message?: unknown } | null;
  const name = candidate?.name;
  if (
    name === "CredentialsSignin" ||
    name === "SignInError" ||
    candidate?.type === "CredentialsSignin" ||
    candidate?.code === "credentials" ||
    (typeof candidate?.message === "string" && candidate.message.includes("#credentialssignin"))
  ) {
    return "auth";
  }
  if (name === "ServiceError") return "business_rule";
  const code = getErrorCode(error);
  if (code === "P2002" || code === "P2003" || code === "P2034") return "conflict";
  if (code === "P2025") return "not_found";
  return "internal";
}

export function sanitizeLogMessage(message: string): string {
  return message
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[redacted-db-url]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted-token]")
    .replace(/((?:password|secret|token|api[_-]?key)\s*[=:]\s*)[^\s,;'"&]+/gi, "$1[redacted]");
}

function describeError(error: unknown): string {
  if (error instanceof Error) return sanitizeLogMessage(error.message);
  if (isWebSocketErrorEvent(error)) {
    const event = error as { message?: unknown; error?: unknown };
    const inner =
      event.error instanceof Error
        ? event.error.message
        : typeof event.message === "string" && event.message
          ? event.message
          : "";
    return sanitizeLogMessage(inner || "WebSocket connection error");
  }
  return sanitizeLogMessage(String(error));
}

/**
 * Logs a sanitized error server-side with category and correlation id.
 * Connection URLs are scrubbed so credentials are never emitted to logs.
 */
export function logServerError(context: string, error: unknown): string {
  const requestId = createRequestId();
  const category = classifyServerError(error);
  const code = getErrorCode(error);
  const summary = describeError(error);
  console.error(
    `[${context}] requestId=${requestId} category=${category}${code ? ` code=${code}` : ""} message=${summary}`,
  );
  return requestId;
}
