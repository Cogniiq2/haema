import { NextResponse } from "next/server";
import { clientIp, noStore, rateLimit, sameOrigin } from "@/lib/server/auth";
import { activeVoiceCount, voiceConfigured } from "@/lib/server/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Issues a short-lived signed conversation URL. The agent ID comes only from
// server configuration; the browser cannot choose an agent. Nothing is logged.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  if (!rateLimit(`signed:${clientIp(req)}`, 6, 60_000)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: noStore });
  // Respect the workspace concurrency limit instead of failing mid-connect.
  const max = Number(process.env.HAEMA_MAX_CONCURRENT_CONVERSATIONS || 3);
  if (activeVoiceCount() >= max) return NextResponse.json({ error: "busy_agents" }, { status: 429, headers: noStore });
  if (!voiceConfigured()) return NextResponse.json({ error: "not_configured" }, { status: 503, headers: noStore });
  try {
    const r = await fetch(`https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(process.env.HAEMA_DEMO_AGENT_ID!)}`, {
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const code = r.status === 401 || r.status === 403 ? "auth_failed" : "agent_unavailable";
      console.error(`[voice] signed-url request failed with status ${r.status}`);
      return NextResponse.json({ error: code }, { status: 502, headers: noStore });
    }
    const body = (await r.json()) as { signed_url?: string };
    if (!body.signed_url) return NextResponse.json({ error: "agent_unavailable" }, { status: 502, headers: noStore });
    return NextResponse.json({ signedUrl: body.signed_url }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "network" }, { status: 502, headers: noStore });
  }
}
