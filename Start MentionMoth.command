#!/bin/zsh -l
# Double-click to start MentionMoth, then open it in your browser.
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
  echo "Already running — opening http://localhost:3737/app"
  open "http://localhost:3737/app"; exit 0
fi
# Postgres runs in Docker (docker-compose.yml). Skip if DATABASE_URL points somewhere else.
if [[ -z "$DATABASE_URL" ]]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "Docker isn't installed. Install Docker Desktop (https://www.docker.com/products/docker-desktop/) and try again."
    read -k1 "?Press any key to close…"; exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "Starting Docker Desktop…"
    open -a Docker
    for i in {1..60}; do docker info >/dev/null 2>&1 && break; sleep 2; done
    docker info >/dev/null 2>&1 || { echo "Docker didn't start."; read -k1 "?Press any key to close…"; exit 1; }
  fi
  echo "Starting Postgres…"
  docker compose up -d --wait || { read -k1 "?Postgres failed to start — press any key to close…"; exit 1; }
fi
if [[ ! -d node_modules/next ]]; then
  echo "Installing dependencies (first run, takes a minute)…"
  npm install --no-audit --no-fund || { read -k1 "?npm install failed — press any key to close…"; exit 1; }
fi
# Your old SQLite data is imported into Postgres automatically on first start.
[[ -z "$SQLITE_PATH" && -f ../ai-question-tracker/data/tracker.db && ! -f data/tracker.db ]] && export SQLITE_PATH="$PWD/../ai-question-tracker/data/tracker.db"
(for i in {1..90}; do curl -s -o /dev/null http://localhost:3737/api/health && break; sleep 1; done; open "http://localhost:3737/app") &
echo "Starting MentionMoth in development mode (hot reload). Close this window or press Ctrl+C to stop."
exec npm run dev
