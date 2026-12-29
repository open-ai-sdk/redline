#!/bin/sh
# End-to-end smoke of the Compose stack in an isolated project: real PostgreSQL, Caddy TLS, the built
# web client, and the CLI running in a clean client container. Uses synthetic data only and removes
# everything it created. GitHub is not contacted; decoration is covered by the live database suite.
#
# Source build (default):   sh scripts/smoke-stack.sh
# Published artifacts:      REDLINE_SERVER_IMAGE=...@sha256:... REDLINE_WEB_IMAGE=...@sha256:... \
#                           REDLINE_CLI_BIN=/path/to/linux/redline sh scripts/smoke-stack.sh --release
# Options via environment:
#   SMOKE_REPORT=file       write the list of verified steps (never contains secrets)
#   SMOKE_BACKUP_CHECK=1    also run scripts/backup.sh and scripts/restore-check.sh on the smoke data
set -eu

ROOT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$ROOT_DIR"

RELEASE=0
[ "${1:-}" = "--release" ] && RELEASE=1

PROJECT="redline-smoke-$$"
WORK=$(mktemp -d)
CLIENT="$PROJECT-client"
REPORT="${SMOKE_REPORT:-$WORK/report.txt}"
: >"$REPORT"

export REDLINE_SECRETS_DIR="$WORK/secrets"
export REDLINE_DOMAIN=redline.test
export REDLINE_HTTPS_PORT="${SMOKE_PORT:-18443}"
export REDLINE_BIND_ADDR=127.0.0.1
export REDLINE_GITHUB_APP_ID=
ORIGIN="https://$REDLINE_DOMAIN:$REDLINE_HTTPS_PORT"

compose() {
    if [ "$RELEASE" -eq 1 ]; then
        docker compose -p "$PROJECT" -f deploy/compose.yaml -f deploy/compose.release.yaml "$@"
    else
        docker compose -p "$PROJECT" -f deploy/compose.yaml "$@"
    fi
}

cleanup() {
    status=$?
    trap - EXIT INT TERM
    if [ "$status" -ne 0 ]; then
        echo "--- smoke failed; service state and logs ---" >&2
        compose ps -a >&2 || true
        compose logs --no-color --tail 40 redline-server redline-migrate db-roles caddy >&2 || true
    fi
    docker rm -f "$CLIENT" >/dev/null 2>&1 || true
    compose down -v --remove-orphans >/dev/null 2>&1 || true
    rm -rf "$WORK"
    exit "$status"
}
trap cleanup EXIT INT TERM

ok() { printf 'ok  %s\n' "$1" | tee -a "$REPORT"; }
fail() { printf 'FAIL %s\n' "$1" >&2; exit 1; }
expect() {
    if [ "$2" = "$3" ]; then ok "$1"; else fail "$1: expected '$2', got '$3'"; fi
}

sh scripts/setup-dev.sh >/dev/null

if [ "$RELEASE" -eq 1 ]; then
    : "${REDLINE_SERVER_IMAGE:?}" "${REDLINE_WEB_IMAGE:?}" "${REDLINE_CLI_BIN:?}"
    cp "$REDLINE_CLI_BIN" "$WORK/redline"
else
    compose build
    if [ -n "${REDLINE_CLI_BIN:-}" ]; then
        cp "$REDLINE_CLI_BIN" "$WORK/redline"
    else
        docker build -q -f deploy/Dockerfile.server --target cli --output "$WORK" . >/dev/null
    fi
fi
chmod 0755 "$WORK/redline"

compose up -d --no-build

CA="$WORK/ca.crt"
CODE="$WORK/status"
BODY="$WORK/body"
JAR="$WORK/cookies"

# http METHOD PATH [curl args...]: status in $CODE, body in $BODY.
http() {
    method=$1 path=$2
    shift 2
    curl -sS --cacert "$CA" --resolve "$REDLINE_DOMAIN:$REDLINE_HTTPS_PORT:127.0.0.1" \
        -X "$method" -o "$BODY" -w '%{http_code}' "$@" "$ORIGIN$path" >"$CODE" 2>"$WORK/curl.err" || printf 000 >"$CODE"
}
status() { cat "$CODE"; }
field() { jq -r "$1" "$BODY"; }

