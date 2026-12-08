// Registry of voice conversations that are currently open in an authenticated
// browser. The browser reports the ElevenLabs conversation id it received from
// the SDK; the backend uses it (a) to block a dataset reset mid-conversation and
// (b) to tell a real voice conversation apart from a scripted webhook call.
const g = globalThis as unknown as { __haemaVoice?: Map<string, number>; __haemaVoiceSeen?: Map<string, number> };
const live = () => (g.__haemaVoice ??= new Map());
const seen = () => (g.__haemaVoiceSeen ??= new Map());
const BEAT_MS = 15_000, SEEN_MS = 2 * 3_600_000;
const ID_RE = /^[A-Za-z0-9_.:-]{6,128}$/;

export function markVoiceActive(active: boolean, conversationId?: string | null, browserKey = "anon") {
  const key = conversationId && ID_RE.test(conversationId) ? conversationId : `browser:${browserKey}`;
  if (!active) { live().delete(key); return; }
  const t = Date.now();
  live().set(key, t);
  if (!key.startsWith("browser:")) seen().set(key, t);
  for (const [k, at] of live()) if (t - at > BEAT_MS) live().delete(k);
  for (const [k, at] of seen()) if (t - at > SEEN_MS) seen().delete(k);
}
export const activeVoiceCount = () => { const t = Date.now(); let n = 0; for (const at of live().values()) if (t - at < BEAT_MS) n++; return n; };
export const voiceActive = () => activeVoiceCount() > 0;
/** True if an authenticated browser reported this conversation id recently. */
export const isBrowserConversation = (id: unknown) => typeof id === "string" && Date.now() - (seen().get(id) ?? 0) < SEEN_MS;
export const voiceConfigured = () => Boolean(process.env.ELEVENLABS_API_KEY && /^agent_[a-z0-9]+$/i.test(process.env.HAEMA_DEMO_AGENT_ID || ""));
