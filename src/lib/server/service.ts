// Business rules and transactions for the synthetic appointment backend.
// Every function takes the database handle explicitly so the same code runs
// inside the web application and inside the integration tests.
import { randomBytes } from "node:crypto";
import { addDays, berlinDay, berlinLocal, formatDayDe, parseDay, parseTime, timeOf, weekdayDe, weekdayEn } from "../time";
import { DONATION_LABEL_DE, DONATION_LABEL_EN, type DonationType } from "../types";
import { bumpVersion, demoDays, getMeta, now, setMeta, tx, VOICE_ALIASES, type DB } from "./db";

export class Biz extends Error {
  constructor(public code: string, public messageDe: string, public hint?: string, public extra?: Record<string, unknown>) {
    super(code);
  }
}

const VERIFICATION_TTL_MIN = () => Number(process.env.VERIFICATION_TTL_MINUTES || 30);
const ACTION_TTL_SEC = () => Number(process.env.PENDING_ACTION_TTL_SECONDS || 300);
const MAX_FAILED_VERIFICATIONS = 5;
const MAX_VOICE_DONORS = 60;

type Args = Record<string, unknown>;
const iso = () => now().toISOString();
const plusIso = (ms: number) => new Date(now().getTime() + ms).toISOString();
const nowLocal = () => berlinLocal(now());

// ── Input normalisation ─────────────────────────────────────────────────────
export function conversationId(a: Args): string {
  const v = a.conversation_id;
  if (typeof v !== "string" || !/^[A-Za-z0-9_.:-]{6,128}$/.test(v)) {
    throw new Biz("INVALID_CONVERSATION", "Die Gesprächskennung fehlt oder ist ungültig.",
      "conversation_id must be the dynamic variable system__conversation_id.");
  }
  return v;
}

function donationType(v: unknown): DonationType {
  const s = String(v ?? "").toLowerCase();
  if (/erst|first|new donor|neu/.test(s)) return "ersttermin";
  if (/plasma/.test(s)) return "plasma";
  if (/voll|blut|blood/.test(s)) return "vollblut";
  throw new Biz("INVALID_DONATION_TYPE", "Bitte nennen Sie die Spendeart: Ersttermin, Vollblutspende oder Plasmaspende.",
    "donation_type must be one of: ersttermin, vollblut, plasma.");
}

interface CenterRow { id: number; slug: string; name: string }
function resolveCenter(db: DB, v: unknown, required = true): CenterRow | null {
  const s = String(v ?? "").toLowerCase().trim();
  if (!s) {
    if (!required) return null;
    throw new Biz("INVALID_CENTER", "Bitte nennen Sie ein Spendezentrum.", "center is required.");
  }
  const all = db.prepare("SELECT id, slug, name FROM centers ORDER BY sort").all() as unknown as CenterRow[];
  const key = /gohlis|arkaden/.test(s) ? "gohlis" : /connewitz/.test(s) ? "connewitz" : /markt|zentrum|center|centre|innenstadt/.test(s) ? "markt" : s;
  const hit = all.find((c) => c.slug === s || c.slug.includes(key));
  if (!hit) {
    throw new Biz("UNKNOWN_CENTER", "Dieses Spendezentrum ist in der Demonstration nicht hinterlegt.",
      `Known centers: ${all.map((c) => c.slug).join(", ")}.`);
  }
  return hit;
}

function day(v: unknown, field = "date"): string {
  const d = parseDay(v);
  if (!d) throw new Biz("INVALID_DATE", "Das Datum konnte nicht gelesen werden.", `${field} must be YYYY-MM-DD. Call get_current_datetime to resolve weekdays.`);
  return d;
}

function slotIdArg(v: unknown, field: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new Biz("INVALID_SLOT", "Der gewählte Termin ist ungültig.", `${field} must be a slot_id returned by check_availability or find_alternative_slots.`);
  return n;
}

// ── Read models ─────────────────────────────────────────────────────────────
interface SlotRow {
  id: number; starts_at: string; day: string; donation_type: DonationType;
  capacity: number; booked: number; center_id: number; slug: string; name: string;
}
const SLOT_SELECT = `
  SELECT s.id, s.starts_at, s.day, s.donation_type, s.capacity, s.center_id, c.slug, c.name,
    (SELECT COUNT(*) FROM appointments a WHERE a.slot_id = s.id AND a.status = 'confirmed') AS booked
  FROM slots s JOIN centers c ON c.id = s.center_id`;

function getSlot(db: DB, id: number): SlotRow | undefined {
  return db.prepare(`${SLOT_SELECT} WHERE s.id = ?`).get(id) as SlotRow | undefined;
}

