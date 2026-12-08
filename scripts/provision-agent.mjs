#!/usr/bin/env node
// OPTIONAL helper for Lazar. The agent is configured by hand (docs/ELEVENLABS_FINAL_SETUP.md);
// this script only saves typing the 13 tool definitions.
//
//   node scripts/provision-agent.mjs                 → writes import payloads to integrations/elevenlabs/generated/ (no network)
//   node scripts/provision-agent.mjs --apply-tools   → creates/updates the 13 webhook tools in the ElevenLabs workspace
//
// It never creates, modifies or publishes an agent, a voice or a subscription. Attaching the
// tools and setting the prompt on the agent stays a manual step. The --apply-tools path has
// NOT been run against the live API from the development environment; review the dry-run output first.
// Required env: HAEMA_DEMO_BASE_URL, HAEMA_TOOL_TOKEN (and ELEVENLABS_API_KEY for --apply-tools).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const { ELEVENLABS_API_KEY: KEY, HAEMA_DEMO_BASE_URL: BASE, HAEMA_TOOL_TOKEN: TOKEN } = process.env;
const apply = process.argv.includes("--apply-tools");
if (!BASE || !/^https:\/\/[^/]+$/.test(BASE.replace(/\/+$/, ""))) { console.error("HAEMA_DEMO_BASE_URL must be the public https:// origin of the demo (no path)."); process.exit(1); }
if (!TOKEN || TOKEN.length < 24) { console.error("HAEMA_TOOL_TOKEN is missing or shorter than 24 characters."); process.exit(1); }
if (apply && !KEY) { console.error("ELEVENLABS_API_KEY is required for --apply-tools."); process.exit(1); }

const dir = new URL("../integrations/elevenlabs/", import.meta.url);
const spec = JSON.parse(readFileSync(new URL("server-tools.json", dir), "utf8"));
const fill = (v, token) => JSON.parse(JSON.stringify(v).replaceAll("{{HAEMA_DEMO_BASE_URL}}", BASE.replace(/\/+$/, "")).replaceAll("{{HAEMA_TOOL_TOKEN}}", token));
const configs = (token) => spec.tools.map((t) => fill(t.elevenlabs_tool_config, token));

if (!apply) {
  const out = new URL("generated/", dir);
  mkdirSync(out, { recursive: true });
  // The token is NOT written to disk: the header keeps a placeholder to replace with an ElevenLabs secret.
  writeFileSync(new URL("tools.import.json", out), JSON.stringify(configs("<HAEMA_TOOL_TOKEN>").map((tool_config) => ({ tool_config })), null, 2) + "\n");
  console.log(`Wrote ${spec.tools.length} tool payloads to integrations/elevenlabs/generated/tools.import.json (bearer token left as placeholder).`);
  process.exit(0);
}

const api = async (method, path, body) => {
  const r = await fetch(`https://api.elevenlabs.io${path}`, { method, headers: { "xi-api-key": KEY, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
};
const existing = (await api("GET", "/v1/convai/tools")).tools ?? [];
for (const cfg of configs(TOKEN)) {
  const prev = existing.find((e) => e.tool_config?.name === cfg.name && String(e.tool_config?.api_schema?.url ?? "").startsWith(BASE.replace(/\/+$/, "")));
  const res = prev ? await api("PATCH", `/v1/convai/tools/${prev.id}`, { tool_config: cfg }) : await api("POST", "/v1/convai/tools", { tool_config: cfg });
  console.log(`${prev ? "updated" : "created"} ${cfg.name} → ${res.id ?? prev?.id}`);
}
console.log("Done. Attach the 13 tools to the agent and set the system prompt in the ElevenLabs dashboard (docs/ELEVENLABS_FINAL_SETUP.md).");
