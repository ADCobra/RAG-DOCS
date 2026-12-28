#!/bin/bash
# Starts the whole app at http://localhost:3000. Press Ctrl+C to stop it.
# Without keys in genai/.env, the AI replies are placeholders and nothing is kept.
set -euo pipefail
cd "$(dirname "$0")"
WEB=3000 API=5055 AI=8011 DB=27099 SQL=55433 CACHE=56380 QUEUE=56723

in_use() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
if in_use $WEB; then
  echo "Port $WEB is already in use. If the app is already running, open http://localhost:$WEB"
  exit 1
fi
for port in $API $AI $DB $SQL $CACHE $QUEUE; do
  # Right after Ctrl+C, the databases need a few seconds to close.
  for _ in $(seq 30); do in_use $port || break; sleep 0.5; done
  if in_use $port; then echo "Port $port is used by another program."; exit 1; fi
done

# Homebrew and Debian keep PostgreSQL's programs outside the usual path.
for folder in /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin /usr/lib/postgresql/*/bin; do
  if [ -d "$folder" ]; then PATH="$PATH:$folder"; fi
done
has_key() { grep -qE "^$1=.+" genai/.env 2>/dev/null; }
mkdir -p .local
[ -s .local/secret ] || (umask 077 && openssl rand -hex 32 >.local/secret)
export API_TOKEN
API_TOKEN=$(openssl rand -hex 16)

echo "Getting ready. This takes a minute or two the first time."
(cd genai && uv sync --locked --quiet)
[ -d backend/node_modules ] || (cd backend && npm ci --silent)
[ -d frontend/node_modules ] || (cd frontend && npm ci --silent)
(cd backend && npm run build --silent)
(cd frontend && BACKEND_URL=http://localhost:$API NEXT_TELEMETRY_DISABLED=1 npm run build >../.local/build.log 2>&1) ||
  { cat .local/build.log; exit 1; }
rm -rf frontend/.next/standalone/.next/static frontend/.next/standalone/public
cp -R frontend/.next/static frontend/.next/standalone/.next/
cp -R frontend/public frontend/.next/standalone/

trap 'trap - EXIT; kill $(jobs -p) 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM

REAL=
if has_key PINECONE_API_KEY && has_key GOOGLE_API_KEY && command -v mongod >/dev/null; then
  echo "Using the real AI."
  REAL=1
  mkdir -p .local/db
  mongod --dbpath .local/db --port $DB --bind_ip 127.0.0.1 --quiet >.local/db.log 2>&1 &
else
  echo "Using placeholder AI replies: real ones need both keys in genai/.env, and MongoDB installed."
  (cd backend && exec node -e '
    require("mongodb-memory-server").MongoMemoryServer.create({ instance: { port: Number(process.argv[1]) } });
    setInterval(() => {}, 1e6);' $DB) >.local/db.log 2>&1 &
fi

wait_for() { # a port to open, for up to 60 seconds
  for _ in $(seq 120); do
    if nc -z 127.0.0.1 "$1" 2>/dev/null; then return; fi
    sleep 0.5
  done
  echo "Something did not start. The logs are in the .local folder."
  exit 1
}

# The next three are optional. Homebrew has them all.
if command -v postgres >/dev/null; then
  SQL_DATA=$PWD/.local/sql
  # Placeholder contracts are gone after a restart, so their clauses have to go too.
  [ "$REAL" ] || { SQL_DATA=$PWD/.local/sql-placeholder && rm -rf "$SQL_DATA"; }
  # On a Mac, PostgreSQL refuses to start with some language settings.
  [ -s "$SQL_DATA/PG_VERSION" ] || LC_ALL=C initdb -D "$SQL_DATA" -U fineprint -A trust -E UTF8 --no-locale >.local/sql.log
  LC_ALL=C postgres -D "$SQL_DATA" -p $SQL -c listen_addresses=127.0.0.1 -c unix_socket_directories= >>.local/sql.log 2>&1 &
  wait_for $SQL
  export DATABASE_URL=postgresql://fineprint@127.0.0.1:$SQL/postgres
else
  echo "PostgreSQL is not installed, so a file takes its place. To add it: brew install postgresql@18"
  export DATABASE_URL=sqlite:///$PWD/.local/clauses.db
  [ "$REAL" ] || rm -f .local/clauses.db
fi
if command -v redis-server >/dev/null && command -v lavinmq >/dev/null; then
  redis-server --port $CACHE --bind 127.0.0.1 --save "" >.local/cache.log 2>&1 &
  # Speaks the same protocol as RabbitMQ and is much smaller.
  lavinmq -D .local/queue -b 127.0.0.1 -p $QUEUE --http-port=-1 --mqtt-port=-1 --metrics-http-port=-1 \
    --control-unix-path="$(mktemp -d)/queue.sock" >.local/queue.log 2>&1 &
  wait_for $CACHE
  wait_for $QUEUE
  export REDIS_URL=redis://127.0.0.1:$CACHE RABBITMQ_URL=amqp://guest:guest@127.0.0.1:$QUEUE
else
  unset REDIS_URL RABBITMQ_URL
  echo "Reviews run without live progress. To add it: brew install redis lavinmq"
fi

if [ "$REAL" ]; then
  (cd genai && .venv/bin/alembic upgrade head && exec .venv/bin/uvicorn app.main:app --port $AI) >.local/ai.log 2>&1 &
else
  (cd genai && exec .venv/bin/python -m demo.serve $AI) >.local/ai.log 2>&1 &
fi
if [ "${REDIS_URL:-}" ]; then
  if [ "$REAL" ]; then worker=app.worker; else worker="demo.serve worker"; fi
  # shellcheck disable=SC2086
  (cd genai && exec .venv/bin/python -m $worker) >.local/worker.log 2>&1 &
fi
wait_for $DB
wait_for $AI
(cd backend && PORT=$API MONGO_URL=mongodb://127.0.0.1:$DB/rag-docs FASTAPI_URL=http://127.0.0.1:$AI \
  FASTAPI_KEY=$API_TOKEN JWT_SECRET=$(cat ../.local/secret) exec node dist/index.js) >.local/api.log 2>&1 &
wait_for $API
(cd frontend && HOSTNAME=127.0.0.1 PORT=$WEB exec node .next/standalone/server.js) >.local/web.log 2>&1 &
wait_for $WEB

echo "Ready: http://localhost:$WEB"
wait
