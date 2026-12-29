# Compatibility

Redline is pre-alpha and offers no general stable API. During the internal pilot, only the following is kept stable. Anything not listed here can change in any release.

## Platform

Released artifacts are **linux/amd64** only: the CLI (glibc 2.36 or newer, verified on Ubuntu 24.04) and the server and web images. Source builds on other platforms work but are not release-tested.

## CLI

- Exit codes: `0` success, `1` quality gate failed, `2` usage or operational error. A partial scan exits `0` unless `--fail-on-incomplete` is set.
- `redline upload` exits `1` when the **server's** gate failed. The server applies its own policy and triage, so this can differ from the exit code of `redline scan`.
- `redline scan --upload` keeps the local exit code, but exits `2` if the server could not match the scan to the uploaded commit.
- `redline.toml` and custom rule files are TOML 1.0. Keys documented in [usage.md](usage.md) and [rules.md](rules.md) keep their meaning. Unknown keys are errors.
- The JSON report carries `schema_version: 1`. New warning kinds may appear within that version.

## CLI and server

**Upgrade the server first, then the CLI.** A server accepts uploads from its own version and from the previous release. An older server rejects uploads from a newer CLI, because unknown fields are errors by design.

| Upload field | Since | If absent |
|--------------|-------|-----------|
| `scan_identity` | 0.1.0 | Shown as "unreported" |
| `pull_request.run_id`, `run_attempt` | 0.1.0 | Late uploads cannot be detected. Once a pull request has results with a run ID, uploads without one are stored as superseded |

## Database

Migrations only move forward, and each is recorded with a checksum. A server refuses to report ready on a schema it does not know. Going back to an older version means restoring a backup: see [operations.md](operations.md#upgrade).

## Verifying a release

```sh
sha256sum -c SHA256SUMS
```

`inventory.json` ties the tag to its commit, CLI checksum, and image digests. `release.env` pins the images by digest for Compose. Workflow callers pin the reusable workflows to the same commit (`workflow_ref`).
