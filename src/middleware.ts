import { NextResponse, type NextRequest } from "next/server";
import { readSession, SESSION_COOKIE } from "@/lib/server/auth";

// Everything is private. Only the login flow, the health probe and the
// bearer-authenticated agent tool endpoints are reachable without a session.
const PUBLIC = [/^\/login$/, /^\/api\/auth\/login$/, /^\/api\/health$/, /^\/api\/tools\//];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((re) => re.test(pathname))) return NextResponse.next();
  const role = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  const needsAdmin = pathname.startsWith("/admin") || pathname.startsWith("/api/admin");
  if (role && (!needsAdmin || role === "admin")) {
    const res = NextResponse.next();
    res.headers.set("Cache-Control", "no-store, private");
    return res;
  }
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: role ? "forbidden" : "unauthorized" }, { status: role ? 403 : 401, headers: { "Cache-Control": "no-store" } });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(pathname)}${needsAdmin ? "&admin=1" : ""}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
