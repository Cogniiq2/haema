import { ArrowRight, CalendarCheck, CalendarClock, CalendarX, HeartHandshake, Languages, MapPin, PhoneCall, ShieldCheck, Stethoscope, Workflow, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import LocationStory from "@/components/LocationStory";
import OpsPreview from "@/components/OpsPreview";
import PresentationChrome from "@/components/PresentationChrome";
import Reveal from "@/components/Reveal";
import VoiceSculpture from "@/components/VoiceSculpture";
import { presentationConfig } from "@/lib/server/presentation";

export const dynamic = "force-dynamic"; // personalised, never statically cached

const JOURNEY = [
  ["Interesse", "Der Gedanke an eine Blut- oder Plasmaspende."],
  ["Anruf", "Ein Gespräch, jederzeit möglich."],
  ["Orientierung", "Verständliche Antworten auf administrative Fragen."],
  ["Passender Termin", "Verfügbarkeit, auch an weiteren Standorten."],
  ["Bestätigter Termin", "Ein vereinbarter Termin im Spendezentrum."],
] as const;

const FAR = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2 + 0.2, r = 205 + (i % 3) * 16;
  return { x: 300 + Math.cos(a) * r * 1.25, y: 250 + Math.sin(a) * r * 0.92, i };
});
const MID = [{ x: 300, y: 150 }, { x: 205, y: 300 }, { x: 395, y: 300 }];

