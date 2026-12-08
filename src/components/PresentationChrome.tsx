"use client";
import { ArrowDown, ArrowUp, ChevronsUp, EyeOff, Maximize, Mic } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

const SECTIONS = [
  { id: "willkommen", label: "Willkommen" },
  { id: "vision", label: "Die Vision" },
  { id: "live", label: "Live-Demonstration" },
  { id: "spenderverwaltung", label: "Spenderverwaltung" },
  { id: "potenzial", label: "Das Potenzial" },
  { id: "naechster-schritt", label: "Der nächste Schritt" },
];

export default function PresentationChrome() {
  const [active, setActive] = useState(0);
  const [clean, setClean] = useState(false);

  useEffect(() => {
    // The opening sequence plays once per browser session.
    try { sessionStorage.setItem("intro-seen", "1"); } catch { /* ignore */ }
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const onScroll = () => {
      const mid = window.scrollY + window.innerHeight * 0.4;
      let idx = 0;
      els.forEach((el, i) => { if (el.offsetTop <= mid) idx = i; });
      setActive(idx);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const go = useCallback((i: number) => {
    const s = SECTIONS[Math.max(0, Math.min(SECTIONS.length - 1, i))];
    if (s) document.getElementById(s.id)?.scrollIntoView({ block: "start" });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("clean", clean);
    return () => document.documentElement.classList.remove("clean");
  }, [clean]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); go(active + 1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(active - 1); }
      else if (e.key === "Escape" && clean) setClean(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, clean, go]);

  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <>
      <nav className={`sidenav${active === 0 ? " hide" : ""}`} aria-label="Abschnitte">
        {SECTIONS.map((s, i) => (
          <a key={s.id} href={`#${s.id}`} className={i === active ? "on" : ""} aria-current={i === active ? "true" : undefined}>
            <span>{s.label}</span>{String(i + 1).padStart(2, "0")}
          </a>
        ))}
      </nav>
      <div className="pcontrols" role="toolbar" aria-label="Präsentationssteuerung">
        <button className="icon-btn" onClick={() => go(active - 1)} disabled={active === 0} aria-label="Vorheriger Abschnitt (Pfeil links)" title="Vorheriger Abschnitt  ←"><ArrowUp /></button>
        <span className="count" aria-live="off">{String(active + 1).padStart(2, "0")} / {String(SECTIONS.length).padStart(2, "0")}</span>
        <button className="icon-btn" onClick={() => go(active + 1)} disabled={active === SECTIONS.length - 1} aria-label="Nächster Abschnitt (Pfeil rechts)" title="Nächster Abschnitt  →"><ArrowDown /></button>
        <span className="sep" />
        <Link className="icon-btn" href="/demo" aria-label="Zur Live-Demonstration" title="Zur Live-Demonstration"><Mic /></Link>
        <button className="icon-btn" onClick={() => go(0)} aria-label="Zurück zum Anfang" title="Zurück zum Anfang"><ChevronsUp /></button>
        <button className="icon-btn" onClick={() => setClean((c) => !c)} aria-pressed={clean} aria-label="Ablenkungsfreier Modus (Esc beendet)" title="Ablenkungsfreier Modus  ·  Esc beendet"><EyeOff /></button>
        <button className="icon-btn" onClick={fullscreen} aria-label="Vollbild" title="Vollbild"><Maximize /></button>
      </div>
    </>
  );
}
