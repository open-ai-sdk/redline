# Operations Runbook

For the operator of a self-hosted Redline stack. Commands assume the Compose project name `redline`. Start every session in the release directory with:

```sh
set -a; . ./release.env; set +a      # exports the deployed image digests, also used by the scripts
dc() { docker compose -f deploy/compose.yaml -f deploy/compose.release.yaml "$@"; }
```

## Owners

Fill this in before the pilot starts. A row without a name blocks the pilot.

| Role | Responsibility | Name |
|------|----------------|------|
| Alert owner | Runs the checks below and applies the remedy | _unassigned_ |
| Recovery operator | Reads backups and performs restores | _unassigned_ |
| Pilot owner | Approves snippet exposure and retention, decides on the pilot | _unassigned_ |

## What to check

`GET /readyz` answers without credentials:

| Status | `status` | Meaning | Remedy |
|--------|----------|---------|--------|
| 200 | `ready` | Database reachable, schema matches this server | None |
| 503 | `db_unavailable` | Database down or credentials rejected | `dc ps db`, `dc logs db`; then [Database outage](#database-outage) |
| 503 | `schema_pending` | `redline-migrate` did not finish | `dc logs redline-migrate`; fix the cause, then `dc up -d` |
| 503 | `schema_mismatch` | The database was migrated by a different version | Deploy the server version that matches, or restore a backup. Never edit `schema_migrations` |

`GET /api/v1/ops/status` needs a user token (`rlu_...`). `scripts/check-ops.sh` reads both endpoints, prints one line per problem, and exits non-zero, so it can run from cron or an existing monitor.

| Field | Healthy | If not |
|-------|---------|--------|
| `last_successful_analysis_epoch` | Recent, compared with PR activity | No scans arrive. Check the upload workflow runs in the repository, then the uploader runner |
| `scan_errors_24h`, `last_scan_error_epoch` | 0 | Scans run but give no result. The Check Run names the cause and links the workflow run |
| `decorations_pending`, `oldest_pending_decoration_age_secs` | Age below 900 | Results arrive but GitHub is not updated. See [GitHub outage](#github-outage) |
| `decorations_failed`, `last_decoration_error` | 0 | Retries are exhausted (8 attempts, about an hour). See [GitHub outage](#github-outage) |

Rejected uploads are not stored. They appear in `dc logs redline-server` as `event=ingest_rejected` with status and reason, and the upload job fails. Logs never contain tokens or source code.

## Recovery

### Database outage

1. Restore the database: `dc up -d db`.
2. Wait for `/readyz` to return 200. The server reconnects by itself; no restart is needed.
3. Re-run failed upload workflow runs in GitHub. Uploads are idempotent: a result that was already stored is recognized and not duplicated.

### GitHub outage

Deliveries retry with backoff from 30 seconds up to an hour. Afterwards they are marked `failed`.

1. Read `last_decoration_error`. HTTP 401 or 403 means the App key, installation, or permissions are wrong, not an outage.
2. Fix the cause, then requeue the current head of every pull request:
   ```sh
   dc exec redline-server redline-server decorations retry
   ```
3. Confirm that `decorations_pending` and `decorations_failed` return to 0. The existing Check Run is updated; no second one is created. Older heads are not touched.

### A pull request shows "No result"

The scan failed, produced no report, or could not be uploaded. Open the linked workflow run, fix the cause, and re-run it. The new result replaces the error on the same Check Run. Findings and triage are unchanged meanwhile.

## Backup

A dump contains source snippets, triage reasons, and password hashes. Store dumps on encrypted storage that only recovery operators can read, and never as a CI artifact.

```sh
sh scripts/backup.sh /secure/redline-backups --keep-days 30
```

The script writes the dump and a SHA-256 file with mode 0600, rejects incomplete dumps, and removes dumps older than the given number of days only after the new one succeeded. Take a backup daily and before every upgrade.

## Restore check

Run this after setting up backups, monthly, and before every upgrade:

```sh
sh scripts/restore-check.sh /secure/redline-backups/redline-<timestamp>.dump
```

It restores into a separate throwaway Compose project without GitHub credentials, applies migrations, waits for readiness, and compares projects, analyses, issues, triage decisions and history, gate settings, and bindings before and after migration. It then deletes the copy, including its volumes. Record the date, dump name, and output line in the pilot evidence.

## Restore for real

Data written after the backup is lost. Stop the pilot workflows first.

To undo an upgrade, go back to the previous release **before** restoring. Otherwise `dc up` starts the newer images, which migrate the restored database again:

```sh
tar -xzf /path/to/previous/redline-deploy.tar.gz
cp release.env.previous release.env
set -a; . ./release.env; set +a
```

Then restore:

```sh
dc stop caddy redline-server
dc exec -T db psql -U redline -d postgres -c 'ALTER DATABASE redline RENAME TO redline_broken'
dc exec -T db createdb -U redline redline
dc exec -T db pg_restore -U redline -d redline --exit-on-error --single-transaction --no-owner --no-acl < BACKUP.dump
dc up -d                     # reapplies the runtime role and migrations before the server starts
```

After `/readyz` is 200 and the dashboard looks right, delete the old copy with `DROP DATABASE redline_broken`. Uploads made after the backup are restored by re-running their upload workflow runs.

## Upgrade

There is no schema downgrade. Going back means restoring the backup taken before the upgrade.

1. `sh scripts/backup.sh ...`
2. Rehearse on a copy of the data with the candidate image. Stop if this fails:
   ```sh
   REDLINE_SERVER_IMAGE=<candidate digest> sh scripts/restore-check.sh <new dump>   # overrides release.env
   ```
3. Check that the CLI currently pinned in the pilot repositories works with the candidate server. Stop if this fails:
   ```sh
   REDLINE_SERVER_IMAGE=<candidate> REDLINE_WEB_IMAGE=<candidate> REDLINE_CLI_BIN=<current CLI> \
     sh scripts/smoke-stack.sh --release
   ```
4. Keep the current `redline-deploy.tar.gz` for a rollback, then switch to the new release. Expect a short `schema_mismatch` on the old server while migrations run.
   ```sh
   cp release.env release.env.previous
   tar -xzf /path/to/new/redline-deploy.tar.gz
   cp /path/to/new/release.env release.env
   set -a; . ./release.env; set +a     # the shell still holds the old digests
   dc up -d
   ```
5. Upgrade the CLI pinned in the repositories only after the server. See [compatibility.md](compatibility.md).

The first release has no predecessor. Record its artifacts and a restore check as the baseline; do not record a compatibility pass.

## Data exposure and retention

- Findings store up to 11 lines of source per location. Everyone with a dashboard account can read them for all projects.
- Pull request data is deleted 30 days after the last scan of that pull request. Branch data stays until the project is deleted.
- Dumps keep deleted data until they expire, so keep `--keep-days` within the approved retention.
