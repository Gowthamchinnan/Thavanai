import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      sessionEpoch?: string;
      isDemo?: boolean;
      demoSessionId?: string;
    } & DefaultSession["user"];
  }

  interface User {
    isDemo?: boolean;
    demoSessionId?: string;
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    isDemo?: boolean;
    demoSessionId?: string;
  }
}
