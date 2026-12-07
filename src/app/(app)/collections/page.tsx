import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth-guard";

export const dynamic = "force-dynamic";

export default async function CollectionsIndexPage() {
  await requireAdmin();
  redirect("/collections/today");
}
