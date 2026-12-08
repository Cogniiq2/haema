// Read-only dashboard projection of the committed synthetic database state.
import { berlinDay, berlinLocal, timeOf, formatDayShortDe, weekdayDeShort } from "../time";
import { DONATION_LABEL_DE, type DashboardData, type DashAppointment, type DashEvent, type DashSlot, type DonationType } from "../types";
import { demoDays, getMeta, now, type DB } from "./db";

const alias = (first: string, last: string) => `${first} ${last.charAt(0)}.`;
const where = (name: string, startsAt: string) =>
  `${name} · ${weekdayDeShort(startsAt.slice(0, 10))} ${formatDayShortDe(startsAt.slice(0, 10))} · ${timeOf(startsAt)}`;

export function dashboardSnapshot(db: DB): DashboardData {
  const n = now(), local = berlinLocal(n);
  const centers = db.prepare("SELECT id, slug, name FROM centers ORDER BY sort").all() as unknown as { id: number; slug: string; name: string }[];
  const slotRows = db.prepare(`SELECT s.id, s.center_id, s.starts_at, s.day, s.donation_type, s.capacity,
      (SELECT COUNT(*) FROM appointments a WHERE a.slot_id = s.id AND a.status = 'confirmed') AS booked
    FROM slots s ORDER BY s.starts_at`).all() as unknown as { id: number; center_id: number; starts_at: string; day: string; donation_type: DonationType; capacity: number; booked: number }[];
  const slots: DashSlot[] = slotRows.map((s) => ({ id: s.id, centerId: s.center_id, startsAt: s.starts_at, day: s.day, type: s.donation_type, capacity: s.capacity, booked: s.booked, past: s.starts_at <= local }));

  const apptRows = db.prepare(`SELECT a.id, a.reference, a.status, a.slot_id, a.created_at, a.updated_at,
      d.first_name, d.last_name, d.origin, s.starts_at, s.day, s.donation_type, c.id AS center_id, c.name AS center_name,
      ps.starts_at AS prev_starts_at, pc.name AS prev_center,
      EXISTS (SELECT 1 FROM events e WHERE e.appointment_id = a.id AND e.type = 'appointment_booked') AS live
    FROM appointments a JOIN donors d ON d.id = a.donor_id JOIN slots s ON s.id = a.slot_id JOIN centers c ON c.id = s.center_id
    LEFT JOIN slots ps ON ps.id = a.previous_slot_id LEFT JOIN centers pc ON pc.id = ps.center_id
    ORDER BY s.starts_at, c.sort`).all() as unknown as Record<string, string | number | null>[];
  const appointments: DashAppointment[] = apptRows.map((r) => ({
    id: r.id as number, reference: r.reference as string, donor: alias(r.first_name as string, r.last_name as string),
    donorOrigin: r.origin as "seed" | "voice", type: r.donation_type as DonationType, centerId: r.center_id as number,
    centerName: r.center_name as string, startsAt: r.starts_at as string, day: r.day as string, slotId: r.slot_id as number,
    status: r.status as "confirmed" | "cancelled", live: r.live === 1, rescheduled: r.prev_starts_at !== null,
    previous: r.prev_starts_at ? { centerName: r.prev_center as string, startsAt: r.prev_starts_at as string } : null,
    createdAt: r.created_at as string, updatedAt: r.updated_at as string,
  }));

  const evRows = db.prepare(`SELECT e.id, e.type, e.appointment_id, e.data, e.created_at, d.first_name, d.last_name
    FROM events e LEFT JOIN donors d ON d.id = e.donor_id ORDER BY e.id DESC LIMIT 40`).all() as unknown as { id: number; type: DashEvent["type"]; appointment_id: number | null; data: string; created_at: string; first_name: string | null; last_name: string | null }[];
  const slotInfo = db.prepare("SELECT s.starts_at, s.donation_type, c.name FROM slots s JOIN centers c ON c.id = s.center_id WHERE s.id = ?");
  const describe = (id: unknown) => {
    const s = typeof id === "number" ? slotInfo.get(id) as { starts_at: string; donation_type: DonationType; name: string } | undefined : undefined;
    return s ? `${DONATION_LABEL_DE[s.donation_type]} · ${where(s.name, s.starts_at)}` : "";
  };
  const events: DashEvent[] = evRows.map((e) => {
    const data = JSON.parse(e.data) as { slot_id?: number; from_slot_id?: number };
    return {
      id: e.id, type: e.type, at: e.created_at, appointmentId: e.appointment_id,
      donor: e.first_name ? alias(e.first_name, e.last_name!) : null,
      detail: e.type === "callback_requested" ? "Simulierter Rückrufwunsch" : e.type === "donor_registered" ? "Synthetisches Testprofil angelegt" : describe(data.slot_id),
      previousDetail: data.from_slot_id ? describe(data.from_slot_id) : null,
    };
  });

  return {
    serverTime: n.toISOString(), berlinNow: local, today: berlinDay(n),
    version: Number(getMeta(db, "version") ?? "0"), resetCount: Number(getMeta(db, "reset_count") ?? "0"),
    days: demoDays(),
    centers: centers.map((c) => {
      const own = slots.filter((s) => s.centerId === c.id && !s.past);
      return {
        id: c.id, slug: c.slug, name: c.name, totalSlots: own.reduce((t, s) => t + s.capacity, 0),
        freeSlots: own.reduce((t, s) => t + Math.max(0, s.capacity - s.booked), 0),
        activeAppointments: appointments.filter((a) => a.centerId === c.id && a.status === "confirmed" && a.startsAt > local).length,
      };
    }),
    slots, appointments, events,
    callbacksOpen: (db.prepare("SELECT COUNT(*) AS n FROM callbacks").get() as { n: number }).n,
  };
}
