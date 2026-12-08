#!/usr/bin/env node
// Writes .env.local with fresh random secrets. Never overwrites an existing file.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
if (existsSync(".env.local")) { console.error(".env.local already exists – not overwritten."); process.exit(1); }
const r = (n) => randomBytes(n).toString("base64url");
const words = () => `${r(3)}-${r(3)}-${r(3)}`;
const env = {
  SESSION_SECRET: r(48), DEMO_ACCESS_PASSWORD: words(), DEMO_ADMIN_PASSWORD: words(), HAEMA_TOOL_TOKEN: r(36),
  ELEVENLABS_API_KEY: "", HAEMA_DEMO_AGENT_ID: "", HAEMA_DEMO_BASE_URL: "", CLOUDFLARE_TUNNEL_NAME: "", HAEMA_DB_PATH: "./data/haema-demo.db",
};
writeFileSync(".env.local", Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
console.log("Created .env.local (mode 600) with random secrets.\nThe attendee and presenter access codes are in that file (DEMO_ACCESS_PASSWORD, DEMO_ADMIN_PASSWORD).\nAdd ELEVENLABS_API_KEY, HAEMA_DEMO_AGENT_ID, HAEMA_DEMO_BASE_URL and CLOUDFLARE_TUNNEL_NAME by hand when available.");