function describeSlot(s: Pick<SlotRow, "starts_at" | "day" | "donation_type" | "name">) {
  return {
    de: `${DONATION_LABEL_DE[s.donation_type]} am ${weekdayDe(s.day)}, ${formatDayDe(s.day)} um ${timeOf(s.starts_at)} Uhr in ${s.name}`,
    en: `${DONATION_LABEL_EN[s.donation_type]} on ${weekdayEn(s.day)}, ${s.day} at ${timeOf(s.starts_at)} at ${s.name}`,
  };
}

function slotOut(s: SlotRow) {
  return {
    slot_id: s.id, center: s.slug, center_name: s.name, date: s.day, weekday_de: weekdayDe(s.day),
    weekday_en: weekdayEn(s.day), time: timeOf(s.starts_at), donation_type: s.donation_type,
    free_places: s.capacity - s.booked,
  };
}

function freeSlots(db: DB, o: { day: string; type: DonationType; centerId?: number; excludeCenterId?: number; earliest?: string | null; latest?: string | null }): SlotRow[] {
  const rows = db.prepare(`${SLOT_SELECT}
    WHERE s.day = ? AND s.donation_type = ? AND s.starts_at > ?
    ORDER BY s.starts_at, c.sort`).all(o.day, o.type, nowLocal()) as unknown as SlotRow[];
  return rows.filter((r) =>
    r.booked < r.capacity &&
    (o.centerId === undefined || r.center_id === o.centerId) &&
    (o.excludeCenterId === undefined || r.center_id !== o.excludeCenterId) &&
    (!o.earliest || timeOf(r.starts_at) >= o.earliest) &&
    (!o.latest || timeOf(r.starts_at) <= o.latest));
}

// ── 1 · get_current_datetime ────────────────────────────────────────────────
export function getCurrentDatetime(_db: DB) {
  const today = berlinDay(now());
  const days = demoDays();
  return {
    now_local: nowLocal(), today, weekday_de: weekdayDe(today), weekday_en: weekdayEn(today),
    timezone: "Europe/Berlin",
    upcoming_days: Array.from({ length: 10 }, (_, i) => addDays(today, i)).map((d) => ({
      date: d, weekday_de: weekdayDe(d), weekday_en: weekdayEn(d), in_demo_calendar: days.includes(d),
    })),
    demo_calendar: { first_day: days[0], last_day: days[days.length - 1] },
    data_notice: "Synthetic demonstration calendar. Not connected to any productive system.",
  };
}

// ── 2 · get_centers ─────────────────────────────────────────────────────────
export function getCenters(db: DB) {
  const rows = db.prepare(`SELECT c.slug, c.name, GROUP_CONCAT(DISTINCT s.donation_type) AS types
    FROM centers c LEFT JOIN slots s ON s.center_id = c.id GROUP BY c.id ORDER BY c.sort`).all() as unknown as { slug: string; name: string; types: string | null }[];
  return {
    centers: rows.map((r) => ({ center: r.slug, name: r.name, city: "Leipzig", demo_donation_types: (r.types ?? "").split(",").filter(Boolean) })),
    data_notice: "Synthetic demonstration centers. Opening hours and addresses are not part of the demo data.",
  };
}

// ── 3 · verify_donor ────────────────────────────────────────────────────────
interface DonorRow { id: number; donor_number: string; first_name: string; last_name: string; birth_date: string; is_first_time: number }

export function verifyDonor(db: DB, a: Args) {
  const conv = conversationId(a);
  const digits = String(a.donor_number ?? "").replace(/\D/g, "");
  const birth = parseDay(a.birth_date);
  return tx(db, () => {
    const v = db.prepare("SELECT failed_attempts FROM verifications WHERE conversation_id = ?").get(conv) as { failed_attempts: number } | undefined;
    if ((v?.failed_attempts ?? 0) >= MAX_FAILED_VERIFICATIONS) {
      return fail("VERIFICATION_LOCKED", "Die Verifizierung ist für dieses Gespräch gesperrt.", "Too many failed attempts. Offer a callback by staff instead; do not retry.");
    }
    const donor = digits && birth
      ? db.prepare("SELECT * FROM donors WHERE donor_number = ? AND birth_date = ?").get(`DEMO-${digits}`, birth) as DonorRow | undefined
      : undefined;
    if (!donor) {
      db.prepare(`INSERT INTO verifications(conversation_id, failed_attempts) VALUES (?, 1)
        ON CONFLICT(conversation_id) DO UPDATE SET failed_attempts = failed_attempts + 1`).run(conv);
      const left = MAX_FAILED_VERIFICATIONS - ((v?.failed_attempts ?? 0) + 1);
      return fail("VERIFICATION_FAILED", "Spendernummer und Geburtsdatum passen nicht zusammen.",
        `Ask the caller to repeat both values. Attempts left: ${left}. Never reveal which value was wrong.`);
    }
    const expires = plusIso(VERIFICATION_TTL_MIN() * 60_000);
    db.prepare(`INSERT INTO verifications(conversation_id, donor_id, failed_attempts, verified_at, expires_at) VALUES (?,?,0,?,?)
      ON CONFLICT(conversation_id) DO UPDATE SET donor_id = excluded.donor_id, failed_attempts = 0,
        verified_at = excluded.verified_at, expires_at = excluded.expires_at`).run(conv, donor.id, iso(), expires);
    return {
      ok: true as const, verified: true, donor_number: donor.donor_number, first_name: donor.first_name, last_name: donor.last_name,
      is_first_time_donor: donor.is_first_time === 1, verification_valid_minutes: VERIFICATION_TTL_MIN(),
      upcoming_appointments: upcomingFor(db, donor.id),
    };
  });
}

