import { NextResponse, type NextRequest } from "next/server";
import {
  forbiddenCrossOriginResponse,
  sanitizeRedirectPath,
  verifySameOriginRequest,
} from "@/lib/security";

const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

function hasSessionCookie(request: NextRequest): boolean {
  return SESSION_COOKIES.some((name) => Boolean(request.cookies.get(name)?.value));
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const originCheck = verifySameOriginRequest(request);
  if (!originCheck.ok) {
    return forbiddenCrossOriginResponse();
  }

  if (request.method === "OPTIONS" && pathname.startsWith("/api")) {
    return new NextResponse(null, {
      status: 204,
      headers: {
        Vary: "Origin",
        "Cache-Control": "no-store",
      },
    });
  }

  if (pathname.startsWith("/api")) {
    const response = NextResponse.next();
    response.headers.set("Vary", "Origin");
    return response;
  }

  if (pathname === "/login") {
    return NextResponse.next();
  }

  const authenticated = hasSessionCookie(request);
  if (!authenticated) {
    const url = new URL("/login", request.url);
    const safeCallback = sanitizeRedirectPath(`${pathname}${search}`, "/dashboard");
    url.searchParams.set("callbackUrl", safeCallback);
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/post-login",
    "/api/:path*",
    "/platform-admin",
    "/platform-admin/:path*",
    "/dashboard/:path*",
    "/customers/:path*",
    "/loans/:path*",
    "/collections/:path*",
    "/payments/:path*",
    "/reports/:path*",
    "/settings/:path*",
  ],
};
