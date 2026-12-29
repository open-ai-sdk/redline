#!/bin/sh
# Runs the live PostgreSQL 17 server suite against a disposable container, with the same role split
# as deploy/compose.yaml. Fails if the database is unavailable or the suite did not execute.
# Requires docker and blood on PATH.
set -eu

ROOT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$ROOT_DIR"

IMAGE=$(sed -n 's/^ *image: \(postgres:17@sha256:[0-9a-f]*\)$/\1/p' deploy/compose.yaml | head -n 1)
[ -n "$IMAGE" ] || { echo "test-live-db: no pinned postgres:17 image in deploy/compose.yaml" >&2; exit 1; }

NAME="redline-live-db-$$"
OWNER_PW=$(openssl rand -hex 16)
APP_PW=$(openssl rand -hex 16)
LOG=$(mktemp)
cleanup() {
    docker rm -f -v "$NAME" >/dev/null 2>&1 || true
    rm -f "$LOG"
}
trap cleanup EXIT INT TERM

docker run -d --name "$NAME" -p 127.0.0.1::5432 \
    -e POSTGRES_USER=redline -e POSTGRES_DB=redline_test -e POSTGRES_PASSWORD="$OWNER_PW" \
    -v "$ROOT_DIR/deploy/db:/roles:ro" "$IMAGE" >/dev/null

# The image restarts PostgreSQL once during initialization; only the final server listens on TCP.
i=0
until docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U redline -d redline_test; do
    i=$((i + 1))
    [ "$i" -lt 60 ] || { echo "test-live-db: PostgreSQL did not become ready" >&2; exit 1; }
    sleep 1
done

apply_roles() {
    docker exec -e APP_PW="$APP_PW" -e PGPASSWORD="$OWNER_PW" -e PGHOST=127.0.0.1 -e PGUSER=redline \
        -e PGDATABASE=redline_test -e APP_PASSWORD_FILE=/tmp/app_pw "$NAME" \
        sh -c 'umask 077; printf %s "$APP_PW" > /tmp/app_pw && sh /roles/apply-roles.sh'
}
apply_roles
apply_roles # must be idempotent

PORT=$(docker port "$NAME" 5432/tcp | head -n 1 | sed 's/.*://')
set +e
REDLINE_REQUIRE_LIVE_DB=1 BLOOD_NO_VERDICT_CACHE=1 \
REDLINE_TEST_OWNER_DATABASE_URL="postgres://redline:$OWNER_PW@127.0.0.1:$PORT/redline_test?sslmode=disable" \
REDLINE_TEST_DATABASE_URL="postgres://redline_app:$APP_PW@127.0.0.1:$PORT/redline_test?sslmode=disable" \
    blood test --release -k "live PostgreSQL 17 suite" --show-output >"$LOG" 2>&1
status=$?
set -e
cat "$LOG"
[ "$status" -eq 0 ] || exit "$status"
# The suite result alone cannot distinguish "ran" from "skipped".
grep -q "live-suite: completed" "$LOG" || {
    echo "test-live-db: the live suite did not report completion" >&2
    exit 1
}
