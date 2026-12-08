#!/usr/bin/env bash
# Starts the Haema demonstration on this machine and verifies it.
#
#   npm run demo                 start app (+ named Cloudflare Tunnel if configured), run checks
#   npm run demo -- --rebuild    force a fresh production build first
#   bash scripts/stop.sh         stop everything this script started
#
# The script contains no secrets and prints none. It reads .env.local.
# It NEVER resets the demo data: the SQLite file is reused as it is.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-3000}"
RUN_DIR="data/run"; mkdir -p "$RUN_DIR"
say()  { printf '%s\n' "$*"; }
ok()   { printf '  \033[32mOK\033[0m    %s\n' "$*"; }
warn() { printf '  \033[33mNOTE\033[0m  %s\n' "$*"; }
die()  { printf '  \033[31mFAIL\033[0m  %s\n' "$*" >&2; exit 1; }

say "1/6 Runtime"
command -v node >/dev/null || die "Node.js is not installed. Install Node 22 (see .nvmrc)."
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)' \
  || die "Node $(node -v) is too old. Node 22.13 or newer is required (built-in SQLite)."
ok "Node $(node -v)"

say "2/6 Configuration (.env.local)"
[ -f .env.local ] || die ".env.local is missing. Run: npm run setup"
# Read a value without ever echoing it.
val() { grep -E "^$1=" .env.local | tail -n1 | cut -d= -f2- | sed -e 's/[[:space:]]*#.*$//' -e 's/^"//' -e 's/"$//' || true; }
need() { local v; v="$(val "$1")"; [ "${#v}" -ge "$2" ] || die "$1 is missing or shorter than $2 characters."; ok "$1 set"; }
need SESSION_SECRET 24
need DEMO_ACCESS_PASSWORD 8
need DEMO_ADMIN_PASSWORD 8
need HAEMA_TOOL_TOKEN 24
[ "$(val DEMO_ACCESS_PASSWORD)" != "$(val DEMO_ADMIN_PASSWORD)" ] || die "DEMO_ACCESS_PASSWORD and DEMO_ADMIN_PASSWORD must differ."
BASE_URL="$(val HAEMA_DEMO_BASE_URL)"; BASE_URL="${BASE_URL%/}"
TUNNEL="$(val CLOUDFLARE_TUNNEL_NAME)"
TOKEN="$(val HAEMA_TOOL_TOKEN)"
DB_PATH="$(val HAEMA_DB_PATH)"; DB_PATH="${DB_PATH:-./data/haema-demo.db}"
[ -n "$(val ELEVENLABS_API_KEY)" ] && [ -n "$(val HAEMA_DEMO_AGENT_ID)" ] && ok "ElevenLabs agent ID and API key set (validity is checked in /admin)" \
  || warn "ElevenLabs agent ID or API key not set: the voice assistant will show 'noch nicht verbunden'."
[ -n "$BASE_URL" ] && ok "Public address: $BASE_URL" || warn "HAEMA_DEMO_BASE_URL not set: local use only."

say "3/6 Build"
[ -d node_modules ] || { say "  installing dependencies …"; npm ci --no-audit --no-fund >/dev/null; }
if [ "${1:-}" = "--rebuild" ] || [ ! -f .next/BUILD_ID ] || [ -n "$(find src config package.json next.config.mjs -newer .next/BUILD_ID -print -quit 2>/dev/null)" ]; then
  say "  building …"; npm run -s build >"$RUN_DIR/build.log" 2>&1 || die "Build failed. See $RUN_DIR/build.log"
fi
ok "Production build $(cat .next/BUILD_ID)"

say "4/6 Application"
if [ -f "$RUN_DIR/app.pid" ] && kill -0 "$(cat "$RUN_DIR/app.pid")" 2>/dev/null; then
  ok "Already running (PID $(cat "$RUN_DIR/app.pid"))"
else
  [ -f "$DB_PATH" ] && ok "Existing database is reused: $DB_PATH" || warn "No database yet: the synthetic dataset is created once at $DB_PATH"
  # Bound to 127.0.0.1: reachable only from this machine and through the tunnel.
  NODE_ENV=production NODE_OPTIONS=--disable-warning=ExperimentalWarning nohup node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT" >"$RUN_DIR/app.log" 2>&1 &
  echo $! >"$RUN_DIR/app.pid"
  # macOS: keep the machine awake for as long as the app runs.
  command -v caffeinate >/dev/null && { caffeinate -dimsu -w "$(cat "$RUN_DIR/app.pid")" & echo $! >"$RUN_DIR/caffeinate.pid"; ok "Sleep prevention active (caffeinate)"; } || true
