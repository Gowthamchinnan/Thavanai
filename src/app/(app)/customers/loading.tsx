import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function CustomersLoading() {
  return <PageSkeleton kpis={0} rows={6} showSearch />;
}
