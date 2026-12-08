# Release report

State of branch `claude/modest-noether-c2xbom` on 08.12.2026, two days before the presentation,
after the final release corrections (readiness integrity, synthetic-only registration, verified
ElevenLabs schema, conversation limit, named-tunnel configuration).

## Release gate

**GO: BACKEND AND WEBSITE READY, AGENT CONNECTION PENDING**

Not "GO: PRIVATE LIVE SYNTHETIC DEMONSTRATION": no real ElevenLabs conversation has committed an
appointment yet, there is no deployed private URL, and no rehearsal has taken place. The command center
shows the moment this changes ("Echtes Sprachgespräch hat einen Termin gespeichert: Bereit"), and it
can only change after ElevenLabs itself confirms the conversation for the configured agent.

This is a readiness statement for a private synthetic demonstration. It is not an approval for
processing real donor data or for any healthcare use.

## 1. Implemented and verified

Verified in the development environment (Linux container, headless Chromium, localhost).

| Area | Evidence |
|---|---|
| 13 tool endpoints, business rules, transactions | `npm test`: 33/33 |
| Voice readiness gate cannot be satisfied by tests or scripts: green only after `GET /v1/convai/conversations/{id}` returns the configured `agent_id`; wrong agent, 404, no credentials, agent changed → not green | unit test with injected responses; e2e: scripted booking under a browser-reported id stays "not tested" |
| e2e refuses to run against port 3000, a non-local URL, or without explicit test-DB confirmation | run without the flag exits 2 |
| `register_new_donor` accepts no personal data; server generates number, alias, fictional birth date; supplied names, dates, phone, e-mail never stored | unit test (full dump search) |
| Attendee profile assignment HMAC-signed; editing the cookie cannot reveal another profile | scripted browser check (unsigned and re-indexed cookies → no profile) |
| Conversation limit: slot reserved before the signed URL is issued, each browser counted once, cancelled starts release their slot; connecting conversations block a reset | unit test |
| 13 `tool_config` objects satisfy the official webhook schema rules (SDK 2.82.0) | `tests/contracts.test.ts` |
| Capacity under real parallel HTTP requests | e2e: exactly one of two simultaneous confirmations wins |
| No duplicate or overlapping appointments; failed reschedule keeps the original | backend tests |
| Idempotent confirmation, `Idempotency-Key`, status after lost response | backend tests |
| Cancellation releases the place once, only after commit; replay does not cancel a later booking | new test |
| Cross-session isolation: read, prepare, confirm and status of another conversation are refused | 2 new tests |
| Spoken names, birth dates and contacts never reach the database | test (full dump search) |
| Six attendee profiles, each with its own appointment; two attendees competing for one slot | new test |
| Restart keeps data; reset restores fixtures and keeps check evidence | new test |
| Contract file equals implementation; every example reproduced | `tests/contracts.test.ts` |
| All 13 documented routes over HTTP; 401 / 400 / 404 at transport level | e2e |
| Pinned fixtures Mon 14.12. and Tue 15.12. | backend tests, e2e, `/admin` |
| Dashboard shows committed booking / reschedule / cancellation | e2e: 1.8 s / 1.1 s / 2.0 s after commit (2 s polling) |
| Nothing shown before commit; duplicate webhook causes no second notification | e2e |
| Stale-data banner, last state kept, recovery without duplicate notifications | e2e |
| Private access: all pages and APIs behind login; forged cookie rejected | e2e |
| Attendee role: own test profile only, no presenter notes, no `/admin`, no readiness, no backup | e2e |
| Second attendee browser receives a different profile | e2e |
| Database, env and config files are not downloadable | e2e |
| No secrets, attendee names or test credentials in client bundles; no names on the login page | e2e |
| Readiness panel does not turn green from configuration or simulated evidence | e2e |
| Reset: admin only, typed confirmation, refused during activity | e2e |
| Voice UI without agent: honest state, restart control available, no fake session | e2e |
| Layout without horizontal overflow at 1920×1080, 1440×900, 1366×768, 1280×720, 1024×768, 768, 390 | scripted measurement and screenshots |
| Voice controls and appointment data visible together at the four desktop sizes | screenshots |
| Reduced motion renders complete pages | screenshots |
| Startup and stop scripts (without tunnel) | run in the container |
| Typecheck and production build | pass |

## 2. Implemented but not tested

| Item | Why untested |
|---|---|
| Connected voice states (connected, listening, speaking, muted, interrupted) | Need a live agent. Code uses the SDK's status, mode and mute hooks only. |
| Sculpture reacting to real microphone and agent audio | Needs a live conversation |
| 20 s connecting timeout, cancel while connecting | Needs a live signed URL |
| Microphone / speaker selection, volume during a call | Needs real devices and a live call |
| Conversation id reported by the SDK (`getId`) reaching the evidence log, and ElevenLabs confirming it | Mechanism tested with synthetic ids and injected API responses; real id needs a live call |
| "Verbindungen prüfen" against ElevenLabs and a public address | No credentials, no public address |
| Concurrency guard (2 parallel conversations by default) with live calls | Logic unit-tested; live behavior needs several real conversations |
| `system__conversation_id` spelling | Not confirmable from reachable official sources; confirm in the dashboard dropdown |
| `cloudflared ... ingress validate`, config-file start | `cloudflared` not available in the container |
| `HAEMA_REQUIRE_BROWSER_CONVERSATION=1` | Off by default; needs a live conversation |
| Tunnel part of `scripts/start.sh` | `cloudflared` not available in the container |
| `caffeinate`, Safari, real macOS | No Mac attached |
| `scripts/provision-agent.mjs --apply-tools` | Would create resources in the ElevenLabs workspace; not authorised |
| Dockerfile | Not built |
| Screen readers | Not tested. Semantic roles and labels are in place. |
| Performance on the presentation Mac and through Teams | Container measurements only; not evidence for the Mac |

