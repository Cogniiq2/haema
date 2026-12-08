# ElevenLabs: final agent setup (for Lazar)

The website and backend are finished. The agent is yours to create and configure. Nothing in the
ElevenLabs workspace was created, changed or published during development. This document is the
complete list of what the agent needs so that it matches the backend exactly.

- Machine-readable contract: `integrations/elevenlabs/server-tools.json`
- Per-tool reference with verified request/response examples: `docs/ELEVENLABS_TOOLS_REFERENCE.md`
- System prompt: `integrations/elevenlabs/system_prompt.md`
- First message: `integrations/elevenlabs/first_message.txt`

Both contract files are generated from the running code (`npm run contracts:build`) and checked by
`tests/contracts.test.ts`. If they ever disagree with the backend, `npm test` fails.

## 0. Before you start

You need the public address of the demo (see `docs/DEPLOYMENT.md`) because every tool URL contains it.
A temporary address would force you to edit 13 tools again, so set up the named tunnel first.

Values you need at hand (from `.env.local` on the demo machine, never from chat or Git):

| Value | Where it goes |
|---|---|
| `HAEMA_DEMO_BASE_URL` | Prefix of all 13 tool URLs |
| `HAEMA_TOOL_TOKEN` | ElevenLabs secret, used in the `Authorization` header of all 13 tools |
| ElevenLabs API key | `.env.local` → `ELEVENLABS_API_KEY` |
| Agent ID (`agent_…`) | `.env.local` → `HAEMA_DEMO_AGENT_ID` |

## 1. Agent

| Setting | Value | Why |
|---|---|---|
| Name | e.g. "Haema Demo · Digitaler Spenderservice" | |
| Default language | German | Conversation starts in German |
| Additional language | English | Required for "Could we continue in English?" |
| System tool "Language detection" | On | Lets the agent switch language mid-conversation |
| First message | Content of `first_message.txt` | |
| System prompt | Content of `system_prompt.md`, unchanged | Written against the tool contract below |
| LLM | A model with reliable tool calling; temperature 0 to 0.3 | 13 tools with a two-step confirmation. Small "flash" models skip steps more often. Decide after rehearsal, not before. |
| Voice | A voice that speaks German and English well, with a multilingual/flash v2.5 TTS model | Language switch must not change the perceived person |
| Max conversation duration | 10 minutes | Cost and concurrency guard |
| Authentication | **Enable** (signed URL required) | The website requests a signed URL server-side. Without this, anyone with the agent ID could talk to the agent. |
| Allowlist | Host of `HAEMA_DEMO_BASE_URL` | Second guard |
| Client overrides (prompt, first message, voice) | Off | The website sends none |
| Knowledge base | Optional. Only verified material. | The original curated knowledge base was not available during development. Do not add unverified addresses or opening hours: the prompt tells the agent to say it has no such information. |

The workspace currently allows 4 simultaneous conversations (burst 12, read on 08.12.2026). The website
refuses a 4th parallel conversation on its own (`HAEMA_MAX_CONCURRENT_CONVERSATIONS=3`).

## 2. Secret

Create one workspace secret, e.g. `haema_demo_tool_token`, with the value of `HAEMA_TOOL_TOKEN`.

## 3. The 13 tools

Every tool is a **webhook** tool:

- Method `POST`
- URL `<HAEMA_DEMO_BASE_URL>/api/tools/<tool name>`
- Header `Authorization` = `Bearer <secret>`
- Header `Content-Type` = `application/json`
- Response timeout 20 seconds
- Body parameters exactly as listed in `docs/ELEVENLABS_TOOLS_REFERENCE.md`

Use the tool names exactly as written. They are part of the URL and of the system prompt.

`get_current_datetime` · `get_centers` · `verify_donor` · `register_new_donor` · `check_availability` ·
`find_alternative_slots` · `get_donor_appointments` · `prepare_booking` · `prepare_reschedule` ·
`prepare_cancellation` · `confirm_action` · `get_transaction_status` · `request_medical_callback`

### The one setting that must not be wrong: `conversation_id`

Nine tools take a body parameter `conversation_id`. In the tool editor set its value type to
**Dynamic variable** and choose `system__conversation_id`. Do **not** leave it as "LLM prompt".

Reason: verification, pending actions and registrations are bound to this id. Filled by the platform,
a caller cannot talk the model into using another conversation's id. Filled by the model, that
guarantee is gone. The two read-only tools `check_availability` / `find_alternative_slots` and the two
context tools take no conversation id.

### Faster than typing: generated payloads

```bash
node scripts/provision-agent.mjs
```

