#!/bin/sh
# Measures the advisory pilot for one repository. The population of pull request heads comes from
# GitHub, never from Redline, so scans that silently went missing are counted.
#
#   sh scripts/pilot-report.sh collect DIR OWNER/REPO SCAN_WORKFLOW.yml PROJECT_KEY SINCE [UNTIL]
#   sh scripts/pilot-report.sh summarize DIR
#
# SINCE/UNTIL are UTC dates (YYYY-MM-DD). `collect` needs `gh` (read access), `jq`, REDLINE_URL and
# REDLINE_TOKEN (a user token, rlu_...). Run it at least weekly into a new DIR: the server deletes PR
# data 30 days after a PR's last scan. A snapshot appears only if every request succeeded.
# `summarize` works offline from DIR and exits 3 while the pilot minimum (14 days, 20 pull requests)
# is unmet. Definitions: docs/pilot.md.
set -eu

MIN_DAYS=14
MIN_PRS=20
MAX_FINDINGS_PER_PR=500 # server-side limit of the issue list
MAX_RESULTS=1000        # server-side limit of the pull list
SCAN_STEP='Run Redline secretless scan and save gzipped upload artifact'

die() { echo "pilot-report: $1" >&2; exit 2; }

# gh_list FILE JQ ENDPOINT: appends one JSON value per line. Pipelines hide failures in POSIX sh, so
# each request is written to a file first.
gh_list() { gh api --paginate "$3" --jq "$2" >>"$1" || die "GitHub request failed: $3"; }
# as_array IN OUT: turns JSON lines into one array.
as_array() { jq -s '.' "$1" >"$2" || die "unreadable GitHub response in $1"; }

collect() {
    OUT=$1 REPO=$2 WORKFLOW=$3 PROJECT=$4 SINCE=$5 UNTIL=${6:-$(date -u +%F)}
    : "${REDLINE_URL:?}" "${REDLINE_TOKEN:?}"
    [ ! -e "$OUT" ] || die "$OUT already exists; snapshots are never overwritten"
    umask 077
    DIR="$OUT.partial"
    rm -rf "$DIR"
    mkdir -p "$DIR/raw"
    RAW="$DIR/raw"
    jq -n --arg repo "$REPO" --arg project "$PROJECT" --arg since "$SINCE" --arg until "$UNTIL" --arg workflow "$WORKFLOW" \
        '{repo: $repo, project: $project, since: ($since + "T00:00:00Z"), until: ($until + "T23:59:59Z"), workflow: $workflow, collected_at: (now | todate)}' >"$DIR/meta.json"

    : >"$RAW/pulls" && : >"$RAW/pushes" && : >"$RAW/runs" && : >"$RAW/transitions" && : >"$RAW/attempts" && : >"$RAW/findings"

    gh_list "$RAW/pulls" '.[] | {number, state, created_at, closed_at, updated_at, head_ref: .head.ref, head_sha: .head.sha, head_repo: .head.repo.full_name}' \
        "repos/$REPO/pulls?state=all&sort=created&direction=desc&per_page=100"
    as_array "$RAW/pulls" "$DIR/pulls.json"

    # Every push to a branch of this repository, with timestamps, independent of any workflow.
    for kind in push force_push branch_creation; do
        gh_list "$RAW/pushes" '.[] | {ref, after, timestamp}' "repos/$REPO/activity?per_page=100&activity_type=$kind"
    done
    as_array "$RAW/pushes" "$DIR/pushes.json"

    # Close and reopen events of every pull request that was not closed for good before the window.
    jq -r --arg since "$SINCE" '.[] | select(.closed_at == null or .closed_at >= $since) | .number' "$DIR/pulls.json" >"$RAW/pr_numbers"
    while read -r pr; do
        gh_list "$RAW/transitions" ".[] | select(.event == \"closed\" or .event == \"reopened\") | {pr: $pr, event, at: .created_at}" \
            "repos/$REPO/issues/$pr/events?per_page=100" </dev/null
    done <"$RAW/pr_numbers"
    as_array "$RAW/transitions" "$DIR/transitions.json"

    gh_list "$RAW/runs" '.workflow_runs[] | {id, head_sha, run_attempt, status, conclusion}' \
        "repos/$REPO/actions/workflows/$WORKFLOW/runs?event=pull_request&created=$SINCE..$UNTIL&per_page=100"
    as_array "$RAW/runs" "$DIR/runs.json"

    # One record per attempt, with a null scan step if the attempt never reached it.
    jq -r '.[] | .id as $id | range(1; .run_attempt + 1) | "\($id) \(.)"' "$DIR/runs.json" >"$RAW/attempt_ids"
    while read -r id attempt; do
        gh api "repos/$REPO/actions/runs/$id/attempts/$attempt/jobs?per_page=100" </dev/null >"$RAW/jobs" ||
            die "GitHub request failed: jobs of run $id attempt $attempt"
        jq -c --argjson run "$id" --argjson attempt "$attempt" --arg step "$SCAN_STEP" \
            '{run: $run, attempt: $attempt, scan: ([.jobs[].steps[]? | select(.name == $step) | {conclusion, started_at, completed_at}] | first)}' \
            "$RAW/jobs" >>"$RAW/attempts"
    done <"$RAW/attempt_ids"
    as_array "$RAW/attempts" "$DIR/attempts.json"

    redline_get() {
        printf 'header = "Authorization: Bearer %s"\n' "$REDLINE_TOKEN" |
            curl -fsS --config - -o "$1" "$REDLINE_URL/api/v1/projects/$PROJECT/$2" || die "Redline request failed: $2"
    }
    redline_get "$DIR/results.json" "pulls?limit=$MAX_RESULTS"
    [ "$(jq length "$DIR/results.json")" -lt "$MAX_RESULTS" ] || die "more than $MAX_RESULTS stored results; use a shorter window per project"
    jq -r '[.[].pull_request] | unique[]' "$DIR/results.json" >"$RAW/result_prs"
    while read -r pr; do
        redline_get "$RAW/issues" "issues?pr=$pr"
        [ "$(jq length "$RAW/issues")" -lt "$MAX_FINDINGS_PER_PR" ] || die "PR $pr has $MAX_FINDINGS_PER_PR or more findings; the list is truncated"
        jq -c --argjson pr "$pr" '.[] | {pr: $pr, fingerprint, rule_id, path, line, status, reviewed_as}' "$RAW/issues" >>"$RAW/findings"
    done <"$RAW/result_prs"
    as_array "$RAW/findings" "$DIR/findings.json"

    rm -rf "$RAW"
    mv "$DIR" "$OUT"
    echo "pilot-report: snapshot written to $OUT"
}

