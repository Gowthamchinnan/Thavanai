import type { Metadata } from "next";
import { CalendarRange, FileSpreadsheet, ShieldCheck } from "lucide-react";
import { requireAdmin } from "@/lib/auth-guard";
import { getReportSummaryCounts } from "@/lib/services/reports";
import { getActiveLoanCategoryPermissions } from "@/lib/services/feature-guard";
import { formatEnabledCategoriesLabel } from "@/lib/loan-permissions";
import { getIndiaMonthRange, getIndiaTodayISO, formatDateISO } from "@/lib/dates";
import { REPORT_TYPE_OPTIONS } from "@/lib/constants";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ReportDownloadForm } from "@/components/forms/report-form";

export const metadata: Metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  await requireAdmin();
  const range = getIndiaMonthRange();
  const today = getIndiaTodayISO();
  const [{ customers, activeLoans, postedPayments, overdue }, permissions] = await Promise.all([
    getReportSummaryCounts(),
    getActiveLoanCategoryPermissions(),
  ]);
  const enabledLabel = formatEnabledCategoriesLabel(permissions);
  const visibleReports = REPORT_TYPE_OPTIONS.filter((report) => {
    if (report.value === "thavanai") return permissions.enableThavanai;
    if (report.value === "monthly-vatti") return permissions.enableMonthlyVatti;
    if (report.value === "run-vati") return permissions.enableWeeklyRunVati;
    return true;
  }).map((report) => {
    if (report.value === "full-workbook") {
      return {
        ...report,
        description: `Comprehensive Excel workbook with Overall Summary, ${enabledLabel}, Collections, and Balances.`,
      };
    }
    if (report.value === "ledger") {
      return {
        ...report,
        description: `Chronological transaction ledger across ${enabledLabel} loan categories.`,
      };
    }
    if (report.value === "outstanding") {
      return {
        ...report,
        description: `Customer-wise exposure across ${enabledLabel}.`,
      };
    }
    return report;
  });

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Server-generated Excel workbooks built from persisted records. Reports are exported on demand and never cached."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Customers</p>
          <p className="num mt-1 text-xl font-semibold">{customers}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Active loans</p>
          <p className="num mt-1 text-xl font-semibold">{activeLoans}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Posted payments</p>
          <p className="num mt-1 text-xl font-semibold">{postedPayments}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Overdue installments</p>
          <p className="num mt-1 text-xl font-semibold">{overdue}</p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-primary" /> Download a report
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Default range {formatDateISO(range.from)} to {formatDateISO(today)}. Choose a report and range, then download.
            </p>
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <ReportDownloadForm defaultFrom={range.from} defaultTo={today} reportOptions={visibleReports} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-2">
            <CardTitle className="flex items-center gap-2">
              <CalendarRange className="h-4 w-4 text-primary" /> What each report contains
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {visibleReports.map((report) => (
              <div key={report.value} className="rounded-lg border border-border bg-muted/25 p-3">
                <p className="text-sm font-medium">{report.label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{report.description}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardContent className="flex items-start gap-3 p-4 text-xs text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="space-y-1">
            <p className="font-medium text-foreground">Reporting integrity</p>
            <p>
              Voided payments are excluded from collection totals but remain in the audit log. All monetary figures use INR with
              two decimal places, and dates use Asia/Kolkata. Expected margin is contractual repayment minus net cash disbursed,
              not proof of profit.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
