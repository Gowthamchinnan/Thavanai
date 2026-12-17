"use client";

import * as React from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, SelectNative } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RoyalInlineSpinner } from "@/components/shared/royal-loader";
import { REPORT_TYPE_OPTIONS } from "@/lib/constants";

export function ReportDownloadForm({
  defaultFrom,
  defaultTo,
  reportOptions = REPORT_TYPE_OPTIONS,
}: {
  defaultFrom: string;
  defaultTo: string;
  reportOptions?: ReadonlyArray<{ value: string; label: string; description: string }>;
}) {
  const [type, setType] = React.useState<string>(reportOptions[0]?.value ?? "full-workbook");
  const [from, setFrom] = React.useState<string>(defaultFrom);
  const [to, setTo] = React.useState<string>(defaultTo);
  const [downloading, setDownloading] = React.useState(false);

  const needsRange = type !== "customers";
  const selected = reportOptions.find((report) => report.value === type);

  async function handleDownload(event: React.FormEvent) {
    event.preventDefault();
    if (downloading) return;
    setDownloading(true);
    try {
      const params = new URLSearchParams({ type });
      if (needsRange) {
        if (from) params.set("from", from);
        if (to) params.set("to", to);
      }
      const response = await fetch(`/api/reports/export?${params.toString()}`, {
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body?.error || "Could not generate report.");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? `gs-finance-${type}.xlsx`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("Excel report downloaded.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not generate report.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <form onSubmit={handleDownload} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="report-type">Report Type</Label>
        <SelectNative id="report-type" name="type" value={type} onChange={(event) => setType(event.target.value)}>
          {reportOptions.map((report) => (
            <option key={report.value} value={report.value}>
              {report.label}
            </option>
          ))}
        </SelectNative>
        {selected ? <p className="text-xs text-muted-foreground">{selected.description}</p> : null}
      </div>

      {needsRange && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="report-from">From</Label>
            <Input id="report-from" name="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="report-to">To</Label>
            <Input id="report-to" name="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Date range filters collections, statement ledgers, and interest dues. Dates use Asia/Kolkata timezone.
          </p>
        </div>
      )}

      <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={downloading}>
        {downloading ? <RoyalInlineSpinner /> : <Download className="h-4 w-4" />}
        {downloading ? "Generating report…" : "Download Excel report"}
      </Button>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <FileSpreadsheet className="h-3.5 w-3.5" /> Server-generated multi-sheet XLSX with INR formatting and summary totals.
      </p>
    </form>
  );
}
