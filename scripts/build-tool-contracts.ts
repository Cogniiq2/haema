// Generates integrations/elevenlabs/server-tools.json: the single authoritative
// contract for the 13 webhook tools. Definitions are written here once; every
// example request/response is produced by running the real backend code against
// a fresh in-memory database with a fixed clock. tests/contracts.test.ts replays
// the same scenario and fails if the file and the implementation ever diverge.
//
//   npm run contracts:build
import { writeFileSync } from "node:fs";
import { openDatabase, setClockForTests } from "../src/lib/server/db";
import { runTool, TOOLS } from "../src/lib/server/tools";

type J = Record<string, unknown>;
interface Param { name: string; type: "string" | "integer"; required: boolean; description: string }
interface Def {
  name: string; purpose: string; description: string; access: "read" | "write"; conversation: boolean; params: Param[];
  confirmation: string; idempotency: string; on_success: string; on_failure: string; error_codes: Record<string, string>;
}

const CONV = "conv_example_0001", CONV2 = "conv_example_0002";
const MON = "2026-12-14", TUE = "2026-12-15";
const P = (name: string, description: string, required = true, type: Param["type"] = "string"): Param => ({ name, type, required, description });
const COMMON = { INVALID_CONVERSATION: "conversation_id missing or malformed. Configuration error: the dynamic variable is not mapped." };
const VERIFY = { NOT_VERIFIED: "No verified donor in this conversation. Call verify_donor or register_new_donor first.", VERIFICATION_EXPIRED: "Verification older than 30 minutes. Call verify_donor again." };

