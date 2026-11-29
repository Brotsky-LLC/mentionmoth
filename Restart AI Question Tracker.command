#!/bin/zsh -l
# Double-click after updating the app: stops the running tracker (port 3737) and starts the new version.
cd "${0:A:h}"
PIDS=$(lsof -tiTCP:3737 -sTCP:LISTEN 2>/dev/null)
if [[ -n "$PIDS" ]]; then
  echo "Stopping the running tracker (pid $PIDS)…"
  kill $PIDS 2>/dev/null
  for i in {1..20}; do lsof -iTCP:3737 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 0.25; done
fi
exec "./Start AI Question Tracker.command"
