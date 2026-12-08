import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDatabase, resetDatabase, setClockForTests, type DB } from "../src/lib/server/db";
import { dashboardSnapshot } from "../src/lib/server/dashboard";
import { runTool, TOOLS } from "../src/lib/server/tools";
import { readCandidates, recordToolCall, resetVerificationThrottleForTests, verifiedVoice, verifyVoiceCandidates } from "../src/lib/server/evidence";
import { readiness } from "../src/lib/server/readiness";
import { activeVoiceCount, markVoiceActive, reserveConversation, resetVoiceRegistryForTests, voiceActive } from "../src/lib/server/voice";

type R = Record<string, any>;
let t0 = Date.parse("2026-12-10T11:00:00Z"); // Thu 10.12.2026 12:00 Berlin
setClockForTests(() => new Date(t0));
const advance = (ms: number) => { t0 += ms; };

const fresh = () => openDatabase(":memory:");
const call = (db: DB, tool: string, args: R = {}, key?: string) => runTool(db, tool, args, key).body as R;
const MON = "2026-12-14", TUE = "2026-12-15";
let convSeq = 0;
const conv = () => `conv_test_${++convSeq}_abcdef`;

function verify(db: DB, c: string, n = "1001", birth = "1990-03-14") {
  const r = call(db, "verify_donor", { conversation_id: c, donor_number: n, birth_date: birth });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
}
function slot(db: DB, center: string, date: string, time: string, type = "plasma"): number {
  const row = db.prepare(`SELECT s.id FROM slots s JOIN centers c ON c.id = s.center_id WHERE c.slug LIKE ? AND s.starts_at = ? AND s.donation_type = ?`)
    .get(`%${center}%`, `${date}T${time}`, type) as { id: number } | undefined;
  assert.ok(row, `slot ${center} ${date} ${time}`);
  return row.id;
}
function book(db: DB, c: string, slotId: number): R {
  const p = call(db, "prepare_booking", { conversation_id: c, slot_id: slotId });
  assert.equal(p.ok, true, JSON.stringify(p));
  return call(db, "confirm_action", { conversation_id: c, action_id: p.action_id });
}
const activeCount = (db: DB) => (db.prepare("SELECT COUNT(*) n FROM appointments WHERE status='confirmed'").get() as { n: number }).n;

test("exactly 13 tool contracts are exposed", () => {
  assert.equal(Object.keys(TOOLS).length, 13);
  assert.equal(runTool(fresh(), "nope", {}).status, 404);
});

test("seed: three Leipzig centers and the documented demonstration fixtures", () => {
  const db = fresh();
  const centers = call(db, "get_centers").centers;
  assert.deepEqual(centers.map((c: R) => c.name), ["Leipzig-Markt", "Leipzig-Gohlis Arkaden", "Leipzig-Connewitz"]);
  const markt = call(db, "check_availability", { center: "Leipzig-Markt", date: MON, donation_type: "Plasmaspende", earliest_time: "16:00" });
  assert.equal(markt.count, 0);
  assert.match(markt.agent_hint, /find_alternative_slots/);
  const alt = call(db, "find_alternative_slots", { date: MON, donation_type: "plasma", exclude_center: "markt", earliest_time: "16:00" });
  assert.deepEqual(alt.alternatives_same_day.map((s: R) => `${s.center}@${s.time}`), ["leipzig-gohlis-arkaden@16:30", "leipzig-connewitz@17:15"]);
  const tue = call(db, "check_availability", { center: "markt", date: "15.12.2026", donation_type: "plasma", earliest_time: "12:00" });
  assert.deepEqual(tue.available_slots.map((s: R) => s.time), ["14:15"]);
  assert.equal(dashboardSnapshot(db).events.length, 0, "no fabricated activity after seeding");
});

test("get_current_datetime resolves weekdays in Europe/Berlin", () => {
  const r = call(fresh(), "get_current_datetime");
  assert.equal(r.today, "2026-12-10");
  assert.equal(r.weekday_de, "Donnerstag");
  assert.equal(r.upcoming_days.find((d: R) => d.weekday_en === "Monday").date, MON);
});

