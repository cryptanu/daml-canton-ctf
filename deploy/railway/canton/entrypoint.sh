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
  # A safety net for moving an existing database into this service where the
  # host offers no volume backups: LEDGER_SAFETY_COPY=1 keeps a copy beside it
  # before Postgres first opens it, and LEDGER_SAFETY_COPY=remove deletes it.
  copy="${PGDATA}.before-move"
  case "${LEDGER_SAFETY_COPY:-}" in
    1)
      if [ -d "$PGDATA" ] && [ ! -e "$copy" ]; then
        echo "copying the database to ${copy} before first use"
        rm -rf "${copy}.tmp"
        cp -a "$PGDATA" "${copy}.tmp"
        mv "${copy}.tmp" "$copy"
      fi ;;
    remove) rm -rf "$copy" "${copy}.tmp" ;;
  esac
  export POSTGRES_HOST=127.0.0.1
  docker-entrypoint.sh postgres -c listen_addresses=127.0.0.1 -p "$POSTGRES_PORT" \
    -c shared_buffers=32MB &
  pg_pid=$!
fi

# Canton checks who is calling its ledger API by the tokens the backend signs.
# Without this, anything that can reach the API can act as any party.
auth_args=()
if [ -n "${LEDGER_JWKS_URL:-}" ]; then
  cat > /tmp/ledger-auth.conf <<EOF
canton.participants.sandbox.ledger-api {
  auth-services = [{
    type = jwt-jwks
    url = "${LEDGER_JWKS_URL}"
    target-audience = "${LEDGER_AUDIENCE:-damlnaut}"
  }]
  # Canton refuses tokens that stay valid longer than this. A guest's sign-in
  # lasts 8 hours (server/guestOidc.ts), so the two must match.
  max-token-lifetime = ${LEDGER_MAX_TOKEN_LIFETIME:-8h}
}
EOF
  auth_args=(--config /tmp/ledger-auth.conf)
elif [ -n "${RAILWAY_ENVIRONMENT_ID:-}" ] && [ "${LEDGER_AUTH:-}" != off ]; then
  echo "set LEDGER_JWKS_URL to the backend's /oidc/jwks address (or LEDGER_AUTH=off to run an open ledger)" >&2
  exit 1
else
  echo "WARNING: LEDGER_JWKS_URL is not set; the ledger API accepts calls from anyone who can reach it" >&2
fi

# Start fast, because every wake from sleep is a cold start: skip the slow
# optimising compiler, and reuse the class archive made when the image was
# built (build-class-archive.sh). The JVM ignores an archive it cannot use.
JAVA_OPTS="${JAVA_OPTS:-} -XX:TieredStopAtLevel=1"
if [ -n "${CANTON_CLASS_ARCHIVE_DUMP:-}" ]; then
  JAVA_OPTS="$JAVA_OPTS -XX:ArchiveClassesAtExit=${CANTON_CLASS_ARCHIVE_DUMP}"
elif [ -s /opt/canton/classes.jsa ] && [ "${CANTON_CLASS_ARCHIVE:-}" != off ]; then
  JAVA_OPTS="$JAVA_OPTS -XX:SharedArchiveFile=/opt/canton/classes.jsa -Xlog:cds=off -Xlog:cds+dynamic=off"
fi
export JAVA_OPTS

echo "waiting for postgres at ${POSTGRES_HOST}:${POSTGRES_PORT}"
for _ in $(seq 1 180); do
  pg_isready -q -h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" && break
  sleep 1
done

# setsid: the launcher script does not forward signals to the JVM, so give it
# its own process group and signal the whole group.
setsid /opt/canton/bin/canton sandbox --config /config/storage.conf "${auth_args[@]}" --json-api-port 7575 \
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
