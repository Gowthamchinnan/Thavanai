import { RoyalLoader } from "@/components/shared/royal-loader";

export default function AppLoading() {
  return (
    <div className="space-y-6">
      <RoyalLoader compact label="Loading workspace" sublabel="Fetching latest records…" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 animate-pulse">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl border border-border bg-card p-4">
            <div className="h-3 w-24 rounded bg-muted" />
            <div className="mt-3 h-6 w-28 rounded bg-muted/75" />
          </div>
        ))}
      </div>

      <div className="h-52 rounded-xl border border-border bg-card p-5 animate-pulse">
        <div className="h-4 w-40 rounded bg-muted" />
        <div className="mt-4 space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-9 rounded-lg bg-muted/60" />
          ))}
        </div>
      </div>
    </div>
  );
}
