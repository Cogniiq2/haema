// Application-level private access. Uses WebCrypto only, so the same code runs
// in the edge middleware and in Node route handlers.
export type Role = "viewer" | "admin";
export const SESSION_COOKIE = "hd_session";
const SESSION_HOURS = 12;
const enc = new TextEncoder();
const isProd = () => process.env.NODE_ENV === "production";

export function authConfig() {
  const dev = !isProd();
  const secret = process.env.SESSION_SECRET || (dev ? "dev-only-session-secret-not-for-deployment" : "");
  const access = process.env.DEMO_ACCESS_PASSWORD || (dev ? "demo" : "");
  const admin = process.env.DEMO_ADMIN_PASSWORD || (dev ? "admin" : "");
  return { secret, access, admin, configured: secret.length >= 24 && access.length > 0 };
}

const b64u = (buf: ArrayBuffer | Uint8Array) => {
  let s = ""; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}
/** Constant-time string comparison via keyed digests. */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const k = "cmp-" + authConfig().secret;
  const [x, y] = await Promise.all([hmac(k, a), hmac(k, b)]);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length && i < y.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

export async function createSession(role: Role): Promise<string> {
  const payload = b64u(enc.encode(JSON.stringify({ r: role, exp: Date.now() + SESSION_HOURS * 3_600_000 })));
  return `${payload}.${await hmac(authConfig().secret, payload)}`;
}
export async function readSession(token: string | undefined): Promise<Role | null> {
  const cfg = authConfig();
  if (!token || !cfg.configured) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !(await safeEqual(sig, await hmac(cfg.secret, payload)))) return null;
  try {
    const p = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { r: Role; exp: number };
    return p.exp > Date.now() && (p.r === "viewer" || p.r === "admin") ? p.r : null;
  } catch { return null; }
}
// ── Attendee profile assignment ─────────────────────────────────────────────
// The index of the synthetic profile assigned to an attendee browser travels in
// its own HMAC-signed cookie, so it survives a re-login but cannot be edited to
// view another attendee's profile.
export const PROFILE_COOKIE = "hd_profile";
export async function signProfile(index: number): Promise<string> {
  return `${index}.${await hmac(authConfig().secret, `profile:${index}`)}`;
}
export async function verifyProfile(value: string | undefined): Promise<number | null> {
  const cfg = authConfig();
  const m = value?.match(/^(\d{1,2})\.([\w-]+)$/);
  if (!m || !cfg.configured) return null;
  return (await safeEqual(m[2]!, await hmac(cfg.secret, `profile:${m[1]}`))) ? Number(m[1]) : null;
}

export const cookieOptions = () => ({
  httpOnly: true, secure: isProd(), sameSite: "lax" as const, path: "/", maxAge: SESSION_HOURS * 3600,
});

// ── Small in-memory rate limiter (single-process deployment) ────────────────
const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const t = Date.now(), b = buckets.get(key);
  if (!b || b.reset < t) { buckets.set(key, { n: 1, reset: t + windowMs }); if (buckets.size > 5000) buckets.clear(); return true; }
  return ++b.n <= max;
}
export function clientIp(req: Request): string {
  return req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
/** Same-origin check for state-changing or credential-issuing requests. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin || origin === "null") {
    // Browsers send "Origin: null" for form posts under a strict referrer policy;
    // Sec-Fetch-Site is set by the browser and cannot be forged by a page.
    const site = req.headers.get("sec-fetch-site");
    return !site || site === "same-origin" || site === "none";
  }
  try {
    const host = new URL(origin).host;
    let publicHost: string | null = null;
    try { publicHost = process.env.HAEMA_DEMO_BASE_URL ? new URL(process.env.HAEMA_DEMO_BASE_URL).host : null; } catch { /* ignore malformed value */ }
    const allowed = [req.headers.get("x-forwarded-host"), req.headers.get("host"), process.env.DEMO_ORIGIN_HOSTNAME, publicHost].filter(Boolean);
    return allowed.includes(host);
  } catch { return false; }
}
export const noStore = { "Cache-Control": "no-store, private", Pragma: "no-cache" };
