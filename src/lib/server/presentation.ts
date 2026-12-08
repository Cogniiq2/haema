import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface PresentationConfig {
  attendees: string[];
  presentationDate: string;
  presenter: { name: string; role: string; website: string };
}
const FALLBACK: PresentationConfig = {
  attendees: [], presentationDate: "10.12.2026",
  presenter: { name: "Lazar Popovic", role: "Founder · Cogniiq", website: "cogniiq.de" },
};

/** Server-side only. Read per request so names can be corrected without a rebuild:
 *  DEMO_ATTENDEES="Name A|Name B" overrides config/presentation.json. */
export function presentationConfig(): PresentationConfig {
  let cfg = FALLBACK;
  try {
    cfg = { ...FALLBACK, ...JSON.parse(readFileSync(process.env.PRESENTATION_CONFIG_PATH || join(process.cwd(), "config", "presentation.json"), "utf8")) };
  } catch { /* fall back to defaults */ }
  const env = process.env.DEMO_ATTENDEES;
  if (env) cfg = { ...cfg, attendees: env.split("|").map((s) => s.trim()).filter(Boolean) };
  if (process.env.DEMO_PRESENTATION_DATE) cfg = { ...cfg, presentationDate: process.env.DEMO_PRESENTATION_DATE };
  return cfg;
}