function fail(code: string, messageDe: string, hint?: string, extra?: Record<string, unknown>) {
  return { ok: false as const, error: { code, message: messageDe, agent_hint: hint }, ...extra };
}

function requireVerified(db: DB, conv: string): DonorRow {
  const v = db.prepare("SELECT donor_id, expires_at FROM verifications WHERE conversation_id = ?").get(conv) as { donor_id: number | null; expires_at: string | null } | undefined;
  if (!v?.donor_id) throw new Biz("NOT_VERIFIED", "Bitte verifizieren Sie sich zuerst mit Spendernummer und Geburtsdatum.", "Call verify_donor (or register_new_donor for first-time donors) first.");
  if (!v.expires_at || v.expires_at <= iso()) throw new Biz("VERIFICATION_EXPIRED", "Die Verifizierung ist abgelaufen.", "Verification expired. Call verify_donor again before continuing.");
  return db.prepare("SELECT * FROM donors WHERE id = ?").get(v.donor_id) as unknown as DonorRow;
}

interface ApptRow {
  id: number; reference: string; donor_id: number; slot_id: number; day: string; status: string;
  starts_at: string; donation_type: DonationType; name: string; slug: string; center_id: number;
}
const APPT_SELECT = `SELECT a.id, a.reference, a.donor_id, a.slot_id, a.day, a.status, s.starts_at, s.donation_type, c.name, c.slug, c.id AS center_id
  FROM appointments a JOIN slots s ON s.id = a.slot_id JOIN centers c ON c.id = s.center_id`;

function apptOut(r: ApptRow) {
  return { reference: r.reference, status: r.status, center: r.slug, center_name: r.name, date: r.day, weekday_de: weekdayDe(r.day), weekday_en: weekdayEn(r.day), time: timeOf(r.starts_at), donation_type: r.donation_type };
}
function upcomingFor(db: DB, donorId: number) {
  const rows = db.prepare(`${APPT_SELECT} WHERE a.donor_id = ? AND a.status = 'confirmed' AND s.starts_at > ? ORDER BY s.starts_at`).all(donorId, nowLocal()) as unknown as ApptRow[];
  return rows.map(apptOut);
}

