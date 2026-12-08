"use client";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DashboardData } from "@/lib/types";

/** Live figures from the synthetic database (read-only). */
export default function OpsPreview() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stop = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch("/api/dashboard", { cache: "no-store" });
        if (!r.ok) throw new Error();
        const d = (await r.json()) as DashboardData;
        if (!stop) { setData(d); setFailed(false); }
      } catch { if (!stop) setFailed(true); }
    };
    void load();
    const t = window.setInterval(load, 8000);
    return () => { stop = true; window.clearInterval(t); };
  }, []);

  return (
    <div className="grid12 ops-prev">
      <div className="ops-cards">
        {(data?.centers ?? [null, null, null]).map((c, i) => (
          <div className="ops-card" key={c?.id ?? i}>
            <h3>{c?.name ?? ["Leipzig-Markt", "Leipzig-Gohlis Arkaden", "Leipzig-Connewitz"][i]}</h3>
            <dl>
              <div className="pair"><dd className="tnum">{c ? c.freeSlots : "–"}</dd><dt>freie Testtermine</dt></div>
              <div className="pair"><dd className="tnum">{c ? c.activeAppointments : "–"}</dd><dt>aktive Testtermine</dt></div>
            </dl>
          </div>
        ))}
      </div>
      <div className="ops-foot">
        <span>{failed && !data ? "Die Terminübersicht ist gerade nicht erreichbar." : failed ? "Die Zahlen werden momentan nicht aktualisiert." : "Aktueller Stand der synthetischen Testdatenbank · kein Bezug zu realen Kapazitäten"}</span>
        <Link className="link" href="/demo">Zur Live-Ansicht <ArrowRight size={16} /></Link>
      </div>
    </div>
  );
}
