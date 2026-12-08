"use client";
import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const STEPS = [
  "Eine Spenderin wünscht einen Termin in Leipzig-Markt.",
  "Im gewünschten Zeitfenster ist dort kein Termin frei.",
  "Mit ihrem Einverständnis werden weitere Standorte geprüft.",
  "Leipzig-Gohlis Arkaden bietet einen passenden Termin.",
  "Die Spenderin entscheidet sich ausdrücklich für die Alternative.",
  "Nach erfolgreicher Buchung im System wird der Termin bestätigt.",
];
const NODES = [
  { x: 340, y: 232, name: "Leipzig-Markt", lx: 340, ly: 300 },
  { x: 150, y: 128, name: "Leipzig-Gohlis Arkaden", lx: 150, ly: 84 },
  { x: 580, y: 312, name: "Leipzig-Connewitz", lx: 580, ly: 378 },
];
const C = { ink: "#171a18", line: "#cfd0c9", muted: "#777d78", bur: "#9e3949", ok: "#2f6b50", warn: "#96652b" };

/** Purely illustrative. Reads and writes no data. */
export default function LocationStory() {
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setAuto(true); io.disconnect(); } }, { threshold: 0.45 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!auto || step >= STEPS.length - 1) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setStep(STEPS.length - 1); return; }
    const t = window.setTimeout(() => setStep((s) => s + 1), 2300);
    return () => window.clearTimeout(t);
  }, [auto, step]);

  const m = NODES[0]!, g = NODES[1]!, c = NODES[2]!;
  const nodeState = (i: number) => {
    if (i === 0) return step === 0 ? "focus" : step === 1 ? "none" : "dim";
    if (i === 1) return step < 2 ? "idle" : step === 2 ? "search" : step < 5 ? "offer" : "done";
    return step < 2 ? "idle" : step === 2 ? "search" : step === 3 ? "alt" : "idle2";
  };
  const color = (s: string) => s === "focus" ? C.ink : s === "none" ? C.warn : s === "offer" || s === "alt" ? C.bur : s === "done" ? C.ok : C.line;
  const chip = step === 1 ? { n: m, t: "Kein freier Termin", col: C.warn } : step === 3 || step === 4 ? { n: g, t: step === 4 ? "Auswahl: 16:30 Uhr" : "16:30 Uhr frei", col: C.bur } : step === 5 ? { n: g, t: "Termin bestätigt", col: C.ok } : null;

  return (
    <div className="grid12 loc-wrap" ref={ref}>
      <div className="loc-stage">
        <span className="label-note tag">Illustrative Darstellung · keine Live-Daten</span>
        <svg viewBox="0 0 740 410" role="img" aria-label={`Schematische Darstellung dreier Spendezentren. Schritt ${step + 1}: ${STEPS[step]}`}>
          <path className={`path${step === 2 ? " live" : ""}`} d={`M${m.x} ${m.y} L${g.x} ${g.y}`} fill="none" strokeWidth={step >= 3 ? 1.8 : 1.2} stroke={step >= 5 ? C.ok : step >= 2 ? C.bur : C.line} strokeDasharray={step >= 3 ? "0" : undefined} />
          <path className={`path${step === 2 ? " live" : ""}`} d={`M${m.x} ${m.y} L${c.x} ${c.y}`} fill="none" strokeWidth="1.2" stroke={step === 2 || step === 3 ? C.bur : C.line} />
          <path className="path" d={`M${g.x} ${g.y} Q 470 60 ${c.x} ${c.y}`} fill="none" strokeWidth="1" stroke={C.line} opacity="0.7" />
          {NODES.map((n, i) => {
            const s = nodeState(i), col = color(s), active = s !== "idle" && s !== "idle2" && s !== "dim";
            return (
              <g key={n.name} className="node">
                <circle className="ring" cx={n.x} cy={n.y} r={active ? 34 : 24} fill="none" stroke={col} strokeWidth="1" opacity={active ? 0.5 : 0.9} />
                <circle className="ring" cx={n.x} cy={n.y} r={active ? 50 : 24} fill="none" stroke={col} strokeWidth="1" opacity={active ? 0.18 : 0} />
                <circle className="dot" cx={n.x} cy={n.y} r={active ? 9 : 6} fill={active ? col : "#fff"} stroke={col} strokeWidth="1.5" />
                <text x={n.lx} y={n.ly} textAnchor="middle" fontSize="17" fontWeight={active ? 500 : 400} fill={s === "dim" ? C.muted : C.ink} style={{ fontFamily: "var(--sans)" }}>{n.name}</text>
              </g>
            );
          })}
          {chip && (
            <g className="slot-chip" key={chip.t} style={{ animation: "fadeIn 420ms both" }}>
              <rect x={chip.n.x + 44} y={chip.n.y - 17} width={chip.t.length * 8.4 + 26} height="34" rx="17" fill={chip.col} />
              <text x={chip.n.x + 57} y={chip.n.y + 5} fontSize="14.5" fill="#fff" fontWeight="500" style={{ fontFamily: "var(--sans)" }}>{chip.t}</text>
            </g>
          )}
        </svg>
      </div>
      <div className="loc-steps">
        <ol>
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "on" : ""} onClick={() => { setAuto(false); setStep(i); }} aria-current={i === step ? "step" : undefined}>{s}</li>
          ))}
        </ol>
        <button className="btn btn-ghost btn-sm loc-replay" onClick={() => { setStep(0); setAuto(true); }}><RotateCcw /> Ablauf erneut zeigen</button>
      </div>
    </div>
  );
}