test("verification: wrong data fails without leaking, locks after 5 attempts, is conversation-bound", () => {
  const db = fresh(), c = conv();
  const bad = call(db, "verify_donor", { conversation_id: c, donor_number: "DEMO-1001", birth_date: "1990-03-15" });
  assert.equal(bad.error.code, "VERIFICATION_FAILED");
  assert.equal(call(db, "get_donor_appointments", { conversation_id: c }).error.code, "NOT_VERIFIED");
  verify(db, c, "DEMO 1001", "14.03.1990");
  assert.equal(call(db, "get_donor_appointments", { conversation_id: c }).ok, true);
  assert.equal(call(db, "get_donor_appointments", { conversation_id: conv() }).error.code, "NOT_VERIFIED", "other conversation is not verified");
  const c2 = conv();
  for (let i = 0; i < 5; i++) call(db, "verify_donor", { conversation_id: c2, donor_number: "1001", birth_date: "2000-01-01" });
  assert.equal(call(db, "verify_donor", { conversation_id: c2, donor_number: "1001", birth_date: "1990-03-14" }).error.code, "VERIFICATION_LOCKED");
  assert.equal(call(db, "verify_donor", { donor_number: "1001", birth_date: "1990-03-14" }).error.code, "INVALID_CONVERSATION");
  assert.equal(call(db, "verify_donor", { conversation_id: "{{system__conversation_id}}", donor_number: "1001", birth_date: "1990-03-14" }).error.code, "INVALID_CONVERSATION");
});

test("expired verification blocks preparation and confirmation", () => {
  const db = fresh(), c = conv();
  verify(db, c);
  const p = call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "gohlis", MON, "16:30") });
  advance(31 * 60_000);
  assert.equal(call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "gohlis", MON, "16:30") }).error.code, "VERIFICATION_EXPIRED");
  assert.equal(call(db, "confirm_action", { conversation_id: c, action_id: p.action_id }).ok, false);
  assert.equal(activeCount(db), activeCount(fresh()));
  advance(-31 * 60_000);
});

test("booking requires explicit two-step confirmation and commits real state", () => {
  const db = fresh(), c = conv(), before = activeCount(db);
  verify(db, c);
  const id = slot(db, "gohlis", MON, "16:30");
  const p = call(db, "prepare_booking", { conversation_id: c, slot_id: id });
  assert.equal(p.status, "pending_confirmation");
  assert.match(p.summary_de, /Montag, 14\.12\.2026 um 16:30 Uhr in Leipzig-Gohlis Arkaden/);
  assert.equal(activeCount(db), before, "prepare does not mutate appointments");
  assert.equal(call(db, "get_transaction_status", { conversation_id: c, action_id: p.action_id }).committed, false);
  const r = call(db, "confirm_action", { conversation_id: c, action_id: p.action_id });
  assert.equal(r.result, "booked");
  assert.equal(activeCount(db), before + 1);
  const snap = dashboardSnapshot(db);
  const appt = snap.appointments.find((a) => a.reference === r.appointment.reference)!;
  assert.equal(appt.donor, "Anna B.");
  assert.equal(appt.centerName, "Leipzig-Gohlis Arkaden");
  assert.equal(snap.events[0]!.type, "appointment_booked");
  assert.equal(call(db, "check_availability", { center: "gohlis", date: MON, donation_type: "plasma", earliest_time: "16:00" }).count, 0);
});

test("duplicate webhook delivery never books twice (action replay + Idempotency-Key)", () => {
  const db = fresh(), c = conv(), before = activeCount(db);
  verify(db, c);
  const p = call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "connewitz", MON, "17:15") });
  const a = call(db, "confirm_action", { conversation_id: c, action_id: p.action_id }, "key-1");
  const b = call(db, "confirm_action", { conversation_id: c, action_id: p.action_id }, "key-1");
  const d = call(db, "confirm_action", { conversation_id: c, action_id: p.action_id });
  assert.equal(b.replayed, true); assert.equal(d.replayed, true);
  assert.equal(b.appointment.reference, a.appointment.reference);
  assert.equal(d.appointment.reference, a.appointment.reference);
  assert.equal(activeCount(db), before + 1);
  assert.equal(call(db, "prepare_cancellation", { conversation_id: c }, "key-1").error.code, "IDEMPOTENCY_KEY_REUSED");
});

test("timeout recovery: transaction status reports the committed outcome", () => {
  const db = fresh(), c = conv();
  verify(db, c);
  const p = call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "connewitz", MON, "17:15") });
  call(db, "confirm_action", { conversation_id: c, action_id: p.action_id }); // response "lost"
  const st = call(db, "get_transaction_status", { conversation_id: c, action_id: p.action_id });
  assert.equal(st.status, "executed"); assert.equal(st.committed, true);
  assert.equal(st.outcome.appointment.time, "17:15");
  assert.equal(call(db, "get_transaction_status", { conversation_id: c }).action_id, p.action_id, "latest action without id");
  assert.equal(call(db, "get_transaction_status", { conversation_id: conv(), action_id: p.action_id }).error.code, "ACTION_NOT_FOUND");
});

