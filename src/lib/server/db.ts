// Isolated synthetic demo database (SQLite, via Node's built-in node:sqlite).
// No external database service is contacted. All data is fictional.
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { addDays, weekdayIndex } from "../time";
import type { DonationType } from "../types";

const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");

export type DB = DatabaseSync;

// ── Clock (overridable in tests) ────────────────────────────────────────────
let clock: () => Date = () => new Date();
export const now = () => clock();
export function setClockForTests(fn: (() => Date) | null) {
  clock = fn ?? (() => new Date());
}

export const ANCHOR_DAY = () => process.env.DEMO_ANCHOR_DATE || "2026-12-10";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS centers (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS donors (
  id INTEGER PRIMARY KEY,
  donor_number TEXT NOT NULL UNIQUE CHECK (donor_number LIKE 'DEMO-%'),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  birth_date TEXT NOT NULL,
  is_first_time INTEGER NOT NULL DEFAULT 0 CHECK (is_first_time IN (0,1)),
  -- Synthetic-data enforcement: the schema has no contact or health fields
  -- and cannot hold a record that is not flagged synthetic.
  is_synthetic INTEGER NOT NULL DEFAULT 1 CHECK (is_synthetic = 1),
  origin TEXT NOT NULL DEFAULT 'seed' CHECK (origin IN ('seed','voice')),
  registered_conversation TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS slots (
  id INTEGER PRIMARY KEY,
  center_id INTEGER NOT NULL REFERENCES centers(id),
  starts_at TEXT NOT NULL,
  day TEXT NOT NULL,
  donation_type TEXT NOT NULL CHECK (donation_type IN ('ersttermin','vollblut','plasma')),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  UNIQUE (center_id, starts_at, donation_type)
);
CREATE INDEX IF NOT EXISTS slots_day ON slots(day, donation_type);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  donor_id INTEGER NOT NULL REFERENCES donors(id),
  slot_id INTEGER NOT NULL REFERENCES slots(id),
  day TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed','cancelled')),
  previous_slot_id INTEGER REFERENCES slots(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- A donor can hold at most one active appointment per calendar day. This one
-- constraint blocks both exact duplicates and overlapping appointments.
CREATE UNIQUE INDEX IF NOT EXISTS appt_one_active_per_donor_day
  ON appointments(donor_id, day) WHERE status = 'confirmed';
CREATE INDEX IF NOT EXISTS appt_slot ON appointments(slot_id) WHERE status = 'confirmed';

-- Capacity is enforced by the database itself, not only by application code.
CREATE TRIGGER IF NOT EXISTS appt_capacity_insert
BEFORE INSERT ON appointments WHEN NEW.status = 'confirmed'
BEGIN
  SELECT RAISE(ABORT, 'SLOT_FULL') WHERE
    (SELECT COUNT(*) FROM appointments WHERE slot_id = NEW.slot_id AND status = 'confirmed')
    >= (SELECT capacity FROM slots WHERE id = NEW.slot_id);
  SELECT RAISE(ABORT, 'DAY_MISMATCH') WHERE
    NEW.day IS NOT (SELECT day FROM slots WHERE id = NEW.slot_id);
END;
CREATE TRIGGER IF NOT EXISTS appt_capacity_update
BEFORE UPDATE OF slot_id, status ON appointments
WHEN NEW.status = 'confirmed' AND (NEW.slot_id <> OLD.slot_id OR OLD.status <> 'confirmed')
BEGIN
  SELECT RAISE(ABORT, 'SLOT_FULL') WHERE
    (SELECT COUNT(*) FROM appointments
      WHERE slot_id = NEW.slot_id AND status = 'confirmed' AND id <> NEW.id)
    >= (SELECT capacity FROM slots WHERE id = NEW.slot_id);
  SELECT RAISE(ABORT, 'DAY_MISMATCH') WHERE
    NEW.day IS NOT (SELECT day FROM slots WHERE id = NEW.slot_id);
END;

CREATE TABLE IF NOT EXISTS verifications (
  conversation_id TEXT PRIMARY KEY,
  donor_id INTEGER REFERENCES donors(id),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  verified_at TEXT,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS pending_actions (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  donor_id INTEGER NOT NULL REFERENCES donors(id),
  kind TEXT NOT NULL CHECK (kind IN ('booking','reschedule','cancellation')),
  payload TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','executed','failed','expired','superseded')),
  result TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS pending_conv ON pending_actions(conversation_id, status);

-- Replay protection for webhook retries (Idempotency-Key header / request_id).
CREATE TABLE IF NOT EXISTS requests (
  request_id TEXT PRIMARY KEY,
  tool TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  response TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS callbacks (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  conversation_id TEXT NOT NULL,
  donor_id INTEGER REFERENCES donors(id),
  -- Category only. Free-text medical details are never stored.
  category TEXT NOT NULL CHECK (category IN ('medikamente','gesundheit','spendefaehigkeit','sonstiges')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  appointment_id INTEGER,
  donor_id INTEGER,
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
`;

// ── Synthetic seed ──────────────────────────────────────────────────────────
export const CENTERS = [
  { slug: "leipzig-markt", name: "Leipzig-Markt" },
  { slug: "leipzig-gohlis-arkaden", name: "Leipzig-Gohlis Arkaden" },
  { slug: "leipzig-connewitz", name: "Leipzig-Connewitz" },
] as const;

type Tpl = [time: string, type: DonationType, capacity?: number];
const TEMPLATES: Record<string, Tpl[]> = {
  "leipzig-markt": [
    ["09:00", "ersttermin", 2], ["10:30", "vollblut"], ["11:15", "plasma"], ["13:00", "plasma"],
    ["14:15", "plasma"], ["16:15", "plasma"], ["17:00", "plasma"], ["18:00", "vollblut"],
  ],
  "leipzig-gohlis-arkaden": [
    ["09:30", "plasma"], ["11:00", "vollblut"], ["12:30", "ersttermin", 2], ["14:00", "plasma"],
    ["15:15", "vollblut"], ["16:30", "plasma"], ["17:45", "plasma"],
  ],
  "leipzig-connewitz": [
    ["10:00", "plasma"], ["11:30", "ersttermin", 2], ["13:15", "vollblut"], ["14:45", "plasma"],
    ["16:00", "vollblut"], ["17:15", "plasma"], ["18:15", "plasma"],
  ],
};

/** Presenter test donors. They start without appointments. */
export const TEST_DONORS = [
  { number: "DEMO-1001", first: "Anna", last: "Beispiel", birth: "1990-03-14" },
  { number: "DEMO-1002", first: "Max", last: "Mustermann", birth: "1985-07-22" },
  { number: "DEMO-1003", first: "Erika", last: "Musterfrau", birth: "1978-11-05" },
  { number: "DEMO-1004", first: "John", last: "Sample", birth: "1992-01-30" },
] as const;

/** Attendee test donors: returning donors, each seeded with one plasma
 *  appointment so every attendee can book, reschedule and cancel independently. */
export const ATTENDEE_DONORS = [
  { number: "DEMO-1101", first: "Clara", last: "Beispiel", birth: "1988-04-12" },
  { number: "DEMO-1102", first: "Jonas", last: "Probe", birth: "1991-09-03" },
  { number: "DEMO-1103", first: "Lena", last: "Muster", birth: "1983-06-27" },
  { number: "DEMO-1104", first: "David", last: "Sample", birth: "1995-02-18" },
  { number: "DEMO-1105", first: "Nora", last: "Testmann", birth: "1979-12-09" },
  { number: "DEMO-1106", first: "Felix", last: "Demo", birth: "1990-08-21" },
] as const;

/** Server-generated aliases for profiles registered by voice. Names spoken by
 *  a caller are never written to the database. */
export const VOICE_ALIASES = [
  "Robin Beispiel", "Kim Muster", "Alex Probe", "Sascha Testmann", "Toni Demo", "Jona Sample",
  "Luca Beispiel", "Mika Muster", "Noa Probe", "Charlie Testmann", "Juli Demo", "Eli Sample",
] as const;

const FILLER = [
  "Jonas Weber", "Lea Hoffmann", "Tim Schulze", "Marie Krüger", "Paul Lehmann", "Sophie Braun",
  "Felix Richter", "Laura Wolf", "Noah Schäfer", "Emma Neumann", "Ben Zimmermann", "Mia Hartmann",
  "Lukas Vogel", "Hannah Schubert", "David Lorenz", "Clara Friedrich", "Simon Albrecht", "Nele Winter",
];

export function demoDays(): string[] {
  const days: string[] = [];
  for (let i = -1; i <= 8; i++) {
    const d = addDays(ANCHOR_DAY(), i);
    const wd = weekdayIndex(d);
    if (wd !== 0 && wd !== 6) days.push(d);
  }
  return days;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

/**
 * Deterministic occupancy. The documented demonstration fixtures are pinned
 * relative to the anchor day (default Thu 10.12.2026):
 *   Mon +4: Markt plasma after 16:00 full · Gohlis 16:30 free · Connewitz 17:15 free
 *   Tue +5: Markt 14:15 free
 */
function seededOccupancy(slug: string, day: string, time: string, type: DonationType): boolean {
  const mon = addDays(ANCHOR_DAY(), 4), tue = addDays(ANCHOR_DAY(), 5);
  const key = `${slug}|${time}`;
  if (day === mon && type === "plasma") {
    const pinned: Record<string, boolean> = {
      "leipzig-markt|16:15": true, "leipzig-markt|17:00": true,
      "leipzig-gohlis-arkaden|16:30": false, "leipzig-gohlis-arkaden|17:45": true,
      "leipzig-connewitz|17:15": false, "leipzig-connewitz|18:15": true,
    };
    if (key in pinned) return pinned[key]!;
  }
  if (day === tue && type === "plasma") {
    const pinned: Record<string, boolean> = {
      "leipzig-markt|13:00": true, "leipzig-markt|14:15": false, "leipzig-markt|16:15": true, "leipzig-markt|17:00": true,
    };
    if (key in pinned) return pinned[key]!;
  }
  if (type === "ersttermin") return hash(`${day}|${key}`) < 0.3;
  return hash(`${day}|${key}`) < 0.42;
}

function seed(db: DB) {
  const ts = now().toISOString();
  const insCenter = db.prepare("INSERT INTO centers(slug,name,sort) VALUES (?,?,?)");
  CENTERS.forEach((c, i) => insCenter.run(c.slug, c.name, i));

  const insDonor = db.prepare(
    "INSERT INTO donors(donor_number,first_name,last_name,birth_date,origin,created_at) VALUES (?,?,?,?,'seed',?)");
  for (const d of [...TEST_DONORS, ...ATTENDEE_DONORS]) insDonor.run(d.number, d.first, d.last, d.birth, ts);
  const fillerIds: number[] = [];
  FILLER.forEach((n, i) => {
    const [first, last] = n.split(" ") as [string, string];
    const birth = `${1965 + ((i * 7) % 35)}-${String(1 + ((i * 5) % 12)).padStart(2, "0")}-${String(1 + ((i * 11) % 27)).padStart(2, "0")}`;
    const r = insDonor.run(`DEMO-${2001 + i}`, first, last, birth, ts);
    fillerIds.push(Number(r.lastInsertRowid));
  });

  const insSlot = db.prepare("INSERT INTO slots(center_id,starts_at,day,donation_type,capacity) VALUES (?,?,?,?,?)");
  const insAppt = db.prepare(
    "INSERT INTO appointments(reference,donor_id,slot_id,day,status,created_at,updated_at) VALUES (?,?,?,?,'confirmed',?,?)");
  const centerId = db.prepare("SELECT id FROM centers WHERE slug=?");
  let ref = 4100;
  for (const day of demoDays()) {
    let donorIdx = Math.floor(hash(day) * FILLER.length);
    for (const c of CENTERS) {
      const cid = (centerId.get(c.slug) as { id: number }).id;
      for (const [time, type, cap] of TEMPLATES[c.slug]!) {
        const r = insSlot.run(cid, `${day}T${time}`, day, type, cap ?? 1);
        if (seededOccupancy(c.slug, day, time, type)) {
          const donor = fillerIds[donorIdx++ % fillerIds.length]!;
          insAppt.run(`HD-${ref++}`, donor, Number(r.lastInsertRowid), day, ts, ts);
        }
      }
    }
  }
  // One existing plasma appointment per attendee profile, on the two days after
  // the pinned fixture days so the main scenario stays untouched.
  const free = db.prepare(`SELECT s.id, s.day FROM slots s JOIN centers c ON c.id = s.center_id
    WHERE s.day IN (?, ?) AND s.donation_type = 'plasma'
      AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.slot_id = s.id AND a.status = 'confirmed')
    ORDER BY s.starts_at, c.sort`).all(addDays(ANCHOR_DAY(), 6), addDays(ANCHOR_DAY(), 7)) as unknown as { id: number; day: string }[];
  const donorId = db.prepare("SELECT id FROM donors WHERE donor_number = ?");
  ATTENDEE_DONORS.forEach((d, i) => {
    const slot = free[i * 2] ?? free[i]; // every second free slot keeps alternatives for rescheduling
    if (!slot) return;
    insAppt.run(`HD-${ref++}`, (donorId.get(d.number) as { id: number }).id, slot.id, slot.day, ts, ts);
  });
  setMeta(db, "seeded_at", ts);
  setMeta(db, "next_reference", String(ref + 400));
  setMeta(db, "next_donor_number", "3001");
}

export function getMeta(db: DB, key: string): string | null {
  const r = db.prepare("SELECT value FROM meta WHERE key=?").get(key) as { value: string } | undefined;
  return r?.value ?? null;
}
export function setMeta(db: DB, key: string, value: string) {
  db.prepare("INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value);
}
export function bumpVersion(db: DB) {
  db.prepare("INSERT INTO meta(key,value) VALUES ('version','1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1").run();
}

/** Runs fn inside BEGIN IMMEDIATE … COMMIT; rolls back on any throw. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (e) {
    try { db.exec("ROLLBACK"); } catch { /* already rolled back */ }
    throw e;
  }
}

export function openDatabase(path: string): DB {
  if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new sqlite.DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  tx(db, () => {
    if (!getMeta(db, "seeded_at")) seed(db);
  });
  return db;
}

const TABLES = ["events", "callbacks", "requests", "pending_actions", "verifications", "appointments", "slots", "donors", "centers"];

/** Restores the deterministic synthetic dataset. Atomic. Evidence of earlier
 *  checks and rehearsals (meta keys "ev_*" / "keep_*") is not demo data and survives. */
export function resetDatabase(db: DB) {
  tx(db, () => {
    const resets = Number(getMeta(db, "reset_count") ?? "0") + 1;
    const version = Number(getMeta(db, "version") ?? "0") + 1;
    const kept = db.prepare("SELECT key, value FROM meta WHERE substr(key, 1, 3) = 'ev_' OR substr(key, 1, 5) = 'keep_'").all() as unknown as { key: string; value: string }[];
    for (const t of TABLES) db.exec(`DELETE FROM ${t}`);
    db.exec("DELETE FROM sqlite_sequence WHERE name='events'");
    db.exec("DELETE FROM meta");
    seed(db);
    for (const k of kept) setMeta(db, k.key, k.value);
    setMeta(db, "ev_last_reset", now().toISOString());
    setMeta(db, "reset_count", String(resets));
    setMeta(db, "version", String(version));
  });
}

const g = globalThis as unknown as { __haemaDb?: DB };
export function db(): DB {
  if (!g.__haemaDb) g.__haemaDb = openDatabase(process.env.HAEMA_DB_PATH || "./data/haema-demo.db");
  return g.__haemaDb;
}
