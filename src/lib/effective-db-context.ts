import { getDbContext, type DbSessionContext } from "@/lib/db-context";

/**
 * Resolves the active request's DbSessionContext from AsyncLocalStorage first,
 * falling back to the verified NextAuth session when sibling Server Components
 * or Server Actions lose ALS `enterWith` propagation across async boundaries.
 */
export async function resolveEffectiveDbContext(): Promise<DbSessionContext | undefined> {
  const explicit = getDbContext();
  if (explicit) return explicit;

  try {
    const { auth } = await import("@/auth");
    const session = await auth();
    if (!session?.user || session.user.role === "PLATFORM_ADMIN") {
      return undefined;
    }
    if (session.user.isDemo) {
      return { isDemo: true, demoSessionId: session.user.demoSessionId };
    }
    if (session.user.clientId) {
      return { isDemo: false, clientId: session.user.clientId };
    }
  } catch {
    // NextAuth request scope is unavailable in CLI scripts and unit tests.
  }

  return undefined;
}
