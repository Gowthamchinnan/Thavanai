import type { Metadata } from "next";
import { OfflineShellClient } from "@/components/offline/offline-shell-client";

export const metadata: Metadata = {
  title: "Offline Mode",
  robots: { index: false, follow: false },
};

export default function OfflineShellPage() {
  return <OfflineShellClient />;
}
