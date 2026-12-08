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
  // Refused while any conversation runs or is connecting, and for a quiet period
  // after the last tool call (HAEMA_RESET_QUIET_SECONDS, default 30).
  const quiet = Math.max(10, Number(process.env.HAEMA_RESET_QUIET_SECONDS) || 30) * 1000;
  if (voiceActive() || Date.now() - lastToolCallAt() < quiet) {
    return NextResponse.json({ error: "session_active" }, { status: 409, headers: noStore });
  }
  resetDatabase(db());
  return NextResponse.json({ ok: true }, { headers: noStore });
}
