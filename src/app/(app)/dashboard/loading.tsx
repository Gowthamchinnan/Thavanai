import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function DashboardLoading() {
  return <PageSkeleton kpis={4} rows={4} />;
}
