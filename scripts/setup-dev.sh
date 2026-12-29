#!/bin/sh
# Generates local development secrets under deploy/secrets/ with container-readable modes:
#   chmod 700 deploy/secrets && chmod 644 deploy/secrets/*
# so non-root container UIDs (postgres, redline-server) can read /run/secrets/* cleanly.
set -eu

ROOT_DIR=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
SECRETS_DIR="${REDLINE_SECRETS_DIR:-./secrets}"
# Compose resolves relative paths from deploy/, so the files must be created there.
case "$SECRETS_DIR" in
    /*) ;;
    *) SECRETS_DIR="$ROOT_DIR/deploy/${SECRETS_DIR#./}" ;;
esac

mkdir -p "$SECRETS_DIR"
chmod 700 "$SECRETS_DIR"

gen_hex() {
    target="$1"
    if [ ! -s "$target" ]; then
        openssl rand -hex 32 > "$target"
    fi
}

gen_b64() {
    target="$1"
    bytes="$2"
    if [ ! -s "$target" ]; then
        openssl rand -base64 "$bytes" > "$target"
    fi
}

gen_hex "$SECRETS_DIR/db_password"
gen_hex "$SECRETS_DIR/db_app_password"
gen_hex "$SECRETS_DIR/redline_token"
gen_b64 "$SECRETS_DIR/admin_password" 18

# Optional GitHub App private key placeholder (empty placeholder in local dev until configured).
if [ ! -f "$SECRETS_DIR/github_app_private_key" ]; then
    printf '%s\n' "# Paste GitHub App PEM private key here for outbound PR decoration" > "$SECRETS_DIR/github_app_private_key"
fi

chmod 644 "$SECRETS_DIR"/*
printf 'Initialized Redline dev secrets in %s (dir 700, files 644)\n' "$SECRETS_DIR"
