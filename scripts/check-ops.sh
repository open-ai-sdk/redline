#!/bin/sh
# Prints one line per operational problem and exits 1 if there is any (2 on usage errors).
# Remedies: docs/operations.md. Needs curl, jq, REDLINE_URL and REDLINE_TOKEN (a user token, rlu_...).
#   MAX_PENDING_SECS   oldest undelivered GitHub result (default 900)
#   MAX_IDLE_HOURS     time without a successful analysis (default 72)
set -eu
: "${REDLINE_URL:?}" "${REDLINE_TOKEN:?}"

ready=$(curl -sS --max-time 10 "$REDLINE_URL/readyz" 2>/dev/null | jq -r '.status' 2>/dev/null) || ready=
if [ "$ready" != ready ]; then
    echo "not ready: ${ready:-server unreachable}"
    exit 1
fi

# The token is passed on stdin so it does not appear in the process list.
ops=$(printf 'header = "Authorization: Bearer %s"\n' "$REDLINE_TOKEN" |
    curl -fsS --max-time 10 --config - "$REDLINE_URL/api/v1/ops/status") || {
    echo "operational status unavailable (check REDLINE_TOKEN)"
    exit 1
}
printf '%s' "$ops" | jq -e 'has("decorations_failed")' >/dev/null || {
    echo "operational status is unreadable"
    exit 1
}
problems=$(printf '%s' "$ops" |
    jq -r --argjson pending "${MAX_PENDING_SECS:-900}" --argjson idle "${MAX_IDLE_HOURS:-72}" '
        (if .last_successful_analysis_epoch == null then "no successful analysis yet"
         elif now - .last_successful_analysis_epoch > $idle * 3600 then
           "no successful analysis for \((now - .last_successful_analysis_epoch) / 3600 | floor) hours"
         else empty end),
        (if .scan_errors_24h > 0 then "\(.scan_errors_24h) scan(s) without a result in 24 hours" else empty end),
        (if .oldest_pending_decoration_age_secs > $pending then
           "\(.decorations_pending) GitHub update(s) pending, oldest \(.oldest_pending_decoration_age_secs)s: \(.last_decoration_error // "no error recorded")"
         else empty end),
        (if .decorations_failed > 0 then "\(.decorations_failed) GitHub update(s) failed: \(.last_decoration_error)" else empty end)')
if [ -n "$problems" ]; then
    printf '%s\n' "$problems"
    exit 1
fi
echo ok
