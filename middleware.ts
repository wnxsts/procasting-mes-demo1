import { NextResponse, type NextRequest } from "next/server";
import { verifyAccessToken } from "@/lib/auth/jwt";
import { ACCESS_COOKIE } from "@/lib/auth/context";

/**
 * Edge middleware. jose-only (no Node natives). JWT_SECRET is provided via
 * next.config `env:{}` because .env is not readable in the Edge runtime.
 *
 * Public paths (no auth): /api/auth/*, /login, Next internals, static assets.
 * API routes return 401 JSON; pages redirect to /login.
 */

const PUBLIC_PAGE_PREFIXES = ["/login"];
const PUBLIC_API_PREFIXES = ["/api/auth"];

export async function middleware(req: NextRequest): Promise<NextResponse> {
  const { pathname } = req.nextUrl;

  if (isPublicApi(pathname) || isPublicPage(pathname)) {
    return NextResponse.next();
  }

  const token =
    req.cookies.get(ACCESS_COOKIE)?.value ?? bearer(req);
  const claims = token ? await verifyAccessToken(token) : null;

  if (!claims) {
    if (pathname.startsWith("/api")) {
      return NextResponse.json(
        { ok: false, error: { code: "UNAUTHENTICATED", message: "Auth required" } },
        { status: 401 },
      );
    }
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    // HTTP headers must be ASCII — the `next` query holds a path, ASCII-safe.
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

function isPublicApi(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p));
}

function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGE_PREFIXES.some((p) => pathname.startsWith(p));
}

function bearer(req: NextRequest): string | undefined {
  const auth = req.headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return undefined;
}

export const config = {
  // Skip Next internals and static files; run on everything else.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
