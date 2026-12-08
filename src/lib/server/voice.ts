const g = globalThis as unknown as { __haemaVoiceBeat?: number };
export const markVoiceActive = (active: boolean) => { g.__haemaVoiceBeat = active ? Date.now() : 0; };
export const voiceActive = () => Date.now() - (g.__haemaVoiceBeat ?? 0) < 15_000;
export const voiceConfigured = () => Boolean(process.env.ELEVENLABS_API_KEY && /^agent_[a-z0-9]+$/i.test(process.env.HAEMA_DEMO_AGENT_ID || ""));