fi
LOCAL="http://127.0.0.1:$PORT"
for i in $(seq 1 40); do curl -fsS -o /dev/null "$LOCAL/api/health" 2>/dev/null && break; sleep 0.5; [ "$i" = 40 ] && die "The app did not start. See $RUN_DIR/app.log"; done
ok "Listening on $LOCAL"

say "5/6 Local checks"
code() { curl -s -o /dev/null -w '%{http_code}' "$@" || true; }
[ "$(code "$LOCAL/login")" = 200 ] && ok "Login page" || die "Login page does not answer 200"
[ "$(code "$LOCAL/demo")" = 307 ] && ok "Pages are private (redirect to login)" || die "/demo is reachable without login"
[ "$(code -X POST "$LOCAL/api/tools/get_current_datetime")" = 401 ] && ok "Tool endpoints reject calls without token" || die "Tool endpoint did not answer 401 without token"
curl -fsS -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"center":"leipzig-markt","date":"2099-01-01","donation_type":"plasma"}' \
  "$LOCAL/api/tools/check_availability" 2>/dev/null | grep -q '"ok":true' && ok "Database answers through the tool endpoint" || die "Database check through the tool endpoint failed"
[ -f "$DB_PATH" ] && ok "Database file present: $DB_PATH ($(du -h "$DB_PATH" | cut -f1))" || die "Database file missing"

say "6/6 Tunnel"
if [ -z "$TUNNEL" ]; then
  warn "CLOUDFLARE_TUNNEL_NAME not set: no tunnel started. See docs/DEPLOYMENT.md."
elif ! command -v cloudflared >/dev/null; then
  warn "cloudflared is not installed: brew install cloudflared"
else
  if [ -f "$RUN_DIR/tunnel.pid" ] && kill -0 "$(cat "$RUN_DIR/tunnel.pid")" 2>/dev/null; then ok "Tunnel already running"; else
    CFG="$(val CLOUDFLARED_CONFIG)"; CFG="${CFG/#\~/$HOME}"; CFG="${CFG:-$HOME/.cloudflared/$TUNNEL.yml}"
    if [ -f "$CFG" ]; then
      # Config file pins hostname → 127.0.0.1:$PORT and answers 404 for anything else.
      grep -q "127.0.0.1:$PORT" "$CFG" || die "$CFG does not route to 127.0.0.1:$PORT. Fix the ingress service or PORT."
      ok "Tunnel config: $CFG"
      nohup cloudflared tunnel --no-autoupdate --config "$CFG" run "$TUNNEL" >"$RUN_DIR/tunnel.log" 2>&1 &
    else
      warn "No tunnel config at $CFG: using --url (see deploy/cloudflared/haema-demo.yml.example)"
      nohup cloudflared tunnel --no-autoupdate run --url "$LOCAL" "$TUNNEL" >"$RUN_DIR/tunnel.log" 2>&1 &
    fi
    echo $! >"$RUN_DIR/tunnel.pid"
  fi
  if [ -n "$BASE_URL" ]; then
    for i in $(seq 1 30); do [ "$(code "$BASE_URL/api/health")" = 200 ] && break; sleep 1; done
    [ "$(code "$BASE_URL/api/health")" = 200 ] && ok "Public address answers: $BASE_URL" || die "Public address does not answer. See $RUN_DIR/tunnel.log"
    [ "$(code "$BASE_URL/demo")" = 307 ] && ok "Public pages are private" || die "$BASE_URL/demo is reachable without login"
    [ "$(code -X POST "$BASE_URL/api/tools/get_current_datetime")" = 401 ] && ok "Public tool endpoint rejects calls without token" || die "Public tool endpoint did not answer 401 without token"
    [ "$(code -X POST -H "Authorization: Bearer $TOKEN" "$BASE_URL/api/tools/get_current_datetime")" = 200 ] && ok "Public tool endpoint accepts the token (no interactive login in the way)" || die "Public tool endpoint did not accept the token"
  fi
fi

say ""
say "Running.  Local: $LOCAL   ${BASE_URL:+Public: $BASE_URL}"
say "Command center: ${BASE_URL:-$LOCAL}/admin  → 'Verbindungen prüfen'"
say "Stop with: bash scripts/stop.sh     Logs: $RUN_DIR/"
say "Keep this Mac powered, online and with the lid open for the whole meeting."
