import { redirect } from "next/navigation";
import { auth } from "@/auth";

export const dynamic = "force-dynamic";

export default async function PostLoginPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }
  if (session.user.role === "PLATFORM_ADMIN") {
    redirect("/platform-admin");
  }
  redirect("/dashboard");
}
