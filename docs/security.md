# Redline Security Posture & Threat Model

## 1. Untrusted Repository Scanning (`redline_core` & `redline_cli`)

Redline treats every scanned source file, lockfile, coverage report, `.gitignore`, `redline.toml`, and git repository object as **untrusted attacker-controlled input**:

- **Zero code execution:** Redline never executes `build.rs`, `build.gradle`, `Package.swift`, `package.json` scripts, compiler plugins, or external linters.
- **Symlink & path-traversal defenses:** `infra/scanner` checks `Fs.lstat` on the scan root, skips `DirEntry.kind == .Symlink`, and reads files through `Fs.read_regular_bounded_nofollow` (`O_NOFOLLOW` + regular-file verification).
- **Iterative bounded AST parsers:** All 6 pure-Blood AST parsers and semantic binders use explicit heap frame stacks (zero call-stack recursion) with configurable per-file byte caps (`1 MiB` default), binary NUL detection, strict UTF-8 validation, nesting depth caps (`256` default), parse step budgets, and monotonic wall-clock deadlines (`2s` default).
- **Safe git diffing:** `--new-code <ref>` invokes `git` with `--no-optional-locks`, `protocol.allow=never`, `-c core.fsmonitor=false`, and explicit `--` argument separators to read git blob objects without touching hooks or network remotes, bounded by Myers `MAX_MYERS_EDIT_DISTANCE` and a 1-second per-file diff budget.
- **XXE-free XML, TOML 1.0 & linear-time Regex:** JaCoCo/Cobertura XML parsing uses Blood's non-expanding `pkg/xml` scanner (`<!DOCTYPE>` / `&xxe;` entities are never fetched or expanded); custom rules accept **TOML 1.0 only** (zero YAML parser); user rule regexes run on Blood's linear-time `pkg/regex` engine.
- **Terminal escape sanitization:** CLI text output sanitizes control characters, CSI/OSC ANSI escape sequences (`\x1b]52;...`), carriage returns, and BEL bytes from untrusted filenames, rule messages, and snippets.

## 2. Worker Subprocess Isolation & Sandbox Boundaries (`ADR-0001`, `ADR-0003`)

- By default, the `redline` CLI binary analyzes files inside persistent `redline __worker` child processes communicating over 12-byte `"RLW1"` length-prefixed stdin/stdout pipes.
- **Frame & crash containment:** Frame headers enforce a hard `16 MiB` payload cap *before* buffer allocation (defeating `0xFFFF_FFFF` length OOM attacks). Crashed or hung workers are killed by process group (`SIGKILL`), emit a `WorkerCrashed` warning, increment `worker_crashes` and `incomplete_files` (setting Quality Gate state to `partial` -> GitHub Check Run `neutral`, or exit `1` under `--fail-on-incomplete`), and trip a 3-strike consecutive-failure circuit breaker.
- **Unix resource lockdown:** On Linux and macOS, `redline __worker` enforces `RLIMIT_CORE = 0` (preventing core dumps from leaking analyzed source code to disk) and lowers `RLIMIT_NOFILE` to `16`.
- **Honest kernel-sandbox boundary (`--sandbox`):** Pure-Blood v1 does **not** install a kernel `seccomp-bpf` or macOS Seatbelt syscall filter. `--sandbox best-effort` (default) enforces `RLIMIT_CORE=0` + `RLIMIT_NOFILE` + process isolation; `--sandbox require` fails closed with exit code `2` so high-assurance CI pipelines never assume kernel syscall filtering silently. Run `redline scan` inside an ephemeral container or VM when scanning hostile third-party repositories.

## 3. Fork Pull Request & Untrusted Upload Model

In split GitHub Actions CI (`pull_request` `redline scan --save-upload` -> `workflow_run` `redline upload --saved`):

- **Secret isolation:** Fork PR code runs solely in the unprivileged `pull_request` workflow with `REDLINE_TOKEN` absent. The privileged `workflow_run` workflow never checks out fork code.
- **Metadata overwrite & 1:1 repo binding:** `redline upload --saved` overwrites `project`, `branch`, `commit`, `repository`, and `pull_request` (including the run ID) from trusted `workflow_run` metadata, and `redline-server` enforces a strict 1:1 `(project_id, repository_slug, installation_id)` binding before posting Check Runs or PR comments.
- **Uploader isolation:** the upload job runs on a dedicated private runner that no `pull_request` workflow may use ([pilot.md](pilot.md#uploader-runner)). The scan job runs on a GitHub-hosted runner with neither a token nor a route to the server.
- **Stored-XSS & payload-bomb protection:** `redline-server` enforces a `16 MiB` compressed body cap and streaming `64 MiB` gzip decompression bomb cap, re-clamps all `SourceSnippet`s to `<= 11` lines and `<= 2 KiB` UTF-8, and serves strict CSP headers via Caddy. `redline-web` (SolidJS) renders all paths, messages, and code lines exclusively via escaped JSX text nodes (**zero `innerHTML`**).
- **Scan identity is a claim:** scanner version, profile hash, and checkout commit come from the same untrusted report. They expose honest mistakes, such as scanning the wrong commit, but do not prove what was scanned.
- **Inherent split-CI limitation:** Because the fork `pull_request` runner produces the saved JSON report artifact, a malicious fork workflow modification could fabricate or omit findings *for its own PR `head_sha`*, potentially causing its own PR Check Run to appear green. Mitigate by requiring `CODEOWNERS` / human review on `.github/workflows/**` and running a post-merge branch scan on `main`.

## 4. Web Authentication, CSRF & RBAC

- **Sessions:** `Argon2id` password hashing (`std.crypto.argon2id` with `volatile_zero` memory wipe), 256-bit CSPRNG session tokens stored only as SHA-256 digests, `HttpOnly; Secure; SameSite=Strict` cookies, per-email/IP login rate throttling, and `admin` vs `member` RBAC.
- **CSRF defense-in-depth:** Every state-changing cookie-authenticated endpoint (`POST`, `PUT`, `PATCH`, `DELETE`) requires **both** an `Origin` header equal to `REDLINE_PUBLIC_URL` (a missing header is rejected) and a constant-time verified `X-Redline-CSRF` header token.
- **CI ingest tokens:** Scoped `rlp_...` bearer tokens authenticate only CI ingest (`POST /api/v1/uploads`, `POST /api/v1/scan-failures`) and read-only rule sync (`GET /api/v1/projects/{key}/rules`), never admin/settings mutations.
- **Database privileges:** `redline-server` connects as `redline_app`, which has no DDL, role, or superuser rights. Only the one-shot `redline-migrate` container holds the owner password.

## 5. Blood `v0.0.22` Pre-Alpha Residual Risk

Redline targets pinned Blood `v0.0.22` (`0d07ddcf89721ce27cff19f8a346029fc0f28937`). Upstream Blood explicitly marks the `0.x` compiler, `std.crypto`, and `pkg/tls` as **pre-alpha and not yet independently security-audited** (including Redline's pure-Blood CRT-blinded RS256 GitHub App JWT signer, which mitigates fault-injection key recovery via mandatory post-signature `tls.rsa_pkcs1_verify` verification). Accordingly:

1. External HTTPS/TLS 1.3 termination is handled by **Caddy** (`deploy/Caddyfile`), with `redline-server` and `postgres:17` isolated on a private internal Docker network.
2. Deployments handling regulated or high-value proprietary code should restrict `redline-server` behind a corporate VPN / zero-trust proxy until Blood reaches a `1.0` audited cryptography baseline.
