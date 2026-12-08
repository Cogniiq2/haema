import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { clientIp, noStore, rateLimit, sameOrigin, SESSION_COOKIE } from "@/lib/server/auth";
import { maxConversations, releaseReservation, reserveConversation, voiceConfigured } from "@/lib/server/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Issues a short-lived signed conversation URL. The agent ID comes only from
// server configuration; the browser cannot choose an agent. Nothing is logged.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  if (!rateLimit(`signed:${clientIp(req)}`, 6, 60_000)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: noStore });
  if (!voiceConfigured()) return NextResponse.json({ error: "not_configured" }, { status: 503, headers: noStore });
  // Respect the concurrency limit instead of failing mid-connect. The slot is
  // reserved atomically here (single process), so simultaneous starts cannot
  // overshoot; it turns into a live entry with the browser's first heartbeat.
  const browserKey = ((await cookies()).get(SESSION_COOKIE)?.value ?? "anon").slice(-16);
  if (!reserveConversation(browserKey, maxConversations())) return NextResponse.json({ error: "busy_agents" }, { status: 429, headers: noStore });
  try {
    const r = await fetch(`https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(process.env.HAEMA_DEMO_AGENT_ID!)}`, {
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const code = r.status === 401 || r.status === 403 ? "auth_failed" : "agent_unavailable";
      releaseReservation(browserKey);
      console.error(`[voice] signed-url request failed with status ${r.status}`);
      return NextResponse.json({ error: code }, { status: 502, headers: noStore });
    }
    const body = (await r.json()) as { signed_url?: string };
    if (!body.signed_url) { releaseReservation(browserKey); return NextResponse.json({ error: "agent_unavailable" }, { status: 502, headers: noStore }); }
    return NextResponse.json({ signedUrl: body.signed_url }, { headers: noStore });
  } catch {
    releaseReservation(browserKey);
    return NextResponse.json({ error: "network" }, { status: 502, headers: noStore });
  }
}
