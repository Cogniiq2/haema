"use client";
import { useEffect, useRef } from "react";

export type SculptureMode = "decorative" | "idle" | "connecting" | "listening" | "speaking" | "muted" | "error";

interface Props {
  mode: SculptureMode;
  /** Returns the real audio level 0..1. Omitted for the decorative variant, which never fakes audio. */
  getLevel?: () => number;
  parallax?: boolean;
  className?: string;
}

// Seven tilted orbits around a warm core. Three travelling points stand for
// the three centres. Rendered on one 2D canvas; no React re-render per frame.
const RINGS = [
  { r: 0.52, tilt: 1.12, phase: 0.0, speed: 0.10, dot: true },
  { r: 0.64, tilt: 0.62, phase: 1.3, speed: -0.07, dot: false },
  { r: 0.74, tilt: 1.32, phase: 2.4, speed: 0.055, dot: true },
  { r: 0.84, tilt: 0.86, phase: 3.9, speed: -0.045, dot: false },
  { r: 0.92, tilt: 1.22, phase: 5.1, speed: 0.035, dot: true },
  { r: 0.99, tilt: 0.42, phase: 0.7, speed: -0.03, dot: false },
  { r: 0.40, tilt: 0.95, phase: 4.2, speed: 0.14, dot: false },
] as const;
const SEG = 120;

