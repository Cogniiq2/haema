# Deployment: private access through a named Cloudflare Tunnel

Status: **prepared, not deployed.** No tunnel, DNS record or server was created during development.
There is no private URL yet. The steps below are for Lazar's Mac; each one is yours to authorise.

## Architecture

```
Attendee browser ──https──▶ Cloudflare edge ──tunnel──▶ cloudflared (Mac) ──▶ 127.0.0.1:3000 (Next.js + SQLite file)
ElevenLabs tools  ──https──▶        "                       "                     "   /api/tools/*  (bearer token)
```

- One Node process, one SQLite file (`data/haema-demo.db`). Not suitable for Vercel/Workers.
- The app listens on 127.0.0.1 only. Nothing else on the Mac is published.
- Four separate credentials: attendee code, presenter code, tool token, session secret.
- Do **not** put Cloudflare Access (or any other login page) in front of the hostname. The app has its
  own login, and ElevenLabs must reach `/api/tools/*` without an interactive login.

## Hostname

Suggested: `haema-demo.cogniiq.de`. Availability could **not** be verified from the development
environment (no external DNS there). Check before use:

```bash
dig +short haema-demo.cogniiq.de
```

No output means no record exists. Also look at the DNS list of `cogniiq.de` in the Cloudflare dashboard.
The route command below refuses to overwrite an existing record, so it cannot damage one.

## One-time setup

```bash
brew install cloudflared
```

```bash
cloudflared tunnel login
```

```bash
cloudflared tunnel create haema-demo
```

```bash
cloudflared tunnel route dns haema-demo haema-demo.cogniiq.de
```

This creates one new tunnel and one new CNAME. It changes no existing tunnel, Worker or record.
Named tunnels are part of Cloudflare's free plan.

Then in the project:

```bash
npm ci
```

```bash
npm run setup
```

Add to `.env.local`:

```
HAEMA_DEMO_BASE_URL=https://haema-demo.cogniiq.de
CLOUDFLARE_TUNNEL_NAME=haema-demo
```

## Start, check, stop

```bash
npm run demo
```

The script validates Node and `.env.local`, builds if needed, starts the app, checks login, privacy,
token rejection and the database through a tool endpoint, starts the tunnel and repeats the checks
against the public address. It prints no secret and never resets data. On macOS it also runs
`caffeinate` so the Mac does not sleep while the app runs.

```bash
bash scripts/stop.sh
```

Logs: `data/run/app.log`, `data/run/tunnel.log`.

Then open `<public address>/admin`, sign in with the presenter code and press "Verbindungen prüfen".

## Test from outside (required, localhost proves nothing about attendees)

From a phone on mobile data, not on your Wi-Fi:

1. Open the public address: login page appears, no names visible.
2. Wrong code is rejected; attendee code opens the presentation.
3. `/admin` with the attendee code is refused.
4. "Live-Demonstration starten" → "Gespräch starten" → microphone prompt appears (needs https).
5. Dashboard shows "Verbunden" and updates.

## Data: persistence, backup, reset

| Action | How | Effect |
|---|---|---|
| Restart | `stop.sh` / `npm run demo` | Data unchanged. The file is reused. |
| Backup | `/admin` → "Datenbank sichern" | Consistent copy in `data/backups/`. Never downloadable. |
| Manual backup | Stop the app, copy `data/haema-demo.db` | |
| Restore | Stop the app, replace `data/haema-demo.db` with a backup, delete `-wal`/`-shm` files next to it | |
| Reset | `/admin` → type `ZURÜCKSETZEN` | Restores the seed. Refused during a conversation or within 20 s of a tool call. Check evidence is kept. |

There is no automatic reset, not on restart and not on deploy.

## Local use on the Mac

`http://localhost:3000` works in Chrome and Edge. Safari does not store the secure session cookie on
plain-http localhost, so use the https address in Safari.

## Operating rules for the meeting

- Mac on power, lid open, Wi-Fi or cable stable, "Do Not Disturb" on.
- Start at least 30 minutes before. Do not update macOS, Node or dependencies that day.
- If the Mac is the single point of failure you are not comfortable with: an isolated container on an
  existing Hetzner server is the alternative (`Dockerfile` is included but was not built or tested).
  That needs your explicit approval and is not prepared beyond the Dockerfile.
