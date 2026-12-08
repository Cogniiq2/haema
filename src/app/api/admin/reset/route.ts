import { NextResponse } from "next/server";
import { noStore, sameOrigin } from "@/lib/server/auth";
import { db, resetDatabase } from "@/lib/server/db";
import { lastToolCallAt } from "@/lib/server/tools";
import { voiceActive } from "@/lib/server/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Admin role is enforced by the middleware. Never runs automatically.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  const body = (await req.json().catch(() => ({}))) as { confirm?: string };
  if (body.confirm !== "ZURÜCKSETZEN") return NextResponse.json({ error: "confirmation_required" }, { status: 400, headers: noStore });
  if (voiceActive() || Date.now() - lastToolCallAt() < 20_000) {
    return NextResponse.json({ error: "session_active" }, { status: 409, headers: noStore });
  }
  resetDatabase(db());
  return NextResponse.json({ ok: true }, { headers: noStore });
}
