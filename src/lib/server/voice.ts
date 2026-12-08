// Registry of voice conversations that are open in an authenticated browser.
// The browser reports its running conversation (with the id the ElevenLabs SDK
// assigned) every few seconds. The backend uses it to
//   (a) block a dataset reset while a conversation runs or is connecting,
//   (b) enforce the configured concurrency limit, counting each browser once,
//   (c) tell a browser-started conversation apart from a scripted webhook call.
// Single-process, in-memory by design (one Next.js process on one machine).
type Live = { at: number; conv: string | null };
const g = globalThis as unknown as { __haemaLive?: Map<string, Live>; __haemaPending?: Map<string, number>; __haemaSeen?: Map<string, number> };
const live = () => (g.__haemaLive ??= new Map());
const pending = () => (g.__haemaPending ??= new Map());
const seen = () => (g.__haemaSeen ??= new Map());
const BEAT_MS = 15_000, RESERVE_MS = 45_000, SEEN_MS = 2 * 3_600_000;
const ID_RE = /^[A-Za-z0-9_.:-]{6,128}$/;

function purge(t = Date.now()) {
  for (const [k, v] of live()) if (t - v.at > BEAT_MS) live().delete(k);
  for (const [k, until] of pending()) if (until < t) pending().delete(k);
  for (const [k, at] of seen()) if (t - at > SEEN_MS) seen().delete(k);
}

export function markVoiceActive(active: boolean, conversationId?: string | null, browserKey = "anon") {
  const conv = conversationId && ID_RE.test(conversationId) ? conversationId : null;
  pending().delete(browserKey);
  if (!active) { live().delete(browserKey); return; }
  const t = Date.now();
  live().set(browserKey, { at: t, conv });
  if (conv) seen().set(conv, t);
  purge(t);
}

/** Number of browsers with a running or connecting conversation. */
export const activeVoiceCount = () => {
  purge();
  const keys = new Set([...live().keys(), ...pending().keys()]);
  return keys.size;
};
export const voiceActive = () => activeVoiceCount() > 0;

/** Reserves a conversation slot for this browser before a signed URL is issued,
 *  so simultaneous starts cannot exceed the limit. The reservation becomes a
 *  live entry with the first heartbeat, or expires after 45 s. */
export function reserveConversation(browserKey: string, max: number): boolean {
  purge();
  const others = new Set([...live().keys(), ...pending().keys()]);
  others.delete(browserKey);
  if (others.size >= max) return false;
  pending().set(browserKey, Date.now() + RESERVE_MS);
  return true;
}
export const releaseReservation = (browserKey: string) => { pending().delete(browserKey); };

export const maxConversations = () => {
  const n = Number(process.env.HAEMA_MAX_CONCURRENT_CONVERSATIONS || 2);
  return Number.isInteger(n) && n >= 1 && n <= 10 ? n : 2;
};

/** True if an authenticated browser reported this conversation id recently. */
export const isBrowserConversation = (id: unknown) => typeof id === "string" && Date.now() - (seen().get(id) ?? 0) < SEEN_MS;
export const voiceConfigured = () => Boolean(process.env.ELEVENLABS_API_KEY && /^agent_[a-z0-9]+$/i.test(process.env.HAEMA_DEMO_AGENT_ID || ""));
/** For tests only. */
export const resetVoiceRegistryForTests = () => { live().clear(); pending().clear(); seen().clear(); };