test("concurrent booking of the last place: exactly one wins", () => {
  const db = fresh(), c1 = conv(), c2 = conv();
  verify(db, c1, "1001", "1990-03-14"); verify(db, c2, "1002", "1985-07-22");
  const id = slot(db, "gohlis", MON, "16:30");
  const p1 = call(db, "prepare_booking", { conversation_id: c1, slot_id: id });
  const p2 = call(db, "prepare_booking", { conversation_id: c2, slot_id: id });
  assert.equal(p1.ok && p2.ok, true, "both saw the slot as free");
  const r1 = call(db, "confirm_action", { conversation_id: c1, action_id: p1.action_id });
  const r2 = call(db, "confirm_action", { conversation_id: c2, action_id: p2.action_id });
  assert.equal(r1.result, "booked");
  assert.equal(r2.error.code, "SLOT_FULL");
  assert.equal((db.prepare("SELECT COUNT(*) n FROM appointments WHERE slot_id=? AND status='confirmed'").get(id) as R).n, 1);
  assert.equal(call(db, "get_transaction_status", { conversation_id: c2, action_id: p2.action_id }).status, "failed");
});

test("capacity and one-per-day rules hold at database level (two connections, raw SQL)", () => {
  const dir = mkdtempSync(join(tmpdir(), "haema-")), path = join(dir, "t.db");
  const a = openDatabase(path), b = openDatabase(path);
  const id = slot(a, "gohlis", MON, "16:30");
  const ins = "INSERT INTO appointments(reference,donor_id,slot_id,day,status,created_at,updated_at) VALUES (?,?,?,?,'confirmed','x','x')";
  a.prepare(ins).run("HD-T1", 1, id, MON);
  assert.throws(() => b.prepare(ins).run("HD-T2", 2, id, MON), /SLOT_FULL/);
  assert.throws(() => b.prepare(ins).run("HD-T3", 1, slot(b, "connewitz", MON, "17:15"), MON), /UNIQUE/);
  assert.throws(() => b.prepare(ins).run("HD-T4", 2, slot(b, "connewitz", MON, "17:15"), TUE), /DAY_MISMATCH/);
  assert.throws(() => b.prepare("INSERT INTO donors(donor_number,first_name,last_name,birth_date,is_synthetic,created_at) VALUES ('DEMO-9',?,?,?,0,'x')").run("A", "B", "1990-01-01"), /CHECK/);
  assert.throws(() => b.prepare("INSERT INTO donors(donor_number,first_name,last_name,birth_date,created_at) VALUES ('REAL-1',?,?,?,'x')").run("A", "B", "1990-01-01"), /CHECK/);
  a.close(); b.close(); rmSync(dir, { recursive: true });
});

test("duplicate and overlapping appointments are rejected", () => {
  const db = fresh(), c = conv();
  verify(db, c);
  assert.equal(book(db, c, slot(db, "gohlis", MON, "16:30")).result, "booked");
  const again = call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "gohlis", MON, "16:30") });
  assert.ok(["SLOT_FULL", "APPOINTMENT_CONFLICT"].includes(again.error.code));
  const overlap = call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "connewitz", MON, "17:15") });
  assert.equal(overlap.error.code, "APPOINTMENT_CONFLICT");
  assert.equal(overlap.existing_appointment.time, "16:30");
});

test("reschedule is atomic, keeps the record identity and releases the old place", () => {
  const db = fresh(), c = conv(), before = activeCount(db);
  verify(db, c);
  const booked = book(db, c, slot(db, "gohlis", MON, "16:30"));
  const apptId = dashboardSnapshot(db).appointments.find((a) => a.reference === booked.appointment.reference)!.id;
  const p = call(db, "prepare_reschedule", { conversation_id: c, new_slot_id: slot(db, "markt", TUE, "14:15") });
  assert.match(p.summary_en, /Reschedule HD-\d+/);
  const r = call(db, "confirm_action", { conversation_id: c, action_id: p.action_id });
  assert.equal(r.result, "rescheduled");
  assert.equal(r.previous.time, "16:30"); assert.equal(r.appointment.time, "14:15");
  assert.equal(r.appointment.reference, booked.appointment.reference);
  const snap = dashboardSnapshot(db);
  const mine = snap.appointments.filter((a) => a.reference === booked.appointment.reference);
  assert.equal(mine.length, 1, "never two rows for one appointment");
  assert.equal(mine[0]!.id, apptId); assert.equal(mine[0]!.rescheduled, true);
  assert.equal(mine[0]!.previous!.centerName, "Leipzig-Gohlis Arkaden");
  assert.equal(activeCount(db), before + 1);
  assert.equal(call(db, "check_availability", { center: "gohlis", date: MON, donation_type: "plasma", earliest_time: "16:00" }).count, 1, "old place released");
  assert.equal(snap.events[0]!.type, "appointment_rescheduled");
  assert.ok(snap.events[0]!.previousDetail);
});

