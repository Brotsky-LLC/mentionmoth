#!/bin/zsh -l
# Double-click to start the AI Question Tracker, then open it in your browser.
cd "${0:A:h}"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js isn't installed (or isn't on PATH). Install Node 22.13+ (e.g. 'brew install node') and try again."
  read -k1 "?Press any key to close…"; exit 1
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
NODE_MINOR=$(node -p 'process.versions.node.split(".")[1]')
if (( NODE_MAJOR < 22 || (NODE_MAJOR == 22 && NODE_MINOR < 13) )); then
  echo "Node $(node -v) found — this app needs Node 22.13 or newer."
  read -k1 "?Press any key to close…"; exit 1
fi
if lsof -iTCP:3737 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Already running — opening http://127.0.0.1:3737"
  open "http://127.0.0.1:3737"; exit 0
fi
if [[ ! -f dist/index.html ]]; then
  echo "Building the web app (first run)…"
  npm install --no-audit --no-fund && npm run build || { read -k1 "?Build failed — press any key to close…"; exit 1; }
fi
(sleep 1.5; open "http://127.0.0.1:3737") &
echo "Starting AI Question Tracker (Node $(node -v)). Close this window or press Ctrl+C to stop."
echo "Tip: Settings → Start at login keeps it running in the background instead."
exec node --no-warnings=ExperimentalWarning server.js
