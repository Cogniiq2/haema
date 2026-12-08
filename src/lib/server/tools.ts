// The 13 server-tool contracts exposed to the ElevenLabs agent.
// POST /api/tools/<name> · Authorization: Bearer <HAEMA_TOOL_TOKEN> · JSON body.
import { createHash } from "node:crypto";
import { now, type DB } from "./db";
import * as S from "./service";

type Args = Record<string, unknown>;
interface ToolDef { mutating: boolean; run: (db: DB, a: Args) => object }

export const TOOLS: Record<string, ToolDef> = {
  get_current_datetime: { mutating: false, run: (db) => ({ ok: true, ...S.getCurrentDatetime(db) }) },
  get_centers: { mutating: false, run: (db) => ({ ok: true, ...S.getCenters(db) }) },
  verify_donor: { mutating: false, run: S.verifyDonor },
  register_new_donor: { mutating: true, run: S.registerNewDonor },
  check_availability: { mutating: false, run: S.checkAvailability },
  find_alternative_slots: { mutating: false, run: S.findAlternativeSlots },
  get_donor_appointments: { mutating: false, run: S.getDonorAppointments },
  prepare_booking: { mutating: true, run: S.prepareBooking },
  prepare_reschedule: { mutating: true, run: S.prepareReschedule },
  prepare_cancellation: { mutating: true, run: S.prepareCancellation },
  confirm_action: { mutating: true, run: S.confirmAction },
  get_transaction_status: { mutating: false, run: S.getTransactionStatus },
  request_medical_callback: { mutating: true, run: S.requestMedicalCallback },
};

const activity = globalThis as unknown as { __haemaLastToolCall?: number };
export const lastToolCallAt = () => activity.__haemaLastToolCall ?? 0;

/** Executes a tool. Business errors are returned as { ok:false } with HTTP 200
 *  so the agent can read and explain them; it never throws. */
export function runTool(db: DB, name: string, args: Args, idempotencyKey?: string | null): { status: number; body: object } {
  const tool = TOOLS[name];
  if (!tool) return { status: 404, body: { ok: false, error: { code: "UNKNOWN_TOOL", message: "Unbekanntes Werkzeug." } } };
  activity.__haemaLastToolCall = Date.now();

  const key = (idempotencyKey || (typeof args.request_id === "string" ? args.request_id : "")).slice(0, 128);
  const hash = createHash("sha256").update(name + JSON.stringify(args)).digest("hex");
  if (key && tool.mutating) {
    const prev = db.prepare("SELECT tool, body_hash, response FROM requests WHERE request_id = ?").get(key) as { tool: string; body_hash: string; response: string } | undefined;
    if (prev) {
      if (prev.tool !== name || prev.body_hash !== hash) {
        return { status: 200, body: { ok: false, error: { code: "IDEMPOTENCY_KEY_REUSED", message: "Diese Anfragekennung wurde bereits für eine andere Anfrage verwendet." } } };
      }
      return { status: 200, body: { ...JSON.parse(prev.response), replayed: true } };
    }
  }

  let body: object;
  try {
    body = tool.run(db, args);
  } catch (e) {
    if (e instanceof S.Biz) {
      body = { ok: false, error: { code: e.code, message: e.messageDe, agent_hint: e.hint }, ...e.extra };
    } else {
      console.error(`[tools] ${name} failed:`, e instanceof Error ? e.message : "unknown error");
      return { status: 500, body: { ok: false, error: { code: "INTERNAL_ERROR", message: "Der Vorgang konnte gerade nicht ausgeführt werden.", agent_hint: "Temporary failure. For confirm_action, call get_transaction_status before retrying." } } };
    }
  }
  if (key && tool.mutating) {
    db.prepare("INSERT OR IGNORE INTO requests(request_id, tool, body_hash, response, created_at) VALUES (?,?,?,?,?)")
      .run(key, name, hash, JSON.stringify(body), now().toISOString());
  }
  return { status: 200, body };
}
