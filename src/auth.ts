import { randomBytes } from "node:crypto";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import type { Admin } from "@prisma/client";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { sessionFingerprint } from "@/lib/session-epoch";
import { clientIpFromHeaders, isLoginRateLimited, recordLoginAttempt } from "@/lib/rate-limit";
import { DatabaseUnavailableError, LoginRateLimitError, isDatabaseUnavailableError } from "@/lib/errors";
import { DEMO_ADMIN_ID, isDemoSessionActive, isValidDemoSessionId } from "@/lib/demo/demo-engine";

const globalForAuth = globalThis as unknown as { __devAuthSecret?: string };

function resolveAuthSecret(): string {
  const configured = process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim();
  if (configured) return configured;

  if (process.env.NEXT_PHASE === "phase-production-build") {
    return "build-phase-placeholder-secret-not-used-at-runtime";
  }
  if (process.env.NODE_ENV === "test") {
    return "test-only-auth-secret-not-for-production-use";
  }
  if (process.env.NODE_ENV !== "production") {
    globalForAuth.__devAuthSecret ??= randomBytes(32).toString("base64");
    console.warn("[auth] AUTH_SECRET is not set; using an ephemeral development secret.");
    return globalForAuth.__devAuthSecret;
  }
  throw new Error("AUTH_SECRET is not configured in the production environment.");
}

const authSecret = resolveAuthSecret();

if (!process.env.AUTH_SECRET) {
  process.env.AUTH_SECRET = authSecret;
}
if (!process.env.NEXTAUTH_SECRET) {
  process.env.NEXTAUTH_SECRET = authSecret;
}
if (!process.env.AUTH_TRUST_HOST) {
  process.env.AUTH_TRUST_HOST = "true";
}

async function recordAttempt(email: string, ipAddress: string | null, success: boolean): Promise<void> {
  try {
    await recordLoginAttempt(email, ipAddress, success);
  } catch (error) {
    console.warn("[auth] Could not record the login attempt; continuing.", (error as Error)?.name ?? "UnknownError");
  }
}

function asDatabaseUnavailable(error: unknown): never {
  if (isDatabaseUnavailableError(error)) {
    throw new DatabaseUnavailableError("Database temporarily unavailable.", error);
  }
  throw error;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: authSecret,
  trustHost: true,
  logger: {
    error(error) {
      const type = (error as { type?: unknown }).type;
      if (error.name === "JWTSessionError") {
        console.warn("[auth] Ignoring invalid or expired session cookie.");
        return;
      }
      if (
        error.name === "CallbackRouteError" ||
        error.name === "CredentialsSignin" ||
        type === "CallbackRouteError" ||
        type === "CredentialsSignin"
      ) {
        return;
      }
      console.error("[auth][error]", error);
    },
  },
  session: { strategy: "jwt", maxAge: 8 * 60 * 60, updateAge: 15 * 60 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      id: "credentials",
      name: "Administrator",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const email = typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
        const password = typeof credentials?.password === "string" ? credentials.password : "";
        if (!email || !password) return null;

        const ipAddress = clientIpFromHeaders(request.headers);

        let rateLimited = false;
        let admin: Admin | null = null;
        try {
          [rateLimited, admin] = await Promise.all([
            isLoginRateLimited(email, ipAddress),
            prisma.admin.findUnique({ where: { email } }),
          ]);
        } catch (error) {
          asDatabaseUnavailable(error);
        }
        if (rateLimited) throw new LoginRateLimitError();

        if (!admin) {
          await recordAttempt(email, ipAddress, false);
          return null;
        }

        const valid = await verifyPassword(admin.passwordHash, password);
        if (!valid) {
          await recordAttempt(email, ipAddress, false);
          return null;
        }

        await Promise.allSettled([
          recordAttempt(email, ipAddress, true),
          prisma.admin
            .update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } })
            .catch((error: unknown) => {
              console.warn(
                "[auth] Could not update lastLoginAt; continuing sign-in.",
                (error as Error)?.name ?? "UnknownError",
              );
            }),
        ]);

        return {
          id: admin.id,
          email: admin.email,
          name: admin.name,
          sessionEpoch: sessionFingerprint(admin.passwordHash),
        };
      },
    }),
    Credentials({
      id: "demo",
      name: "DemoGuest",
      credentials: {
        demoSessionId: { label: "DemoSessionId", type: "text" },
      },
      async authorize(credentials) {
        const sessionId = typeof credentials?.demoSessionId === "string" ? credentials.demoSessionId : "";
        if (!sessionId || !isValidDemoSessionId(sessionId)) return null;
        const active = await isDemoSessionActive(sessionId);
        if (!active) return null;
        return {
          id: DEMO_ADMIN_ID,
          email: "demo@thavanai.local",
          name: "Demo Administrator",
          isDemo: true,
          demoSessionId: sessionId,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.sub = user.id;
        token.email = user.email;
        token.name = user.name;
        token.sessionEpoch = (user as { sessionEpoch?: string }).sessionEpoch;
        token.isDemo = (user as { isDemo?: boolean }).isDemo ?? false;
        token.demoSessionId = (user as { demoSessionId?: string }).demoSessionId;
      }
      return token;
    },
    async session({ session, token }) {
      const adminId = (token.id ?? token.sub) as string | undefined;
      if (adminId) session.user.id = adminId;
      if (typeof token.email === "string") session.user.email = token.email;
      if (typeof token.name === "string") session.user.name = token.name;
      if (typeof token.sessionEpoch === "string") session.user.sessionEpoch = token.sessionEpoch;
      session.user.isDemo = Boolean(token.isDemo);
      session.user.demoSessionId = token.demoSessionId as string | undefined;
      return session;
    },
  },
});