## 3. Blocked by ElevenLabs configuration

Agent creation and configuration (yours by decision; provisioning not executed, needs your explicit authorisation) · real conversation in German · switch to English
with context kept · real tool calls with the platform-filled conversation id · the 17-step end-to-end
scenario · audio tests · three consecutive rehearsals.

## 4. Blocked by hosting authorisation

Named tunnel and DNS record for the demo hostname · the private URL · external access test · attendee
access test from another network. Hostname availability could not be checked from here.

## 5. Blocked by missing credentials

ElevenLabs API key and final agent ID on the demo machine · Cloudflare login on the Mac.
Nothing else: all other secrets are generated locally by `npm run setup`.

## 6. Blocked by user approval

Using Hetzner instead of the Mac · running `--apply-tools` · enabling the browser-conversation
requirement · any knowledge-base content about Haema (addresses, opening hours, language requirements).

## 7. Not supported

| Item | Reason |
|---|---|
| "Thinking" indicator | The SDK exposes no reliable signal; none is shown |
| Live "searching" animation on the dashboard | Read tools emit no events; only committed changes are shown |
| Invitation links with embedded access | Would put a long-lived secret in a URL. Access code is shared separately instead. |
| Per-attendee login accounts | One shared attendee code plus a per-browser test profile. Enough for three known attendees. |
| Reconciliation with the original ZIP (11 KB documents, behavioral prompt) | **Open dependency**: not found in the repository, container or connected Google Drive. Nothing invented. |
| Haema addresses, opening hours, centre counts, language requirements | No verified source available; omitted, and the agent is told to say it has no such information |
| Fixture mode / simulated conversations | Deliberately absent: nothing on screen may look like a conversation result without one |

## Security review

| Check | Result |
|---|---|
| Secrets in Git, client bundle or logs | None. `.env.local` ignored; signed URLs and tokens are never logged; setup no longer prints access codes. |
| API key and agent ID | Server-side only. Browser cannot choose an agent. |
| Signed-URL endpoint | Session required, same-origin, 6/min rate limit, concurrency guard, no-store |
| Tool endpoints | Bearer token (constant-time compare), 240/min, 8 KB limit, no cookie accepted. In ElevenLabs the token lives only in a workspace secret referenced by `secret_id`. |
| Conversation identifier | Platform-filled dynamic variable. All state is keyed by it. Optional enforcement against conversations not started on the site. |
| Roles | Attendee and presenter codes are separate; admin routes and admin APIs checked in middleware |
| Reset | Admin, typed phrase, blocked during activity, never automatic |
| Files | Database, backups, env and config not served |
| Headers | CSP, HSTS, noindex, frame denial, restrictive permissions policy |
| Personal data | Schema has no contact or health fields; registration takes no personal input; callbacks store a category |
| Readiness evidence | Voice gate requires ElevenLabs confirmation bound to the agent ID; tests use separate databases |
| Network binding | `start.sh` binds to 127.0.0.1 |

Known limits, accepted for a private demo: rate limiter and conversation registry are in memory
(single process) · one shared attendee code · the tool token is a static bearer token, not a signed
request · an attendee who learns another attendee's fictional donor number and birth date by voice can
verify as that profile (all data fictional) · a returning-donor caller may still speak real data; the
agent is instructed to refuse and not repeat it, but speech cannot be prevented technically.

## Remaining visual and functional limitations

- At 1280 × 720 the voice sculpture is small (about 160 px) because onboarding text, phrases and test
  profile share the column. Readable, but 1440 × 900 or larger looks better when sharing.
- Phone layout works but is a fallback; the experience is designed for desktop.
- The command center is functional rather than cinematic by intent.
- The agent's quality (tool discipline, language switch) depends on the model and voice you choose and
  is unknown until the first rehearsal.
- The Mac is a single point of failure for hosting.

## Lazar: do these things

1. **Check the hostname** `haema-demo.cogniiq.de` is free, then create the named tunnel, DNS route and
   `~/.cloudflared/haema-demo.yml` (`docs/DEPLOYMENT.md`).
2. On the Mac: `npm ci`, `npm run setup`, add `HAEMA_DEMO_BASE_URL` and `CLOUDFLARE_TUNNEL_NAME`,
   `npm run demo`. All lines must be OK.
3. **Create and configure the agent** following `docs/ELEVENLABS_FINAL_SETUP.md`: one workspace secret
   (`Bearer <token>`), then the 13 tools from the validated import package
   (`node scripts/provision-agent.mjs`). `conversation_id` is mapped to `system__conversation_id` on all 13.
4. Put API key and agent ID into `.env.local`, restart, press "Verbindungen prüfen" in `/admin`.
5. Run the first real conversation, then "Verbindungen prüfen". The gate moves only when "Echtes
   Sprachgespräch hat einen Termin gespeichert" shows "Bereit · Von ElevenLabs bestätigt".
6. Rehearse three clean runs (`docs/REHEARSAL.md`), the last one inside a real Teams call with computer
   sound shared. Record one run as the fallback video.
7. Test the attendee path from a phone on mobile data with the attendee code.
8. Decide on the day: Mac on power, reset the dataset, send link and code separately.
