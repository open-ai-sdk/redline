# Advisory Pilot Guide

The pilot runs Redline next to the existing checks on one or two internal TypeScript/JavaScript or Go repositories, for at least 14 days and 20 real pull requests. At least one repository imports real test coverage. Redline stays advisory: it is never a required check and replaces no existing tool.

## Before onboarding

All of these must be true. Record names and links in the evidence file.

- [ ] Repository owner approved the pilot, the GitHub App installation, and storing source snippets for 30 days after a pull request's last scan.
- [ ] The three owners in [operations.md](operations.md#owners) are named.
- [ ] The host is linux/amd64 and only reachable from the internal network.
- [ ] `scripts/smoke-stack.sh --release` passed with the exact CLI, server image, and web image to be deployed. Record `inventory.json` next to the output. Any change to one of them means running it again.
- [ ] A backup passed `scripts/restore-check.sh`.
- [ ] Branch protection does not list `redline` as a required check:
  ```sh
  gh api repos/OWNER/REPO/rules/branches/main --jq '[.[] | select(.type == "required_status_checks")]'
  gh api repos/OWNER/REPO/branches/main/protection/required_status_checks
  ```

## Uploader runner

The upload job holds the project token and reaches the private server. It needs its own runner:

- A self-hosted linux/x64 runner with the label `redline-uploader`, in an organization runner group named `redline-uploader`.
- GitHub lets a reusable workflow use self-hosted runners only if it belongs to the same organization as the calling repository. Unless that is `open-ai-sdk`, copy `.github/workflows/redline-upload-pr.yml` from the release bundle to a repository of your organization that pull request authors cannot change, for example `ORG/redline-workflows`. If that repository is private, allow the pilot repositories to use its workflows. Copy it again for every release.
- The group allows only the pilot repositories **and only that workflow**, pinned to a commit: `ORG/redline-workflows/.github/workflows/redline-upload-pr.yml@<commit>`. Labels alone protect nothing: a pull request can change its workflow to request any label, and its code would then run inside the private network. If your GitHub plan cannot restrict a runner group to a workflow, stop here; the pilot must not start.
- Prove it: open a pull request with a workflow that requests the group, and confirm that its job is never assigned.
- It has `ca-certificates`, `curl`, and network access to GitHub and the Redline server. It does not need Blood, Node, Go, or Docker.
- It trusts the internal CA. On the stack host, export the certificate and copy the file to the runner:
  ```sh
  docker compose -p redline -f deploy/compose.yaml exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > redline-ca.crt
  ```
  On the runner, install it:
  ```sh
  sudo cp redline-ca.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates
  curl -fsS https://redline.internal:8443/readyz   # must work without -k
  ```

The scan job runs on a GitHub-hosted runner. It has no token and cannot reach the server.

## Onboarding a repository

1. In the dashboard, create the project, bind it to `owner/repo` with the App installation ID, and create a project token. Store the token as the repository secret `REDLINE_TOKEN`.
2. Copy [`redline-scan.yml`](examples/github/redline-scan.yml) and [`redline-upload.yml`](examples/github/redline-upload.yml) to `.github/workflows/` **on the default branch**, and replace every `REPLACE_` value: the project key from step 1 in both files, your copy of the upload workflow, and the rest from `inventory.json`.
3. Connect coverage (below), then open a test pull request. Confirm that the Check Run and the dashboard show the same head, gate, and conditions.
4. Send an outdated upload on purpose: push twice in quick succession and confirm that the first head never replaces the second.

### Coverage

Redline reads LCOV, JaCoCo XML, and Cobertura XML. Have the existing test job upload the report as an artifact, and name it in `redline-scan.yml`.

| Stack | Report |
|-------|--------|
| Vitest | `vitest run --coverage --coverage.reporter=lcovonly` writes `coverage/lcov.info` |
| Jest | `jest --coverage --coverageReporters=lcovonly` writes `coverage/lcov.info` |
| Go | `go test -coverprofile=cover.out ./...`, then convert to LCOV or Cobertura with a pinned converter, for example `gcov2lcov` |

Only lines the coverage tool measured are counted. If the report is missing, unreadable, or its paths match no scanned file, the Check Run says so instead of showing 0%.

## During the pilot

- Triage findings in the dashboard: `confirmed` or `accepted` if the finding is right, `false_positive` if it is wrong. Only reviewed findings count toward the false-positive rate; the rest are reported as unknown.
- Have a second person review a sample against the code, and note real problems that Redline missed.
- Take a snapshot at least weekly:
  ```sh
  sh scripts/pilot-report.sh collect evidence/2026-01-12 OWNER/REPO redline-scan.yml PROJECT 2026-01-05
  sh scripts/pilot-report.sh summarize evidence/2026-01-12
  ```
  The snapshot contains findings, so store it like a backup.
- If Redline disrupts CI, disable both workflows (`gh workflow disable`). Existing checks are unaffected. Keep the evidence.

### Fixing rules

For a repeated false positive or a documented miss, add the case to a fixture first, then change the rule:

```sh
redline rules test --rules rules/custom.toml rules/fixtures/*.ts
```

The fixture format is described in [rules.md](rules.md#testing-custom-rules). Changes to built-in rules need a regression case in `core/tests/`. A new CLI build changes the deployed set: repeat the release smoke.

## What the report measures

| Measure | Definition |
|---------|------------|
| Eligible heads | Every commit that was the head of an open pull request at some point in the window, taken from GitHub's pull request, close/reopen, and push history. This includes heads pushed before the window that were still current when it started. For fork pull requests, GitHub only exposes the latest head; their number is reported |
| p95 scan time | Nearest-rank 95th percentile of the scan step's wall time over all attempts that completed, with sample count. Retries and attempts that never completed the scan step are listed separately |
| Partial, error, missing, superseded rates | Heads in that category divided by all eligible heads. `missing_*` means GitHub had a head but Redline has nothing, not even an error. `superseded_*` means a newer push replaced it first |
| False-positive rate | Findings whose latest verdict is `false_positive`, divided by findings with any verdict. A verdict still counts after the finding is fixed |

`summarize` exits 3 until both minimums are met. In that case the pilot continues.

## Ending the pilot

Deliver to the pilot owner: `summary.json` for each repository, the deployed tuple, the restore record, an explanation for every entry in `heads_needing_explanation`, open limitations, and one decision:

- **Extend** to more repositories or time.
- **Fix and repeat**, with the rules or failures to fix.
- **End**, and remove the workflows, App installation, and data.

None of these makes Redline a required check. Trusted enforcement, public access, or new languages need a separate agreement, because a pull request's own workflow produces the report and could falsify it ([security.md](security.md)).
