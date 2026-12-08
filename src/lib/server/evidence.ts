// Evidence of what has actually been observed on this installation. Stored in
// the meta table under "ev_*" keys, which survive a dataset reset. The presenter
// readiness panel shows these values; nothing here is inferred from configuration.
import { getMeta, setMeta, type DB } from "./db";
import { isBrowserConversation } from "./voice";

export interface Evidence { at: string; [k: string]: unknown }

export function writeEvidence(db: DB, key: string, data: Record<string, unknown> = {}) {
  setMeta(db, `ev_${key}`, JSON.stringify({ at: new Date().toISOString(), ...data }));
}
export function readEvidence(db: DB, key: string): Evidence | null {
  const v = getMeta(db, `ev_${key}`);
  if (!v) return null;
  try { return JSON.parse(v) as Evidence; } catch { return { at: v }; }
}

/** Called after every authenticated tool request. A call counts as "voice"
 *  evidence only when its conversation id was reported by a logged-in browser
 *  running the ElevenLabs SDK, i.e. it cannot be produced by curl alone. */
export function recordToolCall(db: DB, tool: string, args: Record<string, unknown>, body: object) {
  try {
    const b = body as { ok?: boolean; status?: string; replayed?: boolean; kind?: string; appointment?: { reference?: string } };
    writeEvidence(db, "tool_call", { tool, ok: b.ok === true });
    if (!isBrowserConversation(args.conversation_id)) return;
    writeEvidence(db, "voice_tool_call", { tool, ok: b.ok === true });
    if (tool === "confirm_action" && b.ok === true && b.status === "executed" && !b.replayed) {
      writeEvidence(db, "voice_commit", { kind: b.kind, reference: b.appointment?.reference });
    }
  } catch { /* evidence must never break a tool call */ }
}
