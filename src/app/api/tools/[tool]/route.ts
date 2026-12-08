import { NextResponse } from "next/server";
import { clientIp, noStore, rateLimit, safeEqual } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { runTool } from "@/lib/server/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Webhook endpoints for the ElevenLabs agent's server tools.
export async function POST(req: Request, ctx: { params: Promise<{ tool: string }> }) {
  const token = process.env.HAEMA_TOOL_TOKEN || "";
  const auth = req.headers.get("authorization") || "";
  if (token.length < 24) return NextResponse.json({ ok: false, error: { code: "NOT_CONFIGURED" } }, { status: 503, headers: noStore });
  if (!rateLimit(`tools:${clientIp(req)}`, 240, 60_000)) return NextResponse.json({ ok: false, error: { code: "RATE_LIMITED" } }, { status: 429, headers: noStore });
  if (!auth.startsWith("Bearer ") || !(await safeEqual(auth.slice(7), token))) {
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
  const out = runTool(db(), tool, args, req.headers.get("idempotency-key"));
  return NextResponse.json(out.body, { status: out.status, headers: noStore });
}
