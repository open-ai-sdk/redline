# Redline Server, GitHub App Bot & Operations Guide

## Architecture Overview

```
GitHub Runner (CLI) / Browser (Solid SPA)
              │  HTTPS (TLS 1.3, CSP, 20 MB body cap)
              ▼
         ┌─────────┐      static SPA (/srv/web)
         │  caddy  │◄────────────────────────── redline-web (dist init)
         └────┬────┘
              │  http://redline-server:9000 (private bridge network)
              ▼
    ┌────────────────────┐      outbound HTTPS only (RS256 JWT -> GitHub REST API)
    │   redline-server   │────────────────────────────────────────────────────────► api.github.com
    └─────────┬──────────┘
              │  PostgreSQL v3 wire (SCRAM-SHA-256, zero host ports)
              ▼
    ┌────────────────────┐
    │   postgres:17      │
    └────────────────────┘
```

- **Zero inbound webhooks:** `redline-server` never exposes a GitHub webhook endpoint. CI uploads scan payloads via `POST /api/v1/uploads`, and `redline-server` makes outbound HTTPS calls to `api.github.com` to create/update Check Runs and sticky PR comments (`<!-- redline:project=<key> -->`) pinned strictly to `head_sha`.
- **Zero server-side repository cloning:** All code excerpts (`SourceSnippet`, max 11 lines and 2 KiB UTF-8) and cross-file taint steps are computed by `redline` in CI and re-clamped on server ingest.

## Deployment (`deploy/compose.yaml`)

### 1. Provision Secrets

For local development, generate random development secrets:

```sh
sh scripts/setup-dev.sh
```

The script only creates missing files, so it also works for production; replace individual files as needed. Keep `chmod 700` on the directory and `chmod 644` on the files so the non-root container users can read `/run/secrets/*`.

