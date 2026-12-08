"use client";
import { useConversationControls, useConversationInput, useConversationMode, useConversationStatus } from "@elevenlabs/react";
import { Check, Copy, Languages, Mic, MicOff, PhoneOff, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import VoiceSculpture, { type SculptureMode } from "../VoiceSculpture";

type Phase = "idle" | "starting" | "live" | "ended" | "dropped" | "error";

const SCENARIOS = [
  { t: "Erstmalig spenden", q: "Ich habe noch nie Plasma gespendet. Wie funktioniert das?" },
  { t: "Einen Termin vereinbaren", q: "Ich würde gerne am Montag nach der Arbeit Plasma spenden." },
  { t: "Alternativen entdecken", q: "Falls am Markt nichts frei ist, könnte ich auch nach Gohlis fahren." },
  { t: "Switch to English", q: "Could we continue in English? I'd like to reschedule my appointment." },
  { t: "Medizinische Rückfragen", q: "Ich nehme Medikamente. Können Sie mir sagen, ob ich spenden darf?" },
];

const ERRORS: Record<string, string> = {
  insecure: "Das Mikrofon ist nur über eine sichere Verbindung (https) verfügbar.",
  unsupported: "Dieser Browser unterstützt keine Sprachgespräche. Bitte verwenden Sie eine aktuelle Version von Chrome, Edge oder Safari.",
  denied: "Der Mikrofonzugriff wurde nicht erlaubt. Bitte geben Sie das Mikrofon in der Adressleiste des Browsers frei und versuchen Sie es erneut.",
  nomic: "Es wurde kein Mikrofon gefunden. Bitte schließen Sie ein Mikrofon an und versuchen Sie es erneut.",
  busy: "Das Mikrofon wird bereits von einer anderen Anwendung verwendet. Bitte schließen Sie diese und versuchen Sie es erneut.",
  not_configured: "Die Sprachverbindung ist auf diesem Server noch nicht eingerichtet. Die Terminübersicht bleibt verfügbar.",
  auth_failed: "Der Spenderservice konnte nicht autorisiert werden. Bitte prüfen Sie die Konfiguration.",
  agent_unavailable: "Der Spenderservice ist gerade nicht erreichbar. Bitte versuchen Sie es erneut.",
  unauthorized: "Ihre Sitzung ist abgelaufen. Bitte laden Sie die Seite neu und melden Sie sich erneut an.",
  rate_limited: "Zu viele Verbindungsversuche. Bitte warten Sie einen Moment.",
  network: "Die Verbindung konnte nicht hergestellt werden. Bitte versuchen Sie es erneut.",
};

export default function VoicePanel({ configured, onLiveChange }: { configured: boolean | null; onLiveChange?: (live: boolean) => void }) {
  const { startSession, endSession, getInputVolume, getOutputVolume } = useConversationControls();
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();
  const { isMuted, setMuted } = useConversationInput();

  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [scenario, setScenario] = useState(1);
  const [copied, setCopied] = useState(false);
  const [more, setMore] = useState(false);
  const busy = useRef(false);
  const speakingRef = useRef(false), mutedRef = useRef(false);
  speakingRef.current = isSpeaking; mutedRef.current = isMuted;

  const live = status === "connected";
  const connecting = phase === "starting" || status === "connecting";

  // Keep the server informed so a dataset reset cannot run mid-conversation.
  useEffect(() => {
    onLiveChange?.(live);
    if (!live) return;
    const beat = (active: boolean) => fetch("/api/voice/heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active }), keepalive: true }).catch(() => undefined);
    void beat(true);
    const t = window.setInterval(() => void beat(true), 5000);
    return () => { window.clearInterval(t); void beat(false); };
  }, [live, onLiveChange]);

  // Always release the microphone when leaving the page.
  useEffect(() => () => { try { endSession(); } catch { /* not connected */ } }, [endSession]);

  const fail = (code: string) => { setError(ERRORS[code] ?? ERRORS.network!); setPhase("error"); busy.current = false; };

  const connect = useCallback(async () => {
    if (busy.current || status === "connected" || status === "connecting") return; // no duplicate sessions
    busy.current = true;
    setError(null); setNotice(false); setPhase("starting");
    if (!window.isSecureContext) return fail("insecure");
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === "undefined") return fail("unsupported");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch (e) {
      const n = e instanceof DOMException ? e.name : "";
      return fail(n === "NotAllowedError" || n === "SecurityError" ? "denied" : n === "NotFoundError" || n === "OverconstrainedError" ? "nomic" : n === "NotReadableError" || n === "AbortError" ? "busy" : "unsupported");
    }
    let signedUrl: string;
    try {
      const r = await fetch("/api/voice/signed-url", { method: "POST", cache: "no-store" });
      const body = (await r.json().catch(() => ({}))) as { signedUrl?: string; error?: string };
      if (!r.ok || !body.signedUrl) return fail(body.error ?? "network");
      signedUrl = body.signedUrl;
    } catch { return fail("network"); }
    try {
      setMuted(false);
      startSession({
        signedUrl, connectionType: "websocket",
        onConnect: () => { busy.current = false; setPhase("live"); },
        onDisconnect: (d) => {
          busy.current = false;
          setPhase(d.reason === "error" ? "dropped" : "ended");
          if (d.reason === "error") setError("Die Verbindung wurde unterbrochen. Sie können das Gespräch neu starten.");
        },
        onError: () => { busy.current = false; },
      });
    } catch { fail("network"); }
  }, [setMuted, startSession, status]);

  useEffect(() => { if (status === "error" && phase !== "dropped") { setPhase("error"); setError((e) => e ?? ERRORS.network!); busy.current = false; } }, [status, phase]);

  const onStart = () => {
    if (!acknowledged) { setNotice(true); return; }
    void connect();
  };
  const hangUp = () => { try { endSession(); } catch { /* ignore */ } setPhase("ended"); busy.current = false; };

  // Real audio level for the sculpture; zero while muted or not connected.
  const getLevel = useCallback(() => {
    try {
      if (speakingRef.current) return Math.min(1, getOutputVolume() * 1.6);
      return mutedRef.current ? 0 : Math.min(1, getInputVolume() * 2.2);
    } catch { return 0; }
  }, [getInputVolume, getOutputVolume]);

  const state: { key: string; label: string; mode: SculptureMode } =
    connecting ? { key: "connecting", label: "Verbindung wird hergestellt", mode: "connecting" }
    : live && isSpeaking ? { key: "speaking", label: "Assistent spricht", mode: "speaking" }
    : live && isMuted ? { key: "muted", label: "Mikrofon stummgeschaltet", mode: "muted" }
    : live ? { key: "listening", label: "Ich höre zu", mode: "listening" }
    : phase === "dropped" ? { key: "dropped", label: "Verbindung unterbrochen", mode: "error" }
    : phase === "error" ? { key: "error", label: configured === false ? "Sprachassistent noch nicht verbunden" : "Verbindung nicht möglich", mode: "error" }
    : phase === "ended" ? { key: "ended", label: "Gespräch beendet", mode: "idle" }
    : configured === false ? { key: "error", label: "Sprachassistent noch nicht verbunden", mode: "idle" }
    : { key: "idle", label: "Bereit", mode: "idle" };

  const s = SCENARIOS[scenario]!;
  const copy = async () => {
    try { await navigator.clipboard.writeText(s.q); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* clipboard unavailable */ }
  };

  return (
    <section className="voice" aria-labelledby="h-voice">
      <p className="eyebrow">Digitaler Spenderservice</p>
      <h1 id="h-voice" className="serif">Wie kann ich Ihnen helfen?</h1>
      <p className="sub">Der digitale Spenderservice beantwortet Fragen und unterstützt bei der Terminorganisation.</p>
      <p className="langs"><Languages /> Deutsch / English</p>

      <div className="sculpt-box"><VoiceSculpture mode={state.mode} getLevel={getLevel} /></div>

      <p className="vstate" data-s={state.key} role="status" aria-live="polite"><i />{state.label}</p>
      <div className="vcontrols">
        {live ? (
          <>
            <button className="btn btn-ghost" onClick={() => setMuted(!isMuted)} aria-pressed={isMuted}>
              {isMuted ? <><Mic /> Mikrofon aktivieren</> : <><MicOff /> Mikrofon stummschalten</>}
            </button>
            <button className="btn btn-burgundy" onClick={hangUp}><PhoneOff /> Gespräch beenden</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={onStart} disabled={connecting} aria-busy={connecting}>
            <Mic /> {connecting ? "Verbindung wird hergestellt" : phase === "idle" ? "Gespräch starten" : "Gespräch neu starten"}
          </button>
        )}
      </div>
      <p className={`vnote${error ? " err" : ""}`} role={error ? "alert" : undefined}>
        {error ?? (live ? "Bitte verwenden Sie ausschließlich fiktive Spenderdaten." : configured === false ? ERRORS.not_configured : "")}
      </p>

      {notice && (
        <div className="notice" role="dialog" aria-modal="false" aria-labelledby="h-notice">
          <h2 id="h-notice"><ShieldAlert /> Vor dem Gespräch</h2>
          <p>Bitte verwenden Sie ausschließlich fiktive Spenderdaten. Ihr Browser fragt im nächsten Schritt nach dem Zugriff auf das Mikrofon.</p>
          <div className="row">
            <button className="btn btn-primary btn-sm" autoFocus onClick={() => { setAcknowledged(true); void connect(); }}>Verstanden, Gespräch starten</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setNotice(false)}>Abbrechen</button>
          </div>
        </div>
      )}

      <div className="scen">
        <h2>Entdecken Sie den Spenderservice</h2>
        <div className="scen-tabs">
          {SCENARIOS.map((sc, i) => (i < 3 || more) && (
            <button key={sc.t} aria-pressed={i === scenario} onClick={() => { setScenario(i); setCopied(false); }}>{sc.t}</button>
          ))}
          {!more && <button onClick={() => setMore(true)} aria-label="Weitere Beispiele anzeigen">+ 2 weitere</button>}
        </div>
        <div className="scen-quote">
          <q lang={scenario === 3 ? "en" : "de"}>{s.q}</q>
          <button className="icon-btn" onClick={copy} aria-label="Beispielsatz kopieren" title="Kopieren">{copied ? <Check /> : <Copy />}</button>
        </div>
      </div>
      <p className="ws-foot">Konzeptdemonstration von Cogniiq. Keine Anbindung an produktive Haema-Systeme.</p>
    </section>
  );
}
