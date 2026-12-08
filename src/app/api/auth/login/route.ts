import { NextResponse } from "next/server";
import { authConfig, clientIp, cookieOptions, createSession, rateLimit, safeEqual, sameOrigin, SESSION_COOKIE } from "@/lib/server/auth";

export const runtime = "nodejs";

function back(req: Request, params: string) {
  // Relative redirect keeps the public hostname intact behind a proxy.
  return new NextResponse(null, { status: 303, headers: { Location: `/login?${params}`, "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const cfg = authConfig();
  if (!cfg.configured) return back(req, "error=config");
  if (!sameOrigin(req)) return back(req, "error=1");
  if (!rateLimit(`login:${clientIp(req)}`, 8, 10 * 60_000)) return back(req, "error=rate");
  const form = await req.formData().catch(() => null);
  const password = String(form?.get("password") ?? "");
  const nextRaw = String(form?.get("next") ?? "/");
  const next = /^\/(?!\/)[\w\-/?=&.]*$/.test(nextRaw) ? nextRaw : "/";
  const role = cfg.admin && (await safeEqual(password, cfg.admin)) ? "admin" : (await safeEqual(password, cfg.access)) ? "viewer" : null;
  if (!role) return back(req, `error=1&next=${encodeURIComponent(next)}`);
  const res = new NextResponse(null, { status: 303, headers: { Location: next, "Cache-Control": "no-store" } });
  res.cookies.set(SESSION_COOKIE, await createSession(role), cookieOptions());
  return res;
}
