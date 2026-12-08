#!/usr/bin/env node
// Builds the ElevenLabs import package for the 13 webhook tools. The agent itself
// is configured by Lazar (docs/ELEVENLABS_FINAL_SETUP.md).
//
//   node scripts/provision-agent.mjs                 → validates and writes integrations/elevenlabs/generated/ (no network)
//   node scripts/provision-agent.mjs --apply-tools   → creates/updates the 13 webhook tools in the workspace
//
// --apply-tools REQUIRES EXPLICIT AUTHORIZATION by Lazar. It has never been run
// from the development environment. It never creates, modifies or publishes an
// agent, a voice or a subscription; attaching the tools to the agent stays manual.
//
// The bearer token is never read or written by this script. Authentication uses
// one ElevenLabs workspace secret (value: "Bearer <HAEMA_TOOL_TOKEN>") that is
// referenced by its secret_id in every tool's Authorization header.
//
// Env: HAEMA_DEMO_BASE_URL (required), HAEMA_TOOL_SECRET_ID (required for
// --apply-tools; otherwise a placeholder is written), ELEVENLABS_API_KEY (--apply-tools only).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const { ELEVENLABS_API_KEY: KEY, HAEMA_DEMO_BASE_URL: RAW_BASE, HAEMA_TOOL_SECRET_ID: SECRET } = process.env;
const apply = process.argv.includes("--apply-tools");
const BASE = (RAW_BASE || "").replace(/\/+$/, "");
const die = (m) => { console.error(m); process.exit(1); };
if (!/^https:\/\/[a-z0-9.-]+$/i.test(BASE)) die("HAEMA_DEMO_BASE_URL must be the public https:// origin of the demo (no path).");
if (apply && !KEY) die("ELEVENLABS_API_KEY is required for --apply-tools.");
if (apply && !/^[A-Za-z0-9_-]{4,128}$/.test(SECRET || "")) die("HAEMA_TOOL_SECRET_ID (the id of the workspace secret holding 'Bearer <token>') is required for --apply-tools.");

const dir = new URL("../integrations/elevenlabs/", import.meta.url);
const spec = JSON.parse(readFileSync(new URL("server-tools.json", dir), "utf8"));
const secretId = SECRET || "<HAEMA_TOOL_SECRET_ID>";
const fill = (v) => JSON.parse(JSON.stringify(v).replaceAll("{{HAEMA_DEMO_BASE_URL}}", BASE).replaceAll("{{HAEMA_TOOL_SECRET_ID}}", secretId));
const configs = spec.tools.map((t) => fill(t.elevenlabs_tool_config));

// Local validation (same rules as tests/contracts.test.ts).
const problems = [];
for (const c of configs) {
  const s = JSON.stringify(c);
  if (s.includes("{{")) problems.push(`${c.name}: unresolved placeholder`);
  if (!c.api_schema.url.startsWith(`${BASE}/api/tools/`)) problems.push(`${c.name}: url`);
  if (c.api_schema.method !== "POST" || !c.api_schema.request_body_schema) problems.push(`${c.name}: POST needs request_body_schema`);
  if (c.api_schema.request_body_schema.properties.conversation_id?.dynamic_variable !== "system__conversation_id") problems.push(`${c.name}: conversation_id mapping`);
  if (typeof c.api_schema.request_headers.Authorization !== "object") problems.push(`${c.name}: Authorization must be a secret reference`);
}
if (configs.length !== 13) problems.push(`expected 13 tools, found ${configs.length}`);
if (problems.length) die("Validation failed:\n  " + problems.join("\n  "));

if (!apply) {
  const out = new URL("generated/", dir);
  mkdirSync(out, { recursive: true });
  writeFileSync(new URL("tools.import.json", out), JSON.stringify(configs.map((tool_config) => ({ tool_config })), null, 2) + "\n");
  console.log(`Validated and wrote 13 tool payloads to integrations/elevenlabs/generated/tools.import.json${SECRET ? "" : " (secret_id left as <HAEMA_TOOL_SECRET_ID>)"}.`);
  process.exit(0);
}

const api = async (method, path, body) => {
  const r = await fetch(`https://api.elevenlabs.io${path}`, { method, headers: { "xi-api-key": KEY, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
};
// Only tools whose URL points at this demo origin are ever updated.
const existing = (await api("GET", "/v1/convai/tools")).tools ?? [];
for (const cfg of configs) {
  const prev = existing.find((e) => e.tool_config?.name === cfg.name && String(e.tool_config?.api_schema?.url ?? "").startsWith(`${BASE}/`));
  const res = prev ? await api("PATCH", `/v1/convai/tools/${prev.id}`, { tool_config: cfg }) : await api("POST", "/v1/convai/tools", { tool_config: cfg });
  console.log(`${prev ? "updated" : "created"} ${cfg.name} → ${res.id ?? prev?.id}`);
}
console.log("Done. Attach the 13 tools to the agent in the ElevenLabs dashboard (docs/ELEVENLABS_FINAL_SETUP.md).");
