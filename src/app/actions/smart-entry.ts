"use server";

import { requireAdmin } from "@/lib/auth-guard";
import { toSafeErrorMessage } from "@/lib/errors";
import { assertSmartVoiceEnabled } from "@/lib/services/feature-guard";
import { getSmartEntryContext, type SmartEntryContext } from "@/lib/services/smart-entry";

export type SmartEntryContextResult =
  | { ok: true; data: SmartEntryContext }
  | { ok: false; message: string };

/** Read-only customer/loan snapshot for the Smart Entry sheet. */
export async function getSmartEntryContextAction(): Promise<SmartEntryContextResult> {
  try {
    await requireAdmin();
    await assertSmartVoiceEnabled();
    return { ok: true, data: await getSmartEntryContext() };
  } catch (error) {
    return { ok: false, message: toSafeErrorMessage(error, "Could not load customers for smart entry.") };
  }
}