export default function VoiceSculpture({ mode, getLevel, parallax, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode);
  const levelFn = useRef(getLevel);
  modeRef.current = mode;
  levelFn.current = getLevel;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0, running = false, last = performance.now(), t = 0;
    let level = 0, energy = 0, alpha = 1, warm = 0.5, spread = 0, px = 0, py = 0, tx = 0, ty = 0;
    let w = 0, h = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      w = rect.width; h = rect.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!running) draw(0);
    };

    const draw = (dt: number) => {
      const m = modeRef.current;
      const live = m === "listening" || m === "speaking";
      const raw = live && levelFn.current ? Math.min(1, Math.max(0, levelFn.current())) : 0;
      // fast attack, slow release; stable during silence
      level += (raw - level) * (raw > level ? 0.32 : 0.09);
      const targetEnergy = m === "connecting" ? 1 : 0;
      energy += (targetEnergy - energy) * 0.05;
      alpha += ((m === "muted" ? 0.38 : m === "error" ? 0.5 : 1) - alpha) * 0.08;
      warm += ((m === "speaking" ? 1 : m === "listening" ? 0.62 : m === "error" ? 0.15 : 0.5) - warm) * 0.06;
      spread += ((m === "connecting" ? 0.06 : 0) - spread) * 0.05;
      px += (tx - px) * 0.05; py += (ty - py) * 0.05;
      const speed = m === "error" || m === "muted" ? 0.25 : 1 + energy * 2.2 + level * 0.8;
      t += dt * speed;

      ctx.clearRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.46;
      const breathe = Math.sin(t * 0.6) * 0.008;

      // core glow
      const coreR = R * (0.20 + level * 0.10 + energy * 0.03 * Math.sin(t * 5) + breathe);
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 3.4);
      const a = alpha * (0.5 + warm * 0.5);
      glow.addColorStop(0, `rgba(190, 78, 96, ${0.85 * a})`);
      glow.addColorStop(0.22, `rgba(158, 57, 73, ${0.55 * a})`);
      glow.addColorStop(0.55, `rgba(112, 38, 50, ${0.16 * a})`);
      glow.addColorStop(1, "rgba(112, 38, 50, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(cx, cy, coreR * 3.4, 0, Math.PI * 2); ctx.fill();
      const core = ctx.createRadialGradient(cx - coreR * 0.25, cy - coreR * 0.3, 0, cx, cy, coreR);
      core.addColorStop(0, `rgba(232, 178, 184, ${0.95 * alpha})`);
      core.addColorStop(0.45, `rgba(178, 70, 88, ${0.95 * alpha})`);
      core.addColorStop(1, `rgba(98, 30, 42, ${0.9 * alpha})`);
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, Math.PI * 2); ctx.fill();

      // orbits
      ctx.lineCap = "round";
      RINGS.forEach((ring, i) => {
        const rot = ring.phase + t * ring.speed + px * 0.5;
        const tilt = ring.tilt + py * 0.35 + Math.sin(t * 0.13 + i) * 0.05;
        const cr = Math.cos(rot), sr = Math.sin(rot), ct = Math.cos(tilt), st = Math.sin(tilt);
        const rr = R * (ring.r + spread * (i + 1) * 0.5 * (0.5 + 0.5 * Math.sin(t * 2.2 - i * 0.7)));
        const amp = level * (0.035 + i * 0.006);
        const k = 5 + (i % 3) * 2;
        let prevX = 0, prevY = 0, prevZ = 0;
        for (let s = 0; s <= SEG; s++) {
          const th = (s / SEG) * Math.PI * 2;
          const wave = 1 + amp * Math.sin(th * k + t * (2.4 + i * 0.3)) + amp * 0.5 * Math.sin(th * (k + 3) - t * 1.7);
          const x0 = Math.cos(th) * rr * wave, y0 = Math.sin(th) * rr * wave;
          const y1 = y0 * ct, z1 = y0 * st;          // tilt about x
          const x2 = x0 * cr - z1 * sr, z2 = x0 * sr + z1 * cr; // rotate about y
          const X = cx + x2, Y = cy + y1, Z = z2 / rr;  // Z in -1..1 (front positive)
          if (s > 0) {
            const depth = (prevZ + Z) / 2;
            const front = 0.5 + depth * 0.5;
            const hot = i % 3 === 0 ? warm : warm * 0.35;
            const r = Math.round(247 - hot * 30), g = Math.round(245 - hot * 78), b = Math.round(240 - hot * 68);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.07 + front * 0.42 + level * 0.18) * alpha})`;
            ctx.lineWidth = 0.6 + front * 0.75 + level * 0.5;
            ctx.beginPath(); ctx.moveTo(prevX, prevY); ctx.lineTo(X, Y); ctx.stroke();
          }
          prevX = X; prevY = Y; prevZ = Z;
        }
        if (ring.dot) {
          const th = t * (0.35 + i * 0.05) + ring.phase * 2;
          const x0 = Math.cos(th) * rr, y0 = Math.sin(th) * rr;
          const y1 = y0 * ct, z1 = y0 * st, x2 = x0 * cr - z1 * sr, z2 = x0 * sr + z1 * cr;
          const front = 0.5 + (z2 / rr) * 0.5;
          ctx.fillStyle = `rgba(247, 245, 240, ${(0.35 + front * 0.6) * alpha})`;
          ctx.beginPath(); ctx.arc(cx + x2, cy + y1, 1.6 + front * 1.8, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = `rgba(216, 169, 174, ${0.16 * front * alpha})`;
          ctx.beginPath(); ctx.arc(cx + x2, cy + y1, 7 + front * 4, 0, Math.PI * 2); ctx.fill();
        }
      });
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      draw(dt);
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (running || document.hidden) return;
      if (reduce.matches) { draw(0); return; }
      running = true; last = performance.now(); raf = requestAnimationFrame(frame);
    };
    const stop = () => { running = false; cancelAnimationFrame(raf); };
    const onVisibility = () => (document.hidden ? stop() : start());
    const onMotion = () => { stop(); start(); };

    // Only animate while on screen.
    const io = new IntersectionObserver(([e]) => (e?.isIntersecting ? start() : stop()));
    io.observe(canvas);
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    document.addEventListener("visibilitychange", onVisibility);
    reduce.addEventListener("change", onMotion);

    const fine = parallax && window.matchMedia("(pointer: fine)").matches && !reduce.matches;
    const onPointer = (e: PointerEvent) => {
      tx = (e.clientX / window.innerWidth - 0.5) * 0.5;
      ty = (e.clientY / window.innerHeight - 0.5) * 0.5;
    };
    if (fine) window.addEventListener("pointermove", onPointer, { passive: true });

    // Reduced motion: redraw one static frame when the state changes.
    const staticTick = window.setInterval(() => { if (!running && !document.hidden) draw(0); }, 400);

    return () => {
      stop(); io.disconnect(); ro.disconnect(); window.clearInterval(staticTick);
      document.removeEventListener("visibilitychange", onVisibility);
      reduce.removeEventListener("change", onMotion);
      if (fine) window.removeEventListener("pointermove", onPointer);
    };
  }, [parallax]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