export const DEFS: Def[] = [
  { name: "get_current_datetime", purpose: "Current demonstration context", access: "read", conversation: false, params: [],
    description: "Returns the current date, time and weekday in Europe/Berlin, the next ten calendar days and the range of the synthetic demo calendar. Call this before resolving any relative date such as 'Montag', 'morgen' or 'next Tuesday'.",
    confirmation: "None.", idempotency: "Read-only. Safe to repeat.",
    on_success: "Derive the concrete date (YYYY-MM-DD) silently and continue. Do not read the list aloud.",
    on_failure: "Say that the calendar is briefly unavailable and try once more.", error_codes: {} },
  { name: "get_centers", purpose: "Location information", access: "read", conversation: false, params: [],
    description: "Lists the three Leipzig demonstration centers and which donation types exist in the synthetic calendar. Contains no addresses or opening hours.",
    confirmation: "None.", idempotency: "Read-only. Safe to repeat.",
    on_success: "Name the centers. Never add addresses, opening hours or directions that the tool did not return.",
    on_failure: "Say that the location list is briefly unavailable.", error_codes: {} },
  { name: "verify_donor", purpose: "Returning synthetic donor verification", access: "write", conversation: true,
    params: [P("donor_number", "Donor number as spoken by the caller, e.g. '1001' or 'DEMO-1001'. Digits are enough."), P("birth_date", "Date of birth as YYYY-MM-DD.")],
    description: "Verifies a returning donor by donor number and date of birth and binds the verification to this conversation for 30 minutes. Required before reading, booking, rescheduling or cancelling appointments.",
    confirmation: "None. Writes only the verification state of this conversation.", idempotency: "Safe to repeat. Five failed attempts lock verification for the conversation.",
    on_success: "Greet the caller by first name and continue with the request. upcoming_appointments lists existing appointments.",
    on_failure: "VERIFICATION_FAILED: ask the caller to repeat both values; never reveal which one was wrong. VERIFICATION_LOCKED: stop asking and offer a callback by staff.",
    error_codes: { ...COMMON, VERIFICATION_FAILED: "Number and birth date do not match a profile.", VERIFICATION_LOCKED: "Five failed attempts in this conversation." } },
  { name: "register_new_donor", purpose: "Synthetic first-time donor registration", access: "write", conversation: true,
    params: [P("birth_date", "Date of birth as YYYY-MM-DD (fictional)."), P("first_name", "Optional first name, used only to address the caller. It is not stored.", false)],
    description: "Creates a synthetic first-time donor profile under a server-generated alias and verifies the caller for this conversation. The spoken name is never stored. First-time donors can only book donation_type 'ersttermin'.",
    confirmation: "Ask the caller whether a test profile should be created before calling.", idempotency: "One profile per conversation. Repeating the call with the same birth date returns the same profile (replayed: true).",
    on_success: "Tell the caller their test donor number once, then offer an 'ersttermin'. Do not promise an immediate plasma donation.",
    on_failure: "BIRTH_DATE_OUT_OF_RANGE: make no eligibility statement; offer a callback by staff. REGISTRATION_LIMIT: explain that no further test profiles can be created right now.",
    error_codes: { ...COMMON, INVALID_BIRTH_DATE: "birth_date not readable.", BIRTH_DATE_OUT_OF_RANGE: "Demo rule: age 18 to 100.", ALREADY_REGISTERED: "A different profile was already created in this conversation.", REGISTRATION_LIMIT: "Demo limit of voice-created profiles reached; presenter must reset." } },
  { name: "check_availability", purpose: "Appointment availability", access: "read", conversation: false,
    params: [P("center", "leipzig-markt, leipzig-gohlis-arkaden or leipzig-connewitz. Spoken forms such as 'Markt' or 'Gohlis' are accepted."), P("date", "YYYY-MM-DD."), P("donation_type", "plasma, vollblut or ersttermin."),
      P("earliest_time", "Optional earliest start time, HH:MM (24h). 'After work' means 16:00.", false), P("latest_time", "Optional latest start time, HH:MM (24h).", false)],
    description: "Returns the free appointment slots at one center on one date for one donation type, optionally inside a time window. This and find_alternative_slots are the only sources of availability. May be called before verification.",
    confirmation: "None.", idempotency: "Read-only. Safe to repeat. Availability can change between calls.",
    on_success: "count > 0: offer at most two slots. count = 0: say so clearly and ask whether you may look at the other Leipzig centers; do not search without agreement.",
    on_failure: "Follow agent_hint, correct the parameter and call again. Never guess availability.",
    error_codes: { INVALID_CENTER: "center missing.", UNKNOWN_CENTER: "Not one of the three demo centers.", INVALID_DATE: "date not readable.", INVALID_DONATION_TYPE: "donation_type not recognised." } },
  { name: "find_alternative_slots", purpose: "Alternative location availability", access: "read", conversation: false,
    params: [P("date", "YYYY-MM-DD."), P("donation_type", "plasma, vollblut or ersttermin."), P("exclude_center", "Optional center that was already checked and has nothing suitable.", false),
      P("earliest_time", "Optional earliest start time, HH:MM (24h).", false), P("latest_time", "Optional latest start time, HH:MM (24h).", false)],
    description: "Searches the other Leipzig centers for free slots on the same date and time window. If the same day has nothing, it also returns slots on the next two demo days. Call only after the caller agreed to consider another center.",
    confirmation: "The caller must have agreed to look at other centers.", idempotency: "Read-only. Safe to repeat.",
    on_success: "Offer at most two options and name the center each time. The caller must explicitly choose one before prepare_booking.",
    on_failure: "Follow agent_hint. If nothing is found, offer another day.",
    error_codes: { UNKNOWN_CENTER: "exclude_center is not a demo center.", INVALID_DATE: "date not readable.", INVALID_DONATION_TYPE: "donation_type not recognised." } },
  { name: "get_donor_appointments", purpose: "Existing appointment lookup", access: "read", conversation: true, params: [],
    description: "Lists the upcoming confirmed appointments of the donor verified in this conversation. A conversation can only ever read its own verified donor.",
    confirmation: "None.", idempotency: "Read-only. Safe to repeat.",
    on_success: "Read the appointments with center, weekday, date and time. Mention the reference only if asked.",
    on_failure: "NOT_VERIFIED or VERIFICATION_EXPIRED: verify first, then call again.", error_codes: { ...COMMON, ...VERIFY } },
  { name: "prepare_booking", purpose: "Pending appointment action preparation (booking)", access: "write", conversation: true,
    params: [P("slot_id", "slot_id exactly as returned by check_availability or find_alternative_slots.", true, "integer")],
    description: "Prepares a booking for the verified donor and returns a summary plus an action_id. Nothing is booked yet. The booking happens only through confirm_action after the caller's explicit yes.",
    confirmation: "Step 1 of 2. Read summary_de or summary_en aloud and ask for an explicit yes.", idempotency: "A new prepare_* call supersedes the previous pending action of the conversation. The pending action expires after 300 seconds.",
    on_success: "Read the summary and ask: 'Soll ich den Termin so für Sie buchen?' Then wait.",
    on_failure: "SLOT_FULL: say the slot was just taken and check availability again. APPOINTMENT_CONFLICT: the donor already has an appointment that day; offer to reschedule it. FIRST_TIME_REQUIRES_ERSTTERMIN: offer an 'ersttermin'.",
    error_codes: { ...COMMON, ...VERIFY, INVALID_SLOT: "slot_id is not a positive integer.", SLOT_NOT_FOUND: "Unknown slot_id.", SLOT_IN_PAST: "Slot start time has passed.", SLOT_FULL: "No free place left.",
      APPOINTMENT_CONFLICT: "Demo rule: one active appointment per donor per day.", FIRST_TIME_REQUIRES_ERSTTERMIN: "Demo rule: first-time donors book 'ersttermin'.", ERSTTERMIN_ONLY_FOR_NEW_DONORS: "Demo rule: returning donors book 'plasma' or 'vollblut'." } },
  { name: "prepare_reschedule", purpose: "Pending appointment action preparation (rescheduling)", access: "write", conversation: true,
    params: [P("new_slot_id", "slot_id of the new slot, exactly as returned by check_availability or find_alternative_slots.", true, "integer"),
      P("appointment_reference", "Reference of the appointment to move, e.g. 'HD-4520'. Optional when the donor has exactly one upcoming appointment.", false)],
    description: "Prepares moving an existing appointment of the verified donor to a new slot of the same donation type. Nothing changes yet. The move is executed atomically by confirm_action: the appointment keeps its reference, and the old place is released only if the new one is taken.",
    confirmation: "Step 1 of 2. Read the summary (old and new appointment) and ask for an explicit yes.", idempotency: "Supersedes the previous pending action. Expires after 300 seconds.",
    on_success: "Read the summary and ask for confirmation. Then wait.",
    on_failure: "APPOINTMENT_AMBIGUOUS: ask which appointment and pass appointment_reference. TYPE_MISMATCH: choose a slot with the same donation type. In every failure case the existing appointment is unchanged; say so.",
    error_codes: { ...COMMON, ...VERIFY, INVALID_SLOT: "new_slot_id is not a positive integer.", APPOINTMENT_NOT_FOUND: "No such appointment for the verified donor (identical answer for foreign appointments).", APPOINTMENT_AMBIGUOUS: "Several upcoming appointments and no reference given.",
      APPOINTMENT_NOT_ACTIVE: "Appointment already cancelled.", APPOINTMENT_IN_PAST: "Appointment already took place.", SAME_SLOT: "New slot equals the current one.", SLOT_NOT_FOUND: "Unknown slot.", SLOT_IN_PAST: "Slot start time has passed.",
      SLOT_FULL: "No free place left.", TYPE_MISMATCH: "Demo rule: rescheduling keeps the donation type.", APPOINTMENT_CONFLICT: "Another appointment of the donor exists on the target day." } },
  { name: "prepare_cancellation", purpose: "Pending appointment action preparation (cancellation)", access: "write", conversation: true,
    params: [P("appointment_reference", "Reference of the appointment to cancel, e.g. 'HD-4520'. Optional when the donor has exactly one upcoming appointment.", false)],
    description: "Prepares the cancellation of an appointment of the verified donor. Nothing is cancelled yet; confirm_action executes it after the caller's explicit yes.",
    confirmation: "Step 1 of 2. Read the summary and ask for an explicit yes.", idempotency: "Supersedes the previous pending action. Expires after 300 seconds.",
    on_success: "Read the summary and ask whether the appointment should really be cancelled. Then wait.",
    on_failure: "APPOINTMENT_AMBIGUOUS: ask which appointment. APPOINTMENT_NOT_FOUND: call get_donor_appointments and clarify.",
    error_codes: { ...COMMON, ...VERIFY, APPOINTMENT_NOT_FOUND: "No such appointment for the verified donor.", APPOINTMENT_AMBIGUOUS: "Several upcoming appointments and no reference given.", APPOINTMENT_NOT_ACTIVE: "Already cancelled.", APPOINTMENT_IN_PAST: "Already took place." } },
  { name: "confirm_action", purpose: "Appointment booking, rescheduling and cancellation (commit)", access: "write", conversation: true,
    params: [P("action_id", "action_id returned by the prepare_* call. If omitted, the most recent action of this conversation is used.", false)],
    description: "Executes the prepared booking, rescheduling or cancellation in one database transaction. Call only after the caller said yes to the summary. status 'executed' is the only proof that something was saved.",
    confirmation: "Step 2 of 2. Requires the caller's explicit yes in the turn immediately before.",
    idempotency: "Idempotent per action_id: repeating the call returns the stored outcome with replayed: true and never executes twice. After a timeout call get_transaction_status instead of preparing again.",
    on_success: "Confirm the appointment with center, weekday, date and time. For a reschedule, name the old and the new appointment.",
    on_failure: "status 'failed' or ok:false: nothing was changed and any existing appointment is untouched; say so, check availability again and offer an alternative. ACTION_EXPIRED: prepare again and ask again.",
    error_codes: { ...COMMON, ...VERIFY, ACTION_NOT_FOUND: "No such action in this conversation.", ACTION_EXPIRED: "More than 300 seconds since preparation; nothing changed.", ACTION_SUPERSEDED: "A newer prepared action exists.",
      NOT_AUTHORIZED: "Verified donor differs from the donor of the action.", SLOT_FULL: "Slot was taken between preparation and confirmation; nothing changed.", APPOINTMENT_CONFLICT: "Donor got another appointment that day meanwhile.",
      APPOINTMENT_CHANGED: "Appointment was modified meanwhile.", APPOINTMENT_NOT_ACTIVE: "Appointment no longer active." } },
  { name: "get_transaction_status", purpose: "Operation status verification", access: "read", conversation: true,
    params: [P("action_id", "action_id to look up. If omitted, the most recent action of this conversation is used.", false)],
    description: "Reports whether a prepared action was committed. Use it whenever a confirm_action response was unclear, timed out or failed technically, before telling the caller anything and before any retry.",
    confirmation: "None.", idempotency: "Read-only. Safe to repeat.",
    on_success: "committed true: report the saved appointment from outcome; do not execute again. status 'pending': ask for confirmation and call confirm_action. Otherwise nothing was changed.",
    on_failure: "ACTION_NOT_FOUND: nothing was prepared in this conversation; start again with prepare_*.", error_codes: { ...COMMON, ACTION_NOT_FOUND: "No action in this conversation." } },
  { name: "request_medical_callback", purpose: "Synthetic callback requests", access: "write", conversation: true,
    params: [P("category", "One of: medikamente, gesundheit, spendefaehigkeit, sonstiges. Category only. Never pass medical details.")],
    description: "Records a simulated callback request for qualified staff when the caller asks a medical or eligibility question. Stores only a category, never free text. No real person is notified.",
    confirmation: "Ask the caller whether a callback is wanted before calling.", idempotency: "A repeated request with the same category within 10 minutes returns the existing reference (replayed: true).",
    on_success: "Say that the request was recorded in the test system and that qualified staff answer such questions. Give no medical assessment.",
    on_failure: "Explain that the request could not be recorded and that medical questions are answered by the medical team on site.", error_codes: { ...COMMON } },
];

