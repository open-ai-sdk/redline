# Redline Server, GitHub App Bot & Operations Guide

## Architecture Overview

```
GitHub Runner (CLI) / Browser (Solid SPA)
              │  HTTPS (TLS 1.3, CSP, 55 MB body cap)
              ▼
         ┌─────────┐      static SPA (/srv/web)
         │  caddy  │◄────────────────────────── redline-web (dist init)
         └────┬────┘
              │  http://redline-server:8080 (private bridge network)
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

- **Zero inbound webhooks:** `redline-server` never exposes a GitHub webhook endpoint. CI uploads scan payloads via `POST /api/v1/analyses`, and `redline-server` makes outbound HTTPS calls to `api.github.com` to create/update Check Runs and sticky PR comments (`<!-- redline-pr-summary -->`) pinned strictly to `head_sha`.
- **Zero server-side repository cloning:** All code excerpts (`SourceSnippet`, max 11 lines and 2 KiB UTF-8) and cross-file taint steps are computed by `redline` in CI and re-clamped on server ingest.

## Deployment (`deploy/compose.yaml`)

### 1. Provision Secrets

For local development, generate random development secrets:

```sh
sh scripts/setup-dev.sh
```

For production, populate `deploy/secrets/` (`chmod 700 deploy/secrets && chmod 644 deploy/secrets/*` so the non-root container UID `65532` can read `/run/secrets/*`) and set `REDLINE_DOMAIN` + `REDLINE_PUBLIC_ORIGIN`:

| Secret File (`deploy/secrets/`) | Purpose |
|---------------------------------|---------|
| `postgres_password` | PostgreSQL 17 `redline` role password |
| `database_url` | Full DSN: `postgres://redline:<pw>@db:5432/redline?sslmode=disable` |
| `admin_password` | Initial bootstrap password for `REDLINE_ADMIN_EMAIL` (hashed with Argon2id on first boot) |
| `session_pepper` | 32-byte hex secret mixed into session & token digests |
| `github_app_private_key.pem` | Optional 2048/4096-bit RSA PKCS#1 or PKCS#8 PEM private key for GitHub App PR decoration |

### 2. Start & Verify Stack

```sh
REDLINE_DOMAIN=redline.internal \
REDLINE_PUBLIC_ORIGIN=https://redline.internal \
docker compose -f deploy/compose.yaml up -d --build

curl -kfsS https://localhost:8443/healthz
curl -kfsS https://localhost:8443/readyz
```

## GitHub App Setup (Outbound-Only PR Decoration)

1. Create a GitHub App under your user or organization:
   - **Webhook:** Disable (**Active: unchecked** — Redline uses zero inbound webhooks).
   - **Repository Permissions:**
     - `Checks`: **Read and write**
     - `Pull requests`: **Read and write**
     - `Metadata`: **Read-only**
2. Generate a private key (`.pem`), place it at `deploy/secrets/github_app_private_key.pem`, and set `REDLINE_GITHUB_APP_ID=<app-id>` on `redline-server`.
3. Install the GitHub App on target repositories and note the numeric `installation_id`.
4. In the Redline web UI (`/projects/<key>/settings`) or via `PUT /api/v1/projects/{key}/github-binding`, bind the project strictly to `(repository_slug, installation_id)`. Every project maps 1:1 to a single `owner/repo` so one project token can never decorate another repository's PRs.
5. **Stale & Triage Refresh:**
   - Out-of-order CI uploads are fenced by `analyses.id`: an older analysis never overwrites a newer PR Check Run (`decoration_state = 'superseded'`).
   - Triaging a PR finding (`accepted` / `false_positive` / `open`) in the Solid UI recomputes the PR's Quality Gate and asynchronously refreshes the GitHub Check Run conclusion (`success`, `failure`, or `neutral` for `partial` scans) on the PR's latest `head_sha` via the 15-second background worker tick.

## OSV Advisory Bundle Import

`redline-server` matches lockfile dependencies against offline/air-gapped OSV ZIP bundles (`POST /api/v1/advisories/bundle` or CLI/admin upload, bounded against zip-slip and zip bombs):
- Supported exact version comparators: **npm** (SemVer), **Go** (SemVer `v`-prefixed), **Cargo** (SemVer), **Maven/Gradle** (`gradle.lockfile` `pkg:maven/...` qualifier-aware numeric/pre-release ordering), **Pub** (`pubspec.lock`), and **SwiftPM** (`Package.resolved` SemVer tags).
- Non-SemVer VCS/branch pins (e.g., SwiftPM `rev:<sha>` or branch pins without a version range match) are marked `advisory_status = "unchecked"` rather than silently reported clean.

## Secret Rotation Procedures

1. **Project API Tokens (`rlp_...`):**
   - Mint a replacement token in `/projects/<key>/settings` (`POST /api/v1/projects/{key}/tokens`), update `REDLINE_TOKEN` in GitHub Actions secrets, then revoke the old token (`DELETE /api/v1/projects/{key}/tokens/{tokenId}`). Only SHA-256 token digests are stored in PostgreSQL.
2. **Admin/User Passwords & Sessions (`session_pepper`):**
   - Rotate `deploy/secrets/session_pepper` and restart `redline-server` to invalidate all active browser session cookies immediately.
3. **GitHub App Private Key:**
   - Generate a new private key in GitHub App settings, replace `deploy/secrets/github_app_private_key.pem`, restart `redline-server`, and delete the old key in GitHub.
4. **PostgreSQL Password:**
   - Execute `ALTER ROLE redline WITH PASSWORD '<new>';` inside `db`, update `deploy/secrets/postgres_password` and `deploy/secrets/database_url`, and restart `db` + `redline-server`.

## PostgreSQL 17 Backup & Restore

### Backup (Consistent Custom-Format Dump)

```sh
docker compose -f deploy/compose.yaml exec -T db \
  pg_dump -U redline -d redline --format=custom --no-owner --no-acl \
  > "redline-backup-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

### Restore & Verify

```sh
docker compose -f deploy/compose.yaml stop redline-server

cat redline-backup.dump | docker compose -f deploy/compose.yaml exec -T db \
  pg_restore -U redline -d redline --clean --if-exists --no-owner --no-acl

docker compose -f deploy/compose.yaml start redline-server
curl -kfsS https://localhost:8443/readyz
```
