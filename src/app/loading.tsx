import { RoyalLoader } from "@/components/shared/royal-loader";

export default function RootLoading() {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4">
      <RoyalLoader label="Opening THAINOVA Technologies" sublabel="Preparing your workspace…" />
    </div>
  );
}
