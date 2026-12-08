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
| `HAEMA_TOOL_TOKEN` | Value of one ElevenLabs workspace secret (`Bearer <token>`), referenced by all 13 tools |
| ElevenLabs API key | `.env.local` → `ELEVENLABS_API_KEY`. Needs access to Agents/Conversational AI: signed URLs **and** reading conversations (the readiness gate verifies real conversations through it) |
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

The workspace currently allows 4 simultaneous conversations (burst 12, read on 08.12.2026), shared with
every other Cogniiq agent in the workspace. The website allows **2** parallel conversations by default
(`HAEMA_MAX_CONCURRENT_CONVERSATIONS`) and reserves the slot before it requests a signed URL, so
simultaneous clicks cannot overshoot. A third attendee sees "Alle Leitungen sind gerade belegt".
Raise it to 3 only if no other agent in the workspace takes calls during the meeting.

Do not enable "zero retention" (or anything that stops conversations from being stored) on this agent:
the readiness gate asks ElevenLabs for the conversation to prove a real voice booking happened.

## 2. Secret

Create one workspace secret, e.g. `haema_demo_tool_auth`, whose value is the word `Bearer`, a space,
and the value of `HAEMA_TOOL_TOKEN`. (The backend also accepts the bare token, so a secret without the
prefix works too.) Note its **secret id**; the import package references it as `HAEMA_TOOL_SECRET_ID`.
The token itself never appears in a tool definition, in Git or in a generated file.

## 3. The 13 tools

Every tool is a **webhook** tool with exactly these settings (all generated into
`integrations/elevenlabs/server-tools.json` → `tools[].elevenlabs_tool_config`):

| Field (`tool_config`) | Value | Reason |
|---|---|---|
| `type` | `webhook` | |
| `name` | tool name, exactly | Part of the URL and of the system prompt |
| `api_schema.url` | `<HAEMA_DEMO_BASE_URL>/api/tools/<name>` | |
| `api_schema.method` | `POST` | The API default is GET; must be set |
| `api_schema.content_type` | `application/json` | |
| `api_schema.request_headers.Authorization` | `{ "secret_id": "<HAEMA_TOOL_SECRET_ID>" }` | Token only via workspace secret |
| `api_schema.request_body_schema` | object, properties as in the reference | POST requires a body schema |
| `response_timeout_secs` | `20` (allowed 5–300) | Server answers in < 50 ms; leaves room for the tunnel |
| `execution_mode` | `immediate` | The result is needed before the agent speaks |
| `tool_error_handling_mode` | `passthrough` | Default `auto` hides webhook errors from the agent; with passthrough it sees `UNAUTHORIZED`/`INTERNAL_ERROR` and follows the recovery rules in the prompt |
| `interruption_mode` | `disable_during_tool` for `confirm_action`, `allow` for all others | The caller cannot interrupt a commit |

`get_current_datetime` · `get_centers` · `verify_donor` · `register_new_donor` · `check_availability` ·
`find_alternative_slots` · `get_donor_appointments` · `prepare_booking` · `prepare_reschedule` ·
`prepare_cancellation` · `confirm_action` · `get_transaction_status` · `request_medical_callback`

### The one setting that must not be wrong: `conversation_id`

**All 13 tools** send a body property `conversation_id` defined as

```json
"conversation_id": { "type": "string", "dynamic_variable": "system__conversation_id" }
```

with no `description`. (The API allows exactly one value source per property: `description` = the
model writes it, `dynamic_variable` = the platform fills it. Having both is rejected.) In the dashboard
editor this is value type **Dynamic variable** → `system__conversation_id`, never "LLM prompt".

Nine tools require it (verification, pending actions and registrations are bound to it). The four
read-only tools receive it too and ignore it; this also gives them a non-empty body schema and makes
`HAEMA_REQUIRE_BROWSER_CONVERSATION` apply to every call.

### `register_new_donor` takes no personal data

Its only property is `conversation_id`. The server generates donor number, a fictional profile name and
a fictional date of birth and returns them (`donor_number`, `birth_date_de`), and the agent reads them
back as the caller's fictional credentials. The prompt forbids asking for names, birth dates or contact
details. Anything the model sends anyway is ignored and never stored (`tests/backend.test.ts`).

### Import package (no typing, no token on disk)

```bash
HAEMA_DEMO_BASE_URL=https://haema-demo.cogniiq.de HAEMA_TOOL_SECRET_ID=<secret id> node scripts/provision-agent.mjs
```

validates the 13 configs (POST, body schema, secret header, dynamic variable, no unresolved
placeholders) and writes `integrations/elevenlabs/generated/tools.import.json`: 13 bodies for
`POST /v1/convai/tools`, each `{ "tool_config": … }`. Without `HAEMA_TOOL_SECRET_ID` the header keeps
the placeholder `<HAEMA_TOOL_SECRET_ID>`.

```bash
node scripts/provision-agent.mjs --apply-tools
```