interface Step { id: string; tool: string; kind: "success" | "failure"; title: string; request: J; http_status?: number; response?: J }
type Ctx = { slot: (center: string, day: string, time: string) => number; free: (day: string, type: string) => number; action: (i: number) => string; ref: () => string };

/** One continuous conversation, in order. Requests that need ids produced by
 *  earlier steps receive them through ctx. */
const SCENARIO: { id: string; tool: string; kind: "success" | "failure"; title: string; req: (c: Ctx) => J }[] = [
  { id: "s01", tool: "get_current_datetime", kind: "success", title: "Resolve 'Montag'", req: () => ({}) },
  { id: "s02", tool: "get_centers", kind: "success", title: "List the demonstration centers", req: () => ({}) },
  { id: "s03", tool: "check_availability", kind: "success", title: "Markt, Monday after work: nothing free", req: () => ({ center: "leipzig-markt", date: MON, donation_type: "plasma", earliest_time: "16:00" }) },
  { id: "s04", tool: "check_availability", kind: "failure", title: "Unreadable date", req: () => ({ center: "leipzig-markt", date: "Montag", donation_type: "plasma" }) },
  { id: "s05", tool: "find_alternative_slots", kind: "success", title: "Other centers, same evening", req: () => ({ date: MON, donation_type: "plasma", exclude_center: "leipzig-markt", earliest_time: "16:00" }) },
  { id: "s06", tool: "find_alternative_slots", kind: "failure", title: "Unknown donation type", req: () => ({ date: MON, donation_type: "thrombozyten" }) },
  { id: "s07", tool: "get_donor_appointments", kind: "failure", title: "Lookup before verification", req: () => ({ conversation_id: CONV }) },
  { id: "s08", tool: "verify_donor", kind: "failure", title: "Wrong date of birth", req: () => ({ conversation_id: CONV, donor_number: "1001", birth_date: "1990-03-15" }) },
  { id: "s09", tool: "verify_donor", kind: "success", title: "Returning donor verified", req: () => ({ conversation_id: CONV, donor_number: "1001", birth_date: "1990-03-14" }) },
  { id: "s10", tool: "prepare_booking", kind: "failure", title: "Slot already taken", req: (c) => ({ conversation_id: CONV, slot_id: c.slot("leipzig-markt", MON, "16:15") }) },
  { id: "s11", tool: "prepare_booking", kind: "success", title: "Prepare Gohlis 16:30", req: (c) => ({ conversation_id: CONV, slot_id: c.slot("leipzig-gohlis-arkaden", MON, "16:30") }) },
  { id: "s12", tool: "get_transaction_status", kind: "success", title: "Status before confirmation", req: (c) => ({ conversation_id: CONV, action_id: c.action(0) }) },
  { id: "s13", tool: "confirm_action", kind: "success", title: "Booking committed", req: (c) => ({ conversation_id: CONV, action_id: c.action(0) }) },
  { id: "s14", tool: "confirm_action", kind: "success", title: "Repeated confirmation is replayed, not executed twice", req: (c) => ({ conversation_id: CONV, action_id: c.action(0) }) },
  { id: "s15", tool: "confirm_action", kind: "failure", title: "Unknown action", req: () => ({ conversation_id: CONV, action_id: "act_000000000000" }) },
  { id: "s16", tool: "get_transaction_status", kind: "failure", title: "No action in this conversation", req: () => ({ conversation_id: CONV2 }) },
  { id: "s17", tool: "get_donor_appointments", kind: "success", title: "Existing appointment", req: () => ({ conversation_id: CONV }) },
  { id: "s18", tool: "prepare_reschedule", kind: "failure", title: "Different donation type", req: (c) => ({ conversation_id: CONV, new_slot_id: c.free(TUE, "vollblut") }) },
  { id: "s19", tool: "prepare_reschedule", kind: "success", title: "Prepare move to Tuesday 14:15 at Markt", req: (c) => ({ conversation_id: CONV, new_slot_id: c.slot("leipzig-markt", TUE, "14:15") }) },
  { id: "s20", tool: "confirm_action", kind: "success", title: "Reschedule committed (same reference)", req: (c) => ({ conversation_id: CONV, action_id: c.action(1) }) },
  { id: "s21", tool: "request_medical_callback", kind: "success", title: "Medication question", req: () => ({ conversation_id: CONV, category: "medikamente" }) },
  { id: "s22", tool: "request_medical_callback", kind: "failure", title: "Conversation id not mapped", req: () => ({ category: "medikamente" }) },
  { id: "s23", tool: "prepare_cancellation", kind: "success", title: "Prepare cancellation", req: (c) => ({ conversation_id: CONV, appointment_reference: c.ref() }) },
  { id: "s24", tool: "confirm_action", kind: "success", title: "Cancellation committed", req: (c) => ({ conversation_id: CONV, action_id: c.action(2) }) },
  { id: "s25", tool: "prepare_cancellation", kind: "failure", title: "Already cancelled", req: (c) => ({ conversation_id: CONV, appointment_reference: c.ref() }) },
  { id: "s26", tool: "register_new_donor", kind: "failure", title: "Under 18", req: () => ({ conversation_id: CONV2, first_name: "Kim", birth_date: "2012-05-20" }) },
  { id: "s27", tool: "register_new_donor", kind: "success", title: "First-time donor test profile", req: () => ({ conversation_id: CONV2, first_name: "Kim", birth_date: "1999-05-20" }) },
  { id: "s28", tool: "prepare_booking", kind: "failure", title: "First-time donor asks for plasma", req: (c) => ({ conversation_id: CONV2, slot_id: c.slot("leipzig-connewitz", MON, "17:15") }) },
];

