"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-guard";
import { getActionIp } from "@/lib/request-ip";
import { checkWriteRateLimit } from "@/lib/rate-limit";
import {
  assertTenantWritable,
  resolveTenantControlScopeKey,
  TenantWriteBlockedError,
} from "@/lib/platform-control";
import {
  parseCsvImportRows,
  parseXlsxImportBuffer,
  type ImportPreviewResult,
  type ParsedImportPayload,
} from "@/lib/bulk-import";
import {
  executeBulkImport,
  previewBulkImport,
  type BulkImportExecuteResult,
  type ConfirmBulkImportInput,
} from "@/lib/services/bulk-import";
import { isNextRedirectError, toSafeErrorMessage } from "@/lib/errors";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

function emptyPreviewWithError(message: string): ImportPreviewResult {
  return {
    ok: false,
    fileErrors: [message],
    loans: [],
    payments: [],
    summary: {
      totalLoans: 0,
      validLoans: 0,
      errorLoans: 0,
      duplicateLoanWarnings: 0,
      totalPayments: 0,
      validPayments: 0,
      errorPayments: 0,
      duplicatePaymentWarnings: 0,
      newCustomersCount: 0,
      existingCustomersCount: 0,
    },
  };
}

function mergeParsedPayloads(a: ParsedImportPayload, b: ParsedImportPayload): ParsedImportPayload {
  return {
    loans: [...a.loans, ...b.loans],
    payments: [...a.payments, ...b.payments],
    fileErrors: [...a.fileErrors, ...b.fileErrors],
  };
}

export async function previewBulkImportAction(formData: FormData): Promise<ImportPreviewResult> {
  try {
    await requireAdmin();

    const primaryFile = formData.get("file");
    const paymentsFile = formData.get("paymentsFile");

    if (!(primaryFile instanceof File) || primaryFile.size === 0) {
      return emptyPreviewWithError("Select an Excel (.xlsx) or CSV (.csv) file to preview.");
    }
    if (primaryFile.size > MAX_UPLOAD_BYTES) {
      return emptyPreviewWithError("File is too large. Maximum supported size is 5 MB.");
    }

    const primaryName = primaryFile.name.toLowerCase();
    let parsed: ParsedImportPayload;

    if (primaryName.endsWith(".xlsx") || primaryName.endsWith(".xlsm")) {
      const buf = await primaryFile.arrayBuffer();
      parsed = await parseXlsxImportBuffer(buf);
    } else if (primaryName.endsWith(".csv")) {
      const text = await primaryFile.text();
      parsed = parseCsvImportRows(text);
    } else {
      return emptyPreviewWithError("Unsupported file format. Please upload an .xlsx or .csv file.");
    }

    if (paymentsFile instanceof File && paymentsFile.size > 0) {
      if (paymentsFile.size > MAX_UPLOAD_BYTES) {
        return emptyPreviewWithError("Payments file is too large. Maximum supported size is 5 MB.");
      }
      const payName = paymentsFile.name.toLowerCase();
      if (payName.endsWith(".csv")) {
        const payText = await paymentsFile.text();
        parsed = mergeParsedPayloads(parsed, parseCsvImportRows(payText, "PAYMENTS"));
      } else if (payName.endsWith(".xlsx") || payName.endsWith(".xlsm")) {
        const payBuf = await paymentsFile.arrayBuffer();
        parsed = mergeParsedPayloads(parsed, await parseXlsxImportBuffer(payBuf));
      } else {
        return emptyPreviewWithError("Payments file must be .csv or .xlsx.");
      }
    }

    return await previewBulkImport(parsed);
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    return emptyPreviewWithError(
      toSafeErrorMessage(error, "Could not parse the uploaded file. Please verify it matches the template."),
    );
  }
}

export async function confirmBulkImportAction(input: ConfirmBulkImportInput): Promise<BulkImportExecuteResult> {
  try {
    const admin = await requireAdmin();
    const ip = await getActionIp();
    if (checkWriteRateLimit("tenant-write", admin.id, ip).limited) {
      return { ok: false, message: "Too many requests. Please wait a moment and try again." };
    }
    try {
      await assertTenantWritable(resolveTenantControlScopeKey(admin));
    } catch (err) {
      if (err instanceof TenantWriteBlockedError) {
        return { ok: false, message: err.message };
      }
      throw err;
    }

    const result = await executeBulkImport(input, admin.id, ip);
    if (!result.ok) return result;

    revalidatePath("/dashboard");
    revalidatePath("/customers");
    revalidatePath("/loans");
    revalidatePath("/payments");
    revalidatePath("/collections");
    revalidatePath("/collections/today");
    revalidatePath("/collections/overdue");
    revalidatePath("/collections/upcoming");
    revalidatePath("/settings");
    revalidatePath("/settings/entries");

    return result;
  } catch (error) {
    if (isNextRedirectError(error)) throw error;
    return {
      ok: false,
      message: toSafeErrorMessage(error, "Bulk import failed. No records were saved; please fix any errors and retry."),
    };
  }
}
