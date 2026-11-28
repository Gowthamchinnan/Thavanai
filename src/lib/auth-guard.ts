import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { sessionFingerprint } from "@/lib/session-epoch";
import { prisma } from "@/lib/db";
import { DatabaseUnavailableError, isDatabaseUnavailableError } from "@/lib/errors";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
}

const resolveActiveAdmin = cache(async (): Promise<AdminUser | null> => {
  let session = null;
  try {
    session = await auth();
  } catch (error) {
    if (error instanceof Error && error.message.includes("NEXT_REDIRECT")) {
      throw error;
    }
    console.error("Session verification error:", error);
    return null;
  }

  const userId = session?.user?.id;
  if (!userId) return null;

  try {
    const admin = await prisma.admin.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, passwordHash: true },
    });
    if (!admin) return null;

    if (session?.user?.sessionEpoch && session.user.sessionEpoch !== sessionFingerprint(admin.passwordHash)) {
      return null;
    }

    return {
      id: admin.id,
      email: admin.email,
      name: admin.name,
    };
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      throw new DatabaseUnavailableError("Database temporarily unavailable while verifying session.", error);
    }
    console.error("Admin lookup error:", error);
    return null;
  }
});

export async function requireAdmin(): Promise<AdminUser> {
  const admin = await resolveActiveAdmin();
  if (!admin) {
    redirect("/login");
  }
  return admin;
}

export async function getApiAdmin(): Promise<AdminUser | null> {
  try {
    return await resolveActiveAdmin();
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      throw error;
    }
    console.error("getApiAdmin error:", error);
    return null;
  }
}
