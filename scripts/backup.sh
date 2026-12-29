#!/bin/sh
# Writes a consistent custom-format dump of a running stack's database plus its SHA-256 checksum.
# The dump contains source snippets, triage reasons, and password hashes: keep it in storage only
# recovery operators can read.
#
# Usage: sh scripts/backup.sh DIR [--keep-days N]
#   REDLINE_COMPOSE_PROJECT   Compose project name (default: redline)
#   --keep-days N             delete dumps in DIR older than N days after a successful backup
set -eu

ROOT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
DIR=${1:?usage: backup.sh DIR [--keep-days N]}
KEEP_DAYS=
if [ "${2:-}" = "--keep-days" ]; then
    KEEP_DAYS=${3:?--keep-days needs a number}
    case "$KEEP_DAYS" in *[!0-9]*) echo "backup: --keep-days needs a number" >&2; exit 2 ;; esac
fi
PROJECT=${REDLINE_COMPOSE_PROJECT:-redline}

umask 077
mkdir -p "$DIR"
DIR=$(CDPATH='' cd -- "$DIR" && pwd -P)
NAME="redline-$(date -u +%Y%m%dT%H%M%SZ).dump"
TMP="$DIR/.$NAME.partial"
trap 'rm -f "$TMP"' EXIT INT TERM

db() { docker compose -p "$PROJECT" -f "$ROOT_DIR/deploy/compose.yaml" exec -T db "$@"; }

db pg_dump -U redline -d redline --format=custom --no-owner --no-acl >"$TMP"
# Reads the whole archive, so a dump cut off anywhere is rejected before older dumps are removed.
db pg_restore --file=/dev/null <"$TMP" || {
    echo "backup: dump is incomplete" >&2
    exit 1
}
mv "$TMP" "$DIR/$NAME"
(cd "$DIR" && { sha256sum "$NAME" 2>/dev/null || shasum -a 256 "$NAME"; } >"$NAME.sha256")
if [ -n "$KEEP_DAYS" ]; then
    find "$DIR" -maxdepth 1 -type f -name 'redline-*.dump*' -mtime "+$KEEP_DAYS" -exec rm -f {} +
fi
echo "$DIR/$NAME"