wait_ready() {
    n=0
    while :; do
        compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$CA" 2>/dev/null || true
        http GET /readyz
        [ "$(status)" = 200 ] && return 0
        n=$((n + 1))
        [ "$n" -lt 90 ] || fail "stack did not become ready: HTTP $(status) $(cat "$BODY" 2>/dev/null)"
        sleep 1
    done
}
wait_ready
expect "clean stack reports ready over TLS with its internal CA" ready "$(field .status)"

if curl -sS --resolve "$REDLINE_DOMAIN:$REDLINE_HTTPS_PORT:127.0.0.1" "$ORIGIN/readyz" >/dev/null 2>&1; then
    fail "a client without the internal CA must not trust the server"
fi
ok "a client without the internal CA is refused"

expect "HTTPS is published on loopback only" "127.0.0.1:$REDLINE_HTTPS_PORT" "$(compose port caddy 443)"
expect "no other service publishes a port" 1 \
    "$(docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Ports}}' | grep -c -- '->' || true)"

http GET /projects/demo/issues
if [ "$(status)" != 200 ] || ! grep -q '<script type="module"' "$BODY"; then fail "web client is not served"; fi
asset=$(sed -n 's/.*src="\(\/assets\/[^"]*\.js\)".*/\1/p' "$BODY" | head -n 1)
http GET "$asset"
expect "built web client and its assets are served" 200 "$(status)"

db() { compose exec -T db psql -X -A -t -U redline -d redline -c "$1"; }
expect "runtime role has no cluster privileges" f \
    "$(db "SELECT bool_or(rolsuper OR rolcreaterole OR rolcreatedb) FROM pg_roles WHERE rolname = 'redline_app'")"

# --- login, origin and CSRF -------------------------------------------------------------------
jq -n --rawfile p "$REDLINE_SECRETS_DIR/admin_password" '{username: "admin", password: ($p | rtrimstr("\n"))}' >"$WORK/login.json"
http POST /api/v1/auth/login -c "$JAR" -H 'Content-Type: application/json' --data-binary "@$WORK/login.json"
expect "admin login" 200 "$(status)"
CSRF=$(field .csrf_token)
session() { m=$1 p=$2; shift 2; http "$m" "$p" -b "$JAR" -H "X-Redline-CSRF: $CSRF" -H 'Content-Type: application/json' "$@"; }

NEW_PROJECT='{"key":"demo","name":"Demo","main_branch":"main"}'
session POST /api/v1/projects -d "$NEW_PROJECT"
expect "mutation without Origin is rejected" 403 "$(status)"
session POST /api/v1/projects -H 'Origin: https://evil.test' -d "$NEW_PROJECT"
expect "mutation with a foreign Origin is rejected" 403 "$(status)"
session POST /api/v1/projects -H "Origin: $ORIGIN" -d "$NEW_PROJECT"
expect "mutation with the configured Origin succeeds" 201 "$(status)"
session PUT /api/v1/projects/demo/github-binding -H "Origin: $ORIGIN" -d '{"repository":"acme/demo","installation_id":1}'
expect "repository binding" 200 "$(status)"
session POST /api/v1/tokens -H "Origin: $ORIGIN" \
    -d '{"name":"smoke","token_type":"project_analysis","project_key":"demo","expires_days":1}'
expect "project token minted" 201 "$(status)"
umask 077
printf 'REDLINE_TOKEN=%s\n' "$(field .plaintext_token)" >"$WORK/token.env"

