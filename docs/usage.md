# Redline CLI Usage Guide

`redline` is a single static binary built in 100% pure Blood that scans **TypeScript/JavaScript (incl. JSX/TSX), Go, Rust, Kotlin, Dart, and Swift** repositories, exports CycloneDX 1.6 and SPDX 2.3 SBOMs, and uploads bounded reports to `redline-server`.

## Commands

```sh
redline --version
redline --help
redline scan [path] [options]
redline sbom [path] [--format cyclonedx|spdx] [--output <file>] [--config <file>]
redline upload --saved <file.json.gz> --url <https://redline.example> --project <key> --branch <name> --commit <sha> [pr-options]
redline report-failure --kind <scan_failed|artifact_missing|upload_failed> --url <https://redline.example> --project <key> [pr-options]
redline rules test --rules <file.toml> <fixture>...
```

## Exit Codes

| Code | Meaning |
|------|---------|
| `0` | Success: Quality Gate `passed` (or `partial` when `--fail-on-incomplete` is not set, with a stderr warning) |
| `1` | Quality Gate `failed` (or `partial` when `--fail-on-incomplete` is set). For `upload`, the server's gate. For `rules test`, a mismatch |
| `2` | Usage error, invalid configuration/rules, `--sandbox require` unavailable, file I/O failure, or upload HTTP error |

## Common Scan Workflows

### 1. Local Full & Incremental (`--new-code`, `--cache`) Scans

```sh
# Scan current repository with default 4-worker isolation and text summary
redline scan .

# Diff against origin/main using hardened git-object reads and opt-in content-addressed cache
redline scan . --new-code origin/main --cache

# Export SARIF 2.1.0 (with cross-file codeFlows and bounded source snippets)
redline scan . --format sarif --output redline.sarif

# Import LCOV, JaCoCo XML, and Cobertura XML coverage reports
redline scan . \
  --coverage coverage/lcov.info \
  --coverage build/reports/jacoco/test/jacocoTestReport.xml \
  --coverage coverage/cobertura.xml
```

Coverage counts only lines the report measured, in files the report contains. A report that is missing, unreadable, or matches no scanned file produces a warning and no coverage value, so conditions on coverage are skipped instead of failing at 0%.

### 2. Worker Isolation & Resource Flags

By default, when invoked via the compiled `redline` binary, file parsing runs in a bounded pool of persistent `redline __worker` subprocesses over 12-byte `"RLW1"` length-prefixed pipes (`RLIMIT_CORE=0`, `RLIMIT_NOFILE=16`, 16 MiB frame cap, per-file watchdog kill, and a 3-strike startup circuit breaker):

- `--jobs <N>` (`-j <N>`): Number of concurrent worker subprocesses (default `4`, clamped `1..=32`).
- `--no-isolation`: Run parsing in-process (useful for debugging; produces byte-identical reports).
- `--sandbox <off|best-effort|require>`: Worker sandbox policy (`best-effort` default; `require` fails closed with exit code `2` when an OS kernel syscall filter is unavailable).
- `--fail-on-incomplete`: Fail CI (`exit 1`) whenever `gate.state == "partial"` (`incomplete_files > 0` or `worker_crashes > 0`).

### 3. Local Baselines (Standalone CLI Only)

```sh
# Record existing legacy findings into redline-baseline.json
redline scan . --write-baseline redline-baseline.json

# Suppress baseline findings on subsequent local/CI runs
redline scan . --baseline redline-baseline.json
```

> [!IMPORTANT]
> `--baseline` and `--write-baseline` **cannot** be combined with `--upload` or `--save-upload`. Server-connected projects track issue lifecycles (`open`, `confirmed`, `accepted`, `false_positive`, `fixed`) centrally in `redline-server` via fingerprint matching.

### 4. SBOM Generation (`CycloneDX 1.6` & `SPDX 2.3`)

Supported lockfiles: `package-lock.json` / `npm-shrinkwrap.json`, `go.mod` / `go.sum`, `Cargo.lock`, `gradle.lockfile`, `pubspec.lock`, and `Package.resolved`.

```sh
redline sbom . --format cyclonedx --output sbom.cdx.json
redline sbom . --format spdx --output sbom.spdx.json
```

### 5. Split Fork-PR CI (`scan --save-upload` -> `upload --saved`)

For untrusted fork pull requests on GitHub Actions, **never** expose `REDLINE_TOKEN` to `pull_request` jobs:

1. **Unprivileged `pull_request` job** ([`.github/workflows/redline-scan-pr.yml`](../.github/workflows/redline-scan-pr.yml)):
   ```sh
   redline scan . \
     --new-code "origin/${GITHUB_BASE_REF}" \
     --save-upload redline-upload.json.gz
   ```
   Uploads `redline-upload.json.gz` as a workflow artifact with **zero secrets**. Note that `--pull-rules` is intentionally forbidden with `--save-upload`; commit repository rules in `redline.toml` / `--rules` so fork PRs evaluate the repository's rules deterministically without server credentials.
2. **Privileged `workflow_run` job** ([`.github/workflows/redline-upload-pr.yml`](../.github/workflows/redline-upload-pr.yml)):
   Runs from the base branch's workflow definition on the dedicated uploader runner, **without checking out fork code**, and executes:
   ```sh
   redline upload \
     --saved artifact/redline-upload.json.gz \
     --url "${REDLINE_URL}" \
     --allow-private-network \
     --project my-service \
     --repository "${GITHUB_REPOSITORY}" \
     --branch "${PR_HEAD_REF}" \
     --commit "${PR_HEAD_SHA}" \
     --pull-request "${PR_NUMBER}" \
     --pull-request-base "${PR_BASE_REF}" \
     --pull-request-head "${PR_HEAD_REF}" \
     --pull-request-head-sha "${PR_HEAD_SHA}" \
     --run-id "${SCAN_RUN_ID}" \
     --run-attempt "${SCAN_RUN_ATTEMPT}"
   ```
   `redline upload --saved` overwrites all branch/PR/commit routing metadata from trusted CI event arguments before posting to `POST /api/v1/uploads`. The run ID lets the server recognize results of an older push. `--allow-private-network` permits a server on a private address; HTTPS and certificate checks stay on, using the system trust store.

   If there is no usable report, the job sends `redline report-failure` instead, and the Check Run shows "No result".

Ready-to-copy callers are in [`examples/github/`](examples/github/); onboarding is described in [pilot.md](pilot.md).

## `redline.toml` Configuration

```toml
[scan]
exclude = ["vendor", "dist", "generated"]
max_file_bytes = 1048576
max_nesting_depth = 256
file_timeout_ms = 2000
max_parameters = 7
max_cognitive_complexity = 15
fail_on_incomplete = false

[rules]
disable = ["js/console-log", "rs/println-in-library"]

[[gate.conditions]]
metric = "new_vulnerabilities"
op = "gt"
threshold = 0

[[gate.conditions]]
metric = "new_coverage"
op = "lt"
threshold = 80.0
```
