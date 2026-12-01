import { RoyalLoader } from "@/components/shared/royal-loader";

export default function AppLoading() {
  return (
    <div className="py-10">
      <RoyalLoader compact label="Loading…" />
    </div>
  );
}
