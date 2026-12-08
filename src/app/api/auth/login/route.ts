import { NextResponse } from "next/server";
import { db, getMeta, setMeta, tx, ATTENDEE_DONORS } from "@/lib/server/db";
import { authConfig, clientIp, cookieOptions, createSession, PROFILE_COOKIE, rateLimit, safeEqual, sameOrigin, SESSION_COOKIE, signProfile, verifyProfile } from "@/lib/server/auth";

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
  // Each attendee browser gets its own synthetic test donor (round-robin), so
  // attendees never share a verification identity. Presenters see all profiles.
  // A valid signed assignment is kept on re-login; anything else is replaced.
  const raw = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${PROFILE_COOKIE}=([^;]+)`))?.[1];
  const current = await verifyProfile(raw ? decodeURIComponent(raw) : undefined);
  if (role === "viewer" && (current === null || current >= ATTENDEE_DONORS.length)) {
    const idx = tx(db(), () => {
      const n = Number(getMeta(db(), "keep_attendee_counter") ?? "0");
      setMeta(db(), "keep_attendee_counter", String(n + 1));
      return n % ATTENDEE_DONORS.length;
    });
    res.cookies.set(PROFILE_COOKIE, await signProfile(idx), { ...cookieOptions(), maxAge: 14 * 86_400 });
  }
  return res;
}
