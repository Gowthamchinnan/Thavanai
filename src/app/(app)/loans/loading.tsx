import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function LoansLoading() {
  return <PageSkeleton kpis={0} rows={6} showSearch />;
}
