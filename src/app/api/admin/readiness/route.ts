import { NextResponse } from "next/server";
import { noStore, rateLimit, sameOrigin } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { verifyVoiceCandidates } from "@/lib/server/evidence";
import { readiness, runProbes } from "@/lib/server/readiness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Admin role is enforced by the middleware.
export async function GET() {
  await verifyVoiceCandidates(db()); // throttled; no-op without credentials or candidates
  return NextResponse.json(readiness(db()), { headers: noStore });
}
/** Runs the active connectivity checks, then returns the fresh report. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  if (!rateLimit("probes", 12, 60_000)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: noStore });
  await runProbes(db());
  return NextResponse.json(readiness(db()), { headers: noStore });
}