// ── 4 · register_new_donor ──────────────────────────────────────────────────
// Synthetic-data rule: the name a caller says is used only to address them in
// the response. The database stores a server-generated alias instead.
const NAME_RE = /^[\p{L}][\p{L} '\-]{0,38}[\p{L}]$/u;
export function registerNewDonor(db: DB, a: Args) {
  const conv = conversationId(a);
  const spoken = String(a.first_name ?? "").trim();
  const salutation = NAME_RE.test(spoken) ? spoken : null;
  const birth = parseDay(a.birth_date);
  if (!birth) throw new Biz("INVALID_BIRTH_DATE", "Das Geburtsdatum konnte nicht gelesen werden.", "birth_date must be YYYY-MM-DD.");
  const age = (now().getTime() - new Date(`${birth}T00:00:00Z`).getTime()) / 31_557_600_000;
  if (age < 18 || age > 100) throw new Biz("BIRTH_DATE_OUT_OF_RANGE", "Für die Registrierung in der Demonstration ist ein Alter ab 18 Jahren erforderlich.", "Do not make any medical eligibility statement. Offer a callback by staff.");
  const notice = {
    is_first_time_donor: true,
    next_step: "First-time donors book donation_type 'ersttermin'. The caller is now verified for this conversation.",
    data_notice: "Synthetic test profile. The spoken name is not stored; the profile is saved under a generated alias.",
  };
  return tx(db, () => {
    const existing = db.prepare("SELECT * FROM donors WHERE registered_conversation = ?").get(conv) as DonorRow | undefined;
    if (existing) {
      if (existing.birth_date !== birth) {
        return fail("ALREADY_REGISTERED", "In diesem Gespräch wurde bereits ein Testprofil angelegt.", `Existing profile: ${existing.donor_number}. Only one registration per conversation.`);
      }
      return { ok: true as const, replayed: true, registered: true, donor_number: existing.donor_number, first_name: salutation, profile_alias: `${existing.first_name} ${existing.last_name}`, ...notice };
    }
    const count = (db.prepare("SELECT COUNT(*) AS n FROM donors WHERE origin = 'voice'").get() as { n: number }).n;
    if (count >= MAX_VOICE_DONORS) return fail("REGISTRATION_LIMIT", "In der Demonstration können aktuell keine weiteren Testprofile angelegt werden.", "Demo registration limit reached; the dataset must be reset by the presenter.");
    const n = Number(getMeta(db, "next_donor_number") ?? "3001");
    setMeta(db, "next_donor_number", String(n + 1));
    const number = `DEMO-${n}`;
    const [aliasFirst, aliasLast] = VOICE_ALIASES[(n - 3001) % VOICE_ALIASES.length]!.split(" ") as [string, string];
    const r = db.prepare(`INSERT INTO donors(donor_number, first_name, last_name, birth_date, is_first_time, origin, registered_conversation, created_at)
      VALUES (?,?,?,?,1,'voice',?,?)`).run(number, aliasFirst, aliasLast, birth, conv, iso());
    const donorId = Number(r.lastInsertRowid);
    db.prepare(`INSERT INTO verifications(conversation_id, donor_id, failed_attempts, verified_at, expires_at) VALUES (?,?,0,?,?)
      ON CONFLICT(conversation_id) DO UPDATE SET donor_id = excluded.donor_id, failed_attempts = 0, verified_at = excluded.verified_at, expires_at = excluded.expires_at`)
      .run(conv, donorId, iso(), plusIso(VERIFICATION_TTL_MIN() * 60_000));
    db.prepare("INSERT INTO events(type, donor_id, data, created_at) VALUES ('donor_registered', ?, '{}', ?)").run(donorId, iso());
    bumpVersion(db);
    return { ok: true as const, registered: true, donor_number: number, first_name: salutation, profile_alias: `${aliasFirst} ${aliasLast}`, ...notice };
  });
}

// ── 5 · check_availability ──────────────────────────────────────────────────
export function checkAvailability(db: DB, a: Args) {
  const center = resolveCenter(db, a.center)!;
  const d = day(a.date), type = donationType(a.donation_type);
  const earliest = a.earliest_time ? parseTime(a.earliest_time) : null;
  const latest = a.latest_time ? parseTime(a.latest_time) : null;
  const slots = freeSlots(db, { day: d, type, centerId: center.id, earliest, latest });
  const today = berlinDay(now());
  return {
    ok: true as const, center: center.slug, center_name: center.name, date: d, weekday_de: weekdayDe(d), weekday_en: weekdayEn(d),
    donation_type: type, earliest_time: earliest, latest_time: latest,
    available_slots: slots.map(slotOut), count: slots.length,
    ...(slots.length === 0 ? {
      agent_hint: d < today ? "The date is in the past." : !demoDays().includes(d)
        ? "This date is outside the synthetic demo calendar (weekdays only). Offer another day."
        : "No free slot matches. Ask the caller whether you may look at the other Leipzig centers (find_alternative_slots). Do not search without their agreement.",
    } : {}),
  };
}

// ── 6 · find_alternative_slots ──────────────────────────────────────────────
export function findAlternativeSlots(db: DB, a: Args) {
  const d = day(a.date), type = donationType(a.donation_type);
  const exclude = resolveCenter(db, a.exclude_center, false);
  const earliest = a.earliest_time ? parseTime(a.earliest_time) : null;
  const latest = a.latest_time ? parseTime(a.latest_time) : null;
  const same = freeSlots(db, { day: d, type, excludeCenterId: exclude?.id, earliest, latest });
  const later: SlotRow[] = [];
  if (same.length === 0) {
    for (const nd of demoDays().filter((x) => x > d).slice(0, 2)) later.push(...freeSlots(db, { day: nd, type, earliest, latest }));
  }
  return {
    ok: true as const, date: d, weekday_de: weekdayDe(d), donation_type: type, excluded_center: exclude?.slug ?? null,
    alternatives_same_day: same.map(slotOut),
    alternatives_following_days: later.slice(0, 6).map(slotOut),
    count: same.length + Math.min(later.length, 6),
    agent_hint: "Offer at most two options at a time. The caller must explicitly choose one before prepare_booking.",
  };
}

// ── 7 · get_donor_appointments ──────────────────────────────────────────────
export function getDonorAppointments(db: DB, a: Args) {
  const donor = requireVerified(db, conversationId(a));
  const list = upcomingFor(db, donor.id);
  return { ok: true as const, donor_number: donor.donor_number, appointments: list, count: list.length };
}

// ── 8–10 · prepare_* ────────────────────────────────────────────────────────
function assertSlotBookable(slot: SlotRow | undefined): asserts slot is SlotRow {
  if (!slot) throw new Biz("SLOT_NOT_FOUND", "Dieser Termin existiert nicht.", "Unknown slot_id. Call check_availability again.");
  if (slot.starts_at <= nowLocal()) throw new Biz("SLOT_IN_PAST", "Dieser Termin liegt in der Vergangenheit.", "Slot is in the past. Offer a later slot.");
  if (slot.booked >= slot.capacity) throw new Biz("SLOT_FULL", "Dieser Termin ist inzwischen vergeben.", "Slot is no longer available. Call check_availability again and offer another slot.");
}
function assertTypeAllowed(db: DB, donor: DonorRow, type: DonationType) {
  const firstTime = donor.is_first_time === 1 &&
    (db.prepare(`SELECT COUNT(*) AS n FROM appointments a JOIN slots s ON s.id = a.slot_id WHERE a.donor_id = ? AND a.status = 'confirmed' AND s.starts_at <= ?`).get(donor.id, nowLocal()) as { n: number }).n === 0;
  if (firstTime && type !== "ersttermin") throw new Biz("FIRST_TIME_REQUIRES_ERSTTERMIN", "Für Erstspenderinnen und Erstspender ist zunächst ein Ersttermin vorgesehen.", "First-time donors can only book donation_type 'ersttermin'.");
  if (!firstTime && type === "ersttermin") throw new Biz("ERSTTERMIN_ONLY_FOR_NEW_DONORS", "Ersttermine sind für neue Spenderinnen und Spender vorgesehen.", "Registered donors book 'plasma' or 'vollblut'.");
}
function sameDayConflict(db: DB, donorId: number, d: string, exceptId?: number): ApptRow | undefined {
  return db.prepare(`${APPT_SELECT} WHERE a.donor_id = ? AND a.day = ? AND a.status = 'confirmed' AND a.id <> ?`).get(donorId, d, exceptId ?? -1) as ApptRow | undefined;
}

function createAction(db: DB, conv: string, donorId: number, kind: "booking" | "reschedule" | "cancellation", payload: object, summary: { de: string; en: string }) {
  db.prepare("UPDATE pending_actions SET status = 'superseded', finished_at = ? WHERE conversation_id = ? AND status = 'pending'").run(iso(), conv);
  const id = `act_${randomBytes(6).toString("hex")}`;
  db.prepare(`INSERT INTO pending_actions(id, conversation_id, donor_id, kind, payload, status, created_at, expires_at) VALUES (?,?,?,?,?,'pending',?,?)`)
    .run(id, conv, donorId, kind, JSON.stringify(payload), iso(), plusIso(ACTION_TTL_SEC() * 1000));
  return {
    ok: true as const, action_id: id, kind, status: "pending_confirmation", summary_de: summary.de, summary_en: summary.en,
    expires_in_seconds: ACTION_TTL_SEC(),
    agent_hint: "Nothing has been changed yet. Read the summary to the caller. Only after an explicit yes call confirm_action with this action_id.",
  };
}

export function prepareBooking(db: DB, a: Args) {
  const conv = conversationId(a);
  const slotId = slotIdArg(a.slot_id, "slot_id");
  return tx(db, () => {
    const donor = requireVerified(db, conv);
    const slot = getSlot(db, slotId);
    assertSlotBookable(slot);
    assertTypeAllowed(db, donor, slot.donation_type);
    const clash = sameDayConflict(db, donor.id, slot.day);
    if (clash) throw new Biz("APPOINTMENT_CONFLICT", "An diesem Tag besteht bereits ein Termin.", "The donor already has an active appointment that day. Offer to reschedule it instead (prepare_reschedule).", { existing_appointment: apptOut(clash) });
    const s = describeSlot(slot);
    return createAction(db, conv, donor.id, "booking", { slot_id: slot.id }, { de: `Neuer Termin: ${s.de}.`, en: `New appointment: ${s.en}.` });
  });
}

function findOwnAppointment(db: DB, donor: DonorRow, refArg: unknown): ApptRow {
  const ref = String(refArg ?? "").trim().toUpperCase().replace(/\s+/g, "");
  let appt: ApptRow | undefined;
  if (ref) {
    const norm = ref.startsWith("HD-") ? ref : `HD-${ref.replace(/\D/g, "")}`;
    appt = db.prepare(`${APPT_SELECT} WHERE a.reference = ? AND a.donor_id = ?`).get(norm, donor.id) as ApptRow | undefined;
  } else {
    const list = db.prepare(`${APPT_SELECT} WHERE a.donor_id = ? AND a.status = 'confirmed' AND s.starts_at > ? ORDER BY s.starts_at`).all(donor.id, nowLocal()) as unknown as ApptRow[];
    if (list.length > 1) throw new Biz("APPOINTMENT_AMBIGUOUS", "Es bestehen mehrere Termine. Welcher ist gemeint?", "Several upcoming appointments. Ask which one and pass appointment_reference.", { appointments: list.map(apptOut) });
    appt = list[0];
  }
  // Deliberately identical answer for "does not exist" and "belongs to someone else".
  if (!appt) throw new Biz("APPOINTMENT_NOT_FOUND", "Zu diesem Spenderprofil wurde kein passender Termin gefunden.", "No such appointment for the verified donor. Call get_donor_appointments.");
  if (appt.status !== "confirmed") throw new Biz("APPOINTMENT_NOT_ACTIVE", "Dieser Termin ist bereits storniert.", "Appointment is already cancelled.");
  if (appt.starts_at <= nowLocal()) throw new Biz("APPOINTMENT_IN_PAST", "Dieser Termin liegt bereits in der Vergangenheit.", "Past appointments cannot be changed.");
  return appt;
}

export function prepareReschedule(db: DB, a: Args) {
  const conv = conversationId(a);
  const slotId = slotIdArg(a.new_slot_id, "new_slot_id");
  return tx(db, () => {
    const donor = requireVerified(db, conv);
    const appt = findOwnAppointment(db, donor, a.appointment_reference);
    const slot = getSlot(db, slotId);
    if (slot && slot.id === appt.slot_id) throw new Biz("SAME_SLOT", "Der Termin liegt bereits auf diesem Zeitpunkt.", "New slot equals the current slot.");
    assertSlotBookable(slot);
    if (slot.donation_type !== appt.donation_type) throw new Biz("TYPE_MISMATCH", "Die Spendeart des neuen Termins weicht ab.", `Choose a slot with donation_type '${appt.donation_type}'.`);
    const clash = sameDayConflict(db, donor.id, slot.day, appt.id);
    if (clash) throw new Biz("APPOINTMENT_CONFLICT", "An diesem Tag besteht bereits ein anderer Termin.", "The donor has another active appointment on the target day.", { existing_appointment: apptOut(clash) });
    const from = describeSlot(appt), to = describeSlot(slot);
    return createAction(db, conv, donor.id, "reschedule", { appointment_id: appt.id, from_slot_id: appt.slot_id, slot_id: slot.id },
      { de: `Termin ${appt.reference} verschieben – bisher: ${from.de}; neu: ${to.de}.`, en: `Reschedule ${appt.reference} – currently: ${from.en}; new: ${to.en}.` });
  });
}

export function prepareCancellation(db: DB, a: Args) {
  const conv = conversationId(a);
  return tx(db, () => {
    const donor = requireVerified(db, conv);
    const appt = findOwnAppointment(db, donor, a.appointment_reference);
    const s = describeSlot(appt);
    return createAction(db, conv, donor.id, "cancellation", { appointment_id: appt.id, slot_id: appt.slot_id },
      { de: `Termin ${appt.reference} stornieren: ${s.de}.`, en: `Cancel ${appt.reference}: ${s.en}.` });
  });
}

// ── 11 · confirm_action ─────────────────────────────────────────────────────
interface ActionRow { id: string; conversation_id: string; donor_id: number; kind: "booking" | "reschedule" | "cancellation"; payload: string; status: string; result: string | null; expires_at: string }

function loadAction(db: DB, conv: string, id: unknown): ActionRow {
  const row = typeof id === "string" && id
    ? db.prepare("SELECT * FROM pending_actions WHERE id = ? AND conversation_id = ?").get(id, conv) as ActionRow | undefined
    : db.prepare("SELECT * FROM pending_actions WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(conv) as ActionRow | undefined;
  if (!row) throw new Biz("ACTION_NOT_FOUND", "Es liegt kein offener Vorgang vor.", "Unknown action_id for this conversation. Prepare the action again.");
  return row;
}

function sqliteCode(e: unknown): string | null {
  const m = e instanceof Error ? e.message : "";
  if (m.includes("SLOT_FULL")) return "SLOT_FULL";
  if (m.includes("appt_one_active_per_donor_day") || /UNIQUE constraint failed: appointments\.donor_id, appointments\.day/.test(m)) return "APPOINTMENT_CONFLICT";
  return null;
}

export function confirmAction(db: DB, a: Args) {
  const conv = conversationId(a);
  return tx(db, () => {
    const act = loadAction(db, conv, a.action_id);
    // Idempotent replay: a repeated confirmation never executes twice.
    if (act.status === "executed" || act.status === "failed") return { ...JSON.parse(act.result!), replayed: true };
    if (act.status === "superseded") return fail("ACTION_SUPERSEDED", "Dieser Vorgang wurde durch einen neueren ersetzt.", "A newer prepared action exists. Confirm that one or prepare again.");
    if (act.status === "expired" || act.expires_at <= iso()) {
      db.prepare("UPDATE pending_actions SET status = 'expired', finished_at = ? WHERE id = ?").run(iso(), act.id);
      return fail("ACTION_EXPIRED", "Die Bestätigungsfrist ist abgelaufen.", "Nothing was changed. Prepare the action again and ask for confirmation.");
    }
    const finish = (status: "executed" | "failed", result: object) => {
      db.prepare("UPDATE pending_actions SET status = ?, result = ?, finished_at = ? WHERE id = ?").run(status, JSON.stringify(result), iso(), act.id);
      return result;
    };
    let donor: DonorRow;
    try {
      donor = requireVerified(db, conv);
      if (donor.id !== act.donor_id) throw new Biz("NOT_AUTHORIZED", "Dieser Vorgang gehört zu einem anderen Spenderprofil.", "Verified donor changed. Prepare the action again.");
    } catch (e) {
      if (e instanceof Biz) return fail(e.code, e.messageDe, e.hint); // action stays pending; caller can re-verify
      throw e;
    }
    const p = JSON.parse(act.payload) as { slot_id: number; appointment_id?: number; from_slot_id?: number };
    db.exec("SAVEPOINT mutate");
    try {
      let out: Record<string, unknown>;
      if (act.kind === "booking") {
        const slot = getSlot(db, p.slot_id);
        assertSlotBookable(slot);
        const n = Number(getMeta(db, "next_reference") ?? "5000");
        setMeta(db, "next_reference", String(n + 1));
        const reference = `HD-${n}`;
        const r = db.prepare("INSERT INTO appointments(reference, donor_id, slot_id, day, status, created_at, updated_at) VALUES (?,?,?,?,'confirmed',?,?)")
          .run(reference, donor.id, slot.id, slot.day, iso(), iso());
        const id = Number(r.lastInsertRowid);
        event(db, "appointment_booked", id, donor.id, { slot_id: slot.id });
        out = { result: "booked", appointment: apptOut(byId(db, id)) };
      } else if (act.kind === "reschedule") {
        const appt = db.prepare(`${APPT_SELECT} WHERE a.id = ?`).get(p.appointment_id!) as ApptRow | undefined;
        if (!appt || appt.donor_id !== donor.id || appt.status !== "confirmed") throw new Biz("APPOINTMENT_NOT_ACTIVE", "Der Termin ist nicht mehr aktiv.", "Appointment changed meanwhile. Call get_donor_appointments.");
        if (appt.slot_id !== p.from_slot_id) throw new Biz("APPOINTMENT_CHANGED", "Der Termin wurde zwischenzeitlich geändert.", "Appointment changed meanwhile. Prepare the reschedule again.");
        const slot = getSlot(db, p.slot_id);
        assertSlotBookable(slot);
        // One UPDATE moves the appointment: the old place is released and the new
        // one taken in the same statement, or nothing changes at all.
        db.prepare("UPDATE appointments SET slot_id = ?, day = ?, previous_slot_id = ?, updated_at = ? WHERE id = ? AND status = 'confirmed'")
          .run(slot.id, slot.day, appt.slot_id, iso(), appt.id);
        event(db, "appointment_rescheduled", appt.id, donor.id, { from_slot_id: appt.slot_id, slot_id: slot.id });
        out = { result: "rescheduled", previous: apptOut(appt), appointment: apptOut(byId(db, appt.id)) };
      } else {
        const appt = db.prepare(`${APPT_SELECT} WHERE a.id = ?`).get(p.appointment_id!) as ApptRow | undefined;
        if (!appt || appt.donor_id !== donor.id || appt.status !== "confirmed") throw new Biz("APPOINTMENT_NOT_ACTIVE", "Der Termin ist nicht mehr aktiv.", "Appointment is not active any more.");
        db.prepare("UPDATE appointments SET status = 'cancelled', updated_at = ? WHERE id = ?").run(iso(), appt.id);
        event(db, "appointment_cancelled", appt.id, donor.id, { slot_id: appt.slot_id });
        out = { result: "cancelled", appointment: apptOut(byId(db, appt.id)) };
      }
      db.exec("RELEASE mutate");
      bumpVersion(db);
      return finish("executed", { ok: true, action_id: act.id, kind: act.kind, status: "executed", ...out, data_notice: "Committed in the synthetic demonstration database." });
    } catch (e) {
      db.exec("ROLLBACK TO mutate; RELEASE mutate");
      const code = e instanceof Biz ? e.code : sqliteCode(e);
      if (!code) throw e;
      const msg = e instanceof Biz ? e.messageDe : code === "SLOT_FULL" ? "Dieser Termin ist inzwischen vergeben." : "An diesem Tag besteht bereits ein Termin.";
      return finish("failed", { ...fail(code, msg, "Nothing was changed; any existing appointment is untouched. Check availability again and offer another option."), action_id: act.id, kind: act.kind, status: "failed" });
    }
  });
}

function byId(db: DB, id: number): ApptRow {
  return db.prepare(`${APPT_SELECT} WHERE a.id = ?`).get(id) as unknown as ApptRow;
}
function event(db: DB, type: string, appointmentId: number | null, donorId: number | null, data: object) {
  db.prepare("INSERT INTO events(type, appointment_id, donor_id, data, created_at) VALUES (?,?,?,?,?)").run(type, appointmentId, donorId, JSON.stringify(data), iso());
}

// ── 12 · get_transaction_status ─────────────────────────────────────────────
export function getTransactionStatus(db: DB, a: Args) {
  const conv = conversationId(a);
  const act = loadAction(db, conv, a.action_id);
  const expired = act.status === "pending" && act.expires_at <= iso();
  return {
    ok: true as const, action_id: act.id, kind: act.kind, status: expired ? "expired" : act.status,
    committed: act.status === "executed",
    outcome: act.result ? JSON.parse(act.result) : null,
    agent_hint: act.status === "executed" ? "The change is committed. Do not execute it again."
      : act.status === "pending" && !expired ? "Not executed yet. Call confirm_action after the caller's explicit yes."
      : "Not committed. Nothing was changed by this action.",
  };
}

// ── 13 · request_medical_callback ───────────────────────────────────────────
export function requestMedicalCallback(db: DB, a: Args) {
  const conv = conversationId(a);
  const s = String(a.category ?? "").toLowerCase();
  const category = /medi|arznei|tablet|drug/.test(s) ? "medikamente" : /eignung|fähig|faehig|eligib|darf/.test(s) ? "spendefaehigkeit" : /gesund|health|krank|illness|operation|impf|tattoo|schwanger/.test(s) ? "gesundheit" : "sonstiges";
  return tx(db, () => {
    const dup = db.prepare("SELECT reference FROM callbacks WHERE conversation_id = ? AND category = ? AND created_at > ?").get(conv, category, new Date(now().getTime() - 600_000).toISOString()) as { reference: string } | undefined;
    const notice = { simulated: true, data_notice: "Simulated callback request inside the test system. No real staff member is notified.", agent_hint: "Tell the caller the request was recorded in the test system and that qualified staff answer such questions. Give no medical assessment." };
    if (dup) return { ok: true as const, replayed: true, callback_reference: dup.reference, category, ...notice };
    const v = db.prepare("SELECT donor_id, expires_at FROM verifications WHERE conversation_id = ?").get(conv) as { donor_id: number | null; expires_at: string | null } | undefined;
    const donorId = v?.donor_id && v.expires_at && v.expires_at > iso() ? v.donor_id : null;
    const n = (db.prepare("SELECT COUNT(*) AS n FROM callbacks").get() as { n: number }).n;
    const reference = `RR-${701 + n}`;
    db.prepare("INSERT INTO callbacks(reference, conversation_id, donor_id, category, created_at) VALUES (?,?,?,?,?)").run(reference, conv, donorId, category, iso());
    event(db, "callback_requested", null, donorId, { reference });
    bumpVersion(db);
    return { ok: true as const, callback_reference: reference, category, ...notice };
  });
}