writes `integrations/elevenlabs/generated/tools.import.json` (13 `tool_config` payloads with your real
base URL; the token stays a placeholder and is not written to disk). Requires `HAEMA_DEMO_BASE_URL` and
`HAEMA_TOOL_TOKEN` in the environment.

```bash
node scripts/provision-agent.mjs --apply-tools
```

creates or updates the 13 tools in the workspace through the ElevenLabs API. It touches tools only:
no agent, voice or subscription. This path was **not** run against the live API during development,
so review the generated file first, and check one tool in the dashboard afterwards
(especially the `conversation_id` dynamic variable and the header). Attaching the tools to the agent
remains a manual step.

## 4. Connect the website

In `.env.local` on the demo machine:

```
ELEVENLABS_API_KEY=…
HAEMA_DEMO_AGENT_ID=agent_…
```

Restart (`bash scripts/stop.sh`, then `npm run demo`). Open `/admin` and press **Verbindungen prüfen**.

| Readiness line | Meaning when "Bereit" |
|---|---|
| Gesprächsautorisierung (Signed URL) | ElevenLabs accepted key and agent ID and issued a signed URL |
| Öffentliche HTTPS-Adresse erreichbar | The server reached itself through the public address |
| Webhook-Authentifizierung | Through the public address: accepted with token, rejected without |
| Werkzeugaufruf aus echtem Sprachgespräch | A tool call arrived for a conversation id that this website's browser session reported |
| Termin per Sprachgespräch gespeichert | Such a conversation committed a booking, reschedule or cancellation |

The last two lines cannot be produced by configuration or by `curl`. They turn to "Bereit" only after a
real conversation on the website. That is the release criterion.

## 5. First real test (5 minutes)

1. `/demo` → "Gespräch starten" → allow microphone.
2. "Ich würde gerne am Montag nach der Arbeit Plasma spenden, am liebsten am Markt."
3. Expect: nothing free at Markt → agent asks to look elsewhere → Gohlis 16:30 / Connewitz 17:15.
4. Choose Gohlis, verify with donor number 1001 and birth date 14.03.1990, say yes.
5. The appointment appears on the right within about 2 seconds: "Neuer Termin eingetragen".
6. "Could we continue in English? I'd like to move my appointment to Tuesday afternoon." → Markt 14:15 → yes.
7. The same appointment moves: "Termin verschoben".

If a tool fails, open the conversation in the ElevenLabs dashboard and compare the request with the
example for that tool in `docs/ELEVENLABS_TOOLS_REFERENCE.md`.

| Symptom | Likely cause |
|---|---|
| Tool returns 401 | Header missing, secret value wrong, or "Bearer " prefix missing |
| `INVALID_CONVERSATION` | `conversation_id` not mapped to the dynamic variable |
| `NOT_VERIFIED` right after verifying | `conversation_id` is model-generated and changes between calls |
| Tool not reachable | Tunnel down, or something (e.g. Cloudflare Access) demands a login in front of `/api/tools/*` |
| Agent claims a booking that is not on the dashboard | Prompt not applied, or model too weak for the two-step flow |
| Website: "Spenderservice nicht erreichbar" | API key or agent ID wrong (see `/admin`), or agent authentication/allowlist excludes the host |

## 6. Optional hardening after a successful rehearsal

`HAEMA_REQUIRE_BROWSER_CONVERSATION=1` makes the backend reject tool calls for conversations that were
not started on the demo website (HTTP 403). The "Test agent" button inside the ElevenLabs dashboard then
no longer reaches the backend. Leave it off until three rehearsals have passed, then decide.

## 7. Differences you should know about

| Topic | State |
|---|---|
| Original `haema-donor-service-demo-v1.zip` (prompt, knowledge base, tests) | Never available to the repository. Nothing could be reconciled. The 13 contracts here were implemented independently and are the only valid ones. An older prompt will not match them. |
| Supabase / PostgreSQL / n8n | Not used. SQLite inside the app; ElevenLabs calls the app directly. |
| `register_new_donor` | Takes `birth_date` and an optional `first_name`. No last name, no contact data. The spoken name is not stored; the profile gets a generated alias. |
| Two-step writes | Every change is `prepare_*` followed by `confirm_action`. There is no direct "book" tool. |
| Medical callback | Stores a category only. No free text. Nobody is notified. |
| Demo rules | One appointment per donor per day, first-time donors book an Ersttermin, rescheduling keeps the donation type, age 18 to 100. These are rules of the synthetic backend, not statements about Haema's operations. |
| Existing agent `agent_5601m98zyczhfmns9jq9qt5fgkwd` | Seen as blank on 08.12.2026 (default prompt, no tools). Left untouched. You may configure it or create a new one. |