test("failed reschedule leaves the original appointment untouched", () => {
  const db = fresh(), c1 = conv(), c2 = conv();
  verify(db, c1, "1001", "1990-03-14"); verify(db, c2, "1002", "1985-07-22");
  const booked = book(db, c1, slot(db, "gohlis", MON, "16:30"));
  const target = slot(db, "markt", TUE, "14:15");
  const p = call(db, "prepare_reschedule", { conversation_id: c1, appointment_reference: booked.appointment.reference, new_slot_id: target });
  assert.equal(book(db, c2, target).result, "booked"); // someone else takes the target first
  const r = call(db, "confirm_action", { conversation_id: c1, action_id: p.action_id });
  assert.equal(r.error.code, "SLOT_FULL");
  const mine = call(db, "get_donor_appointments", { conversation_id: c1 }).appointments;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].time, "16:30"); assert.equal(mine[0].center, "leipzig-gohlis-arkaden"); assert.equal(mine[0].status, "confirmed");
  assert.equal(dashboardSnapshot(db).events.filter((e) => e.type === "appointment_rescheduled").length, 0);
  assert.equal(call(db, "prepare_reschedule", { conversation_id: c1, new_slot_id: slot(db, "markt", MON, "10:30", "vollblut") }).error.code, "TYPE_MISMATCH");
});

test("cancellation: only the verified owner; record is kept with status cancelled", () => {
  const db = fresh(), owner = conv(), other = conv();
  verify(db, owner, "1001", "1990-03-14"); verify(db, other, "1002", "1985-07-22");
  const booked = book(db, owner, slot(db, "gohlis", MON, "16:30"));
  const ref = booked.appointment.reference;
  assert.equal(call(db, "prepare_cancellation", { conversation_id: other, appointment_reference: ref }).error.code, "APPOINTMENT_NOT_FOUND", "unauthorized");
  assert.equal(call(db, "prepare_cancellation", { conversation_id: conv(), appointment_reference: ref }).error.code, "NOT_VERIFIED");
  const seeded = (db.prepare("SELECT reference FROM appointments WHERE reference LIKE 'HD-41%' LIMIT 1").get() as R).reference;
  assert.equal(call(db, "prepare_cancellation", { conversation_id: owner, appointment_reference: seeded }).error.code, "APPOINTMENT_NOT_FOUND");
  const p = call(db, "prepare_cancellation", { conversation_id: owner, appointment_reference: ref });
  // a different conversation cannot confirm someone else's prepared action
  assert.equal(call(db, "confirm_action", { conversation_id: other, action_id: p.action_id }).error.code, "ACTION_NOT_FOUND");
  const r = call(db, "confirm_action", { conversation_id: owner, action_id: p.action_id });
  assert.equal(r.result, "cancelled");
  const row = dashboardSnapshot(db).appointments.find((a) => a.reference === ref)!;
  assert.equal(row.status, "cancelled");
  assert.equal(call(db, "check_availability", { center: "gohlis", date: MON, donation_type: "plasma", earliest_time: "16:00" }).count, 1);
  assert.equal(call(db, "prepare_cancellation", { conversation_id: owner, appointment_reference: ref }).error.code, "APPOINTMENT_NOT_ACTIVE");
});

test("pending actions expire and are superseded", () => {
  const db = fresh(), c = conv(), before = activeCount(db);
  verify(db, c);
  const p1 = call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "gohlis", MON, "16:30") });
  const p2 = call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "connewitz", MON, "17:15") });
  assert.equal(call(db, "confirm_action", { conversation_id: c, action_id: p1.action_id }).error.code, "ACTION_SUPERSEDED");
  advance(301_000);
  assert.equal(call(db, "confirm_action", { conversation_id: c, action_id: p2.action_id }).error.code, "ACTION_EXPIRED");
  assert.equal(call(db, "get_transaction_status", { conversation_id: c, action_id: p2.action_id }).status, "expired");
  assert.equal(activeCount(db), before);
  advance(-301_000);
});