export const CLOCK = "2026-12-10T11:00:00Z"; // Thu 10.12.2026, 12:00 Europe/Berlin

export function runScenario(): Step[] {
  setClockForTests(() => new Date(CLOCK));
  const db = openDatabase(":memory:");
  const actions: string[] = []; let ref = "";
  const ctx: Ctx = {
    slot: (center, day, time) => (db.prepare("SELECT s.id FROM slots s JOIN centers c ON c.id = s.center_id WHERE c.slug = ? AND s.starts_at = ?").get(center, `${day}T${time}`) as { id: number }).id,
    free: (day, type) => (db.prepare(`SELECT s.id FROM slots s WHERE s.day = ? AND s.donation_type = ?
      AND s.capacity > (SELECT COUNT(*) FROM appointments a WHERE a.slot_id = s.id AND a.status = 'confirmed') ORDER BY s.starts_at LIMIT 1`).get(day, type) as { id: number }).id,
    action: (i) => actions[i]!, ref: () => ref,
  };
  const steps = SCENARIO.map((s) => {
    const request = s.req(ctx);
    const out = runTool(db, s.tool, request);
    const response = out.body as J;
    if (s.tool.startsWith("prepare_") && typeof response.action_id === "string") actions.push(response.action_id);
    const appt = response.appointment as { reference?: string } | undefined;
    if (appt?.reference) ref = appt.reference;
    return { id: s.id, tool: s.tool, kind: s.kind, title: s.title, request, http_status: out.status, response };
  });
  setClockForTests(null);
  return steps;
}

