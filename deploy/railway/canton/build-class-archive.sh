#!/bin/bash
# Runs once while the image is built: start Canton against a throwaway
# database, then stop it and keep the list of classes it loaded
# (/opt/canton/classes.jsa). With it, a sleeping ledger wakes in roughly two
# thirds of the time. If anything here fails the image is still good; Canton
# just starts without the archive.
set -uo pipefail
archive=/opt/canton/classes.jsa
log=/tmp/class-archive.log
export POSTGRES_PASSWORD=build-only PGDATA=/tmp/class-archive-pgdata
export LEDGER_JWKS_URL=http://127.0.0.1:9/none   # loads the token-checking code; nothing is fetched
export CANTON_CLASS_ARCHIVE_DUMP="$archive"

bash /entrypoint.sh > "$log" 2>&1 &
entrypoint=$!
for _ in $(seq 1 240); do
  grep -q "Canton sandbox is ready" "$log" && break
  kill -0 "$entrypoint" 2>/dev/null || break
  sleep 1
done
if grep -q "Canton sandbox is ready" "$log"; then
  # Touch the HTTP API so its classes are in the archive too.
  for path in /livez /readyz /v2/state/ledger-end /v2/packages; do
    (exec 3<>/dev/tcp/127.0.0.1/7575 && printf 'GET %s HTTP/1.0\r\n\r\n' "$path" >&3 && cat <&3 >/dev/null) 2>/dev/null || true
  done
else
  echo "Canton did not start during the build:"; tail -20 "$log"
fi
# The JVM writes the archive as it exits.
pkill -TERM java
for _ in $(seq 1 120); do pgrep java >/dev/null || break; sleep 1; done
wait || true
rm -rf "$PGDATA" "$log"
if [ -s "$archive" ]; then
  echo "class archive: $(du -h "$archive" | cut -f1)"
else
  echo "no class archive was written; Canton will start without it"
fi
exit 0
