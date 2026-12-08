#!/usr/bin/env bash
# Stops what scripts/start.sh started. Demo data stays on disk untouched.
set -uo pipefail
cd "$(dirname "$0")/.."
for name in tunnel caffeinate app; do
  f="data/run/$name.pid"
  if [ -f "$f" ]; then
    pid="$(cat "$f")"
    if kill -0 "$pid" 2>/dev/null; then
      pkill -TERM -P "$pid" 2>/dev/null; kill -TERM "$pid" 2>/dev/null
      for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$pid" 2>/dev/null || break; sleep 0.3; done
      kill -0 "$pid" 2>/dev/null && kill -KILL "$pid" 2>/dev/null
      echo "stopped $name (PID $pid)"
    fi
    rm -f "$f"
  fi
done
echo "Done. The database file was not changed."
