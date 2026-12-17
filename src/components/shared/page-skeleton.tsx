import { Skeleton } from "@/components/ui/separator";

/**
 * Crisp, lightweight route skeleton used by the per-page `loading.tsx` files.
 * Mirrors the real page rhythm (header, KPI strip, list) instead of a spinner.
 */
export function PageSkeleton({
  kpis = 3,
  rows = 5,
  showSearch = false,
}: {
  kpis?: number;
  rows?: number;
  showSearch?: boolean;
}) {
  return (
    <div className="space-y-4" role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-3 w-28" />
        </div>
        <Skeleton className="h-11 w-32 rounded-lg" />
      </div>

      {kpis > 0 ? (
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: kpis }).map((_, index) => (
            <div key={index} className="card-surface space-y-2 p-4">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-6 w-28" />
            </div>
          ))}
        </div>
      ) : null}

      <div className="card-surface space-y-3 p-4">
        {showSearch ? <Skeleton className="h-10 w-full rounded-lg" /> : null}
        <div className="flex flex-wrap gap-1.5">
          <Skeleton className="h-9 w-14 rounded-full" />
          <Skeleton className="h-9 w-20 rounded-full" />
          <Skeleton className="h-9 w-20 rounded-full" />
        </div>
        <div className="divide-y divide-border/60">
          {Array.from({ length: rows }).map((_, index) => (
            <div key={index} className="flex items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                <div className="space-y-1.5">
                  <Skeleton className="h-3.5 w-36 max-w-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
              <Skeleton className="h-4 w-16 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