export default function Presentation() {
  const cfg = presentationConfig();
  return (
    <main>
      <script dangerouslySetInnerHTML={{ __html: "try{if(sessionStorage.getItem('intro-seen'))document.documentElement.classList.add('intro-seen')}catch(e){}" }} />
      <PresentationChrome />
      <div className="disclosure disclosure-fixed">Private Demo · Synthetische Daten</div>

      {/* 01 — Willkommen */}
      <section id="willkommen" className="hero dark intro" aria-labelledby="h-hero">
        <div className="hero-top">
          <div className="wordmark i-meta">cogniiq<i>.</i></div>
          <div className="hero-meta i-meta"><b>Private Presentation</b><span className="tnum">{cfg.presentationDate}</span></div>
        </div>
        <div className="hero-body">
          <div className="hero-copy">
            <p className="eyebrow i-eyebrow">Cogniiq × Haema</p>
            <h1 id="h-hero" className="serif">
              <span className="mask"><span>Mehr Zeit</span></span>
              <span className="mask"><span>für <em>Menschen.</em></span></span>
            </h1>
            <p className="hero-sub i-sub">Eine neue Art der Spenderkommunikation.</p>
            <p className="hero-text i-text">Ein intelligenter digitaler Spenderservice, der Erreichbarkeit, persönliche Kommunikation und standortübergreifende Terminorganisation miteinander verbindet.</p>
            <div className="hero-cta i-cta">
              <Link className="btn btn-primary" href="/demo">Live-Demonstration starten <ArrowRight className="arrow" /></Link>
              <a className="link" href="#vision">Das Konzept entdecken</a>
            </div>
          </div>
          <div className="hero-visual"><VoiceSculpture mode="decorative" parallax /></div>
        </div>
        <div className="hero-foot i-foot">
          {cfg.attendees.length > 0 && (
            <div className="dedication">
              <small>Exklusiv vorbereitet für</small>
              <ul>{cfg.attendees.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          )}
          <p className="hero-note">Konzeptdemonstration von Cogniiq. Keine Anbindung an produktive Haema-Systeme.</p>
        </div>
      </section>

      {/* 02 — Die Vision */}
      <section id="vision" className="section light" aria-labelledby="h-vision">
        <div className="inner">
          <Reveal className="sec-head grid12" bare>
            <div style={{ gridColumn: "1 / span 9" }}>
              <p className="eyebrow rv in">01 / Die Vision</p>
              <h2 id="h-vision" className="serif">
                <span className="mask"><span>Jeder Anruf kann der Anfang</span></span>
                <span className="mask" style={{ "--d": 1 } as React.CSSProperties}><span>einer Spende sein.</span></span>
              </h2>
              <p className="lede">Ein unkomplizierter Zugang zu Informationen und passenden Terminen kann dazu beitragen, Interessierte auf ihrem Weg zur Blut- oder Plasmaspende zu begleiten.</p>
            </div>
          </Reveal>

          <div className="grid12 vision-grid">
            <Reveal className="benefit b1">
              <PhoneCall /><span className="num">A</span>
              <h3>Erreichbarkeit</h3>
              <p>Administrative Anfragen können auch dann beantwortet werden, wenn Mitarbeitende gerade anderweitig beschäftigt sind.</p>
            </Reveal>
            <Reveal className="benefit b2" d={1}>
              <Languages /><span className="num">B</span>
              <h3>Spendererlebnis</h3>
              <p>Interessierte erhalten eine natürliche, verständliche Orientierung – auf Deutsch oder Englisch.</p>
            </Reveal>
            <Reveal className="benefit b3" d={2}>
              <CalendarCheck /><span className="num">C</span>
              <h3>Terminorganisation</h3>
              <p>Verfügbare Termine und geeignete alternative Standorte können direkt im Gespräch gefunden werden.</p>
            </Reveal>
          </div>

          <Reveal className="journey" bare>
            <p className="label-note">Der Weg zum Termin</p>
            <ol className="journey-track">
              {JOURNEY.map(([t, s], i) => (
                <li className="jstep" key={t} style={{ "--i": i } as React.CSSProperties}><i /><b>{t}</b><span>{s}</span></li>
              ))}
            </ol>
          </Reveal>
        </div>
      </section>

      {/* Multi-location */}
      <section className="section light paper" aria-labelledby="h-loc">
        <div className="inner">
          <Reveal className="sec-head grid12" bare>
            <div style={{ gridColumn: "1 / span 8" }}>
              <p className="eyebrow">02 / Intelligente Terminorganisation</p>
              <h2 id="h-loc" className="serif">
                <span className="mask"><span>Ein Anruf.</span></span>
                <span className="mask" style={{ "--d": 1 } as React.CSSProperties}><span>Mehrere Möglichkeiten.</span></span>
              </h2>
              <p className="lede">Wenn der gewünschte Termin nicht verfügbar ist, kann der digitale Spenderservice nach geeigneten Alternativen in weiteren Spendezentren suchen.</p>
            </div>
          </Reveal>
          <LocationStory />
        </div>
      </section>

      {/* 03 — Live-Demonstration */}
      <section id="live" className="section dark portal" aria-labelledby="h-live">
        <div className="inner">
          <Reveal>
            <VoiceSculpture mode="decorative" />
            <p className="eyebrow" style={{ color: "var(--rose)", marginBottom: 22 }}>03 / Live-Demonstration</p>
            <h2 id="h-live" className="serif">Wie kann ich Ihnen helfen?</h2>
            <p className="lede">Ein echtes Gespräch mit dem digitalen Spenderservice – auf Deutsch oder Englisch. Jede Buchung wird in einer synthetischen Testdatenbank ausgeführt und sofort sichtbar.</p>
            <div className="hero-cta">
              <Link className="btn btn-primary" href="/demo">Live-Demonstration starten <ArrowRight className="arrow" /></Link>
            </div>
            <ul className="caps">
              <li><CalendarCheck /> Termin vereinbaren</li>
              <li><CalendarClock /> Termin verschieben</li>
              <li><CalendarX /> Termin stornieren</li>
              <li><MapPin /> Alternative Standorte</li>
              <li><Stethoscope /> Weitergabe medizinischer Fragen</li>
            </ul>
            <p className="hero-note" style={{ margin: "36px auto 0", textAlign: "center" }}>Konzeptdemonstration von Cogniiq. Keine Anbindung an produktive Haema-Systeme.</p>
          </Reveal>
        </div>
      </section>

      {/* 04 — Spenderverwaltung */}
      <section id="spenderverwaltung" className="section light" aria-labelledby="h-ops">
        <div className="inner">
          <Reveal className="sec-head grid12" bare>
            <div style={{ gridColumn: "1 / span 8" }}>
              <p className="eyebrow">03 / Spenderverwaltung</p>
              <h2 id="h-ops" className="serif">
                <span className="mask"><span>Was im Gespräch vereinbart wird,</span></span>
                <span className="mask" style={{ "--d": 1 } as React.CSSProperties}><span>steht im System.</span></span>
              </h2>
              <p className="lede">Die Terminübersicht zeigt ausschließlich den tatsächlich gespeicherten Stand der Testdatenbank. Eine Bestätigung erscheint erst, wenn die Buchung dort ausgeführt wurde.</p>
            </div>
          </Reveal>
          <Reveal><OpsPreview /></Reveal>
          <ul className="grid12 proof">
            <Reveal as="li"><b><CalendarCheck /> Buchung</b><p>Ein neuer Termin wird nach ausdrücklicher Zustimmung eingetragen und in der Übersicht hervorgehoben.</p></Reveal>
            <Reveal as="li" d={1}><b><CalendarClock /> Verschiebung</b><p>Derselbe Termin wechselt Zeitpunkt oder Standort – ohne doppelte Einträge.</p></Reveal>
            <Reveal as="li" d={2}><b><CalendarX /> Stornierung</b><p>Der Eintrag bleibt nachvollziehbar, der Platz wird wieder frei.</p></Reveal>
          </ul>
        </div>
      </section>

      {/* 05 — Das Potenzial */}
      <section id="potenzial" className="section dark" aria-labelledby="h-pot">
        <div className="inner">
          <Reveal className="sec-head grid12" bare>
            <div style={{ gridColumn: "1 / -1" }}>
              <p className="eyebrow">04 / Das Potenzial</p>
              <h2 id="h-pot" className="serif">
                <span className="mask"><span>Von einem Spendezentrum zu einem</span></span>
                <span className="mask" style={{ "--d": 1 } as React.CSSProperties}><span>vernetzten Spenderservice.</span></span>
              </h2>
              <p className="lede">Ein gemeinsamer technologischer Ansatz kann standortspezifische Anforderungen berücksichtigen und gleichzeitig eine konsistente Spenderkommunikation ermöglichen.</p>
            </div>
          </Reveal>
          <Reveal className="grid12 net" bare>
            <figure>
              <svg viewBox="0 0 600 500" role="img" aria-label="Konzeptionelle Darstellung: ein Standort, drei verbundene Standorte, ein mögliches größeres Netzwerk">
                {FAR.map((p) => <line className="l-far" key={`l${p.i}`} x1={MID[p.i % 3]!.x} y1={MID[p.i % 3]!.y} x2={p.x} y2={p.y} stroke="#3a3f3a" strokeWidth="1" strokeDasharray="2 6" />)}
                {MID.map((p, i) => <line className="l-mid" key={`m${i}`} x1="300" y1="250" x2={p.x} y2={p.y} stroke="#9e3949" strokeWidth="1.2" />)}
                <path className="l-mid" d="M300 150 L205 300 L395 300 Z" fill="none" stroke="#4a2a30" strokeWidth="1" />
                {FAR.map((p) => <circle className="n-far" key={`n${p.i}`} cx={p.x} cy={p.y} r="4" fill="#101210" stroke="#6a706a" strokeWidth="1" />)}
                {MID.map((p, i) => <g className="n-mid" key={`c${i}`}><circle cx={p.x} cy={p.y} r="16" fill="none" stroke="#d8a9ae" strokeWidth="1" opacity="0.4" /><circle cx={p.x} cy={p.y} r="6" fill="#d8a9ae" /></g>)}
                <circle cx="300" cy="250" r="30" fill="none" stroke="#9e3949" strokeWidth="1" opacity="0.5" />
                <circle cx="300" cy="250" r="11" fill="#9e3949" />
              </svg>
              <figcaption className="label-note" style={{ color: "var(--muted-dark)" }}>Konzeptionelle Darstellung · keine bestehende Integration</figcaption>
            </figure>
            <ol className="values">
              <li><span>01</span>Einheitliche administrative Kommunikation.</li>
              <li><span>02</span>Standortbezogene Terminverfügbarkeit.</li>
              <li><span>03</span>Weniger repetitive Anfragen für Mitarbeitende.</li>
              <li><span>04</span>Strukturierte Weitergabe komplexerer Anliegen.</li>
            </ol>
          </Reveal>
          <Reveal className="grid12 metrics">
            <p className="label-note">Mögliche Kennzahlen eines Pilotprojekts</p>
            <ul>
              {["Erreichbarkeit", "Anteil erfolgreich abgeschlossener administrativer Anliegen", "Terminbuchungsquote", "Nutzung alternativer Standorte", "Weiterleitungen an Mitarbeitende", "Rückmeldungen zur Spenderzufriedenheit"].map((m) => (
                <li key={m}>{m}<em>im Pilot zu erheben</em></li>
              ))}
            </ul>
          </Reveal>
        </div>
      </section>

      {/* 06 — Der nächste Schritt */}
      <section id="naechster-schritt" className="section light" aria-labelledby="h-trust">
        <div className="inner">
          <Reveal className="sec-head grid12" bare>
            <div style={{ gridColumn: "1 / span 8" }}>
              <p className="eyebrow">05 / Verantwortung</p>
              <h2 id="h-trust" className="serif"><span className="mask"><span>Vertrauen ist die Grundlage.</span></span></h2>
              <p className="lede">Die Demonstration zeigt einen möglichen administrativen Spenderservice. Ein produktiver Einsatz erfordert eine gemeinsame technische, datenschutzrechtliche und organisatorische Prüfung.</p>
            </div>
          </Reveal>
          <div className="grid12 principles">
            <Reveal className="principle"><ClipboardCheck /><h3>Administrative Unterstützung</h3><p>Der Service ist für administrative Kommunikation und Terminorganisation konzipiert.</p></Reveal>
            <Reveal className="principle" d={1}><HeartHandshake /><h3>Medizinische Verantwortung</h3><p>Entscheidungen zur individuellen Spendefähigkeit bleiben bei qualifiziertem medizinischem Fachpersonal.</p></Reveal>
            <Reveal className="principle"><Workflow /><h3>Kontrollierte Integration</h3><p>Produktive Anbindungen setzen die Freigabe und technische Prüfung durch Haema voraus.</p></Reveal>
            <Reveal className="principle" d={1}><ShieldCheck /><h3>Datenschutz und Sicherheit</h3><p>Die Demonstration verwendet synthetische Daten. Die Verarbeitung echter Spenderdaten erfordert eine gesonderte vertragliche und technische Freigabe.</p></Reveal>
          </div>

          <Reveal className="roadmap">
            <p className="label-note">Vorschlag für das weitere Vorgehen</p>
            <ol>
              <li><div className="n">01</div><h3>Anforderungen gemeinsam definieren</h3><p>Tatsächliche Prozesse der Spenderkommunikation, Terminsysteme und administrative Anforderungen erfassen.</p></li>
              <li><div className="n">02</div><h3>Kontrolliertes Pilotprojekt</h3><p>Freigegebenen Standort, Umfang, Integration und messbare Qualitätskriterien festlegen.</p></li>
              <li><div className="n">03</div><h3>Evaluation und mögliche Skalierung</h3><p>Ergebnisse auswerten und gemeinsam entscheiden, ob ein breiterer Einsatz sinnvoll ist.</p></li>
            </ol>
          </Reveal>
        </div>
      </section>

      <section className="section dark closing" aria-labelledby="h-close">
        <VoiceSculpture mode="decorative" />
        <Reveal className="inner">
          <h2 id="h-close" className="serif">Gemeinsam den nächsten<br />Schritt gestalten.</h2>
          <p className="thanks">Vielen Dank für Ihre Zeit und den gemeinsamen Austausch.</p>
          {cfg.attendees.length > 0 && <p className="names">{cfg.attendees.join(" · ")}</p>}
          <div className="sig"><b>{cfg.presenter.name}</b><span>{cfg.presenter.role}</span><span>{cfg.presenter.website}</span></div>
        </Reveal>
      </section>
    </main>
  );
}
