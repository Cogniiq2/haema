#!/usr/bin/env node
// Writes .env.local with fresh random secrets. Never overwrites an existing file.
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
if (existsSync(".env.local")) { console.error(".env.local already exists – not overwritten."); process.exit(1); }
const r = (n) => randomBytes(n).toString("base64url");
const words = () => `${r(3)}-${r(3)}-${r(3)}`;
const env = { SESSION_SECRET: r(48), DEMO_ACCESS_PASSWORD: words(), DEMO_ADMIN_PASSWORD: words(), HAEMA_TOOL_TOKEN: r(36),
  ELEVENLABS_API_KEY: "", HAEMA_DEMO_AGENT_ID: "agent_5601m98zyczhfmns9jq9qt5fgkwd", HAEMA_DB_PATH: "./data/haema-demo.db", DEMO_ORIGIN_HOSTNAME: "", HAEMA_DEMO_BASE_URL: "" };
writeFileSync(".env.local", Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n") + "\n", { mode: 0o600 });
console.log("Created .env.local (mode 600).\n  Access password: " + env.DEMO_ACCESS_PASSWORD + "\n  Admin password:  " + env.DEMO_ADMIN_PASSWORD + "\nAdd ELEVENLABS_API_KEY, DEMO_ORIGIN_HOSTNAME and HAEMA_DEMO_BASE_URL by hand.");