export function build() {
  const steps = runScenario();
  for (const s of steps) {
    const ok = s.response!.ok === true;
    if ((s.kind === "success") !== ok) throw new Error(`Scenario step ${s.id} (${s.tool}) expected ${s.kind} but got ${JSON.stringify(s.response).slice(0, 200)}`);
  }
  const missing = Object.keys(TOOLS).filter((n) => !DEFS.some((d) => d.name === n));
  if (missing.length || DEFS.length !== Object.keys(TOOLS).length) throw new Error(`Definitions out of sync with implementation: ${missing.join(", ")}`);
  const pick = (tool: string, kind: Step["kind"]) => {
    const s = steps.find((x) => x.tool === tool && x.kind === kind);
    // Tools without parameters have no business error; their only failure is at transport level.
    if (!s && kind === "failure") return { scenario_step: null, title: "Missing or wrong bearer token (transport level, verified over HTTP in tests/e2e.mjs)", request: {}, http_status: 401, response: { ok: false, error: { code: "UNAUTHORIZED" } } };
    return s ? { scenario_step: s.id, title: s.title, request: s.request, http_status: s.http_status, response: s.response } : null;
  };
  return {
    schema_version: "1.0",
    title: "Haema demonstration · ElevenLabs server tools (canonical contract)",
    source_of_truth: "Generated by scripts/build-tool-contracts.ts from the running implementation in src/lib/server. Do not edit by hand; run `npm run contracts:build`.",
    example_clock: { utc: CLOCK, note: "All examples were produced with this fixed time (Thu 10.12.2026, 12:00 Europe/Berlin) on the freshly seeded synthetic dataset. action_id values are random per call." },
    base_url: "{{HAEMA_DEMO_BASE_URL}}",
    url_pattern: "{{HAEMA_DEMO_BASE_URL}}/api/tools/<tool name>",
    method: "POST",
    content_type: "application/json",
    authentication: {
      header: "Authorization", value: "Bearer {{HAEMA_TOOL_TOKEN}}",
      note: "Same token for all 13 tools. Store it as a secret in ElevenLabs. The endpoints accept no cookie or interactive login; without a valid token they answer 401.",
    },
    conversation_identifier: {
      parameter: "conversation_id", dynamic_variable: "system__conversation_id", pattern: "^[A-Za-z0-9_.:-]{6,128}$",
      note: "Must be configured as a dynamic variable on the tool parameter so the ElevenLabs platform fills it in. It must not be a value the language model writes. Verification, pending actions and registrations are bound to it.",
      required_by: DEFS.filter((d) => d.conversation).map((d) => d.name),
    },
    timeout: { response_timeout_secs: 20, note: "Typical server time is below 50 ms. After a timeout of confirm_action the agent calls get_transaction_status before anything else." },
    retry: { optional_header: "Idempotency-Key", optional_body_field: "request_id", note: "Optional. If present on a write tool, a repeated request with the same key and body returns the first response with replayed: true; the same key with a different body returns IDEMPOTENCY_KEY_REUSED." },
    response_envelope: {
      success: "HTTP 200 with { ok: true, … }",
      business_error: "HTTP 200 with { ok: false, error: { code, message, agent_hint } }. message is German text suitable for the caller; agent_hint is an English instruction for the agent.",
    },
    transport_status_codes: {
      "200": "Request processed. Read `ok` to distinguish success from a business error.",
      "400": "INVALID_JSON: body is not a JSON object.",
      "401": "UNAUTHORIZED: missing or wrong bearer token.",
      "403": "CONVERSATION_NOT_REGISTERED: only when HAEMA_REQUIRE_BROWSER_CONVERSATION=1 and the conversation was not started on the demo website.",
      "404": "UNKNOWN_TOOL: no such tool name.",
      "413": "PAYLOAD_TOO_LARGE: body above 8 KB.",
      "429": "RATE_LIMITED: more than 240 calls per minute.",
      "500": "INTERNAL_ERROR: unexpected failure; for confirm_action call get_transaction_status before retrying.",
      "503": "NOT_CONFIGURED: HAEMA_TOOL_TOKEN is not set on the server.",
    },
    synthetic_rules_notice: "Rules such as 'one appointment per donor per day', 'first-time donors book an Ersttermin', 'rescheduling keeps the donation type' and the age range are demonstration rules of this synthetic backend. They are not statements about Haema's real scheduling or eligibility requirements.",
    tools: DEFS.map((d) => ({
      name: d.name, purpose: d.purpose, description: d.description, access: d.access,
      method: "POST", path: `/api/tools/${d.name}`, url: `{{HAEMA_DEMO_BASE_URL}}/api/tools/${d.name}`,
      authentication_header: "Authorization: Bearer {{HAEMA_TOOL_TOKEN}}",
      parameters: [
        ...d.params.map((p) => ({ ...p, filled_by: "agent" })),
        ...(d.conversation ? [{ name: "conversation_id", type: "string", required: true, description: "Trusted conversation identifier.", filled_by: "platform", dynamic_variable: "system__conversation_id" }] : []),
      ],
      dynamic_variables: d.conversation ? ["system__conversation_id"] : [],
      confirmation: d.confirmation, timeout_seconds: 20, idempotency: d.idempotency,
      agent_after_success: d.on_success, agent_after_failure: d.on_failure,
      error_codes: d.error_codes,
      examples: { success: pick(d.name, "success"), failure: pick(d.name, "failure") },
      // Shape of `tool_config` for POST /v1/convai/tools (webhook tool).
      elevenlabs_tool_config: {
        type: "webhook", name: d.name, description: d.description, response_timeout_secs: 20,
        api_schema: {
          url: `{{HAEMA_DEMO_BASE_URL}}/api/tools/${d.name}`, method: "POST",
          request_headers: { Authorization: "Bearer {{HAEMA_TOOL_TOKEN}}" },
          request_body_schema: {
            type: "object",
            required: [...d.params.filter((p) => p.required).map((p) => p.name), ...(d.conversation ? ["conversation_id"] : [])],
            properties: {
              ...Object.fromEntries(d.params.map((p) => [p.name, { type: p.type, description: p.description }])),
              ...(d.conversation ? { conversation_id: { type: "string", dynamic_variable: "system__conversation_id" } } : {}),
            },
          },
        },
      },
    })),
    verification_scenario: steps,
  };
}

