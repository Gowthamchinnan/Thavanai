import { randomBytes } from "node:crypto";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import type { Admin } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isControlDbConfigured, getControlPrisma } from "@/lib/control-db";
import { getClientPrisma } from "@/lib/client-db-manager";
import { verifyPassword } from "@/lib/password";
import { sessionFingerprint } from "@/lib/session-epoch";
import {
  clientIpFromHeaders,
  isAuthIpRateLimited,
  isLoginRateLimited,
  isPlatformLoginRateLimited,
  recordAuthIpFailure,
  recordLoginAttempt,
  recordPlatformLoginAttempt,
} from "@/lib/rate-limit";
import {
  DatabaseUnavailableError,
  LoginRateLimitError,
  isDatabaseUnavailableError,
  logServerError,
} from "@/lib/errors";
import { DEMO_ADMIN_ID, isDemoSessionActive, isValidDemoSessionId } from "@/lib/demo/demo-engine";
import type { AppUserRole } from "@/types/next-auth";

const globalForAuth = globalThis as unknown as { __devAuthSecret?: string };
// Valid Argon2id digest used to equalize timing when an identifier does not exist
const DUMMY_ARGON2_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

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
      logServerError("auth.nextauth", error);
    },
  },
  session: { strategy: "jwt", maxAge: 8 * 60 * 60, updateAge: 15 * 60 },
  cookies: {
    sessionToken: {
      name: process.env.NODE_ENV === "production" ? "__Secure-authjs.session-token" : "authjs.session-token",
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
  },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      id: "credentials",
      name: "Administrator",
      credentials: {
        email: { label: "Email or Identifier", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const identifier = typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
        const password = typeof credentials?.password === "string" ? credentials.password : "";
        if (!identifier || !password) return null;

        const ipAddress = clientIpFromHeaders(request.headers);
        if (isAuthIpRateLimited(ipAddress)) {
          throw new LoginRateLimitError();
        }

        // Multi-tenant Control DB authentication path (Platform Admin + Client Owner separation)
        if (isControlDbConfigured()) {
          const control = getControlPrisma();

          let platformRateLimited = false;
          let platformAdmin: { id: string; emailNormalized: string; name: string; passwordHash: string; isActive: boolean } | null = null;
          try {
            [platformRateLimited, platformAdmin] = await Promise.all([
              isPlatformLoginRateLimited(identifier, ipAddress),
              control.platformAdmin.findUnique({
                where: { emailNormalized: identifier },
                select: { id: true, emailNormalized: true, name: true, passwordHash: true, isActive: true },
              }),
            ]);
          } catch (error) {
            asDatabaseUnavailable(error);
          }

          if (platformAdmin) {
            if (platformRateLimited) throw new LoginRateLimitError();
            if (!platformAdmin.isActive) {
              await verifyPassword(DUMMY_ARGON2_HASH, password).catch(() => false);
              recordAuthIpFailure(ipAddress);
              return null;
            }
            const valid = await verifyPassword(platformAdmin.passwordHash, password);
            if (!valid) {
              recordAuthIpFailure(ipAddress);
              await Promise.allSettled([
                recordPlatformLoginAttempt(identifier, ipAddress, false),
                control.platformAuditLog.create({
                  data: {
                    platformAdminId: platformAdmin.id,
                    action: "PLATFORM_LOGIN_FAILED",
                    metadata: { identifier },
                    ipAddress,
                  },
                }),
              ]);
              return null;
            }
            await Promise.allSettled([
              recordPlatformLoginAttempt(identifier, ipAddress, true),
              control.platformAdmin.update({ where: { id: platformAdmin.id }, data: { lastLoginAt: new Date() } }),
              control.platformAuditLog.create({
                data: {
                  platformAdminId: platformAdmin.id,
                  action: "PLATFORM_LOGIN_SUCCESS",
                  metadata: { identifier },
                  ipAddress,
                },
              }),
            ]);
            return {
              id: platformAdmin.id,
              email: platformAdmin.emailNormalized,
              name: platformAdmin.name,
              role: "PLATFORM_ADMIN" as AppUserRole,
              sessionEpoch: sessionFingerprint(platformAdmin.passwordHash),
            };
          }

          // Resolve Client Owner from global unique ClientOwnerIndex
          let ownerIndex: {
            clientId: string;
            reservationStatus: string;
            client: { id: string; status: string };
          } | null = null;
          try {
            ownerIndex = await control.clientOwnerIndex.findUnique({
              where: { emailNormalized: identifier },
              select: {
                clientId: true,
                reservationStatus: true,
                client: { select: { id: true, status: true } },
              },
            });
          } catch (error) {
            asDatabaseUnavailable(error);
          }

          if (!ownerIndex) {
            await verifyPassword(DUMMY_ARGON2_HASH, password).catch(() => false);
            recordAuthIpFailure(ipAddress);
            await recordPlatformLoginAttempt(identifier, ipAddress, false).catch(() => {});
            return null;
          }

          if (ownerIndex.client.status !== "ACTIVE" || ownerIndex.reservationStatus !== "ACTIVE") {
            await verifyPassword(DUMMY_ARGON2_HASH, password).catch(() => false);
            recordAuthIpFailure(ipAddress);
            return null;
          }

          let clientPrisma: Awaited<ReturnType<typeof getClientPrisma>>;
          try {
            clientPrisma = await getClientPrisma(ownerIndex.clientId);
          } catch (error) {
            logServerError("auth.clientDbResolve", error);
            throw new DatabaseUnavailableError("Client workspace is temporarily unavailable.", error);
          }

          let ownerRateLimited = false;
          let ownerAdmin: Admin | null = null;
          try {
            const since = new Date(Date.now() - 15 * 60_000);
            const [failCount, adminRow] = await Promise.all([
              clientPrisma.loginAttempt.count({
                where: {
                  createdAt: { gte: since },
                  success: false,
                  OR: [{ email: identifier }, ...(ipAddress ? [{ ipAddress }] : [])],
                },
              }),
              clientPrisma.admin.findUnique({ where: { email: identifier } }),
            ]);
            ownerRateLimited = failCount >= 5;
            ownerAdmin = adminRow;
          } catch (error) {
            asDatabaseUnavailable(error);
          }

          if (ownerRateLimited) throw new LoginRateLimitError();
          if (!ownerAdmin) {
            await verifyPassword(DUMMY_ARGON2_HASH, password).catch(() => false);
            recordAuthIpFailure(ipAddress);
            return null;
          }

          const validOwner = await verifyPassword(ownerAdmin.passwordHash, password);
          await clientPrisma.loginAttempt
            .create({ data: { email: identifier, ipAddress, success: validOwner } })
            .catch(() => {});

          if (!validOwner) {
            recordAuthIpFailure(ipAddress);
            return null;
          }

          await clientPrisma.admin
            .update({ where: { id: ownerAdmin.id }, data: { lastLoginAt: new Date() } })
            .catch(() => {});

          return {
            id: ownerAdmin.id,
            email: ownerAdmin.email,
            name: ownerAdmin.name,
            role: "CLIENT_OWNER" as AppUserRole,
            clientId: ownerIndex.clientId,
            sessionEpoch: sessionFingerprint(ownerAdmin.passwordHash),
          };
        }

        // Legacy single-tenant fallback path (when CONTROL_DATABASE_URL is not configured)
        let rateLimited = false;
        let admin: Admin | null = null;
        try {
          [rateLimited, admin] = await Promise.all([
            isLoginRateLimited(identifier, ipAddress),
            prisma.admin.findUnique({ where: { email: identifier } }),
          ]);
        } catch (error) {
          asDatabaseUnavailable(error);
        }
        if (rateLimited) throw new LoginRateLimitError();

        if (!admin) {
          recordAuthIpFailure(ipAddress);
          await recordAttempt(identifier, ipAddress, false);
          return null;
        }

        const valid = await verifyPassword(admin.passwordHash, password);
        if (!valid) {
          recordAuthIpFailure(ipAddress);
          await recordAttempt(identifier, ipAddress, false);
          return null;
        }

        await Promise.allSettled([
          recordAttempt(identifier, ipAddress, true),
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
          role: "LEGACY_ADMIN" as AppUserRole,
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
        let active = false;
        try {
          active = await isDemoSessionActive(sessionId);
        } catch {
          return null;
        }
        if (!active) return null;
        return {
          id: DEMO_ADMIN_ID,
          email: "demo@thavanai.local",
          name: "Demo Administrator",
          role: "DEMO_GUEST" as AppUserRole,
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
        token.role = user.role;
        token.clientId = user.clientId;
        token.sessionEpoch = user.sessionEpoch;
        token.sessionIssuedAt = Date.now();
        token.isDemo = user.isDemo ?? false;
        token.demoSessionId = user.demoSessionId;
      }
      return token;
    },
    async session({ session, token }) {
      const adminId = (token.id ?? token.sub) as string | undefined;
      if (adminId) session.user.id = adminId;
      if (typeof token.email === "string") session.user.email = token.email;
      if (typeof token.name === "string") session.user.name = token.name;
      session.user.role = token.role as AppUserRole | undefined;
      session.user.clientId = typeof token.clientId === "string" ? token.clientId : undefined;
      if (typeof token.sessionEpoch === "string") session.user.sessionEpoch = token.sessionEpoch;
      if (typeof token.sessionIssuedAt === "number") session.user.sessionIssuedAt = token.sessionIssuedAt;
      session.user.isDemo = Boolean(token.isDemo);
      session.user.demoSessionId = token.demoSessionId as string | undefined;
      return session;
    },
  },
});
