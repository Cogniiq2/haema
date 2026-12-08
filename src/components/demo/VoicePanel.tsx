"use client";
import { useConversationControls, useConversationInput, useConversationMode, useConversationStatus } from "@elevenlabs/react";
import { Check, Copy, Mic, MicOff, PhoneOff, Settings2, ShieldAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import VoiceSculpture, { type SculptureMode } from "../VoiceSculpture";

type Phase = "idle" | "permission" | "starting" | "live" | "ended" | "dropped" | "error";
export interface TestProfile { number: string; name: string; birth: string }

/** Sentences attendees can say aloud. They are inspiration only: nothing here
 *  talks to the assistant or produces a result. */
const PHRASES = [
  { t: "Erstmals spenden", q: "Ich möchte zum ersten Mal Plasma spenden.", lang: "de" },
  { t: "Termin am Montag", q: "Ich hätte gerne einen Termin am Montag nach der Arbeit.", lang: "de" },
  { t: "Anderer Standort", q: "Gibt es alternativ einen Termin in einem anderen Spendezentrum?", lang: "de" },
  { t: "In English", q: "Could we continue in English?", lang: "en" },
  { t: "Termin verschieben", q: "Ich möchte meinen bestehenden Termin verschieben.", lang: "de" },
] as const;

const ERRORS: Record<string, string> = {
  insecure: "Das Mikrofon ist nur über eine sichere Verbindung (https) verfügbar.",
  unsupported: "Dieser Browser unterstützt keine Sprachgespräche. Bitte verwenden Sie eine aktuelle Version von Chrome, Edge oder Safari.",
  denied: "Der Mikrofonzugriff wurde nicht erlaubt. Bitte geben Sie das Mikrofon in der Adressleiste des Browsers frei und versuchen Sie es erneut.",
  nomic: "Es wurde kein Mikrofon gefunden. Bitte schließen Sie ein Mikrofon an und versuchen Sie es erneut.",
  busy: "Das Mikrofon wird bereits von einer anderen Anwendung verwendet. Bitte schließen Sie diese und versuchen Sie es erneut.",
  not_configured: "Der Sprachassistent ist auf diesem Server noch nicht verbunden. Die Terminübersicht bleibt verfügbar.",
  auth_failed: "Der Spenderservice konnte nicht autorisiert werden. Bitte informieren Sie Ihren Ansprechpartner bei Cogniiq.",
  agent_unavailable: "Der Spenderservice ist gerade nicht erreichbar. Bitte versuchen Sie es in einem Moment erneut.",
  busy_agents: "Gerade laufen bereits mehrere Gespräche. Bitte versuchen Sie es in einem Moment erneut.",
  unauthorized: "Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.",
  forbidden: "Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.",
  rate_limited: "Zu viele Verbindungsversuche. Bitte warten Sie einen Moment.",
  timeout: "Die Verbindung kam nicht zustande. Bitte versuchen Sie es erneut.",
  network: "Die Verbindung konnte nicht hergestellt werden. Bitte versuchen Sie es erneut.",
};
const ERROR_LABEL: Record<string, string> = {
  unauthorized: "Sitzung abgelaufen", forbidden: "Sitzung abgelaufen", agent_unavailable: "Spenderservice nicht erreichbar",
  busy_agents: "Alle Leitungen belegt", not_configured: "Sprachassistent noch nicht verbunden", auth_failed: "Spenderservice nicht erreichbar",
  denied: "Mikrofonfreigabe erforderlich", nomic: "Kein Mikrofon gefunden", busy: "Mikrofon belegt", timeout: "Verbindung nicht zustande gekommen",
};
const CONNECT_TIMEOUT_MS = 20_000;
// Frees the server-side conversation slot reserved for this browser when a
// start is cancelled or fails before the first heartbeat.
const release = () => { void fetch("/api/voice/heartbeat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: false }), keepalive: true }).catch(() => undefined); };

export default function VoicePanel({ configured, profile, onLiveChange }: {
  configured: boolean | null; profile: TestProfile | null; onLiveChange?: (live: boolean) => void;
}) {
  const { startSession, endSession, getInputVolume, getOutputVolume, getId, setVolume, changeInputDevice, changeOutputDevice } = useConversationControls();
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();
  const { isMuted, setMuted } = useConversationInput();

  const [phase, setPhase] = useState<Phase>("idle");
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [notice, setNotice] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [phrase, setPhrase] = useState(1);
  const [copied, setCopied] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [volume, setVol] = useState(1);
  const [devices, setDevices] = useState<{ mics: MediaDeviceInfo[]; speakers: MediaDeviceInfo[] }>({ mics: [], speakers: [] });
  const [micId, setMicId] = useState("");
  const [speakerId, setSpeakerId] = useState("");
  const [sinkSupported, setSinkSupported] = useState(false);
  const busy = useRef(false);
  const attempt = useRef(0);
  const convId = useRef<string | null>(null);
  const speakingRef = useRef(false), mutedRef = useRef(false);
  speakingRef.current = isSpeaking; mutedRef.current = isMuted;

  const live = status === "connected";
  const connecting = !live && (phase === "starting" || phase === "permission" || status === "connecting");

  useEffect(() => { setSinkSupported(typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype); }, []);

  // Keep the server informed: a dataset reset cannot run mid-conversation, and
  // tool calls for this conversation id count as real voice evidence.
  useEffect(() => {
    onLiveChange?.(live);
    if (!live) return;
    try { convId.current = getId() || null; } catch { convId.current = null; }
    const beat = (active: boolean) => fetch("/api/voice/heartbeat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active, conversationId: convId.current }), keepalive: true,
    }).catch(() => undefined);
    void beat(true);
    const t = window.setInterval(() => void beat(true), 5000);
    return () => { window.clearInterval(t); void beat(false); };
  }, [live, onLiveChange, getId]);

  // Always release the microphone when leaving the page.
  useEffect(() => () => { try { endSession(); } catch { /* not connected */ } }, [endSession]);

  const fail = useCallback((code: string) => {
    attempt.current++; busy.current = false; release();
    setErrorCode(code in ERRORS ? code : "network"); setPhase("error");
  }, []);

  const hangUp = useCallback(() => {
    attempt.current++; busy.current = false; release();
    try { endSession(); } catch { /* ignore */ }
    setErrorCode(null); setPhase("ended"); setAudioOpen(false);
  }, [endSession]);

  // The presenter command center can end a running conversation in this tab.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("haema-voice");
    ch.onmessage = (e) => { if (e.data === "end") hangUp(); };
    return () => ch.close();
  }, [hangUp]);

  const connect = useCallback(async () => {
    if (busy.current || status === "connected" || status === "connecting") return; // no duplicate sessions
    busy.current = true;
    const mine = ++attempt.current;
    const stale = () => attempt.current !== mine;
    setErrorCode(null); setNotice(false); setPhase("permission");
    if (!window.isSecureContext) return fail("insecure");
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === "undefined") return fail("unsupported");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: micId ? { deviceId: { exact: micId } } : true });
      stream.getTracks().forEach((t) => t.stop());
    } catch (e) {
      if (stale()) return;
      const n = e instanceof DOMException ? e.name : "";
      return fail(n === "NotAllowedError" || n === "SecurityError" ? "denied" : n === "NotFoundError" || n === "OverconstrainedError" ? "nomic" : n === "NotReadableError" || n === "AbortError" ? "busy" : "unsupported");
    }
    if (stale()) return;
    setPhase("starting");
    // Never stay in "connecting": give up cleanly after a fixed time.
    const timer = window.setTimeout(() => {
      if (stale()) return;
      try { endSession(); } catch { /* nothing to end */ }
      fail("timeout");
    }, CONNECT_TIMEOUT_MS);
    const done = () => window.clearTimeout(timer);
    let signedUrl: string;
    try {
      const r = await fetch("/api/voice/signed-url", { method: "POST", cache: "no-store" });
      const body = (await r.json().catch(() => ({}))) as { signedUrl?: string; error?: string };
      if (stale()) return done();
      if (!r.ok || !body.signedUrl) { done(); return fail(body.error ?? "network"); }
      signedUrl = body.signedUrl;
    } catch { done(); if (!stale()) fail("network"); return; }
    try {
      setMuted(false);
      startSession({
        signedUrl, connectionType: "websocket",
        ...(micId ? { inputDeviceId: micId } : {}),
        onConnect: () => {
          done();
          if (stale()) { try { endSession(); } catch { /* ignore */ } return; }
          busy.current = false; setPhase("live");
          try { setVolume({ volume }); } catch { /* volume not supported */ }
        },
        onDisconnect: (d) => {
          done(); busy.current = false;
          if (stale()) return;
          if (d.reason === "error") { setErrorCode("dropped"); setPhase("dropped"); } else setPhase("ended");
        },
        onError: () => { busy.current = false; },
      });
    } catch { done(); fail("network"); }
  }, [endSession, fail, micId, setMuted, setVolume, startSession, status, volume]);

  useEffect(() => {
    if (status === "error" && phase !== "dropped" && phase !== "error") { attempt.current++; busy.current = false; setErrorCode((e) => e ?? "network"); setPhase("error"); }
  }, [status, phase]);

  const onStart = () => {
    if (!acknowledged) { setNotice(true); setAudioOpen(false); return; }
    void connect();
  };

  // Real audio level for the sculpture; zero while muted or not connected.
  const getLevel = useCallback(() => {
    try {
      if (speakingRef.current) return Math.min(1, getOutputVolume() * 1.6);
      return mutedRef.current ? 0 : Math.min(1, getInputVolume() * 2.2);
    } catch { return 0; }
  }, [getInputVolume, getOutputVolume]);

  // Audio settings. Device names are only available after microphone permission.
  const loadDevices = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices({ mics: all.filter((d) => d.kind === "audioinput" && d.label), speakers: all.filter((d) => d.kind === "audiooutput" && d.label) });
    } catch { /* enumeration not available */ }
  }, []);
  useEffect(() => { if (audioOpen) void loadDevices(); }, [audioOpen, live, loadDevices]);
  const onVolume = (v: number) => { setVol(v); if (live) { try { setVolume({ volume: v }); } catch { /* ignore */ } } };
  const onMic = (id: string) => { setMicId(id); if (live && id) void changeInputDevice({ inputDeviceId: id }).catch(() => undefined); };
  const onSpeaker = (id: string) => { setSpeakerId(id); if (live && id) void changeOutputDevice({ outputDeviceId: id }).catch(() => undefined); };

  const expired = errorCode === "unauthorized" || errorCode === "forbidden";
  const state: { key: string; label: string; mode: SculptureMode } =
    live && isSpeaking ? { key: "speaking", label: "Assistent spricht", mode: "speaking" }
    : live && isMuted ? { key: "muted", label: "Mikrofon stummgeschaltet", mode: "muted" }
    : live ? { key: "listening", label: "Verbunden · Ich höre zu", mode: "listening" }
    : phase === "permission" ? { key: "connecting", label: "Mikrofonfreigabe erforderlich", mode: "connecting" }
    : connecting ? { key: "connecting", label: "Verbindung wird hergestellt", mode: "connecting" }
    : phase === "dropped" ? { key: "dropped", label: "Verbindung unterbrochen", mode: "error" }
    : phase === "error" ? { key: "error", label: (errorCode && ERROR_LABEL[errorCode]) ?? "Verbindung nicht möglich", mode: "error" }
    : phase === "ended" ? { key: "ended", label: "Gespräch beendet", mode: "idle" }
    : configured === false ? { key: "error", label: "Sprachassistent noch nicht verbunden", mode: "idle" }
    : { key: "idle", label: "Bereit", mode: "idle" };

  const message = errorCode === "dropped" ? "Die Verbindung wurde unterbrochen. Bereits bestätigte Termine bleiben gespeichert. Sie können das Gespräch neu starten."
    : errorCode ? ERRORS[errorCode] ?? ERRORS.network! : null;
  const p = PHRASES[phrase]!;
  const copy = async () => {
    try { await navigator.clipboard.writeText(p.q); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* clipboard unavailable */ }
  };

  return (
    <section className="voice" aria-labelledby="h-voice">
      <p className="eyebrow">Digitaler Spenderservice</p>
      <h1 id="h-voice" className="serif">Wie kann ich Ihnen helfen?</h1>
      <p className="sub">Erleben Sie den digitalen Spenderservice im persönlichen Gespräch. Sie können Ihre Fragen auf Deutsch oder Englisch stellen.</p>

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
        ) : connecting ? (
          <>
            <button className="btn btn-primary" disabled aria-busy><Mic /> {phase === "permission" ? "Mikrofon freigeben" : "Verbindung wird hergestellt"}</button>
            <button className="btn btn-ghost btn-cancel" onClick={hangUp}>Abbrechen</button>
          </>
        ) : expired ? (
          <a className="btn btn-primary" href="/login?next=/demo">Erneut anmelden</a>
        ) : (
          <button className="btn btn-primary" onClick={onStart}>
            <Mic /> {phase === "idle" ? "Gespräch starten" : "Gespräch neu starten"}
          </button>
        )}
        <button className="icon-btn audio-btn" onClick={() => { setAudioOpen((o) => !o); setNotice(false); }} aria-expanded={audioOpen} aria-label="Audioeinstellungen" title="Audioeinstellungen"><Settings2 /></button>
      </div>
      <p className={`vnote${message ? " err" : ""}`} role={message ? "alert" : undefined}>
        {message ?? (configured === false && !live ? ERRORS.not_configured : "")}
      </p>

      {audioOpen && (
        <div className="notice audio" role="dialog" aria-modal="false" aria-labelledby="h-audio">
          <h2 id="h-audio"><Settings2 /> Audio <button className="icon-btn" onClick={() => setAudioOpen(false)} aria-label="Audioeinstellungen schließen"><X /></button></h2>
          <label>Lautstärke des Assistenten
            <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => onVolume(Number(e.target.value))} />
          </label>
          {devices.mics.length > 0 && (
            <label>Mikrofon
              <select value={micId} onChange={(e) => onMic(e.target.value)}>
                <option value="">Standard des Systems</option>
                {devices.mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
              </select>
            </label>
          )}
          {sinkSupported && devices.speakers.length > 0 && (
            <label>Lautsprecher
              <select value={speakerId} onChange={(e) => onSpeaker(e.target.value)} disabled={!live}>
                <option value="">Standard des Systems</option>
                {devices.speakers.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
              </select>
            </label>
          )}
          <p>{live ? (isMuted ? "Mikrofon stummgeschaltet." : "Mikrofon aktiv.") : devices.mics.length === 0 ? "Geräte werden nach der Mikrofonfreigabe angezeigt." : "Die Auswahl gilt ab dem nächsten Gespräch."}</p>
        </div>
      )}

      {notice && (
        <div className="notice" role="dialog" aria-modal="false" aria-labelledby="h-notice">
          <h2 id="h-notice"><ShieldAlert /> Vor dem Gespräch</h2>
          <p>Bitte verwenden Sie ausschließlich fiktive Spenderdaten{profile ? ", zum Beispiel Ihr Testprofil" : ""}. Ihr Browser fragt im nächsten Schritt nach dem Zugriff auf das Mikrofon.</p>
          <div className="row">
            <button className="btn btn-primary btn-sm" autoFocus onClick={() => { setAcknowledged(true); void connect(); }}>Verstanden, Gespräch starten</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setNotice(false)}>Abbrechen</button>
          </div>
        </div>
      )}

      <div className="scen">
        <h2>Das können Sie sagen</h2>
        <div className="scen-tabs">
          {PHRASES.map((sc, i) => (
            <button key={sc.t} aria-pressed={i === phrase} onClick={() => { setPhrase(i); setCopied(false); }}>{sc.t}</button>
          ))}
        </div>
        <div className="scen-quote">
          <q lang={p.lang}>{p.q}</q>
          <button className="icon-btn" onClick={() => void copy()} aria-label="Beispielsatz kopieren" title="Kopieren">{copied ? <Check /> : <Copy />}</button>
        </div>
        {profile ? (
          <p className="profile" aria-label="Ihre fiktiven Zugangsdaten">
            <span className="k">Ihre fiktiven Zugangsdaten für bestehende Termine</span>
            <span>{profile.name}</span>
            <span>Spendernummer <b className="tnum">{profile.number.replace("DEMO-", "")}</b></span>
            <span>Geburtsdatum <b className="tnum">{profile.birth}</b></span>
            <span className="hint">Als Erstspender nennen Sie keine Daten. Sie erhalten automatisch ein fiktives Profil.</span>
          </p>
        ) : (
          <p className="profile-note">Als Erstspender nennen Sie keine Daten. Sie erhalten automatisch ein fiktives Profil.</p>
        )}
      </div>
      <p className="ws-foot"><b>Bitte verwenden Sie ausschließlich fiktive Spenderdaten.</b> Konzeptdemonstration von Cogniiq. Keine Anbindung an produktive Haema-Systeme.</p>
    </section>
  );
}