test("first-time registration is synthetic, idempotent and limited to Ersttermin", () => {
  const db = fresh(), c = conv();
  const args = { conversation_id: c };
  const r1 = call(db, "register_new_donor", args), r2 = call(db, "register_new_donor", args);
  assert.match(r1.donor_number, /^DEMO-3\d{3}$/);
  assert.match(r1.birth_date, /^19(7[89]|8\d|9[0-7])-\d{2}-\d{2}$/); assert.ok(r1.profile_alias);
  // The generated credentials work for a later verification in a new conversation.
  assert.equal(call(db, "verify_donor", { conversation_id: conv(), donor_number: r1.donor_number, birth_date: r1.birth_date }).verified, true);
  assert.equal(r2.replayed, true); assert.equal(r2.donor_number, r1.donor_number);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM donors WHERE origin='voice'").get() as R).n, 1);
  assert.equal(call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "gohlis", MON, "16:30") }).error.code, "FIRST_TIME_REQUIRES_ERSTTERMIN");
  const first = call(db, "check_availability", { center: "gohlis", date: MON, donation_type: "ersttermin" });
  assert.ok(first.count >= 1);
  assert.equal(book(db, c, first.available_slots[0].slot_id).result, "booked");
  const c3 = conv(); verify(db, c3);
  assert.equal(call(db, "prepare_booking", { conversation_id: c3, slot_id: first.available_slots[0].slot_id }).error.code, "ERSTTERMIN_ONLY_FOR_NEW_DONORS");
});

test("medical callback is simulated, stores a category only, and deduplicates", () => {
  const db = fresh(), c = conv();
  const r1 = call(db, "request_medical_callback", { conversation_id: c, category: "Medikamente – nimmt Ibuprofen" });
  const r2 = call(db, "request_medical_callback", { conversation_id: c, category: "medication" });
  assert.equal(r1.simulated, true); assert.equal(r1.category, "medikamente");
  assert.equal(r2.replayed, true); assert.equal(r2.callback_reference, r1.callback_reference);
  const rows = db.prepare("SELECT * FROM callbacks").all() as R[];
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes("Ibuprofen"), "no medical free text persisted");
  const snap = dashboardSnapshot(db);
  assert.equal(snap.callbacksOpen, 1); assert.equal(snap.events[0]!.type, "callback_requested");
});

test("past slots and unknown input are rejected cleanly", () => {
  const db = fresh(), c = conv();
  verify(db, c);
  assert.equal(call(db, "prepare_booking", { conversation_id: c, slot_id: slot(db, "markt", "2026-12-09", "11:15") }).error.code, "SLOT_IN_PAST");
  assert.equal(call(db, "prepare_booking", { conversation_id: c, slot_id: 99999 }).error.code, "SLOT_NOT_FOUND");
  assert.equal(call(db, "check_availability", { center: "Dresden", date: MON, donation_type: "plasma" }).error.code, "UNKNOWN_CENTER");
  assert.equal(call(db, "check_availability", { center: "markt", date: "Montag", donation_type: "plasma" }).error.code, "INVALID_DATE");
  assert.equal(call(db, "check_availability", { center: "markt", date: MON, donation_type: "xyz" }).error.code, "INVALID_DONATION_TYPE");
});

test("state persists across an application restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "haema-")), path = join(dir, "p.db");
  let db = openDatabase(path); const c = conv();
  verify(db, c);
  const ref = book(db, c, slot(db, "gohlis", MON, "16:30")).appointment.reference;
  const v = dashboardSnapshot(db).version;
  db.close();
  db = openDatabase(path); // "restart": must not re-seed or lose data
  const snap = dashboardSnapshot(db);
  assert.equal(snap.version, v);
  assert.equal(snap.appointments.find((a) => a.reference === ref)!.status, "confirmed");
  assert.equal(snap.events.length, 1);
  assert.equal(call(db, "get_donor_appointments", { conversation_id: c }).count, 1, "verification survived too");
  db.close(); rmSync(dir, { recursive: true });
});

test("dashboard version changes with every committed mutation; reset restores the seed", () => {
  const db = fresh(), c = conv(), v0 = dashboardSnapshot(db).version, base = activeCount(db);
  verify(db, c);
  assert.equal(dashboardSnapshot(db).version, v0, "reads do not bump the version");
  book(db, c, slot(db, "gohlis", MON, "16:30"));
  const v1 = dashboardSnapshot(db).version; assert.ok(v1 > v0);
  resetDatabase(db);
  const snap = dashboardSnapshot(db);
  assert.ok(snap.version > v1); assert.equal(snap.resetCount, 1);
  assert.equal(activeCount(db), base); assert.equal(snap.events.length, 0);
  assert.equal(call(db, "get_donor_appointments", { conversation_id: c }).error.code, "NOT_VERIFIED");
  assert.equal(call(db, "check_availability", { center: "gohlis", date: MON, donation_type: "plasma", earliest_time: "16:00" }).count, 1);
});

