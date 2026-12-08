# Cogniiq × Haema: private demonstration

Private, synthetic concept demonstration: a personalised executive presentation, a custom voice-assistant
interface (ElevenLabs Agents) and a live appointment workspace backed by an isolated SQLite database.

**Not** an official Haema product, not connected to any productive system, synthetic data only.
No Supabase, no n8n, no external database. The application is self-contained.

| Document | For |
|---|---|
| `docs/RELEASE_REPORT.md` | What is verified, what is blocked, release gate |
| `docs/ELEVENLABS_FINAL_SETUP.md` | Configuring the agent so it matches the backend |
| `docs/ELEVENLABS_TOOLS_REFERENCE.md` | The 13 tools with verified examples (generated) |
| `integrations/elevenlabs/server-tools.json` | The same contract, machine-readable (generated) |
| `docs/DEPLOYMENT.md` | Named Cloudflare Tunnel, start/stop, backup, reset |
| `docs/REHEARSAL.md` | The rehearsal run and what counts as passed |
| `docs/TEAMS_PRESENTATION.md` | Teams audio, attendee access, fallback plans |

## Architecture

| Part | Implementation |
|---|---|
| Web app | Next.js 15 (App Router), React 19, TypeScript strict, plain CSS design system, self-hosted fonts |
| Database | SQLite through Node's built-in `node:sqlite` (WAL, `synchronous=FULL`), one file at `HAEMA_DB_PATH` |
| Agent tools | 13 webhook endpoints `POST /api/tools/<name>`, `Authorization: Bearer $HAEMA_TOOL_TOKEN` |
| Dashboard | `GET /api/dashboard` (read-only projection of committed rows), polled every 2 s |
| Voice | `@elevenlabs/react` 1.26, custom interface; signed URL issued server-side by `POST /api/voice/signed-url` |
| Access | Access code → HMAC-signed HttpOnly session cookie. Roles: attendee (`viewer`) and presenter (`admin`) |

SQLite needs **one long-running Node process with a persistent disk**. Not suitable for Vercel or Workers.

## Routes

| Route | Who | What |
|---|---|---|
| `/login` | public | Access code. No names, no content. |
| `/` | attendee, presenter | Personalised presentation |
| `/demo` | attendee, presenter | Voice assistant and live appointment overview. Attendees see their own test profile; the presenter gets the notes drawer (Shift+P). |
| `/admin` | presenter only | Command center: readiness, scenario guide, test profiles, checklist, backup, reset |
| `/api/tools/*` | bearer token | The 13 agent tools |
| `/api/health` | public | Liveness only |

## Safeguards

Database level: capacity triggers (`SLOT_FULL`), unique index "one active appointment per donor per day",
`CHECK (is_synthetic = 1)`, donor numbers must match `DEMO-%`, no contact or health columns.

Service level: verification bound to the conversation (30 min, lockout after 5 failures) · two-step
`prepare_*` → `confirm_action` (5 min) · idempotent confirmation and `Idempotency-Key` · `get_transaction_status`
for timeout recovery · identical answer for missing and foreign appointments · spoken names are never stored
(voice registrations get a generated alias) · medical callbacks store a category only.

The scheduling rules are demonstration rules of this synthetic backend, not Haema's operational rules.

## Run

```bash
npm ci
```

```bash
npm run setup
```

```bash
npm run demo
```

`npm run setup` writes `.env.local` with random secrets (the two access codes are in that file).
`npm run demo` validates, builds, starts, checks and, if configured, runs the tunnel. Stop with
`bash scripts/stop.sh`. Details in `docs/DEPLOYMENT.md`.

`npm run dev` works without configuration (development-only codes `demo` / `admin`). In production the app
fails closed without `SESSION_SECRET` and `DEMO_ACCESS_PASSWORD`.

Attendee names: `config/presentation.json` or `DEMO_ATTENDEES="A|B|C"`, then restart.

## Test data

| Profiles | Numbers | Use |
|---|---|---|
| Presenter | DEMO-1001 to 1004 | No appointments at start. Main scenario. Shown only in `/admin` and the presenter drawer. |
| Attendees | DEMO-1101 to 1106 | One plasma appointment each. Assigned one per browser at login. |
| Background | DEMO-2001 to 2018 | Fill the calendar |
| Voice registrations | DEMO-3001 and up | Created by `register_new_donor`, removed by reset |

Calendar: weekdays 09.12. to 18.12.2026, three Leipzig centers, plasma / Vollblut / Ersttermin.
Pinned: Mon 14.12. Markt has no plasma slot from 16:00, Gohlis 16:30 and Connewitz 17:15 are free;
Tue 15.12. Markt 14:15 is free.

## Tests

```bash
npm test
```

33 integration tests: backend rules, concurrency, isolation, replay, synthetic registration, readiness integrity, conversation limit, and the contract file against the code and the official ElevenLabs webhook schema rules.

```bash
npm run typecheck
```

```bash
BASE_URL=http://localhost:3100 HAEMA_E2E_CONFIRM_TEST_DB=1 HAEMA_TOOL_TOKEN=… SESSION_SECRET=… npm run test:e2e
```

72 browser and HTTP checks against a **separate test server**: its own `HAEMA_DB_PATH` (never
`data/haema-demo.db`), a port other than 3000, access codes `view-pass` / `admin-pass`, no ElevenLabs
credentials. The suite refuses to run against port 3000, a non-local URL, or without
`HAEMA_E2E_CONFIRM_TEST_DB=1`. Needs Playwright.

```bash
npm run contracts:build
```

Regenerates the contract JSON and the tool reference after any backend change.
