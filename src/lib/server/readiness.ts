// Presenter readiness report. Every item states what was actually observed:
//   ready          verified by a real check or real recorded evidence
//   not_configured a required value is missing
//   not_tested     configured, but no check has succeeded yet
//   unavailable    a check ran and failed
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { addDays } from "../time";
import { ANCHOR_DAY, getMeta, type DB } from "./db";
import { readCandidates, readEvidence, verifiedVoice, verifyVoiceCandidates, writeEvidence } from "./evidence";
import { activeVoiceCount, voiceConfigured } from "./voice";

export type ReadyState = "ready" | "not_configured" | "not_tested" | "unavailable";
export interface ReadyItem { key: string; label: string; state: ReadyState; detail: string; at?: string | null }

const baseUrl = () => (process.env.HAEMA_DEMO_BASE_URL || "").replace(/\/+$/, "");
const toolToken = () => process.env.HAEMA_TOOL_TOKEN || "";

/** The four pinned availability fixtures, read from the database as it is now. */
export function fixtureState(db: DB) {
  const mon = addDays(ANCHOR_DAY(), 4), tue = addDays(ANCHOR_DAY(), 5);
  const free = (slug: string, day: string, time: string) => {
    const r = db.prepare(`SELECT s.capacity - (SELECT COUNT(*) FROM appointments a WHERE a.slot_id = s.id AND a.status = 'confirmed') AS free
      FROM slots s JOIN centers c ON c.id = s.center_id WHERE c.slug = ? AND s.starts_at = ? AND s.donation_type = 'plasma'`).get(slug, `${day}T${time}`) as { free: number } | undefined;
    return r ? r.free > 0 : null;
  };
  const marktLate = db.prepare(`SELECT COUNT(*) AS n FROM slots s JOIN centers c ON c.id = s.center_id
    WHERE c.slug = 'leipzig-markt' AND s.day = ? AND s.donation_type = 'plasma' AND s.starts_at >= ?
      AND s.capacity > (SELECT COUNT(*) FROM appointments a WHERE a.slot_id = s.id AND a.status = 'confirmed')`).get(mon, `${mon}T16:00`) as { n: number };
  const checks = [
    { label: "Mo · Markt · Plasma ab 16 Uhr ausgebucht", ok: marktLate.n === 0 },
    { label: "Mo · Gohlis Arkaden 16:30 frei", ok: free("leipzig-gohlis-arkaden", mon, "16:30") === true },
    { label: "Mo · Connewitz 17:15 frei", ok: free("leipzig-connewitz", mon, "17:15") === true },
    { label: "Di · Markt 14:15 frei", ok: free("leipzig-markt", tue, "14:15") === true },
  ];
  return { monday: mon, tuesday: tue, checks, initial: checks.every((c) => c.ok) };
}

async function probe(url: string, init: RequestInit): Promise<{ ok: boolean; status: number | null; ms: number }> {
  const t = Date.now();
  try {
    const r = await fetch(url, { ...init, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(8000) });
    return { ok: r.ok, status: r.status, ms: Date.now() - t };
  } catch { return { ok: false, status: null, ms: Date.now() - t }; }
}

/** Runs the active checks. Read-only towards ElevenLabs: requesting a signed URL
 *  starts no conversation and changes no agent. Results are stored as evidence. */
export async function runProbes(db: DB) {
  if (voiceConfigured()) {
    const r = await probe(`https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(process.env.HAEMA_DEMO_AGENT_ID!)}`,
      { headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! } });
    writeEvidence(db, "probe_signed_url", { ok: r.ok, status: r.status, ms: r.ms });
  }
  if (baseUrl()) {
    const h = await probe(`${baseUrl()}/api/health`, {});
    writeEvidence(db, "probe_public", { ok: h.ok, status: h.status, ms: h.ms });
    // The page itself must not be readable without a session.
    const p = await probe(`${baseUrl()}/demo`, {});
    writeEvidence(db, "probe_private", { ok: p.status !== null && p.status >= 300 && p.status < 400, status: p.status });
    if (toolToken().length >= 24) {
      const w = await probe(`${baseUrl()}/api/tools/get_current_datetime`, { method: "POST", headers: { Authorization: `Bearer ${toolToken()}`, "Content-Type": "application/json" }, body: "{}" });
      writeEvidence(db, "probe_webhook", { ok: w.ok, status: w.status, ms: w.ms });
      const u = await probe(`${baseUrl()}/api/tools/get_current_datetime`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      writeEvidence(db, "probe_webhook_unauth", { ok: u.status === 401, status: u.status });
    }
  }
  await verifyVoiceCandidates(db, { force: true });
  writeEvidence(db, "probes_run");
}