/** Human-readable reference, rendered from the same data as the JSON file. */
function reference(c: ReturnType<typeof build>): string {
  const code = (v: unknown) => "```json\n" + JSON.stringify(v, null, 2) + "\n```";
  const L: string[] = [
    "# ElevenLabs server tools: reference", "",
    "> Generated by `npm run contracts:build` from the running implementation. Do not edit by hand.",
    "> Machine-readable source: `integrations/elevenlabs/server-tools.json`.", "",
    `All tools: \`POST ${c.url_pattern}\` · header \`${c.authentication.header}: ${c.authentication.value}\` · JSON body · timeout ${c.timeout.response_timeout_secs} s.`, "",
    `Examples were produced at ${c.example_clock.utc} on the freshly seeded dataset. \`action_id\` values differ on every run.`, "",
    "| # | Tool | Purpose | Access | Conversation id |", "|---|---|---|---|---|",
    ...c.tools.map((t, i) => `| ${i + 1} | \`${t.name}\` | ${t.purpose} | ${t.access} | ${t.dynamic_variables.length ? "required" : "not used"} |`), "",
    "## Transport status codes", "", ...Object.entries(c.transport_status_codes).map(([k, v]) => `- **${k}** ${v}`), "",
    `Business errors arrive as ${c.response_envelope.business_error}`, "",
  ];
  c.tools.forEach((t, i) => {
    L.push(`## ${i + 1}. ${t.name}`, "", t.description, "",
      `- **URL** \`POST ${t.url}\``, `- **Access** ${t.access}`, `- **Confirmation** ${t.confirmation}`, `- **Retry / idempotency** ${t.idempotency}`,
      `- **After success** ${t.agent_after_success}`, `- **After failure** ${t.agent_after_failure}`, "",
      "| Parameter | Type | Required | Filled by | Description |", "|---|---|---|---|---|",
      ...(t.parameters.length ? t.parameters.map((p) => `| \`${p.name}\` | ${p.type} | ${p.required ? "yes" : "no"} | ${"dynamic_variable" in p ? `platform: \`${p.dynamic_variable}\`` : "agent"} | ${p.description} |`) : ["| (none) | | | | Send an empty JSON object. |"]), "");
    const codes = Object.entries(t.error_codes);
    if (codes.length) L.push("Error codes: " + codes.map(([k, v]) => `\`${k}\` (${v})`).join(" · "), "");
    for (const [label, ex] of [["Success", t.examples.success], ["Failure", t.examples.failure]] as const) {
      if (!ex) continue;
      L.push(`**${label}: ${ex.title}** (HTTP ${ex.http_status})`, "", "Request", "", code(ex.request), "", "Response", "", code(ex.response), "");
    }
  });
  return L.join("\n");
}

if (process.argv[1]?.endsWith("build-tool-contracts.ts")) {
  const contract = build();
  const out = new URL("../integrations/elevenlabs/server-tools.json", import.meta.url);
  writeFileSync(out, JSON.stringify(contract, null, 2) + "\n");
  writeFileSync(new URL("../docs/ELEVENLABS_TOOLS_REFERENCE.md", import.meta.url), reference(contract) + "\n");
  console.log(`Wrote ${out.pathname} and docs/ELEVENLABS_TOOLS_REFERENCE.md`);
}