// ── Release audit additions ─────────────────────────────────────────────────
test("cross-session isolation: a conversation cannot read, change or confirm another conversation's data", () => {
  const db = fresh(), a = conv(), b = conv(), c = conv();
  verify(db, a);
  const booked = book(db, a, slot(db, "gohlis", MON, "16:30"));
  const ref = booked.appointment.reference as string;
  const pendingA = call(db, "prepare_cancellation", { conversation_id: a, appointment_reference: ref });
  assert.equal(pendingA.ok, true);
  // b: never verified. Knows the reference and the action id, gets nothing.
  assert.equal(call(db, "get_donor_appointments", { conversation_id: b }).error.code, "NOT_VERIFIED");
  assert.equal(call(db, "prepare_cancellation", { conversation_id: b, appointment_reference: ref }).error.code, "NOT_VERIFIED");
  assert.equal(call(db, "confirm_action", { conversation_id: b, action_id: pendingA.action_id }).error.code, "ACTION_NOT_FOUND");
  assert.equal(call(db, "get_transaction_status", { conversation_id: b, action_id: pendingA.action_id }).error.code, "ACTION_NOT_FOUND");
  // c: verified as a different donor. Foreign appointment looks exactly like a missing one.
  verify(db, c, "1002", "1985-07-22");
  assert.equal(call(db, "get_donor_appointments", { conversation_id: c }).count, 0);
  assert.equal(call(db, "prepare_cancellation", { conversation_id: c, appointment_reference: ref }).error.code, "APPOINTMENT_NOT_FOUND");
  assert.equal(call(db, "prepare_reschedule", { conversation_id: c, appointment_reference: ref, new_slot_id: slot(db, "markt", TUE, "14:15") }).error.code, "APPOINTMENT_NOT_FOUND");
  assert.equal(call(db, "confirm_action", { conversation_id: c, action_id: pendingA.action_id }).error.code, "ACTION_NOT_FOUND");
  // c without action id confirms only its own (non-existent) action.
  assert.equal(call(db, "confirm_action", { conversation_id: c }).error.code, "ACTION_NOT_FOUND");
  // a's appointment and pending action are untouched.
  assert.equal(call(db, "get_donor_appointments", { conversation_id: a }).appointments[0].reference, ref);
  assert.equal(call(db, "get_transaction_status", { conversation_id: a, action_id: pendingA.action_id }).status, "pending");
});

test("cross-session isolation: verifying the same donor in a second conversation does not expose the first one's pending action", () => {
  const db = fresh(), a = conv(), b = conv();
  verify(db, a); verify(db, b);
  const p = call(db, "prepare_booking", { conversation_id: a, slot_id: slot(db, "gohlis", MON, "16:30") });
  assert.equal(call(db, "confirm_action", { conversation_id: b, action_id: p.action_id }).error.code, "ACTION_NOT_FOUND");
  assert.equal(call(db, "confirm_action", { conversation_id: b }).error.code, "ACTION_NOT_FOUND");
  assert.equal(call(db, "confirm_action", { conversation_id: a, action_id: p.action_id }).result, "booked");
});

test("cancellation replay: capacity is released exactly once and only after the commit", () => {
  const db = fresh(), a = conv(), b = conv();
  const s = slot(db, "gohlis", MON, "16:30");
  verify(db, a); verify(db, b, "1002", "1985-07-22");
  const booked = book(db, a, s);
  const before = activeCount(db);
  const p = call(db, "prepare_cancellation", { conversation_id: a, appointment_reference: booked.appointment.reference });
  // Prepared but not confirmed: the place is still taken.
  assert.equal(call(db, "prepare_booking", { conversation_id: b, slot_id: s }).error.code, "SLOT_FULL");
  const c1 = call(db, "confirm_action", { conversation_id: a, action_id: p.action_id }, "idem-cancel-1");
  const c2 = call(db, "confirm_action", { conversation_id: a, action_id: p.action_id }, "idem-cancel-1");
  const c3 = call(db, "confirm_action", { conversation_id: a, action_id: p.action_id });
  assert.equal(c1.result, "cancelled"); assert.equal(c2.replayed, true); assert.equal(c3.replayed, true);
  assert.equal(activeCount(db), before - 1);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM events WHERE type='appointment_cancelled'").get() as R).n, 1);
  // The released place can now be booked once, and a late replay does not cancel the new booking.
  assert.equal(book(db, b, s).result, "booked");
  assert.equal(call(db, "confirm_action", { conversation_id: a, action_id: p.action_id }).replayed, true);
  assert.equal(activeCount(db), before);
  assert.equal(call(db, "get_transaction_status", { conversation_id: a, action_id: p.action_id }).committed, true);
});

