// Evidence of what has actually been observed on this installation. Stored in
// the meta table under "ev_*" keys, which survive a dataset reset. The presenter
// readiness panel shows these values; nothing here is inferred from configuration.
//
// Voice evidence has two stages:
//   1. candidate  a committed confirm_action whose conversation id a logged-in
//                 browser reported. This can be produced by a script and is
//                 therefore NEVER shown as ready.
//   2. verified   ElevenLabs itself confirms, via the authenticated conversation
//                 API, that this conversation exists and belongs to the
//                 configured agent. Only this stage turns the indicator green.
import { getMeta, setMeta, type DB } from "./db";
import { isBrowserConversation } from "./voice";

export interface Evidence { at: string; [k: string]: unknown }
export interface VoiceCandidate { conversation_id: string; tool: string; reference?: string; kind?: string; at: string; checked?: string; result?: string }

export function writeEvidence(db: DB, key: string, data: Record<string, unknown> = {}) {
  setMeta(db, `ev_${key}`, JSON.stringify({ at: new Date().toISOString(), ...data }));
}
export function readEvidence(db: DB, key: string): Evidence | null {
  const v = getMeta(db, `ev_${key}`);
  if (!v) return null;
  try { return JSON.parse(v) as Evidence; } catch { return { at: v }; }
}

const CANDIDATES = "voice_candidates";
export function readCandidates(db: DB): VoiceCandidate[] {
  try { return (JSON.parse(getMeta(db, `ev_${CANDIDATES}`) ?? "[]") as VoiceCandidate[]).filter((c) => typeof c?.conversation_id === "string"); }
  catch { return []; }
}
const writeCandidates = (db: DB, list: VoiceCandidate[]) => setMeta(db, `ev_${CANDIDATES}`, JSON.stringify(list.slice(-10)));

/** Called after every authenticated tool request. Records candidates only. */
export function recordToolCall(db: DB, tool: string, args: Record<string, unknown>, body: object) {
  try {
    const b = body as { ok?: boolean; status?: string; replayed?: boolean; kind?: string; appointment?: { reference?: string } };
    writeEvidence(db, "tool_call", { tool, ok: b.ok === true });
    const conv = args.conversation_id;
    if (typeof conv !== "string" || !isBrowserConversation(conv)) return;
    if (tool === "confirm_action" && b.ok === true && b.status === "executed" && !b.replayed) {
      const list = readCandidates(db).filter((c) => c.conversation_id !== conv);
      list.push({ conversation_id: conv, tool, kind: b.kind, reference: b.appointment?.reference, at: new Date().toISOString() });
      writeCandidates(db, list);
    }
  } catch { /* evidence must never break a tool call */ }
}

type Fetch = typeof fetch;
const AGENT_RE = /^agent_[a-z0-9]+$/i;
let lastRun = 0;

/** Asks ElevenLabs about every unverified candidate. A candidate is verified
 *  only if GET /v1/convai/conversations/{id} succeeds with the server's API key
 *  and returns agent_id equal to HAEMA_DEMO_AGENT_ID. Read-only towards
 *  ElevenLabs. Without credentials nothing can be verified. */
export async function verifyVoiceCandidates(db: DB, opts: { fetchImpl?: Fetch; force?: boolean } = {}): Promise<void> {
  const key = process.env.ELEVENLABS_API_KEY, agent = process.env.HAEMA_DEMO_AGENT_ID || "";
  if (!key || !AGENT_RE.test(agent)) return;
  if (!opts.force && Date.now() - lastRun < 30_000) return;
  lastRun = Date.now();
  const f = opts.fetchImpl ?? fetch;
  const list = readCandidates(db);
  let changed = false;
  for (const c of list) {
    if (c.result === "verified" || c.result === "rejected") continue;
    let result = "unreachable";
    try {
      const r = await f(`https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(c.conversation_id)}`,
        { headers: { "xi-api-key": key }, cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const body = (await r.json()) as { agent_id?: unknown; conversation_id?: unknown; status?: unknown };
        result = body.agent_id === agent && (body.conversation_id === undefined || body.conversation_id === c.conversation_id) && body.status !== "failed" ? "verified" : "rejected";
      } else if (r.status === 404 || r.status === 422 || r.status === 400) result = "rejected";
      else result = `http_${r.status}`;
    } catch { /* stays unreachable, retried later */ }
    c.checked = new Date().toISOString(); c.result = result; changed = true;
    if (result === "verified") writeEvidence(db, "voice_verified", { conversation_id: c.conversation_id, agent_id: agent, reference: c.reference, kind: c.kind, committed_at: c.at });
  }
  if (changed) writeCandidates(db, list);
}

/** Verified voice evidence, but only for the agent that is configured now. */
export function verifiedVoice(db: DB): Evidence | null {
  const e = readEvidence(db, "voice_verified");
  return e && e.agent_id === process.env.HAEMA_DEMO_AGENT_ID ? e : null;
}
export function resetVerificationThrottleForTests() { lastRun = 0; }
