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

  if (pathname === "/login" || pathname === "/offline") {
    return NextResponse.next();
  }

  if (
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname === "/googleb869bcf8e8404ea5.html" ||
    pathname.startsWith("/icons/")
  ) {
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
    /*
     * App pages + API routes only. Static assets (_next/*, favicon.ico, icon.png,
     * PWA manifest/sw/icons, SEO robots.txt/sitemap.xml, Google verification HTML, images) and the public /track link never pay middleware cost.
     */
    "/((?!_next|favicon.ico|icon.png|manifest.webmanifest|sw.js|robots.txt|sitemap.xml|googleb869bcf8e8404ea5\\.html|icons/|track/|.*\\.(?:svg|png|jpe?g|webp|gif|avif|ico)$).*)",
  ],
};