test("registration accepts no personal data: supplied names, dates or contacts are ignored and never stored", () => {
  const db = fresh(), c = conv();
  const r = call(db, "register_new_donor", { conversation_id: c, first_name: "Zacharias", last_name: "Echtmann", birth_date: "1994-02-11", phone: "+49 170 0000000", email: "z.echtmann@example.org" });
  assert.equal(r.ok, true); assert.ok(r.profile_alias); assert.notEqual(r.birth_date, "1994-02-11");
  assert.ok(!("first_name" in r));
  const dump = JSON.stringify([db.prepare("SELECT * FROM donors").all(), db.prepare("SELECT * FROM events").all(), db.prepare("SELECT * FROM requests").all(), db.prepare("SELECT * FROM pending_actions").all()]);
  for (const v of ["Zacharias", "Echtmann", "1994-02-11", "0000000", "example.org"]) assert.ok(!dump.includes(v), v);
  const row = db.prepare("SELECT first_name, last_name, is_synthetic FROM donors WHERE donor_number = ?").get(r.donor_number) as R;
  assert.equal(`${row.first_name} ${row.last_name}`, r.profile_alias); assert.equal(row.is_synthetic, 1);
  assert.equal(call(db, "register_new_donor", { conversation_id: conv() }).ok, true);
});

test("attendee test profiles: distinct returning donors, each with one movable plasma appointment; fixtures untouched", () => {
  const db = fresh();
  const profiles = [["1101", "1988-04-12"], ["1102", "1991-09-03"], ["1103", "1983-06-27"], ["1104", "1995-02-18"], ["1105", "1979-12-09"], ["1106", "1990-08-21"]] as const;
  const refs = new Set<string>();
  for (const [n, birth] of profiles) {
    const c = conv(), v = verify(db, c, n, birth);
    assert.equal(v.upcoming_appointments.length, 1, n);
    assert.equal(v.upcoming_appointments[0].donation_type, "plasma");
    refs.add(v.upcoming_appointments[0].reference);
  }
  assert.equal(refs.size, profiles.length);
  // Two attendees act at the same time without touching each other.
  const a = conv(), b = conv();
  verify(db, a, "1101", "1988-04-12"); verify(db, b, "1102", "1991-09-03");
  const pa = call(db, "prepare_reschedule", { conversation_id: a, new_slot_id: slot(db, "gohlis", MON, "16:30") });
  const pb = call(db, "prepare_reschedule", { conversation_id: b, new_slot_id: slot(db, "gohlis", MON, "16:30") });
  assert.equal(pa.ok, true); assert.equal(pb.ok, true);
  const ra = call(db, "confirm_action", { conversation_id: a, action_id: pa.action_id });
  const rb = call(db, "confirm_action", { conversation_id: b, action_id: pb.action_id });
  assert.equal(ra.result, "rescheduled"); assert.equal(rb.error.code, "SLOT_FULL");
  assert.equal(call(db, "get_donor_appointments", { conversation_id: b }).count, 1); // b keeps the original appointment
  // Pinned fixtures of the main scenario.
  assert.equal(call(db, "check_availability", { center: "connewitz", date: MON, donation_type: "plasma", earliest_time: "16:00" }).available_slots[0].time, "17:15");
  assert.equal(call(db, "check_availability", { center: "markt", date: TUE, donation_type: "plasma", earliest_time: "14:00", latest_time: "15:00" }).available_slots[0].time, "14:15");
});

test("reset restores the dataset but keeps check evidence; it does not run on open", () => {
  const dir = mkdtempSync(join(tmpdir(), "haema-")), path = join(dir, "t.db");
  let db = openDatabase(path);
  const c = conv(); verify(db, c);
  const ref = book(db, c, slot(db, "gohlis", MON, "16:30")).appointment.reference;
  db.prepare("INSERT INTO meta(key,value) VALUES ('ev_probe_public','{\"ok\":true}')").run();
  db.close();
  db = openDatabase(path); // restart: data persists, nothing is reseeded
  assert.equal((db.prepare("SELECT COUNT(*) n FROM appointments WHERE reference = ?").get(ref) as R).n, 1);
  resetDatabase(db);
  assert.equal((db.prepare("SELECT COUNT(*) n FROM appointments WHERE reference = ?").get(ref) as R).n, 0);
  assert.equal((db.prepare("SELECT value FROM meta WHERE key='ev_probe_public'").get() as R).value, '{"ok":true}');
  db.close(); rmSync(dir, { recursive: true, force: true });
});

