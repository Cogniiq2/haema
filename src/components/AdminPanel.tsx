"use client";
import { RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { DashboardData } from "@/lib/types";

interface Status { voiceConfigured: boolean; toolsConfigured: boolean; voiceActive: boolean; lastToolCallAt: string | null }
const PHRASE = "ZURÜCKSETZEN";

export default function AdminPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [data, setData] = useState<DashboardData | null>(null);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [s, d] = await Promise.all([
      fetch("/api/status", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("/api/dashboard", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    setStatus(s as Status | null); setData(d as DashboardData | null);
  }, []);
  useEffect(() => { void load(); const t = window.setInterval(load, 4000); return () => window.clearInterval(t); }, [load]);

  const reset = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: text }) });
      const b = (await r.json().catch(() => ({}))) as { error?: string };
      if (r.ok) { setMsg({ ok: true, t: "Der synthetische Datensatz wurde auf den Ausgangszustand zurückgesetzt." }); setText(""); }
      else setMsg({ ok: false, t: b.error === "session_active" ? "Zurücksetzen nicht möglich: Es läuft gerade ein Gespräch oder ein Vorgang des Assistenten. Bitte in etwa 20 Sekunden erneut versuchen." : "Das Zurücksetzen ist fehlgeschlagen." });
    } catch { setMsg({ ok: false, t: "Der Server ist nicht erreichbar." }); }
    setBusy(false); void load();
  };
  const yn = (b: boolean | undefined, yes = "bereit", no = "fehlt") => b === undefined ? "…" : <span className={b ? "state-ok" : "state-warn"}>{b ? yes : no}</span>;
  const live = data?.appointments.filter((a) => a.live).length;

  return (
    <>
      <h2>Systemstatus</h2>
      <dl className="kv">
        <div><dt>Sprachassistent (Agent-ID + API-Schlüssel)</dt><dd>{yn(status?.voiceConfigured)}</dd></div>
        <div><dt>Werkzeug-Endpunkte (Bearer-Token)</dt><dd>{yn(status?.toolsConfigured)}</dd></div>
        <div><dt>Testdatenbank (SQLite)</dt><dd>{data ? <span className="state-ok">verbunden · Version {data.version}</span> : <span className="state-bad">keine Antwort</span>}</dd></div>
        <div><dt>Laufendes Gespräch</dt><dd>{yn(status ? !status.voiceActive : undefined, "nein", "ja")}</dd></div>
        <div><dt>Letzter Werkzeugaufruf</dt><dd>{status?.lastToolCallAt ? new Date(status.lastToolCallAt).toLocaleString("de-DE") : "noch keiner"}</dd></div>
        <div><dt>Im Gespräch gebuchte Termine · Vorgänge</dt><dd className="tnum">{data ? `${live} · ${data.events.length}` : "…"}</dd></div>
        <div><dt>Bisherige Zurücksetzungen</dt><dd className="tnum">{data?.resetCount ?? "…"}</dd></div>
      </dl>

      <h2>Datensatz zurücksetzen</h2>
      <div className="danger">
        <p>Stellt den festen synthetischen Ausgangszustand wieder her. Alle im Gespräch erzeugten Termine, Testprofile, Rückrufwünsche und Vorgänge werden entfernt. Zur Bestätigung bitte <b>{PHRASE}</b> eingeben.</p>
        <div className="row">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={PHRASE} aria-label={`Zur Bestätigung ${PHRASE} eingeben`} autoComplete="off" />
          <button className="btn btn-burgundy btn-sm" onClick={reset} disabled={busy || text !== PHRASE}><RotateCcw /> Zurücksetzen</button>
        </div>
        {msg && <p role="status" className={msg.ok ? "state-ok" : "state-bad"} style={{ margin: "14px 0 0" }}>{msg.t}</p>}
      </div>
    </>
  );
}
