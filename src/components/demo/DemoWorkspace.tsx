"use client";
import { ConversationProvider } from "@elevenlabs/react";
import { ArrowLeft, Maximize, NotebookText, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import OpsPanel from "./OpsPanel";
import VoicePanel, { type TestProfile } from "./VoicePanel";

/** Presenter-only material. The server sends it only to the admin role. */
export interface PresenterInfo {
  donors: TestProfile[];
  attendeeDonors: TestProfile[];
  fixtures: { label: string; value: string }[];
}
interface Status { voiceConfigured: boolean; toolsConfigured: boolean; lastToolCallAt: string | null }

export default function DemoWorkspace({ presenter, profile }: { presenter: PresenterInfo | null; profile: TestProfile | null }) {
  const [drawer, setDrawer] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [live, setLive] = useState(false);
  const [backend, setBackend] = useState<{ ok: boolean; lastOk: number | null; latencyMs: number | null }>({ ok: false, lastOk: null, latencyMs: null });

  const refresh = useCallback(() => {
    fetch("/api/status", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((s) => s && setStatus(s as Status)).catch(() => undefined);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { if (drawer) { refresh(); const t = window.setInterval(refresh, 4000); return () => window.clearInterval(t); } }, [drawer, refresh]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "Escape") setDrawer(false);
      else if (presenter && e.key.toLowerCase() === "p" && e.shiftKey) setDrawer((d) => !d);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [presenter]);

  // Warn before leaving while a conversation is running.
  useEffect(() => {
    if (!live) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [live]);

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };
  // "hinterlegt" only says a value exists. Verified readiness lives in the command center.
  const ok = (b: boolean) => <span className={b ? undefined : "state-warn"}>{b ? "hinterlegt" : "fehlt"}</span>;

  return (
    <ConversationProvider>
      <div className="ws">
        <header className="ws-top">
          <div className="left">
            <Link className="icon-btn" href="/" aria-label="Zur Präsentation" title="Zur Präsentation" onClick={(e) => { if (live && !window.confirm("Das laufende Gespräch wird beendet. Zur Präsentation wechseln?")) e.preventDefault(); }}><ArrowLeft /></Link>
            <span className="wordmark">cogniiq<i>.</i></span>
            <span className="x">× HAEMA</span>
          </div>
          <div className="right">
            <span className="disclosure">Private Demo · Synthetische Daten</span>
            {presenter && <button className="icon-btn" onClick={() => setDrawer(true)} aria-label="Moderationsnotizen öffnen (Umschalt+P)" title="Moderationsnotizen · Umschalt+P"><NotebookText /></button>}
            <button className="icon-btn hide-s" onClick={fullscreen} aria-label="Vollbild" title="Vollbild"><Maximize /></button>
          </div>
        </header>
        <main className="ws-main">
          <VoicePanel configured={status ? status.voiceConfigured : null} profile={profile} onLiveChange={setLive} />
          <OpsPanel onStatus={setBackend} />
        </main>
      </div>

      {drawer && presenter && (
        <aside className="drawer" role="dialog" aria-label="Moderationsnotizen">
          <header><h2>Moderation · nicht für das Publikum</h2><button className="icon-btn" onClick={() => setDrawer(false)} aria-label="Schließen" autoFocus><X /></button></header>

          <h3>Status</h3>
          <table><tbody>
            <tr><td>Sprachassistent (Agent + API-Schlüssel)</td><td>{status ? ok(status.voiceConfigured) : "…"}</td></tr>
            <tr><td>Werkzeug-Endpunkte (Token)</td><td>{status ? ok(status.toolsConfigured) : "…"}</td></tr>
            <tr><td>Testdatenbank</td><td>{backend.ok ? <span className="state-ok">verbunden{backend.latencyMs !== null ? ` · ${backend.latencyMs} ms` : ""}</span> : <span className="state-bad">keine Antwort</span>}</td></tr>
            <tr><td>Letzter Werkzeugaufruf des Agenten</td><td>{status?.lastToolCallAt ? new Date(status.lastToolCallAt).toLocaleTimeString("de-DE") : "noch keiner"}</td></tr>
            <tr><td>Gespräch</td><td>{live ? "aktiv" : "nicht aktiv"}</td></tr>
          </tbody></table>

          <h3>Ablauf der Demonstration</h3>
          <ol>
            <li>Gespräch auf Deutsch starten.</li>
            <li>„Ich würde gerne am Montag nach der Arbeit Plasma spenden, am liebsten am Markt.“</li>
            <li>Am Markt ist ab 16 Uhr nichts frei. Der Suche an anderen Standorten zustimmen.</li>
            <li>Gohlis 16:30 wählen, mit Testprofil verifizieren, ausdrücklich bestätigen.</li>
            <li>Rechts erscheint der Termin: „Neuer Termin eingetragen“.</li>
            <li>„Could we continue in English?“</li>
            <li>„I&apos;d like to move my appointment to Tuesday afternoon.“ Markt 14:15 bestätigen.</li>
            <li>Derselbe Termin wandert: „Termin verschoben“.</li>
            <li>Optional: „Ich nehme Medikamente. Darf ich spenden?“ Rückrufwunsch wird im Testsystem erfasst.</li>
          </ol>

          <h3>Testprofile für die Moderation</h3>
          <table><tbody>
            {presenter.donors.map((d) => <tr key={d.number}><td>{d.name}<br /><span style={{ color: "var(--muted-dark)" }}>{d.number}</span></td><td>{d.birth}</td></tr>)}
          </tbody></table>
          <p style={{ marginTop: 8 }}>Die Teilnehmenden sehen jeweils ein eigenes Testprofil ({presenter.attendeeDonors[0]?.number} bis {presenter.attendeeDonors[presenter.attendeeDonors.length - 1]?.number}) mit einem bestehenden Termin.</p>

          <h3>Erwartete Testtermine</h3>
          <table><tbody>{presenter.fixtures.map((f) => <tr key={f.label}><td>{f.label}</td><td>{f.value}</td></tr>)}</tbody></table>

          <h3>Teams &amp; Audio</h3>
          <ul className="tips">
            <li>Nur ein Browser-Tab mit dieser Seite; Mikrofonzugriff vorab einmal erlauben.</li>
            <li>In Teams beim Teilen „Sound einschließen“ aktivieren, damit das Publikum den Assistenten hört.</li>
            <li>Kopfhörer vermeiden Rückkopplung zwischen Teams und Assistent. Teams-Mikrofon während des Gesprächs eingeschaltet lassen, damit Ihre Stimme hörbar bleibt.</li>
          </ul>

          <h3>Falls etwas hakt</h3>
          <ul className="tips">
            <li>Verbindung unterbrochen: „Gespräch neu starten“. Bereits gespeicherte Termine bleiben erhalten.</li>
            <li>Übersicht veraltet: „Erneut versuchen“ oder Seite neu laden. Es werden nie Ersatzdaten angezeigt.</li>
            <li>Bestätigungsfrist abgelaufen (5 Minuten): Termin im Gespräch erneut nennen lassen.</li>
            <li>Ausgangszustand herstellen: Datensatz in der Demonstrationssteuerung zurücksetzen (nicht während eines Gesprächs).</li>
          </ul>
          <p style={{ marginTop: 22 }}><Link className="link" href="/admin">Demonstrationssteuerung öffnen</Link></p>
        </aside>
      )}
    </ConversationProvider>
  );
}