test("readiness integrity: a committed booking is only voice evidence after ElevenLabs confirms the conversation for the configured agent", async () => {
  const env = { ...process.env };
  const db = fresh();
  const gate = () => readiness(db).items.find((i) => i.key === "voice_commit")!;
  const donors = [["1001", "1990-03-14"], ["1002", "1985-07-22"], ["1003", "1978-11-05"]] as const;
  let k = 0;
  const freeSlot = () => (db.prepare(`SELECT s.id FROM slots s WHERE s.day = ? AND s.donation_type = 'plasma'
    AND s.capacity > (SELECT COUNT(*) FROM appointments a WHERE a.slot_id = s.id AND a.status = 'confirmed') ORDER BY s.starts_at DESC LIMIT 1`).get(TUE) as { id: number }).id;
  const commit = (c: string) => {
    markVoiceActive(true, c, "test"); markVoiceActive(false, c, "test");
    const [n, b] = donors[k++]!; verify(db, c, n, b);
    const res = book(db, c, freeSlot());
    recordToolCall(db, "confirm_action", { conversation_id: c }, res);
    return res;
  };
  try {
    // 1. Scripted: no credentials → never green, even with a browser-reported id and a committed booking.
    delete process.env.ELEVENLABS_API_KEY; delete process.env.HAEMA_DEMO_AGENT_ID;
    const c1 = "conv_scripted_0001";
    assert.equal(commit(c1).status, "executed");
    assert.equal(readCandidates(db).length, 1);
    await verifyVoiceCandidates(db, { force: true, fetchImpl: async () => { throw new Error("must not be called"); } });
    assert.equal(gate().state, "not_tested");

    // 2. Credentials present, ElevenLabs reports a different agent → rejected.
    process.env.ELEVENLABS_API_KEY = "test-key"; process.env.HAEMA_DEMO_AGENT_ID = "agent_haema01";
    const calls: string[] = [];
    const fake = (agent: string | null, status = 200) => (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response(agent ? JSON.stringify({ agent_id: agent, conversation_id: String(url).split("/").pop(), status: "done" }) : "{}", { status });
    }) as typeof fetch;
    await verifyVoiceCandidates(db, { force: true, fetchImpl: fake("agent_other99") });
    assert.equal(gate().state, "not_tested"); assert.equal(readCandidates(db)[0]!.result, "rejected");
    assert.match(calls[0]!, /^https:\/\/api\.elevenlabs\.io\/v1\/convai\/conversations\/conv_scripted_0001$/);

    // 3. Unknown conversation (404) → rejected, never green.
    const c2 = "conv_unknown_0002"; commit(c2);
    await verifyVoiceCandidates(db, { force: true, fetchImpl: fake(null, 404) });
    assert.equal(gate().state, "not_tested");

    // 4. ElevenLabs confirms the conversation for the configured agent → green.
    const c3 = "conv_real_0003"; commit(c3);
    await verifyVoiceCandidates(db, { force: true, fetchImpl: fake("agent_haema01") });
    assert.equal(gate().state, "ready"); assert.equal(verifiedVoice(db)!.conversation_id, c3);

    // 5. Evidence is bound to the agent: a different configured agent is not green.
    process.env.HAEMA_DEMO_AGENT_ID = "agent_newagent";
    assert.equal(gate().state, "not_tested");

    // 6. A tool call whose conversation id no browser reported is not even a candidate.
    const before = readCandidates(db).length;
    const c4 = "conv_curl_only_0004"; verify(db, c4, "1004", "1992-01-30");
    recordToolCall(db, "confirm_action", { conversation_id: c4 }, book(db, c4, freeSlot()));
    assert.equal(readCandidates(db).length, before);
  } finally {
    process.env = env; resetVerificationThrottleForTests();
  }
});

test("conversation limit: slots are reserved before a signed URL is issued; each browser counts once; resets see connecting conversations", () => {
  resetVoiceRegistryForTests();
  assert.equal(reserveConversation("browser-a", 2), true);
  assert.equal(reserveConversation("browser-b", 2), true);
  assert.equal(reserveConversation("browser-c", 2), false, "third simultaneous start is refused");
  assert.equal(reserveConversation("browser-a", 2), true, "the same browser may retry");
  assert.equal(voiceActive(), true, "a connecting conversation blocks a reset");
  markVoiceActive(true, "conv_a_000001", "browser-a");
  markVoiceActive(true, "conv_a_000001", "browser-a");
  assert.equal(activeVoiceCount(), 2);
  markVoiceActive(false, null, "browser-b"); // cancelled start releases its slot
  assert.equal(reserveConversation("browser-c", 2), true);
  markVoiceActive(false, "conv_a_000001", "browser-a"); markVoiceActive(false, null, "browser-c");
  assert.equal(voiceActive(), false);
  resetVoiceRegistryForTests();
});
