import type { DefaultSession } from "next-auth";

export type AppUserRole = "PLATFORM_ADMIN" | "CLIENT_OWNER" | "LEGACY_ADMIN" | "DEMO_GUEST";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role?: AppUserRole;
      clientId?: string;
      sessionEpoch?: string;
      sessionIssuedAt?: number;
      isDemo?: boolean;
      demoSessionId?: string;
    } & DefaultSession["user"];
  }

  interface User {
    role?: AppUserRole;
    clientId?: string;
    sessionEpoch?: string;
    sessionIssuedAt?: number;
    isDemo?: boolean;
    demoSessionId?: string;
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    id?: string;
    role?: AppUserRole;
    clientId?: string;
    sessionEpoch?: string;
    sessionIssuedAt?: number;
    isDemo?: boolean;
    demoSessionId?: string;
  }
}
