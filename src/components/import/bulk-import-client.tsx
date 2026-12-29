"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  Loader2,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatINR } from "@/lib/money";
import { formatDateISO } from "@/lib/dates";
import type { ImportPreviewResult } from "@/lib/bulk-import";
import type { BulkImportExecuteResult } from "@/lib/services/bulk-import";
import { confirmBulkImportAction, previewBulkImportAction } from "@/app/actions/import";

export function BulkImportClient() {
  const router = useRouter();
  const [primaryFile, setPrimaryFile] = React.useState<File | null>(null);
  const [paymentsFile, setPaymentsFile] = React.useState<File | null>(null);
  const [parsing, setParsing] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [preview, setPreview] = React.useState<ImportPreviewResult | null>(null);
  const [skipDuplicateLoans, setSkipDuplicateLoans] = React.useState(true);
  const [activeTab, setActiveTab] = React.useState<"loans" | "payments">("loans");
  const [result, setResult] = React.useState<Extract<BulkImportExecuteResult, { ok: true }> | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const payFileInputRef = React.useRef<HTMLInputElement | null>(null);

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    if (!primaryFile) {
      toast.error("Please choose an Excel (.xlsx) or CSV (.csv) file first.");
      return;
    }
    setParsing(true);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("file", primaryFile);
      if (paymentsFile) {
        fd.append("paymentsFile", paymentsFile);
      }
      const nextPreview = await previewBulkImportAction(fd);
      setPreview(nextPreview);
      if (nextPreview.loans.length === 0 && nextPreview.payments.length > 0) {
        setActiveTab("payments");
      } else {
        setActiveTab("loans");
      }
      if (!nextPreview.ok) {
        toast.error("Validation found issues. Review the preview table below.");
      } else {
        toast.success("File validated. Review the preview and click Confirm Import.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not parse the uploaded file.");
    } finally {
      setParsing(false);
    }
  }

  async function handleConfirmImport() {
    if (!preview || !preview.ok || importing) return;
    setImporting(true);
    try {
      const res = await confirmBulkImportAction({
        skipDuplicateLoans,
        loans: preview.loans.map((l) => ({
          rowNumber: l.rowNumber,
          customerName: l.customerName,
          phone: l.normalizedPhone ?? l.phone,
          category: l.category,
          frequency: l.frequency,
          amount: l.amount,
          installmentAmount: l.installmentAmount,
          installmentCount: l.installmentCount,
          startDate: l.startDate,
          firstDueDate: l.firstDueDate,
          deductionAmount: l.deductionAmount,
          interestRate: l.interestRate,
          interestType: l.interestType,
          notes: l.notes,
        })),
        payments: preview.payments.map((p) => ({
          rowNumber: p.rowNumber,
          customerName: p.customerName,
          phone: p.normalizedPhone ?? p.phone,
          paidDate: p.paidDate,
          amount: p.amount,
          mode: p.mode,
          notes: p.notes,
          targetBatchLoanRowNumber: p.targetBatchLoanRowNumber,
          targetExistingLoanId: p.targetExistingLoanId,
        })),
      });

      if (!res.ok) {
        toast.error(res.message);
        return;
      }

      setResult(res);
      toast.success(
        `Imported ${res.loansCreated} loan(s) and ${res.paymentsRecorded} payment(s) successfully.`,
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk import failed.");
    } finally {
      setImporting(false);
    }
  }

  function handleReset() {
    setPrimaryFile(null);
    setPaymentsFile(null);
    setPreview(null);
    setResult(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (payFileInputRef.current) payFileInputRef.current.value = "";
  }

  const hasAnyRows = Boolean(preview && (preview.loans.length > 0 || preview.payments.length > 0));
  const hasDuplicates = Boolean(
    preview && (preview.summary.duplicateLoanWarnings > 0 || preview.summary.duplicatePaymentWarnings > 0),
  );

  return (
    <div className="space-y-5">
      {/* Step 1: Download Sample Template */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Download className="h-4 w-4 text-primary" /> 1. Download Sample Template
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Prepare your historical notebook data using our template with two sheets/sections: <strong>Loans</strong> and{" "}
            <strong>Payments</strong>. Dates should be formatted as <code className="rounded bg-muted px-1">YYYY-MM-DD</code>{" "}
            (or <code className="rounded bg-muted px-1">DD/MM/YYYY</code>).
          </p>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-2">
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <a href="/api/import/template?format=xlsx" download="gs_finance_clean_import_template.xlsx">
                <FileSpreadsheet className="h-4 w-4 text-emerald-700 dark:text-emerald-400" /> Download Excel Template (.xlsx)
              </a>
            </Button>
            <Button asChild variant="outline" size="sm">
              <a href="/api/import/template?format=csv" download="bulk-import-template.csv">
                <Download className="h-4 w-4" /> Download CSV Template (.csv)
              </a>
            </Button>
          </div>
          <div className="grid gap-3 text-xs text-muted-foreground sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="font-semibold text-foreground">Loans sheets (Thavanai / Monthly Vatti / Run Vati or Loans)</p>
              <p className="mt-1 font-mono text-[11px]">
                Customer Name, Mobile, Loan Amount, Amount Given in Hand, Frequency, Due Amount, Total Dues, Start Date,
                Interest Rate %, Monthly/Weekly Interest Amount
              </p>
              <p className="mt-1">
                Upfront deduction is calculated automatically as <code>Loan Amount − Amount Given in Hand</code>.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <p className="font-semibold text-foreground">Payments sheet / section columns</p>
              <p className="mt-1 font-mono text-[11px]">Customer Name, Mobile, Paid Date, Amount Paid, Mode</p>
              <p className="mt-1">
                Mode: <code>CASH</code>, <code>UPI</code>, <code>BANK_TRANSFER</code>, <code>OTHER</code>. Payments are
                automatically applied in chronological order (FIFO).
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Step 2: Upload File */}
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileUp className="h-4 w-4 text-primary" /> 2. Upload Workbook or CSV
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Upload a single <code>.xlsx</code> workbook (with Loans &amp; Payments sheets), a 2-section <code>.csv</code>,
            or separate Loans and Payments CSV files.
          </p>
        </CardHeader>
        <CardContent className="p-4 pt-2">
          <form onSubmit={handlePreview} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="bulk-primary-file" className="block text-xs font-medium text-foreground">
                  Workbook (.xlsx) or Loans/Combined CSV (.csv) <span className="text-rose-600">*</span>
                </label>
                <Input
                  ref={fileInputRef}
                  id="bulk-primary-file"
                  type="file"
                  accept=".xlsx,.xlsm,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  onChange={(e) => {
                    setPrimaryFile(e.target.files?.[0] ?? null);
                    setPreview(null);
                    setResult(null);
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="bulk-payments-file" className="block text-xs font-medium text-foreground">
                  Separate Payments CSV (optional)
                </label>
                <Input
                  ref={payFileInputRef}
                  id="bulk-payments-file"
                  type="file"
                  accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(e) => {
                    setPaymentsFile(e.target.files?.[0] ?? null);
                    setPreview(null);
                    setResult(null);
                  }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={!primaryFile || parsing || importing}>
                {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {parsing ? "Parsing & validating…" : "Preview & Validate"}
              </Button>
              {preview || primaryFile ? (
                <Button type="button" variant="ghost" onClick={handleReset} disabled={parsing || importing}>
                  Reset
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Completion Result */}
      {result ? (
        <Card className="border-emerald-300 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30">
          <CardContent className="space-y-3 p-4">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                  Bulk Import Completed (Batch #{result.batchId})
                </p>
                <p className="text-xs text-emerald-800 dark:text-emerald-300">
                  Created <strong>{result.customersCreated}</strong> new customer(s) (matched{" "}
                  <strong>{result.customersMatched}</strong> existing), created <strong>{result.loansCreated}</strong>{" "}
                  loan(s)
                  {result.skippedDuplicateLoans > 0
                    ? ` (skipped ${result.skippedDuplicateLoans} duplicate active loan(s))`
                    : ""}
                  , and recorded <strong>{result.paymentsRecorded}</strong> payment(s)
                  {result.skippedDuplicatePayments > 0
                    ? ` (skipped ${result.skippedDuplicatePayments} duplicate payment(s))`
                    : ""}
                  .{" "}
                  {result.loansCompleted > 0
                    ? `${result.loansCompleted} loan(s) automatically reached Completed status.`
                    : ""}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href="/loans">View Loans</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/customers">View Customers</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/payments">View Payments</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Step 3: Preview & Confirm */}
      {preview ? (
        <div className="space-y-4">
          {preview.fileErrors.length > 0 ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300"
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <XCircle className="h-4 w-4" /> File Errors
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {preview.fileErrors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card className="p-3.5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Customers</p>
              <p className="num mt-1 text-lg font-semibold">
                {preview.summary.newCustomersCount} new · {preview.summary.existingCustomersCount} existing
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Loans</p>
              <p className="num mt-1 text-lg font-semibold">
                {preview.summary.validLoans} / {preview.summary.totalLoans} valid
              </p>
              {preview.summary.errorLoans > 0 ? (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {preview.summary.errorLoans} row error(s)
                </p>
              ) : null}
            </Card>
            <Card className="p-3.5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Payments</p>
              <p className="num mt-1 text-lg font-semibold">
                {preview.summary.validPayments} / {preview.summary.totalPayments} valid
              </p>
              {preview.summary.errorPayments > 0 ? (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {preview.summary.errorPayments} row error(s)
                </p>
              ) : null}
            </Card>
            <Card className="p-3.5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Duplicate Warnings</p>
              <p className="num mt-1 text-lg font-semibold text-amber-700 dark:text-amber-400">
                {preview.summary.duplicateLoanWarnings + preview.summary.duplicatePaymentWarnings}
              </p>
            </Card>
          </div>

          {/* Preview Tabs */}
          {hasAnyRows ? (
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 border-b border-border p-4">
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={activeTab === "loans" ? "default" : "outline"}
                    onClick={() => setActiveTab("loans")}
                  >
                    Loans ({preview.loans.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={activeTab === "payments" ? "default" : "outline"}
                    onClick={() => setActiveTab("payments")}
                  >
                    Payments ({preview.payments.length})
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {hasDuplicates ? (
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        type="checkbox"
                        checked={skipDuplicateLoans}
                        onChange={(e) => setSkipDuplicateLoans(e.target.checked)}
                        className="h-4 w-4 rounded border-border accent-primary"
                      />
                      Skip duplicate active loans &amp; matching payments
                    </label>
                  ) : null}

                  <Button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={!preview.ok || importing || Boolean(result)}
                  >
                    {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                    {importing ? "Importing…" : "Confirm Import"}
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="p-0">
                {!preview.ok ? (
                  <div className="border-b border-rose-200 bg-rose-50/70 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
                    Fix all highlighted row errors in your Excel/CSV file and re-upload before importing.
                  </div>
                ) : hasDuplicates && !skipDuplicateLoans ? (
                  <div className="border-b border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                    Duplicate active loans detected. Because &ldquo;Skip duplicate active loans&rdquo; is unchecked,
                    importing will abort if a matching active loan already exists.
                  </div>
                ) : null}

                {activeTab === "loans" ? (
                  preview.loans.length === 0 ? (
                    <p className="p-6 text-center text-sm text-muted-foreground">No loan rows in this upload.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-220 text-xs">
                        <thead className="border-b border-border bg-muted/40 uppercase tracking-wide text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2.5 text-left">Row</th>
                            <th className="px-3 py-2.5 text-left">Customer</th>
                            <th className="px-3 py-2.5 text-left">Phone</th>
                            <th className="px-3 py-2.5 text-left">Type / Freq</th>
                            <th className="px-3 py-2.5 text-right">Amount</th>
                            <th className="px-3 py-2.5 text-right">Installment</th>
                            <th className="px-3 py-2.5 text-left">Start Date</th>
                            <th className="px-3 py-2.5 text-left">Status / Validation</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {preview.loans.map((row) => (
                            <tr
                              key={row.rowNumber}
                              className={
                                row.errors.length > 0
                                  ? "bg-rose-50/60 dark:bg-rose-950/20"
                                  : row.warnings.length > 0
                                    ? "bg-amber-50/50 dark:bg-amber-950/15"
                                    : undefined
                              }
                            >
                              <td className="num px-3 py-2.5 text-muted-foreground">
                                {row.sheetName ? `${row.sheetName} #${row.sheetRowNumber ?? row.rowNumber}` : `#${row.rowNumber}`}
                              </td>
                              <td className="px-3 py-2.5">
                                <p className="font-semibold text-foreground">{row.customerName || "—"}</p>
                                <Badge variant={row.customerMatchStatus === "EXISTING" ? "secondary" : "outline"} className="mt-0.5 text-[10px]">
                                  {row.customerMatchStatus === "EXISTING"
                                    ? `Existing (${row.matchedCustomerCode})`
                                    : "New customer"}
                                </Badge>
                              </td>
                              <td className="num px-3 py-2.5">{row.normalizedPhone ?? row.phone ?? "—"}</td>
                              <td className="px-3 py-2.5">
                                {row.category} · {row.frequency}
                                {row.category === "THAVANAI" && row.computedInstallmentCount > 0 ? (
                                  <p className="text-muted-foreground">{row.computedInstallmentCount} installments</p>
                                ) : row.interestRate ? (
                                  <p className="text-muted-foreground">{row.interestRate}% interest</p>
                                ) : null}
                              </td>
                              <td className="num px-3 py-2.5 text-right font-medium">
                                {/^\d+(\.\d+)?$/.test(row.amount) ? formatINR(row.amount) : row.amount}
                                {Number(row.deductionAmount) > 0 && /^\d+(\.\d+)?$/.test(row.amount) ? (
                                  <p className="text-[11px] font-normal text-muted-foreground">
                                    Given {formatINR(Number(row.amount) - Number(row.deductionAmount))} · Ded{" "}
                                    {formatINR(row.deductionAmount)}
                                  </p>
                                ) : null}
                              </td>
                              <td className="num px-3 py-2.5 text-right">
                                {row.category === "THAVANAI"
                                  ? /^\d+(\.\d+)?$/.test(row.installmentAmount)
                                    ? formatINR(row.installmentAmount)
                                    : row.installmentAmount
                                  : row.interestRate
                                    ? `${row.interestRate}%`
                                    : "—"}
                              </td>
                              <td className="px-3 py-2.5">
                                {/^\d{4}-\d{2}-\d{2}$/.test(row.startDate) ? formatDateISO(row.startDate) : row.startDate}
                              </td>
                              <td className="px-3 py-2.5">
                                {row.errors.length > 0 ? (
                                  <div className="space-y-0.5 text-rose-700 dark:text-rose-400">
                                    {row.errors.map((err, i) => (
                                      <p key={i} className="flex items-start gap-1">
                                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {err}
                                      </p>
                                    ))}
                                  </div>
                                ) : row.warnings.length > 0 ? (
                                  <div className="space-y-0.5 text-amber-800 dark:text-amber-300">
                                    {row.warnings.map((w, i) => (
                                      <p key={i} className="flex items-start gap-1">
                                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
                                      </p>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                ) : preview.payments.length === 0 ? (
                  <p className="p-6 text-center text-sm text-muted-foreground">No payment rows in this upload.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-205 text-xs">
                      <thead className="border-b border-border bg-muted/40 uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2.5 text-left">Row</th>
                          <th className="px-3 py-2.5 text-left">Customer</th>
                          <th className="px-3 py-2.5 text-left">Phone</th>
                          <th className="px-3 py-2.5 text-left">Target Loan</th>
                          <th className="px-3 py-2.5 text-left">Paid Date</th>
                          <th className="px-3 py-2.5 text-right">Amount</th>
                          <th className="px-3 py-2.5 text-left">Mode</th>
                          <th className="px-3 py-2.5 text-left">Status / Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {preview.payments.map((row) => (
                          <tr
                            key={row.rowNumber}
                            className={
                              row.errors.length > 0
                                ? "bg-rose-50/60 dark:bg-rose-950/20"
                                : row.warnings.length > 0
                                  ? "bg-amber-50/50 dark:bg-amber-950/15"
                                  : undefined
                            }
                          >
                            <td className="num px-3 py-2.5 text-muted-foreground">#{row.rowNumber}</td>
                            <td className="px-3 py-2.5 font-semibold text-foreground">{row.customerName || "—"}</td>
                            <td className="num px-3 py-2.5">{row.normalizedPhone ?? (row.phone || "—")}</td>
                            <td className="px-3 py-2.5 text-muted-foreground">{row.targetLoanLabel}</td>
                            <td className="px-3 py-2.5">
                              {/^\d{4}-\d{2}-\d{2}$/.test(row.paidDate) ? formatDateISO(row.paidDate) : row.paidDate}
                            </td>
                            <td className="num px-3 py-2.5 text-right font-medium">
                              {/^\d+(\.\d+)?$/.test(row.amount) ? formatINR(row.amount) : row.amount}
                            </td>
                            <td className="px-3 py-2.5">{row.mode}</td>
                            <td className="px-3 py-2.5">
                              {row.errors.length > 0 ? (
                                <div className="space-y-0.5 text-rose-700 dark:text-rose-400">
                                  {row.errors.map((err, i) => (
                                    <p key={i} className="flex items-start gap-1">
                                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {err}
                                    </p>
                                  ))}
                                </div>
                              ) : row.warnings.length > 0 ? (
                                <div className="space-y-0.5 text-amber-800 dark:text-amber-300">
                                  {row.warnings.map((w, i) => (
                                    <p key={i} className="flex items-start gap-1">
                                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
                                    </p>
                                  ))}
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