summarize() {
    DIR=$1
    [ -f "$DIR/meta.json" ] || die "$DIR has no snapshot"
    # shellcheck disable=SC2016 # jq program, not shell expansion
    jq -n --argjson min_days "$MIN_DAYS" --argjson min_prs "$MIN_PRS" \
        --slurpfile meta "$DIR/meta.json" --slurpfile pulls "$DIR/pulls.json" --slurpfile pushes "$DIR/pushes.json" \
        --slurpfile transitions "$DIR/transitions.json" --slurpfile runs "$DIR/runs.json" --slurpfile attempts "$DIR/attempts.json" \
        --slurpfile results "$DIR/results.json" --slurpfile findings "$DIR/findings.json" '
      def rate($n; $d): {numerator: $n, denominator: $d, percent: (if $d == 0 then null else ($n * 10000 / $d | round / 100) end)};
      def p95: sort as $s | if ($s | length) == 0 then null else $s[(($s | length) * 0.95 | ceil) - 1] end;
      $meta[0] as $m
      | ([$m.until, $m.collected_at] | min) as $end
      | ($results[0] | map({key: "\(.pull_request) \(.head_sha)", value: .}) | from_entries) as $by_head
      | ($runs[0] | group_by(.head_sha) | map({key: .[0].head_sha, value: true}) | from_entries) as $has_run

      | [ $pulls[0][] | . as $p | select($p.created_at <= $end)
          | ($p.head_repo != $m.repo) as $fork
          # Intervals in which the pull request was open, clipped to the window.
          | ([ $transitions[0][] | select(.pr == $p.number) ] | sort_by(.at)) as $t
          | reduce $t[] as $e ({open: $p.created_at, spans: []};
              if $e.event == "closed" and .open != null then .spans += [{from: .open, to: $e.at}] | .open = null
              elif $e.event == "reopened" and .open == null then .open = $e.at else . end)
          | (.spans + (if .open == null then [] else [{from: .open, to: ($p.closed_at // $end)}] end))
          | map({from: ([.from, $m.since] | max), to: ([.to, $end] | min)} | select(.from <= .to)) as $spans
          | select(($spans | length) > 0)
          | ([ $pushes[0][] | select(($fork | not) and .ref == "refs/heads/\($p.head_ref)") | {sha: .after, at: .timestamp} ] | sort_by(.at)) as $pushed
          # Per interval: the head in effect when it starts, then every push during it.
          | [ $spans[] as $s | (([ $pushed[] | select(.at <= $s.from) ] | last) // empty | {sha, at: $s.from}),
                               ($pushed[] | select(.at > $s.from and .at <= $s.to)) ]
          | (if (any(.[]; .sha == $p.head_sha)) or ($p.updated_at > $end) or ((length > 0) and ($p.state == "closed"))
             then . else . + [{sha: $p.head_sha, at: $spans[-1].from}] end)
          # A force-push can return to an earlier commit; only its last occurrence decides if it was replaced.
          | . as $heads | range(0; length) as $i | select(any($heads[$i + 1:][]; .sha == $heads[$i].sha) | not)
          | $heads[$i] + {pr: $p.number, fork: $fork, replaced: any($heads[$i + 1:][]; .sha != $heads[$i].sha)}
        ] | unique_by([.pr, .sha])
      | map(. as $h | $by_head["\($h.pr) \($h.sha)"] as $r
          | . + {category: (
              if $r and $r.error_kind then "error_" + $r.error_kind
              elif $r and $r.gate and ($r.gate.complete | not) then "partial"
              elif $r then "complete"
              elif $has_run[$h.sha] | not then (if $h.replaced then "superseded_without_run" else "missing_run" end)
              elif $h.replaced then "superseded_without_report"
              else "missing_report" end)}) as $heads
      | ($heads | length) as $total
      | ($heads | group_by(.category) | map({key: .[0].category, value: length}) | from_entries) as $cats
      | [ $attempts[0][] | .scan | select(. != null and .completed_at != null and (.conclusion == "success" or .conclusion == "failure"))
          | (.completed_at | fromdate) - (.started_at | fromdate) ] as $secs
      | ($heads | map(.pr) | unique) as $prs
      | [ $findings[0][] | select(.pr as $n | $prs | index($n)) ] as $f
      | [ $f[] | select(.reviewed_as as $v | ["confirmed", "accepted", "false_positive"] | index($v)) ] as $reviewed
      | (((($end | fromdate) - ($m.since | fromdate)) / 86400) | floor) as $days
      | {
          repository: $m.repo, window: {since: $m.since, until: $end, days: $days}, pull_requests: ($prs | length),
          scan_wall_seconds: {p95: ($secs | p95), completed_attempts: ($secs | length),
                              retried_runs: ($runs[0] | map(select(.run_attempt > 1)) | length),
                              attempts_without_completed_scan: (($attempts[0] | length) - ($secs | length))},
          eligible_heads: $total, heads_by_category: $cats,
          partial_rate: rate($cats.partial // 0; $total),
          error_rate: rate([$cats | to_entries[] | select(.key | startswith("error_")) | .value] | add // 0; $total),
          missing_rate: rate(($cats.missing_run // 0) + ($cats.missing_report // 0); $total),
          superseded_rate: rate(($cats.superseded_without_run // 0) + ($cats.superseded_without_report // 0); $total),
          false_positive_rate: rate([$reviewed[] | select(.reviewed_as == "false_positive")] | length; $reviewed | length),
          findings: {total: ($f | length), reviewed: ($reviewed | length), unreviewed_unknown: (($f | length) - ($reviewed | length))},
          false_positives_by_rule: ($reviewed | group_by(.rule_id)
            | map({rule: .[0].rule_id, false_positive: (map(select(.reviewed_as == "false_positive")) | length), reviewed: length})
            | map(select(.false_positive > 0)) | sort_by(-.false_positive)),
          fork_prs_with_only_latest_head_observed: ([$heads[] | select(.fork) | .pr] | unique | length),
          heads_needing_explanation: [$heads[] | select(.category | startswith("missing_") or startswith("error_")) | {pr, sha, category}],
          minimum_met: ($days >= $min_days and ($prs | length) >= $min_prs)
        }' >"$DIR/summary.json"
    cat "$DIR/summary.json"
    if ! jq -e .minimum_met "$DIR/summary.json" >/dev/null; then
        echo "pilot-report: minimum of $MIN_DAYS days and $MIN_PRS pull requests not met; keep the pilot running" >&2
        exit 3
    fi
}

case "${1:-}" in
    collect) [ "$#" -ge 6 ] || die "usage: collect DIR OWNER/REPO SCAN_WORKFLOW.yml PROJECT_KEY SINCE [UNTIL]"; shift; collect "$@" ;;
    summarize) [ "$#" -eq 2 ] || die "usage: summarize DIR"; summarize "$2" ;;
    *) die "usage: pilot-report.sh collect|summarize ..." ;;
esac