export function readiness(db: DB): { items: ReadyItem[]; fixtures: ReturnType<typeof fixtureState>; activeConversations: number; baseUrl: string | null; checkedAt: string } {
  const items: ReadyItem[] = [];
  const add = (key: string, label: string, state: ReadyState, detail: string, at?: string | null) => items.push({ key, label, state, detail, at });
  const probed = (key: string, label: string, configured: boolean, missing: string, okText: string, failText: (status: unknown) => string) => {
    const e = readEvidence(db, key);
    if (!configured) return add(key, label, "not_configured", missing);
    if (!e) return add(key, label, "not_tested", "Konfiguriert, aber noch nicht geprüft. „Verbindungen prüfen“ ausführen.");
    add(key, label, e.ok ? "ready" : "unavailable", e.ok ? okText : failText(e.status), e.at);
  };

  add("app", "Anwendung läuft", "ready", `Node ${process.versions.node} · ${process.env.NODE_ENV ?? "development"}`);

  // Database: a real integrity check on the open file.
  let dbOk = false, dbDetail = "";
  try {
    const q = db.prepare("PRAGMA quick_check").get() as Record<string, string>;
    dbOk = Object.values(q)[0] === "ok";
    const path = process.env.HAEMA_DB_PATH || "./data/haema-demo.db";
    const persistent = path !== ":memory:" && existsSync(resolve(path));
    dbDetail = dbOk ? (persistent ? `Integritätsprüfung bestanden · ${path}` : "Integritätsprüfung bestanden, aber kein dauerhafter Speicherort") : "Integritätsprüfung fehlgeschlagen";
    if (dbOk && !persistent) dbOk = false;
  } catch { dbDetail = "Datenbank antwortet nicht"; }
  add("db", "SQLite-Datenbank erreichbar", dbOk ? "ready" : "unavailable", dbDetail);

  const fx = fixtureState(db);
  const counts = db.prepare("SELECT (SELECT COUNT(*) FROM slots) AS slots, (SELECT COUNT(*) FROM donors WHERE origin='seed') AS donors").get() as { slots: number; donors: number };
  add("fixtures", "Synthetische Ausgangsdaten", counts.slots > 0 ? "ready" : "unavailable",
    counts.slots === 0 ? "Keine Termine in der Datenbank" : fx.initial
      ? `Ausgangszustand · ${counts.slots} Terminplätze · ${counts.donors} Testprofile`
      : "Daten vorhanden, aber gegenüber dem Ausgangszustand verändert. Vor der Präsentation zurücksetzen.", getMeta(db, "seeded_at"));

  const agentOk = /^agent_[a-z0-9]+$/i.test(process.env.HAEMA_DEMO_AGENT_ID || "");
  add("agent_id", "ElevenLabs Agent-ID", agentOk ? "not_tested" : "not_configured", agentOk ? "Hinterlegt. Gültigkeit zeigt die Prüfung der Gesprächsautorisierung." : "HAEMA_DEMO_AGENT_ID fehlt");
  const keyOk = Boolean(process.env.ELEVENLABS_API_KEY);
  add("api_key", "ElevenLabs Zugangsdaten", keyOk ? "not_tested" : "not_configured", keyOk ? "Hinterlegt. Gültigkeit zeigt die Prüfung der Gesprächsautorisierung." : "ELEVENLABS_API_KEY fehlt");
  probed("probe_signed_url", "Gesprächsautorisierung (Signed URL)", voiceConfigured(), "Agent-ID und Zugangsdaten erforderlich",
    "ElevenLabs hat eine signierte Gesprächsadresse ausgestellt", (s) => s === 401 || s === 403 ? "ElevenLabs lehnt die Zugangsdaten ab" : s === 404 ? "Agent nicht gefunden" : "ElevenLabs nicht erreichbar");
  // A successful signed-URL request proves both values, so reflect that above.
  if (readEvidence(db, "probe_signed_url")?.ok && voiceConfigured()) {
    for (const k of ["agent_id", "api_key"]) { const it = items.find((i) => i.key === k)!; it.state = "ready"; it.detail = "Von ElevenLabs akzeptiert"; }
  }

  const hasBase = /^https:\/\//.test(baseUrl());
  probed("probe_public", "Öffentliche HTTPS-Adresse erreichbar", hasBase, "HAEMA_DEMO_BASE_URL fehlt (https://…)",
    `${baseUrl()} antwortet`, () => `${baseUrl()} antwortet nicht. Tunnel prüfen.`);
  probed("probe_private", "Zugriff ohne Anmeldung gesperrt", hasBase, "HAEMA_DEMO_BASE_URL fehlt",
    "Unangemeldete Aufrufe werden zur Anmeldung umgeleitet", (s) => `Unerwartete Antwort (${String(s)}) ohne Anmeldung`);

  const tokenOk = toolToken().length >= 24;
  if (!tokenOk) add("probe_webhook", "Webhook-Authentifizierung", "not_configured", "HAEMA_TOOL_TOKEN fehlt oder ist kürzer als 24 Zeichen");
  else if (!hasBase) add("probe_webhook", "Webhook-Authentifizierung", "not_tested", "Token hinterlegt. Erreichbarkeit von außen erst mit öffentlicher Adresse prüfbar.");
  else {
    const w = readEvidence(db, "probe_webhook"), u = readEvidence(db, "probe_webhook_unauth");
    if (!w) add("probe_webhook", "Webhook-Authentifizierung", "not_tested", "Konfiguriert, aber noch nicht geprüft");
    else add("probe_webhook", "Webhook-Authentifizierung", w.ok && u?.ok ? "ready" : "unavailable",
      w.ok && u?.ok ? "Über die öffentliche Adresse: mit Token angenommen, ohne Token abgelehnt" : !w.ok ? `Aufruf mit Token fehlgeschlagen (${String(w.status)})` : "Aufruf ohne Token wurde nicht abgelehnt", w.at);
  }

  const appts = (db.prepare("SELECT COUNT(*) AS n FROM appointments WHERE status = 'confirmed'").get() as { n: number }).n;
  add("dashboard", "Terminübersicht liefert Daten", appts > 0 ? "ready" : "unavailable", `${appts} bestätigte Termine · Datenstand ${getMeta(db, "version") ?? "0"}`);

  const pr = readEvidence(db, "probes_run");
  add("last_check", "Letzte Verbindungsprüfung", pr ? "ready" : "not_tested", pr ? "Zeitpunkt der letzten ausgeführten Prüfung" : "Noch keine Prüfung ausgeführt", pr?.at);

  // Live voice: green only after ElevenLabs confirmed the conversation. Local
  // observations (browser report + committed tool call) are candidates only.
  const verified = verifiedVoice(db);
  const cands = readCandidates(db);
  const pending = cands.filter((c) => c.result !== "verified" && c.result !== "rejected").length;
  const rejected = cands.filter((c) => c.result === "rejected").length;
  add("voice_commit", "Echtes Sprachgespräch hat einen Termin gespeichert", verified ? "ready" : "not_tested",
    verified ? `Von ElevenLabs bestätigt · Agent ${String(verified.agent_id)} · ${String(verified.reference ?? verified.kind ?? "")}`
      : !voiceConfigured() ? "Nicht prüfbar ohne Agent-ID und Zugangsdaten. Lokale Beobachtungen zählen nicht."
      : pending > 0 ? `${pending} lokal beobachtete Buchung(en) warten auf Bestätigung durch ElevenLabs. „Verbindungen prüfen“ ausführen.`
      : rejected > 0 ? `${rejected} Beobachtung(en) von ElevenLabs nicht bestätigt (kein Gespräch dieses Agenten). Echte Probe erforderlich.`
      : "Noch kein per Sprachgespräch gespeicherter Termin. Vollständige Probe mit dem echten Agenten erforderlich.", verified?.at);

  return { items, fixtures: fx, activeConversations: activeVoiceCount(), baseUrl: hasBase ? baseUrl() : null, checkedAt: new Date().toISOString() };
}
