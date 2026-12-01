import { RoyalLoader } from "@/components/shared/royal-loader";

export default function RootLoading() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4">
      <RoyalLoader label="Opening Siva Thul Finance" sublabel="Preparing your workspace…" />
    </div>
  );
}