| Secret File (`deploy/secrets/`) | Used by | Purpose |
|---------------------------------|---------|---------|
| `db_password` | `db`, `db-roles`, `redline-migrate` | Password of `redline`, the bootstrap role that owns the schema |
| `db_app_password` | `db-roles`, `redline-server` | Password of `redline_app`, the runtime role |
| `admin_password` | `redline-migrate` | Initial password of the dashboard user `admin` (12 to 256 bytes), used only while no user exists |
| `redline_token` | `redline-server` | Shared API token with member rights on all projects. Prefer project tokens for CI |
| `github_app_private_key` | `redline-server` | GitHub App RSA key (PKCS#1 or PKCS#8 PEM, at least 2048 bits). Ignored unless `REDLINE_GITHUB_APP_ID` is set |

### 2. Settings

Set these in the environment of `docker compose` or in an `--env-file`. Each has exactly one source; the Compose file derives the server's own variables from them.

| Variable | Default | Purpose |
|----------|---------|---------|
| `REDLINE_DOMAIN` | `localhost` | Host name browsers and the uploader use. Caddy issues an internal-CA certificate for it |
| `REDLINE_HTTPS_PORT` | `8443` | Published HTTPS port. Together with the domain it forms `REDLINE_PUBLIC_URL`, the only origin accepted for dashboard changes and the base of GitHub links |
| `REDLINE_BIND_ADDR` | `127.0.0.1` | Host address of the listener. Set a private interface address for internal access, never a public one |
| `REDLINE_GITHUB_APP_ID` | empty | Enables GitHub decoration and makes a valid private key mandatory |
| `REDLINE_SECRETS_DIR` | `./secrets` | Directory of the secret files, relative to `deploy/` |

The server refuses to start (exit code 2, reason in its log) if a configured secret file is missing or empty, the public URL is not an `https://` origin, or a GitHub App ID is set without a valid key.

### 3. Start & Verify Stack

```sh
export REDLINE_DOMAIN=redline.internal REDLINE_BIND_ADDR=10.0.0.5
docker compose -f deploy/compose.yaml up -d --build

docker compose -f deploy/compose.yaml exec -T caddy \
  cat /data/caddy/pki/authorities/local/root.crt > redline-ca.crt
curl -fsS --cacert redline-ca.crt https://redline.internal:8443/readyz
```

Install `redline-ca.crt` in the trust store of browsers and of the uploader runner. Do not disable certificate checks.

To run a published release instead of a source build, see [compatibility.md](compatibility.md#verifying-a-release) and add `--env-file release.env -f deploy/compose.yaml -f deploy/compose.release.yaml`. Checks, backups, recovery, and upgrades are in [operations.md](operations.md).

### 4. Startup Order and Database Roles

1. `db` starts with `redline` as bootstrap role.
2. `db-roles` creates or updates `redline_app`. This role is no superuser, cannot create roles, databases, or tables, and cannot change the migration ledger.
3. `redline-migrate` applies `server/migrations/*.sql` as `redline`, creates the first admin, and exits. It holds an advisory lock, and each file runs in its own transaction.
4. `redline-server` starts as `redline_app` only if both steps succeeded. `/readyz` returns 200 once the schema matches the migrations shipped with the server.

Both one-shot steps run on every `docker compose up` and are safe to repeat. Stacks created before this split keep their data: the existing `redline` role stays the owner, and `sh scripts/setup-dev.sh` adds the missing `db_app_password`.

### 5. Verification

| Command | Covers |
|---------|--------|
| `sh scripts/smoke-stack.sh` | Whole stack over TLS in an isolated project, including invalid settings and outages |
| `sh scripts/test-live-db.sh` | Server behavior on PostgreSQL 17 with the runtime role; GitHub is simulated |

## GitHub App Setup (Outbound-Only PR Decoration)

1. Create a GitHub App under your user or organization:
   - **Webhook:** Disable (**Active: unchecked** — Redline uses zero inbound webhooks).
   - **Repository Permissions:**
     - `Checks`: **Read and write**
     - `Pull requests`: **Read and write**
     - `Metadata`: **Read-only**
2. Generate a private key, place it at `deploy/secrets/github_app_private_key`, and set `REDLINE_GITHUB_APP_ID=<app-id>`.
3. Install the GitHub App on target repositories and note the numeric `installation_id`.
4. In the Redline web UI (`/projects/<key>/settings`) or via `PUT /api/v1/projects/{key}/github-binding`, bind the project strictly to `(repository_slug, installation_id)`. Every project maps 1:1 to a single `owner/repo` so one project token can never decorate another repository's PRs.
5. **Stale & Triage Refresh:**
   - Uploads carry the GitHub Actions run ID. A result from an older run than the current head's is stored as `superseded` and changes neither findings nor Check Runs. Re-running a workflow replaces the result of the same head.
   - Each head has one Check Run and each PR one comment per project. Later updates edit them in place, and a re-run adds annotations only for findings the check does not show yet. GitHub cannot remove inline annotations, so annotations of findings triaged later remain visible; the summary is current.
   - A head whose scan failed or produced no report gets a `neutral` Check Run titled "No result", never a success. So does a report whose checkout does not contain the head.
   - Triaging a PR finding (`accepted` / `false_positive` / `open`) in the Solid UI recomputes the PR's Quality Gate and asynchronously refreshes the GitHub Check Run conclusion (`success`, `failure`, or `neutral` for `partial` scans) on the PR's latest `head_sha` via the 15-second background worker tick.

## OSV Advisory Bundle Import

`redline-server` matches lockfile dependencies against offline/air-gapped OSV ZIP bundles (`redline-server advisories import <FILE.zip>`, bounded against zip-slip and zip bombs):
- Supported exact version comparators: **npm** (SemVer), **Go** (SemVer `v`-prefixed), **Cargo** (SemVer), **Maven/Gradle** (`gradle.lockfile` `pkg:maven/...` qualifier-aware numeric/pre-release ordering), **Pub** (`pubspec.lock`), and **SwiftPM** (`Package.resolved` SemVer tags).
- Non-SemVer VCS/branch pins (e.g., SwiftPM `rev:<sha>` or branch pins without a version range match) are marked `advisory_status = "unchecked"` rather than silently reported clean.

## Secret Rotation Procedures

1. **Project API Tokens (`rlp_...`):**
   - Mint a replacement token in `/projects/<key>/settings` (`POST /api/v1/tokens`), update `REDLINE_TOKEN` in GitHub Actions secrets, then revoke the old token (`DELETE /api/v1/tokens/{tokenId}`). Only SHA-256 token digests are stored in PostgreSQL.
2. **Browser Sessions:**
   - Sessions expire after 24 hours. To end all of them now: `docker compose -f deploy/compose.yaml exec db psql -U redline -d redline -c 'DELETE FROM sessions'`.
3. **GitHub App Private Key:**
   - Generate a new private key in GitHub App settings, replace `deploy/secrets/github_app_private_key`, run `docker compose -f deploy/compose.yaml up -d --force-recreate redline-server`, and delete the old key in GitHub.
4. **Runtime Database Password (`redline_app`):**
   - Replace `deploy/secrets/db_app_password` and run `docker compose -f deploy/compose.yaml up -d --force-recreate db-roles redline-migrate redline-server`.
5. **Owner Database Password (`redline`):**
   - Run `ALTER ROLE redline WITH PASSWORD '<new>'` inside `db`, then replace `deploy/secrets/db_password`.

Backup, restore, and upgrades: [operations.md](operations.md).
