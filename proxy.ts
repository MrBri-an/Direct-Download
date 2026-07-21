import { NextResponse, type NextRequest } from "next/server";
import { createNonceCspHeaders } from "./lib/security/csp";

export function proxy(request: NextRequest) {
  const { policy, requestHeaders } = createNonceCspHeaders(request.headers);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "no-store, max-age=0");
  return response;
}

export const config = {
  matcher: [{
    source: "/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
    missing: [
      { type: "header", key: "next-router-prefetch" },
      { type: "header", key: "purpose", value: "prefetch" },
    ],
  }],
};
