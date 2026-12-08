"use client";
import { ArrowUpRight, DatabaseBackup, PhoneOff, RefreshCw, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type ReadyState = "ready" | "not_configured" | "not_tested" | "unavailable";
interface ReadyItem { key: string; label: string; state: ReadyState; detail: string; at?: string | null }
interface Report {
  items: ReadyItem[];
  fixtures: { checks: { label: string; ok: boolean }[]; initial: boolean };
  activeConversations: number; baseUrl: string | null; checkedAt: string;
}
export interface Profile { number: string; name: string; birth: string }

const STATE: Record<ReadyState, { t: string; c: string }> = {
  ready: { t: "Bereit", c: "state-ok" },
  not_configured: { t: "Nicht konfiguriert", c: "state-warn" },
  not_tested: { t: "Nicht geprüft", c: "state-idle" },
  unavailable: { t: "Nicht verfügbar", c: "state-bad" },
};
const PHRASE = "ZURÜCKSETZEN";
const CHECKLIST = [
  "Mikrofon funktioniert", "Stimme des Assistenten ist hörbar", "Teams überträgt den Ton der Freigabe",
  "Gespräch auf Deutsch funktioniert", "Wechsel ins Englische funktioniert", "Buchung funktioniert",
  "Terminübersicht aktualisiert sich", "Verschieben funktioniert", "Datensatz zurückgesetzt",
];
const STEPS = [
  ["Gespräch auf Deutsch starten.", "„Gespräch starten“, Mikrofon freigeben, Begrüßung abwarten."],
  ["Plasmatermin am Markt anfragen.", "„Ich würde gerne am Montag nach der Arbeit Plasma spenden, am liebsten am Markt.“"],
  ["Alternative finden lassen.", "Am Markt ist ab 16 Uhr nichts frei. Der Suche an anderen Standorten zustimmen."],
  ["Buchung abschließen.", "Gohlis 16:30 wählen, mit Testprofil verifizieren, ausdrücklich mit Ja bestätigen."],
  ["Termin erscheint.", "Rechts: „Neuer Termin eingetragen“ in Leipzig-Gohlis Arkaden."],
  ["Ins Englische wechseln.", "„Could we continue in English?“"],
  ["Verschieben anfragen.", "„I’d like to move my appointment to Tuesday afternoon.“ Markt 14:15 bestätigen."],
  ["Derselbe Termin wandert.", "Rechts: „Termin verschoben“, kein zweiter Termin."],
  ["Optional: medizinische Rückfrage.", "„Ich nehme Medikamente. Darf ich spenden?“ Rückrufwunsch wird nur im Testsystem erfasst."],
] as const;
const time = (iso?: string | null) => iso ? new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";

export default function AdminPanel({ presenterDonors, attendeeDonors }: { presenterDonors: Profile[]; attendeeDonors: Profile[] }) {
  const [report, setReport] = useState<Report | null>(null);
  const [offline, setOffline] = useState(false);
  const [probing, setProbing] = useState(false);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/readiness", { cache: "no-store" });
      if (!r.ok) throw new Error();
      setReport((await r.json()) as Report); setOffline(false);
    } catch { setOffline(true); }
  }, []);
  useEffect(() => { void load(); const t = window.setInterval(load, 5000); return () => window.clearInterval(t); }, [load]);
  useEffect(() => { try { setChecks(JSON.parse(localStorage.getItem("haema-rehearsal") || "{}") as Record<string, string>); } catch { /* empty */ } }, []);

  const probe = async () => {
    setProbing(true);
    try {
      const r = await fetch("/api/admin/readiness", { method: "POST" });
      if (r.ok) { setReport((await r.json()) as Report); setOffline(false); } else setOffline(true);
    } catch { setOffline(true); }
    setProbing(false);
  };
  const post = async (url: string, body: object, okText: (b: Record<string, string>) => string, errText: (code?: string) => string) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const b = (await r.json().catch(() => ({}))) as Record<string, string>;
      setMsg(r.ok ? { ok: true, t: okText(b) } : { ok: false, t: errText(b.error) });
      if (r.ok) setText("");
    } catch { setMsg({ ok: false, t: "Der Server ist nicht erreichbar." }); }
    setBusy(false); void load();
  };
  const reset = () => post("/api/admin/reset", { confirm: text },
    () => "Der synthetische Datensatz wurde auf den Ausgangszustand zurückgesetzt.",
    (c) => c === "session_active" ? "Zurücksetzen nicht möglich: Es läuft gerade ein Gespräch oder ein Vorgang des Assistenten. Bitte in etwa einer halben Minute erneut versuchen." : "Das Zurücksetzen ist fehlgeschlagen.");
  const backup = () => post("/api/admin/backup", {}, (b) => `Sicherung erstellt: data/${b.file ?? ""}`, () => "Die Sicherung ist fehlgeschlagen.");
  const endVoice = () => {
    try { const ch = new BroadcastChannel("haema-voice"); ch.postMessage("end"); ch.close(); setMsg({ ok: true, t: "Gespräche in den geöffneten Tabs dieses Browsers wurden beendet." }); }
    catch { setMsg({ ok: false, t: "Dieser Browser unterstützt das nicht. Bitte das Gespräch im Demo-Tab beenden." }); }
  };
  const toggle = (item: string) => {
    const next = { ...checks };
    if (next[item]) delete next[item]; else next[item] = new Date().toISOString();
    setChecks(next);
    try { localStorage.setItem("haema-rehearsal", JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const clearChecks = () => { setChecks({}); try { localStorage.removeItem("haema-rehearsal"); } catch { /* ignore */ } };

  const counts = report ? report.items.reduce<Record<ReadyState, number>>((a, i) => ({ ...a, [i.state]: a[i.state] + 1 }), { ready: 0, not_configured: 0, not_tested: 0, unavailable: 0 }) : null;

  return (
    <>
      <nav className="cc-nav" aria-label="Schnellzugriff">
        <Link className="btn btn-primary btn-sm" href="/demo">Zur Live-Demonstration <ArrowUpRight /></Link>
        <Link className="btn btn-ghost btn-sm" href="/">Zur Eröffnung der Präsentation</Link>
      </nav>

      <div className="cc-head">
        <h2>Bereitschaft</h2>
        <div className="row">
          <button className="btn btn-ghost btn-sm" onClick={() => void load()}><RefreshCw /> Aktualisieren</button>
          <button className="btn btn-ghost btn-sm" onClick={() => void probe()} disabled={probing} aria-busy={probing}><RefreshCw /> {probing ? "Prüfung läuft" : "Verbindungen prüfen"}</button>
        </div>
      </div>
      {offline && <p className="state-bad" role="alert">Der Server antwortet nicht. Die Anzeige unten zeigt den letzten bekannten Stand.</p>}
      {counts && (
        <p className="cc-sum">
          <span className="state-ok">{counts.ready} bereit</span> · <span className="state-idle">{counts.not_tested} nicht geprüft</span> · <span className="state-warn">{counts.not_configured} nicht konfiguriert</span> · <span className="state-bad">{counts.unavailable} nicht verfügbar</span>
          {report && report.activeConversations > 0 && <> · {report.activeConversations} laufende{report.activeConversations === 1 ? "s Gespräch" : " Gespräche"}</>}
        </p>
      )}
      <ul className="ready">
        {report?.items.map((i) => (
          <li key={i.key} data-s={i.state}>
            <span className="l">{i.label}<small>{i.detail}{i.at ? ` · ${time(i.at)}` : ""}</small></span>
            <span className={`s ${STATE[i.state].c}`}>{STATE[i.state].t}</span>
          </li>
        )) ?? <li><span className="l">Wird geladen …</span></li>}
      </ul>
      <p className="cc-note">„Bereit“ erscheint nur nach einer tatsächlich ausgeführten Prüfung oder einem beobachteten Ereignis. „Verbindungen prüfen“ fordert bei ElevenLabs eine signierte Gesprächsadresse an und ruft die öffentliche Adresse von außen auf; dabei wird kein Gespräch gestartet und nichts verändert.</p>

      <h2>Feste Testtermine</h2>
      <ul className="ready">
        {report?.fixtures.checks.map((c) => (
          <li key={c.label}><span className="l">{c.label}</span><span className={`s ${c.ok ? "state-ok" : "state-warn"}`}>{c.ok ? "Ausgangszustand" : "Verändert"}</span></li>
        ))}
      </ul>

      <h2>Ablauf der Demonstration</h2>
      <ol className="steps">
        {STEPS.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}
      </ol>

      <h2>Fiktive Testprofile</h2>
      <div className="cc-cols">
        <table className="cc-table"><caption>Moderation · ohne bestehenden Termin</caption><tbody>
          {presenterDonors.map((d) => <tr key={d.number}><td>{d.name}</td><td className="tnum">{d.number.replace("DEMO-", "")}</td><td className="tnum">{d.birth}</td></tr>)}
        </tbody></table>
        <table className="cc-table"><caption>Teilnehmende · je ein bestehender Plasmatermin</caption><tbody>
          {attendeeDonors.map((d) => <tr key={d.number}><td>{d.name}</td><td className="tnum">{d.number.replace("DEMO-", "")}</td><td className="tnum">{d.birth}</td></tr>)}
        </tbody></table>
      </div>
      <p className="cc-note">Spendernummer und Geburtsdatum werden im Gespräch genannt. Teilnehmende sehen ausschließlich ihr eigenes Profil, nie diese Liste.</p>

      <h2>Probe-Checkliste</h2>
      <ul className="checks">
        {CHECKLIST.map((c) => (
          <li key={c}><label><input type="checkbox" checked={Boolean(checks[c])} onChange={() => toggle(c)} /> <span>{c}</span>{checks[c] && <small>{time(checks[c])}</small>}</label></li>
        ))}
      </ul>
      <p className="cc-note">Von Hand abgehakt und nur in diesem Browser gespeichert. Kein automatischer Nachweis. <button className="link-btn" onClick={clearChecks}>Checkliste leeren</button></p>

      <h2>Wiederherstellung</h2>
      <div className="row cc-actions">
        <button className="btn btn-ghost btn-sm" onClick={endVoice}><PhoneOff /> Laufendes Gespräch beenden</button>
        <button className="btn btn-ghost btn-sm" onClick={() => void backup()} disabled={busy}><DatabaseBackup /> Datenbank sichern</button>
      </div>
      <div className="danger">
        <p>Stellt den festen synthetischen Ausgangszustand wieder her. Alle im Gespräch erzeugten Termine, Testprofile, Rückrufwünsche und Vorgänge werden entfernt. Konfiguration und Prüfnachweise bleiben erhalten. Zur Bestätigung bitte <b>{PHRASE}</b> eingeben.</p>
        <div className="row">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={PHRASE} aria-label={`Zur Bestätigung ${PHRASE} eingeben`} autoComplete="off" />
          <button className="btn btn-burgundy btn-sm" onClick={() => void reset()} disabled={busy || text !== PHRASE}><RotateCcw /> Zurücksetzen</button>
        </div>
      </div>
      {msg && <p role="status" className={msg.ok ? "state-ok" : "state-bad"} style={{ margin: "14px 0 0" }}>{msg.t}</p>}
    </>
  );
}
