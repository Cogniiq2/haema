#!/usr/bin/env node
// Creates the 13 webhook tools and configures the demo agent via the ElevenLabs REST API.
// NOTE: not executed against the live API during development (no API key was available);
// payload shapes follow the public Agents Platform API reference – verify the output before the rehearsal.
// Usage: ELEVENLABS_API_KEY=… HAEMA_DEMO_AGENT_ID=agent_… HAEMA_DEMO_BASE_URL=https://… HAEMA_TOOL_TOKEN=… node scripts/provision-agent.mjs [--dry-run]
import { readFileSync } from "node:fs";
const { ELEVENLABS_API_KEY: KEY, HAEMA_DEMO_AGENT_ID: AGENT, HAEMA_DEMO_BASE_URL: BASE, HAEMA_TOOL_TOKEN: TOKEN } = process.env;
const dry = process.argv.includes("--dry-run");
if (!AGENT || !BASE || !TOKEN || (!KEY && !dry)) { console.error("Missing ELEVENLABS_API_KEY, HAEMA_DEMO_AGENT_ID, HAEMA_DEMO_BASE_URL or HAEMA_TOOL_TOKEN."); process.exit(1); }
if (!/^https:\/\//.test(BASE)) { console.error("HAEMA_DEMO_BASE_URL must be an https:// URL."); process.exit(1); }
const here = new URL("../elevenlabs/", import.meta.url);
const spec = JSON.parse(readFileSync(new URL("tools.json", here), "utf8"));
const prompt = readFileSync(new URL("system_prompt.md", here), "utf8");
const firstMessage = readFileSync(new URL("first_message.txt", here), "utf8").trim();

const api = async (method, path, body) => {
  const r = await fetch(`https://api.elevenlabs.io${path}`, { method, headers: { "xi-api-key": KEY, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
};
const toolConfig = (t) => ({
  type: "webhook", name: t.name, description: t.description, response_timeout_secs: 15,
  api_schema: {
    url: `${BASE.replace(/\/$/, "")}/api/tools/${t.name}`, method: "POST",
    request_headers: { Authorization: `Bearer ${TOKEN}` },
    request_body_schema: {
      type: "object", required: [...t.required, ...(t.conversation ? ["conversation_id"] : [])],
      properties: { ...t.properties, ...(t.conversation ? { conversation_id: { type: "string", dynamic_variable: "system__conversation_id" } } : {}) },
    },
  },
});
if (dry) { console.log(JSON.stringify(spec.tools.map(toolConfig), (k, v) => (k === "Authorization" ? "Bearer ***" : v), 2)); process.exit(0); }

const existing = (await api("GET", "/v1/convai/tools")).tools ?? [];
const ids = [];
for (const t of spec.tools) {
  const prev = existing.find((e) => e.tool_config?.name === t.name);
  const res = prev ? await api("PATCH", `/v1/convai/tools/${prev.id}`, { tool_config: toolConfig(t) }) : await api("POST", "/v1/convai/tools", { tool_config: toolConfig(t) });
  ids.push(res.id ?? prev?.id);
  console.log(`${prev ? "updated" : "created"} ${t.name}`);
}
await api("PATCH", `/v1/convai/agents/${AGENT}`, {
  conversation_config: { agent: { first_message: firstMessage, language: "de", prompt: { prompt, tool_ids: ids } } },
});
console.log(`Agent ${AGENT} configured with ${ids.length} tools. Still to do in the ElevenLabs dashboard: add English as additional language, enable language detection, choose the voice and LLM, add ${new URL(BASE).host} to the allowlist.`);
