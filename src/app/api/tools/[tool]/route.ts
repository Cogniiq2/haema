import { NextResponse } from "next/server";
import { clientIp, noStore, rateLimit, safeEqual } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { recordToolCall } from "@/lib/server/evidence";
import { runTool } from "@/lib/server/tools";
import { isBrowserConversation } from "@/lib/server/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Webhook endpoints for the ElevenLabs agent's server tools.
export async function POST(req: Request, ctx: { params: Promise<{ tool: string }> }) {
  const token = process.env.HAEMA_TOOL_TOKEN || "";
  const auth = req.headers.get("authorization") || "";
  if (token.length < 24) return NextResponse.json({ ok: false, error: { code: "NOT_CONFIGURED" } }, { status: 503, headers: noStore });
  if (!rateLimit(`tools:${clientIp(req)}`, 240, 60_000)) return NextResponse.json({ ok: false, error: { code: "RATE_LIMITED" } }, { status: 429, headers: noStore });
  // "Bearer <token>" is the documented form; the bare token is accepted too, so a
  // workspace secret holding only the token works as the header value.
  const presented = auth.startsWith("Bearer ") ? auth.slice(7) : auth;
  if (!presented || !(await safeEqual(presented, token))) {
    return NextResponse.json({ ok: false, error: { code: "UNAUTHORIZED" } }, { status: 401, headers: noStore });
  }
  const raw = await req.text();
  if (raw.length > 8192) return NextResponse.json({ ok: false, error: { code: "PAYLOAD_TOO_LARGE" } }, { status: 413, headers: noStore });
  let args: Record<string, unknown> = {};
  if (raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      args = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: { code: "INVALID_JSON" } }, { status: 400, headers: noStore });
    }
  }
  const { tool } = await ctx.params;
  // Optional hardening: accept tool calls only for conversations that an
  // authenticated browser on this site has opened (see docs/ELEVENLABS_FINAL_SETUP.md).
  if (process.env.HAEMA_REQUIRE_BROWSER_CONVERSATION === "1" && "conversation_id" in args && !isBrowserConversation(args.conversation_id)) {
    return NextResponse.json({ ok: false, error: { code: "CONVERSATION_NOT_REGISTERED", message: "Dieses Gespräch wurde nicht über die Demonstrationsseite gestartet.", agent_hint: "Tool calls are only accepted for conversations started on the private demo website." } }, { status: 403, headers: noStore });
  }
  const out = runTool(db(), tool, args, req.headers.get("idempotency-key"));
  if (out.status === 200) recordToolCall(db(), tool, args, out.body);
  return NextResponse.json(out.body, { status: out.status, headers: noStore });
}
