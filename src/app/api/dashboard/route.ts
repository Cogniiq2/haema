import { NextResponse } from "next/server";
import { noStore } from "@/lib/server/auth";
import { dashboardSnapshot } from "@/lib/server/dashboard";
import { db } from "@/lib/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Read-only. Session is enforced by the middleware.
export function GET() {
  try {
    return NextResponse.json(dashboardSnapshot(db()), { headers: noStore });
  } catch (e) {
    console.error("[dashboard]", e instanceof Error ? e.message : "error");
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: noStore });
  }
}
