// Europe/Berlin wall-clock helpers. Slot times are stored as local Berlin
// strings ("YYYY-MM-DDTHH:MM"), which compare correctly as plain strings.
const TZ = "Europe/Berlin";

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function berlinLocal(d: Date): string {
  const p: Record<string, string> = {};
  for (const part of partsFmt.formatToParts(d)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export const berlinDay = (d: Date) => berlinLocal(d).slice(0, 10);

/** Calendar arithmetic on a YYYY-MM-DD string (timezone independent). */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekdayIndex(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
}
const WD_DE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const WD_DE_SHORT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const WD_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekdayDe = (day: string) => WD_DE[weekdayIndex(day)]!;
export const weekdayDeShort = (day: string) => WD_DE_SHORT[weekdayIndex(day)]!;
export const weekdayEn = (day: string) => WD_EN[weekdayIndex(day)]!;

/** "2026-12-14" -> "14.12.2026" */
export function formatDayDe(day: string): string {
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}
/** "2026-12-14" -> "14.12." */
export function formatDayShortDe(day: string): string {
  const [, m, d] = day.split("-");
  return `${d}.${m}.`;
}
export const timeOf = (startsAt: string) => startsAt.slice(11, 16);

export function isValidDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
/** Accepts YYYY-MM-DD, DD.MM.YYYY or DD/MM/YYYY; returns YYYY-MM-DD or null. */
export function parseDay(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  let out: string | null = null;
  if (m) out = `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
  else if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(s))) out = `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return out && isValidDay(out) ? out : null;
}
/** Accepts "16:00", "16.00", "16", "4 pm"-less plain forms; returns HH:MM or null. */
export function parseTime(input: unknown): string | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const m = /^(\d{1,2})(?:[:.](\d{2}))?/.exec(String(input).trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? "0");
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
