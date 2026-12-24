#!/bin/bash
# Start the Canton sandbox, with an embedded Postgres unless POSTGRES_HOST
# points at an external one.
set -euo pipefail
: "${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}"
pg_pid=""

if [ -z "${POSTGRES_HOST:-}" ]; then
  # Without a volume the ledger would vanish every time the service sleeps.
  if [ -n "${RAILWAY_ENVIRONMENT_ID:-}" ] && [ "${RAILWAY_VOLUME_MOUNT_PATH:-}" != /var/lib/postgresql/data ]; then
    echo "embedded Postgres needs a volume mounted at /var/lib/postgresql/data (or set POSTGRES_HOST)" >&2
    exit 1
  fi
  export POSTGRES_HOST=127.0.0.1
  docker-entrypoint.sh postgres -c listen_addresses=127.0.0.1 -p "$POSTGRES_PORT" \
    -c shared_buffers=32MB &
  pg_pid=$!
fi

echo "waiting for postgres at ${POSTGRES_HOST}:${POSTGRES_PORT}"
for _ in $(seq 1 180); do
  pg_isready -q -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" && break
  sleep 1
done

# setsid: the launcher script does not forward signals to the JVM, so give it
# its own process group and signal the whole group.
setsid /opt/canton/bin/canton sandbox --config /config/storage.conf --json-api-port 7575 \
  --log-file-appender off --log-level-stdout "${CANTON_LOG_LEVEL:-INFO}" &
canton_pid=$!

# Stop Canton first, then Postgres, so the database closes cleanly.
stop() {
  trap '' TERM INT
  kill -TERM -- "-$canton_pid" 2>/dev/null || true
  for _ in $(seq 1 40); do
    kill -0 -- "-$canton_pid" 2>/dev/null || break
    sleep 0.2
  done
  if [ -n "$pg_pid" ]; then
    kill -INT "$pg_pid" 2>/dev/null || true
    wait "$pg_pid" 2>/dev/null || true
  fi
}
trap 'stop; exit 0' TERM INT

# If either process dies, take the container down so Railway restarts it.
code=0
wait -n || code=$?
echo "a process exited (code ${code}); shutting down" >&2
stop
exit 1