creates the 13 tools (or updates tools with the same name whose URL already points at this origin)
via `POST /v1/convai/tools` / `PATCH /v1/convai/tools/{id}`. **Run it only with your explicit decision.**
It was never executed from the development environment. It touches tools only: no agent, voice or
subscription. Attaching the tools to the agent stays manual. Afterwards open one tool in the dashboard
and check the header and the `conversation_id` mapping.

### What was verified, and against what

The official documentation sites (elevenlabs.io, api.elevenlabs.io) were not reachable from the
development environment. The configuration was therefore checked against the **official
`@elevenlabs/elevenlabs-js` SDK 2.82.0**, whose types are generated from the ElevenLabs OpenAPI spec,
and against the ElevenLabs connector's live tool schema:

| Checked | Source |
|---|---|
| `POST v1/convai/tools` with `{ tool_config }`; `PATCH v1/convai/tools/{id}`; `v1/convai/secrets` | SDK client |
| Webhook fields, enums for `execution_mode`, `tool_error_handling_mode`, `interruption_mode`; deprecated `disable_interruptions` / `force_pre_tool_speech` not used | SDK types |
| `response_timeout_secs` integer 5–300; name pattern `^[a-zA-Z0-9_-]{1,64}$`; POST needs `request_body_schema` | Connector schema |
| Header value as `{ secret_id }`; literal property value sources mutually exclusive | SDK types + connector schema |
| `GET v1/convai/conversations/{id}` returns `agent_id`, `status` (used by the readiness gate) | SDK types |

`tests/contracts.test.ts` enforces all of these rules on the 13 generated configs.

**Not confirmable from those sources:** the exact name `system__conversation_id`. The SDK names other
system variables (`system__time`, `system__call_duration_secs`) with the same prefix, and the variable
was specified for this project, but please confirm it once in the dashboard's dynamic-variable dropdown.
If the dashboard offers a different spelling, change only the generator (`scripts/build-tool-contracts.ts`)
and run `npm run contracts:build`.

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
| Echtes Sprachgespräch hat einen Termin gespeichert | A conversation started on this website committed a booking/reschedule/cancellation **and** ElevenLabs confirmed via `GET /v1/convai/conversations/{id}` that this conversation exists and belongs to `HAEMA_DEMO_AGENT_ID` |

The last line cannot be produced by configuration, tests or `curl`: a scripted call under a
browser-reported id stays "candidate" and is rejected by ElevenLabs. The evidence is bound to the
configured agent ID; changing the agent makes it unverified again. That is the release criterion.

## 5. First real test (5 minutes)

1. `/demo` → "Gespräch starten" → allow microphone.
2. "Ich würde gerne am Montag nach der Arbeit Plasma spenden, am liebsten am Markt."
3. Expect: nothing free at Markt → agent asks to look elsewhere → Gohlis 16:30 / Connewitz 17:15.
4. Choose Gohlis, verify with donor number 1001 and birth date 14.03.1990, say yes.
   (Attendees use the fictional credentials shown on their own screen.)
5. The appointment appears on the right within about 2 seconds: "Neuer Termin eingetragen".
6. "Could we continue in English? I'd like to move my appointment to Tuesday afternoon." → Markt 14:15 → yes.
7. The same appointment moves: "Termin verschoben".

If a tool fails, open the conversation in the ElevenLabs dashboard and compare the request with the
example for that tool in `docs/ELEVENLABS_TOOLS_REFERENCE.md`.

| Symptom | Likely cause |
|---|---|
| Tool returns 401 | Header not set to the secret, or the secret value is not the token (with or without "Bearer ") |
| Readiness stays "warten auf Bestätigung" | API key may not read conversations, or the agent does not store conversations |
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
| Original `haema-donor-service-demo-v1.zip` (11 knowledge-base documents, behavioral prompt) | **Open dependency.** Not in the repository, the container or the connected Google Drive (searched 08.12.2026). Nothing was reconciled or invented. When provided: keep its verified Haema facts, bilingual behavior, medical boundaries and first-time donor flow; adapt every tool reference to the 13 contracts here; drop Supabase/PostgreSQL/n8n parts. Its older prompt will not match these tools as is. |
| Supabase / PostgreSQL / n8n | Not used. SQLite inside the app; ElevenLabs calls the app directly. |
| `register_new_donor` | Takes no personal data. Server-generated donor number, profile name and fictional birth date. |
| Two-step writes | Every change is `prepare_*` followed by `confirm_action`. There is no direct "book" tool. |
| Medical callback | Stores a category only. No free text. Nobody is notified. |
| Demo rules | One appointment per donor per day, first-time donors book an Ersttermin, rescheduling keeps the donation type, age 18 to 100. These are rules of the synthetic backend, not statements about Haema's operations. |
| Existing agent `agent_5601m98zyczhfmns9jq9qt5fgkwd` | Seen as blank on 08.12.2026 (default prompt, no tools). Left untouched. You may configure it or create a new one. |
