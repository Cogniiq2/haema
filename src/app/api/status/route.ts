import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { noStore, readSession, SESSION_COOKIE } from "@/lib/server/auth";
import { lastToolCallAt } from "@/lib/server/tools";
import { activeVoiceCount, voiceActive, voiceConfigured } from "@/lib/server/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const role = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  const last = lastToolCallAt();
  return NextResponse.json({
    role, voiceConfigured: voiceConfigured(), toolsConfigured: (process.env.HAEMA_TOOL_TOKEN || "").length >= 24,
    voiceActive: voiceActive(), activeConversations: activeVoiceCount(), lastToolCallAt: last ? new Date(last).toISOString() : null,
  }, { headers: noStore });
}
