"use client";
import { CalendarClock, CalendarPlus, CalendarX, Stethoscope, UserPlus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatDayDe, formatDayShortDe, timeOf, weekdayDe, weekdayDeShort } from "@/lib/time";
import { DONATION_LABEL_DE, type DashAppointment, type DashboardData, type DashEvent } from "@/lib/types";

type ChangeKind = "booked" | "moved" | "cancelled";
interface Toast { kind: ChangeKind; title: string; detail: string; sub?: string }

const SHORT_TYPE = { ersttermin: "Ersttermin", vollblut: "Vollblut", plasma: "Plasma" } as const;
const EVENT_META: Record<DashEvent["type"], { title: string; Icon: typeof CalendarPlus }> = {
  appointment_booked: { title: "Termin eingetragen", Icon: CalendarPlus },
  appointment_rescheduled: { title: "Termin verschoben", Icon: CalendarClock },
  appointment_cancelled: { title: "Termin storniert", Icon: CalendarX },
  callback_requested: { title: "Anliegen an medizinisches Team", Icon: Stethoscope },
  donor_registered: { title: "Testprofil angelegt", Icon: UserPlus },
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const place = (a: { centerName: string; startsAt: string }) => `${a.centerName} · ${weekdayDeShort(a.startsAt.slice(0, 10))} ${formatDayShortDe(a.startsAt.slice(0, 10))} · ${timeOf(a.startsAt)} Uhr`;

export default function OpsPanel({ onStatus }: { onStatus?: (s: { ok: boolean; lastOk: number | null; latencyMs: number | null }) => void }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [health, setHealth] = useState<"loading" | "ok" | "stale" | "down">("loading");
  const [lastOk, setLastOk] = useState<number | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [marks, setMarks] = useState<Record<number, ChangeKind>>({});
  const [, setTick] = useState(0);
  const prev = useRef<DashboardData | null>(null);
  const fails = useRef(0);
  const seenEvent = useRef<number | null>(null);
  const newEvents = useRef<Set<number>>(new Set());
  const rects = useRef<Map<number, DOMRect>>(new Map());
  const els = useRef<Map<number, HTMLElement>>(new Map());
  const toastTimer = useRef(0);

  const apply = useCallback((next: DashboardData) => {
    const before = prev.current;
    if (before && before.resetCount === next.resetCount && before.version !== next.version) {
      const old = new Map(before.appointments.map((a) => [a.id, a]));
      const found: { kind: ChangeKind; a: DashAppointment; from?: DashAppointment }[] = [];
      for (const a of next.appointments) {
        const p = old.get(a.id);
        if (!p) { if (a.status === "confirmed") found.push({ kind: "booked", a }); }
        else if (p.status === "confirmed" && a.status === "cancelled") found.push({ kind: "cancelled", a });
        else if (p.slotId !== a.slotId) found.push({ kind: "moved", a, from: p });
      }
      if (found.length) {
        const last = found[found.length - 1]!;
        setMarks((m) => ({ ...m, ...Object.fromEntries(found.map((f) => [f.a.id, f.kind])) }));
        window.setTimeout(() => setMarks((m) => { const c = { ...m }; for (const f of found) delete c[f.a.id]; return c; }), 3600);
        setDay(last.a.day);
        setToast({
          kind: last.kind,
          title: last.kind === "booked" ? "Neuer Termin eingetragen" : last.kind === "moved" ? "Termin verschoben" : "Termin storniert",
          detail: `${last.a.donor} · ${DONATION_LABEL_DE[last.a.type]} · ${place(last.a)}`,
          sub: last.from ? `Zuvor: ${place(last.from)}` : undefined,
        });
        window.clearTimeout(toastTimer.current);
        toastTimer.current = window.setTimeout(() => setToast(null), 6000);
      }
    }
    const top = next.events[0]?.id ?? 0;
    if (seenEvent.current !== null && before?.resetCount === next.resetCount) {
      newEvents.current = new Set(next.events.filter((e) => e.id > seenEvent.current!).map((e) => e.id));
    } else newEvents.current = new Set();
    seenEvent.current = top;
    prev.current = next;
    setData(next);
    setDay((d) => d && next.days.includes(d) ? d : next.days.find((x) => x >= next.today) ?? next.days[next.days.length - 1] ?? null);
  }, []);

  const load = useCallback(async () => {
    const t0 = performance.now();
    try {
      const r = await fetch("/api/dashboard", { cache: "no-store", signal: AbortSignal.timeout(4000) });
      if (!r.ok) throw new Error(String(r.status));
      const next = (await r.json()) as DashboardData;
      fails.current = 0;
      const p = prev.current;
      if (!p || p.version !== next.version || p.resetCount !== next.resetCount || p.berlinNow !== next.berlinNow) apply(next);
      const now = Date.now();
      setLastOk(now); setHealth("ok");
      onStatus?.({ ok: true, lastOk: now, latencyMs: Math.round(performance.now() - t0) });
    } catch {
      fails.current += 1;
      if (fails.current >= 2) { setHealth(prev.current ? "stale" : "down"); onStatus?.({ ok: false, lastOk: null, latencyMs: null }); }
    }
  }, [apply, onStatus]);

  useEffect(() => {
    let timer = 0, stopped = false;
    const loop = async () => {
      if (!document.hidden) await load();
      if (!stopped) timer = window.setTimeout(loop, 2000);
    };
    void loop();
    const onVis = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVis);
    const tick = window.setInterval(() => setTick((n) => n + 1), 5000);
    return () => { stopped = true; window.clearTimeout(timer); window.clearInterval(tick); document.removeEventListener("visibilitychange", onVis); };
  }, [load]);

  // FLIP: a rescheduled appointment glides from its old place to the new one.
  useLayoutEffect(() => {
    const nextRects = new Map<number, DOMRect>();
    els.current.forEach((el, id) => {
      const now = el.getBoundingClientRect();
      nextRects.set(id, now);
      const was = rects.current.get(id);
      if (marks[id] === "moved" && was && (Math.abs(was.left - now.left) > 2 || Math.abs(was.top - now.top) > 2) &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        el.animate([{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)`, zIndex: 5 }, { transform: "none", zIndex: 5 }],
          { duration: 720, easing: "cubic-bezier(0.22, 0.8, 0.24, 1)" });
      }
    });
    rects.current = nextRects;
  });

  if (!data) {
    return (
      <section className="ops light" aria-busy={health === "loading"}>
        <header className="ops-head"><div><p className="where">Live-Ansicht · Leipzig</p><h2 className="serif">Terminorganisation</h2></div></header>
        {health === "down" ? (
          <div className="banner" role="alert"><span>Daten vorübergehend nicht verfügbar. Es werden keine Termine angezeigt, solange kein gesicherter Stand vorliegt.</span><button onClick={() => void load()}>Erneut versuchen</button></div>
        ) : (
          <><div className="skel" style={{ height: 62 }} /><div className="skel" style={{ height: 34, width: "60%" }} /><div className="skel" style={{ height: 162 }} /><div className="skel" style={{ flex: 1 }} /></>
        )}
      </section>
    );
  }

  const sel = day ?? data.today;
  const daySlots = data.slots.filter((s) => s.day === sel);
  const dayAppts = data.appointments.filter((a) => a.day === sel);
  const bySlot = new Map<number, DashAppointment[]>();
  for (const a of dayAppts) if (a.status === "confirmed") bySlot.set(a.slotId, [...(bySlot.get(a.slotId) ?? []), a]);
  const age = lastOk ? Math.round((Date.now() - lastOk) / 1000) : null;
  els.current = new Map();

  return (
    <section className="ops light" aria-labelledby="h-ops-live">
      {toast && (
        <div className="toast" role="status" aria-live="polite" key={toast.title + toast.detail}>
          {toast.kind === "booked" ? <CalendarPlus /> : toast.kind === "moved" ? <CalendarClock /> : <CalendarX />}
          <div><b>{toast.title}</b><small>{toast.detail}</small>{toast.sub && <small>{toast.sub}</small>}</div>
        </div>
      )}
      <header className="ops-head">
        <div><p className="where">Live-Ansicht · Leipzig</p><h2 id="h-ops-live" className="serif">Terminorganisation</h2></div>
        <p className="fresh" data-s={health === "ok" ? "ok" : "stale"}>
          <i />
          {health === "ok"
            ? <>Verbunden · {age !== null && age < 10 ? "Letzte Aktualisierung vor wenigen Sekunden" : `Letzte Aktualisierung vor ${age} Sekunden`}</>
            : <>Nicht aktualisiert seit {lastOk ? clock(new Date(lastOk).toISOString()) : "–"} · <button onClick={() => void load()}>Erneut versuchen</button></>}
        </p>
      </header>
      {health === "stale" && <div className="banner" role="alert"><span>Die Terminübersicht wird momentan nicht aktualisiert. Angezeigt wird der letzte gesicherte Stand.</span><button onClick={() => void load()}>Erneut versuchen</button></div>}

      <div className="centers">
        {data.centers.map((c) => (
          <div className="center" key={c.id}>
            <div><h3>{c.name}</h3><small>{(() => { const n = dayAppts.filter((a) => a.centerId === c.id && a.status === "confirmed").length; return `${n} ${n === 1 ? "Termin" : "Termine"} · ${weekdayDeShort(sel)} ${formatDayShortDe(sel)}`; })()}</small></div>
            {(() => { const free = daySlots.filter((s) => s.centerId === c.id && !s.past).reduce((t, s) => t + Math.max(0, s.capacity - s.booked), 0); return (
              <div className={`fig${Object.keys(marks).length ? " bump" : ""}`} key={free}><b className="tnum">{free}</b><small>frei</small></div>
            ); })()}
          </div>
        ))}
      </div>

      <div className="days" role="group" aria-label="Tag auswählen">
        {data.days.map((d) => (
          <button key={d} aria-pressed={d === sel} className={d < data.today ? "past" : ""} onClick={() => setDay(d)} title={`${weekdayDe(d)}, ${formatDayDe(d)}`}>
            <b>{weekdayDeShort(d)}</b>{formatDayShortDe(d)}
          </button>
        ))}
        <div className="legend" aria-hidden="true"><span><i /> frei</span><span><i className="occ" /> belegt</span><span><i className="live" /> im Gespräch gebucht</span></div>
      </div>

      <div className="lanes" aria-label={`Termine am ${weekdayDe(sel)}, ${formatDayDe(sel)}`}>
        {data.centers.map((c) => (
          <div className="lane" key={c.id}>
            <b>{c.name}</b>
            <div className="lane-slots">
              {daySlots.filter((s) => s.centerId === c.id).map((s) => {
                const occ = bySlot.get(s.id) ?? [];
                const full = s.booked >= s.capacity;
                const shown = occ.find((a) => a.live) ?? (full ? occ[0] : undefined);
                return (
                  <div key={s.id} className={`slot${full ? " full" : ""}${s.past ? " past" : ""}`}
                    aria-label={`${timeOf(s.startsAt)} Uhr, ${DONATION_LABEL_DE[s.type]}, ${full ? "belegt" : s.past ? "vergangen" : `frei (${s.capacity - s.booked} von ${s.capacity})`}`}>
                    <time>{timeOf(s.startsAt)}</time>{SHORT_TYPE[s.type]}
                    {s.capacity > 1 && <span className="cap" aria-hidden="true">{Array.from({ length: s.capacity }, (_, i) => <i key={i} className={i < s.booked ? "on" : ""} />)}</span>}
                    {shown && (
                      <span key={shown.id} ref={(el) => { if (el) els.current.set(shown.id, el); }}
                        className={`who${shown.live ? " voice" : ""}${marks[shown.id] === "booked" ? " enter" : marks[shown.id] === "moved" ? " hl" : ""}`}>
                        <time>{timeOf(s.startsAt)}</time>{shown.donor}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="ops-low">
        <div className="pane">
          <h3><span>Termine · {weekdayDe(sel)}, {formatDayDe(sel)}</span><span className="tnum">{dayAppts.filter((a) => a.status === "confirmed").length} aktiv</span></h3>
          <div className="scroll">
            {dayAppts.length === 0 ? <p className="empty">Für diesen Tag sind keine Termine eingetragen.</p> : (
              <table className="appts">
                <thead><tr><th>Spender</th><th>Spendeart</th><th>Standort</th><th className="opt">Datum</th><th>Uhrzeit</th><th>Status</th></tr></thead>
                <tbody>
                  {[...dayAppts].sort((a, b) => Number(b.live) - Number(a.live) || a.startsAt.localeCompare(b.startsAt)).map((a) => (
                    <tr key={a.id} className={`${a.status === "cancelled" ? "cancelled" : ""}${marks[a.id] ? " hl" : ""}`}>
                      <td className="donor">{a.donor}{a.live && <span className="livemark">Live</span>}<small className="tnum">{a.reference}</small></td>
                      <td>{DONATION_LABEL_DE[a.type]}</td>
                      <td>{a.centerName.replace("Leipzig-", "")}</td>
                      <td className="opt tnum">{formatDayDe(a.day)}</td>
                      <td className="when tnum">{timeOf(a.startsAt)}{a.previous && a.status === "confirmed" && <small>zuvor {timeOf(a.previous.startsAt)} · {a.previous.centerName.replace("Leipzig-", "")}</small>}</td>
                      <td><span className={`pill${a.status === "cancelled" ? " cancelled" : a.rescheduled ? " moved" : ""}`}>{a.status === "cancelled" ? "Storniert" : a.rescheduled ? "Verschoben" : "Bestätigt"}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
        <div className="pane">
          <h3><span>Aktivität</span><span>Testsystem</span></h3>
          <div className="scroll">
            {data.events.length === 0 ? <p className="empty">Noch keine Vorgänge. Buchungen aus dem Gespräch erscheinen hier, sobald sie gespeichert wurden.</p> : (
              <ul className="timeline">
                {data.events.map((e) => {
                  const { title, Icon } = EVENT_META[e.type];
                  return (
                    <li key={e.id} className={newEvents.current.has(e.id) ? "new" : ""}>
                      <Icon />
                      <div><b>{title}</b><small>{[e.donor, e.detail].filter(Boolean).join(" · ")}</small>{e.previousDetail && <small className="prev">zuvor: {e.previousDetail}</small>}</div>
                      <time dateTime={e.at}>{clock(e.at)}</time>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
