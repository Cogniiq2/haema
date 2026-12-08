import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { noStore, sameOrigin, SESSION_COOKIE } from "@/lib/server/auth";
import { markVoiceActive } from "@/lib/server/voice";

export const runtime = "nodejs";

// The browser reports its running conversation (and the id the ElevenLabs SDK
// assigned) every few seconds. Session auth is enforced by the middleware.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  const body = (await req.json().catch(() => ({}))) as { active?: boolean; conversationId?: string };
  const browserKey = ((await cookies()).get(SESSION_COOKIE)?.value ?? "anon").slice(-16);
  markVoiceActive(body.active !== false, typeof body.conversationId === "string" ? body.conversationId : null, browserKey);
  return NextResponse.json({ ok: true }, { headers: noStore });
}
