import { isNextRedirectError, logServerError, toSafeErrorMessage } from "@/lib/errors";
import { getDbContext } from "@/lib/db-context";
import { recordClientErrorSafe } from "@/lib/platform-control";

export type ActionResult =
  | { ok: true; message?: string; id?: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export function actionError(context: string, error: unknown, fallback: string): { ok: false; message: string } {
  if (isNextRedirectError(error)) throw error;
  logServerError(context, error);
  const ctx = getDbContext();
  if (ctx?.clientId) {
    const msg = error instanceof Error ? error.message : String(error);
    void recordClientErrorSafe(ctx.clientId, context, msg);
  }
  return { ok: false, message: toSafeErrorMessage(error, fallback) };
}

export function fieldErrorsFromZod(error: {
  flatten: () => { fieldErrors: Record<string, string[] | undefined> };
}): Record<string, string> {
  const flat = error.flatten().fieldErrors;
  const result: Record<string, string> = {};
  for (const [key, messages] of Object.entries(flat)) {
    if (messages && messages.length) result[key] = messages[0];
  }
  return result;
}
