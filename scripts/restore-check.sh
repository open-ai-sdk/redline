#!/bin/sh
# Proves that a dump can be recovered: restores it into a separate, throwaway Compose project, applies
# this version's migrations, waits for readiness, and prints row counts. Removes the copy afterwards.
#
# With REDLINE_SERVER_IMAGE set to a release candidate this is also the upgrade rehearsal: the copy
# of production data is migrated and served by the candidate.
#
# Usage: sh scripts/restore-check.sh FILE.dump
#   REDLINE_COMPARE_PROJECT   also compare counts with this running Compose project
#   REDLINE_SERVER_IMAGE      server image to run (default: redline-server:local)
set -eu

ROOT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
DUMP=${1:?usage: restore-check.sh FILE.dump}
[ -s "$DUMP" ] || { echo "restore-check: '$DUMP' is missing or empty" >&2; exit 2; }
if [ -f "$DUMP.sha256" ]; then
    (cd "$(dirname "$DUMP")" && { sha256sum -c "$(basename "$DUMP").sha256" 2>/dev/null || shasum -a 256 -c "$(basename "$DUMP").sha256"; }) >/dev/null || {
        echo "restore-check: checksum mismatch for $DUMP" >&2
        exit 1
    }
fi

PROJECT="redline-restore-$$"
WORK=$(mktemp -d)
COMPARE=${REDLINE_COMPARE_PROJECT:-}
export REDLINE_SECRETS_DIR="$WORK/secrets"
compose() { docker compose -p "$PROJECT" -f "$ROOT_DIR/deploy/compose.yaml" "$@"; }
cleanup() {
    status=$?
    trap - EXIT INT TERM
    [ "$status" -eq 0 ] || compose logs --no-color --tail 40 >&2 || true
    compose down -v --remove-orphans >/dev/null 2>&1 || true
    rm -rf "$WORK"
    exit "$status"
}
trap cleanup EXIT INT TERM

sh "$ROOT_DIR/scripts/setup-dev.sh" >/dev/null
compose up -d --no-build --wait db >/dev/null 2>&1
compose exec -T db pg_restore -U redline -d redline --exit-on-error --single-transaction --no-owner --no-acl <"$DUMP"

# Counts everything a reviewer would miss: projects, findings by state, triage history, gate settings.
COUNTS="SELECT 'projects=' || (SELECT count(*) FROM projects)
  || ' analyses=' || (SELECT count(*) FROM analyses)
  || ' issues=' || (SELECT count(*) FROM issues)
  || ' triaged=' || (SELECT count(*) FROM issues WHERE status IN ('confirmed','accepted','false_positive'))
  || ' triage_events=' || (SELECT count(*) FROM issue_events)
  || ' gates=' || (SELECT count(*) FROM quality_gates)
  || ' bindings=' || (SELECT count(*) FROM github_repo_bindings)
  || ' triage_digest=' || (SELECT coalesce(md5(string_agg(fingerprint || status || coalesce(reason, ''), ',' ORDER BY project_id, branch, fingerprint)), '-') FROM issues)"
restored=$(compose exec -T db psql -X -A -t -U redline -d redline -c "$COUNTS")

# No GitHub credentials are configured, so the copy cannot post to real pull requests.
export REDLINE_GITHUB_APP_ID=
compose up -d --no-build redline-server >/dev/null 2>&1
IMAGE=$(compose images -q db)
n=0
until docker run --rm --network "${PROJECT}_default" --entrypoint bash "$IMAGE" -c \
    'exec 3<>/dev/tcp/redline-server/9000 && printf "GET /readyz HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n" >&3 && grep -q "\"status\":\"ready\"" <&3' 2>/dev/null; do
    n=$((n + 1))
    [ "$n" -lt 30 ] || { echo "restore-check: restored stack did not become ready" >&2; exit 1; }
    sleep 1
done
migrated=$(compose exec -T db psql -X -A -t -U redline -d redline -c "$COUNTS")
[ "$restored" = "$migrated" ] || { echo "restore-check: migration changed data: '$restored' -> '$migrated'" >&2; exit 1; }

if [ -n "$COMPARE" ]; then
    source_counts=$(docker compose -p "$COMPARE" -f "$ROOT_DIR/deploy/compose.yaml" exec -T db psql -X -A -t -U redline -d redline -c "$COUNTS")
    [ "$source_counts" = "$restored" ] || {
        echo "restore-check: restored data differs: source '$source_counts', restored '$restored'" >&2
        exit 1
    }
fi
echo "restore-check: ready, $restored"
