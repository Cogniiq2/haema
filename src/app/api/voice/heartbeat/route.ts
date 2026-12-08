import { NextResponse } from "next/server";
import { noStore, sameOrigin } from "@/lib/server/auth";
import { markVoiceActive } from "@/lib/server/voice";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  const body = (await req.json().catch(() => ({}))) as { active?: boolean };
  markVoiceActive(body.active !== false);
  return NextResponse.json({ ok: true }, { headers: noStore });
}
