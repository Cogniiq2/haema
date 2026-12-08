import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { NextResponse } from "next/server";
import { noStore, rateLimit, sameOrigin } from "@/lib/server/auth";
import { db } from "@/lib/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Writes a consistent copy of the demo database next to it (data/backups/).
 *  The copy stays on the server; it is never offered for download. */
export function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  if (!rateLimit("backup", 6, 60_000)) return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: noStore });
  const path = process.env.HAEMA_DB_PATH || "./data/haema-demo.db";
  if (path === ":memory:") return NextResponse.json({ error: "no_file" }, { status: 400, headers: noStore });
  try {
    const dir = join(dirname(resolve(path)), "backups");
    mkdirSync(dir, { recursive: true });
    const name = `haema-demo-${new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)}.db`;
    db().exec(`VACUUM INTO '${join(dir, name).replace(/'/g, "''")}'`);
    return NextResponse.json({ ok: true, file: `backups/${name}` }, { headers: noStore });
  } catch (e) {
    console.error("[backup] failed:", e instanceof Error ? e.message : "unknown error");
    return NextResponse.json({ error: "backup_failed" }, { status: 500, headers: noStore });
  }
}
