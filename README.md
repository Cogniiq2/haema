# Cogniiq × Haema — private demonstration

Private, synthetic concept demonstration: a personalised executive presentation, a custom voice-assistant
interface (ElevenLabs Agents) and a live appointment workspace backed by an isolated SQLite database.

**Not** an official Haema product, not connected to any productive system, synthetic data only.
No Supabase, no n8n, no external database: the application is fully self-contained.

## Architecture

| Part | Implementation |
| --- | --- |
| Web app | Next.js 15 (App Router), React 19, TypeScript strict, plain CSS design system, self-hosted Geist + Newsreader |
| Database | SQLite through Node's built-in `node:sqlite` (WAL, `synchronous=FULL`), one file at `HAEMA_DB_PATH` |
| Agent tools | 13 webhook endpoints `POST /api/tools/<name>`, `Authorization: Bearer $HAEMA_TOOL_TOKEN` |
| Dashboard | `GET /api/dashboard` (read-only projection), polled every 2 s by the live workspace |
| Voice | `@elevenlabs/react` 1.26; signed URL minted server-side by `POST /api/voice/signed-url` |
| Access | Password login → HMAC-signed HttpOnly session cookie; separate admin password for `/admin` |

SQLite needs **one long-running Node process with a persistent disk**. It is not suitable for serverless or
ephemeral hosts (Vercel, Cloudflare Workers, Render free tier): data would be lost between invocations.

### Safeguards enforced by the database itself
- Capacity: `BEFORE INSERT/UPDATE` triggers abort with `SLOT_FULL`.
- No duplicate/overlapping appointments: unique partial index (one active appointment per donor per day).
- Synthetic data only: `CHECK (is_synthetic = 1)`, donor numbers must match `DEMO-%`, no contact or health columns.
- Rescheduling is a single `UPDATE` of the same row inside `BEGIN IMMEDIATE` + savepoint: it moves or nothing changes.

### Safeguards in the service layer
Conversation-bound verification with expiry and lockout · two-step `prepare_*` → `confirm_action` with 5-minute
expiry · idempotent replay of confirmations and `Idempotency-Key` support · `get_transaction_status` for timeout
recovery · ownership checks that do not reveal whether a foreign appointment exists.

## Routes
`/` presentation · `/demo` live workspace (Shift+P opens the presenter notes) · `/admin` status + dataset reset · `/login`

## Run locally
```bash
npm ci
npm run setup      # creates .env.local with random secrets and prints the two passwords
npm run build
npm start          # http://localhost:3000
```
`npm run dev` works without any configuration (development-only passwords `demo` / `admin`).
In production the app fails closed: without `SESSION_SECRET` and `DEMO_ACCESS_PASSWORD` nobody can log in.

Attendee names: edit `config/presentation.json` or set `DEMO_ATTENDEES="A|B|C"` and restart. No rebuild needed.

## Connect the voice agent
1. Expose the app over HTTPS (see Deployment) and set `HAEMA_DEMO_BASE_URL`, `DEMO_ORIGIN_HOSTNAME`.
2. Put `ELEVENLABS_API_KEY` into `.env.local` (server-side only).
3. `npm run provision:agent -- --dry-run` to inspect, then `npm run provision:agent` to create the 13 tools and
   set prompt + first message on the agent. (Alternative: configure the agent through the ElevenLabs dashboard
   from `elevenlabs/system_prompt.md` and `elevenlabs/tools.json`.)
4. In the ElevenLabs dashboard: enable authentication (signed URLs), add English as additional language with
   language detection, choose voice and LLM, add the site hostname to the allowlist.
5. Restart the app and run the manual voice checklist in `docs/REHEARSAL.md`.

## Deployment
**A · Presenter machine + Cloudflare Tunnel (no cost, recommended for the meeting).**
The site runs on `http://localhost:3000` on the presenting MacBook (microphone works on localhost; the UI does not
depend on the tunnel). Only the agent's webhooks travel through the tunnel:
```bash
cloudflared tunnel --url http://localhost:3000     # prints an https://….trycloudflare.com URL
```
Use that URL as `HAEMA_DEMO_BASE_URL`. A quick-tunnel URL changes on every start, so re-run
`npm run provision:agent` after restarting it, or create a named tunnel on a Cogniiq subdomain for a stable URL.
Everything behind the URL is still protected (session cookie or bearer token).

**B · Any existing server with Docker and a volume.**
```bash
docker build -t haema-demo .
docker run -d --name haema-demo -p 127.0.0.1:3310:3000 -v haema-demo-data:/data --env-file .env.production haema-demo
```
Put it behind the existing HTTPS reverse proxy on its own hostname. Rollback: `docker stop haema-demo`.

## Tests
```bash
npm test                 # 20 backend integration tests (in-memory + file databases)
npm run typecheck
# end-to-end (needs a running server with the passwords view-pass / admin-pass and Playwright available):
BASE_URL=http://localhost:3100 HAEMA_TOOL_TOKEN=… SESSION_SECRET=… npm run test:e2e
```
