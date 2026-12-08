"use client";
import { useEffect, useRef, type ElementType, type ReactNode } from "react";

/** Adds `.in` once when the element enters the viewport. Never replays. */
export default function Reveal({ as, className = "", d = 0, children, bare, ...rest }: {
  as?: ElementType; className?: string; d?: number; children?: ReactNode; bare?: boolean;
} & Record<string, unknown>) {
  const Tag = (as ?? "div") as ElementType;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) { el.classList.add("in"); io.disconnect(); }
    }, { threshold: 0.18, rootMargin: "0px 0px -6% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <Tag ref={ref} className={`${bare ? "" : "rv "}${className}`} style={{ "--d": d }} {...rest}>{children}</Tag>;
}