# --- clean client: only ca-certificates and git, no Blood toolchain -----------------------------
CADDY_IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(compose ps -q caddy)")
docker build -q -t redline-smoke-client - >/dev/null <<'EOF'
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/*
EOF
docker run -d --name "$CLIENT" --network "${PROJECT}_default" --add-host "$REDLINE_DOMAIN:$CADDY_IP" \
    --env-file "$WORK/token.env" redline-smoke-client sleep 3600 >/dev/null
docker cp -q "$WORK/redline" "$CLIENT:/usr/local/bin/redline"
client() { docker exec "$CLIENT" "$@"; }
client redline --version >/dev/null
ok "CLI runs on a clean Ubuntu 24.04 client"

# A base commit, a PR head that adds a vulnerability, and the merge commit GitHub would check out.
docker exec -i "$CLIENT" sh -eu >/dev/null 2>&1 <<'EOF'
git init -q -b main /repo && cd /repo
git config user.email smoke@redline.test && git config user.name smoke
mkdir src && printf 'export const a = 1;\n' > src/app.ts
git add . && git commit -qm base
git checkout -qb feature
printf 'export function run(req: any) {\n  return eval(req.query.code);\n}\n' > src/run.ts
git add . && git commit -qm feature
git checkout -q main && git merge -q --no-ff -m merge feature && git branch base HEAD^1
printf 'TN:\nSF:src/run.ts\nDA:2,0\nend_of_record\n' > /lcov.info
EOF
HEAD_SHA=$(client git -C /repo rev-parse feature)
OLD_SHA=1111111111111111111111111111111111111111
NEXT_SHA=2222222222222222222222222222222222222222

set +e
client redline scan /repo --new-code base --coverage /lcov.info --save-upload /report.json.gz --project demo --branch feature >/dev/null 2>&1
scan_status=$?
set -e
expect "scan reports the seeded violation with exit code 1" 1 "$scan_status"

# upload SHA RUN_ID [extra flags]: prints output, returns the CLI status.
upload() {
    sha=$1 run=$2
    shift 2
    client redline upload --saved /report.json.gz --url "https://$REDLINE_DOMAIN" --project demo \
        --repository acme/demo --branch feature --commit "$sha" --pull-request 7 --pull-request-base main \
        --pull-request-head feature --pull-request-head-sha "$sha" --run-id "$run" --run-attempt 1 "$@" 2>&1
}
exit_of() { set +e; "$@" >"$WORK/out" 2>&1; rc=$?; set -e; echo "$rc"; }

expect "upload to a server with an unknown CA fails" 2 "$(exit_of upload "$HEAD_SHA" 100 --allow-private-network)"
docker cp -q "$CA" "$CLIENT:/usr/local/share/ca-certificates/redline-smoke.crt"
client update-ca-certificates >/dev/null 2>&1
expect "upload to a private address needs an explicit flag" 2 "$(exit_of upload "$HEAD_SHA" 100)"
expect "upload with a bad token fails" 2 "$(exit_of upload "$HEAD_SHA" 100 --allow-private-network --token rlp_wrong)"
grep -q 'HTTP 401' "$WORK/out" || fail "bad token must be reported as HTTP 401: $(cat "$WORK/out")"
expect "trusted upload is ingested and reports the server gate" 1 "$(exit_of upload "$HEAD_SHA" 100 --allow-private-network)"
expect "replayed upload keeps the stored result" 1 "$(exit_of upload "$HEAD_SHA" 100 --allow-private-network)"
grep -q 'already recorded' "$WORK/out" || fail "replay was not recognized: $(cat "$WORK/out")"
exit_of upload "$OLD_SHA" 90 --allow-private-network >/dev/null
grep -q 'github=superseded' "$WORK/out" || fail "late upload was not fenced: $(cat "$WORK/out")"
ok "late upload of an older push is superseded"

current() { http GET /api/v1/projects/demo/pulls -b "$JAR"; jq -r "map(select(.is_current))[0] | $1" "$BODY"; }
expect "dashboard shows the correct head" "$HEAD_SHA" "$(current .head_sha)"
expect "scan identity matches the head" matched "$(current .identity_state)"
expect "measured zero coverage is reported as zero" 0 "$(current .coverage_scaled_100)"

# --- issue and triage ---------------------------------------------------------------------------
http GET '/api/v1/projects/demo/issues?pr=7&newOnly=true&severity=blocker' -b "$JAR"
ISSUES=$(jq -r '.[].id' "$BODY")
[ -n "$ISSUES" ] || fail "seeded issue is missing"
ANALYSIS=$(current .analysis_id)
for id in $(http GET '/api/v1/projects/demo/issues?pr=7' -b "$JAR"; jq -r '.[] | select(.status == "open") | .id' "$BODY"); do
    session PATCH "/api/v1/projects/demo/issues/$id" -H "Origin: $ORIGIN" \
        -d "{\"status\":\"false_positive\",\"reason\":\"smoke\",\"assignee\":null,\"analysis_id\":$ANALYSIS}"
    [ "$(status)" = 200 ] || fail "triage failed: $(cat "$BODY")"
done
expect "triage re-evaluates the gate" passed "$(current .gate_state)"

# --- scan without a result ----------------------------------------------------------------------
client redline report-failure --kind artifact_missing --url "https://$REDLINE_DOMAIN" --allow-private-network --project demo \
    --repository acme/demo --pull-request 7 --pull-request-base main --pull-request-head-sha "$NEXT_SHA" --run-id 110 >/dev/null
expect "a head without a report is an operational error" "error artifact_missing" "$(current '.gate_state + " " + .error_kind')"

# --- dependency failure and restart ---------------------------------------------------------------
compose stop db >/dev/null 2>&1
http GET /readyz
expect "readiness reports the database outage" "503 db_unavailable" "$(status) $(field .status)"
expect "upload during the outage is an operational failure" 2 "$(exit_of upload "$HEAD_SHA" 120 --allow-private-network)"
compose start db >/dev/null 2>&1
wait_ready
compose restart redline-server >/dev/null 2>&1
wait_ready
session GET "/api/v1/projects/demo/issues?pr=7&status=false_positive"
[ "$(jq length "$BODY")" -gt 0 ] || fail "triage was lost after restart"
ok "triage and session survive database and server restarts"

# --- invalid configuration fails before serving ---------------------------------------------------
bad_config() {
    name=$1 want=$2
    shift 2
    rc=$(exit_of compose run --rm --no-deps -T "$@")
    if [ "$rc" != 2 ] || ! grep -q "$want" "$WORK/out"; then fail "$name: exit $rc, output: $(cat "$WORK/out")"; fi
    ok "invalid configuration is refused: $name"
}
bad_config "missing public URL" "REDLINE_PUBLIC_URL is required" --entrypoint /usr/bin/env redline-server -u REDLINE_PUBLIC_URL /usr/local/bin/redline-server serve
bad_config "cleartext public URL" "must start with https" -e REDLINE_PUBLIC_URL=http://redline.test redline-server
bad_config "unreadable database password" "DATABASE_PASSWORD_FILE is set but" -e DATABASE_PASSWORD_FILE=/run/secrets/nope redline-server
bad_config "GitHub App without a valid key" "private key" -e REDLINE_GITHUB_APP_ID=1 redline-server
bad_config "migration with the runtime role" "migrate error" \
    -v "$REDLINE_SECRETS_DIR/db_app_password:/tmp/pw:ro" -e DATABASE_URL=postgres://redline_app@db:5432/postgres?sslmode=disable \
    -e DATABASE_PASSWORD_FILE=/tmp/pw redline-migrate

if [ "${SMOKE_BACKUP_CHECK:-0}" = 1 ]; then
    REDLINE_COMPOSE_PROJECT="$PROJECT" sh scripts/backup.sh "$WORK/backup" >/dev/null
    dump=$(ls "$WORK"/backup/*.dump)
    REDLINE_COMPARE_PROJECT="$PROJECT" sh scripts/restore-check.sh "$dump" >"$WORK/restore" || fail "restore check failed"
    tee -a "$REPORT" <"$WORK/restore"
    ok "backup restores into an isolated database with triage intact"
fi

if compose logs --no-color 2>/dev/null | grep -F -e "$(cut -d= -f2 "$WORK/token.env")" -e "$(cat "$REDLINE_SECRETS_DIR/admin_password")" \
    -e "$(cat "$REDLINE_SECRETS_DIR/db_password")" -e "$(cat "$REDLINE_SECRETS_DIR/db_app_password")" >/dev/null; then
    fail "a secret appears in service logs"
fi
ok "service logs contain no secrets"
echo "smoke: all steps passed"
