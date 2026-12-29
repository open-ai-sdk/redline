# Redline

Self-hosted static code scanner written **100% in pure Blood** (`redline_core`, `redline_cli`, `redline_server`) with a **TanStack Router (SolidJS)** web dashboard (`web/`) and hardened **PostgreSQL 17 + Caddy TLS** Docker Compose deployment (`deploy/`).

> [!WARNING]
> Redline targets pinned Blood `v0.0.22` (`0d07ddcf89721ce27cff19f8a346029fc0f28937`), which is early pre-alpha with unaudited cryptography and TLS. Caddy terminates external TLS in `deploy/compose.yaml`; see [`docs/security.md`](docs/security.md) and [`docs/adr/0001-blood-baseline.md`](docs/adr/0001-blood-baseline.md) for full threat model and residual risk boundaries.

## Capabilities

- **6 Pure-Blood Iterative AST Parsers + Semantic Binders + `SyntaxTable` Hooks:**
  TypeScript/JavaScript (incl. JSX/TSX), Go, Rust, Kotlin, Dart, and Swift — zero `tree-sitter` C FFI, zero call-stack recursion, deterministic size/nesting/time budgets.
- **174 Built-in Rules + TOML 1.0 Custom Rules:**
  Reserved language prefixes (`js/`, `go/`, `rs/`, `kt/`, `dart/`, `swift/`), linear-time `pkg/regex`, inline/file suppressions (`redline-ignore*`, `NOSONAR`, `#[allow(clippy::...)]`), and zero YAML attack surface.
- **Scope-Aware Intra-File & Cross-File Taint Analysis:**
  Lexical `SymbolId` tracking (zero false positives on shadowed bindings), template interpolation (`${x}`, `$x`, `\(x)`), argument-slot-precise sinks, and canonically sorted bounded fixed-point cross-file propagation emitting multi-file `TaintStep[]` with bounded `SourceSnippet`s.
- **Measures, Duplication, Coverage & SBOMs:**
  34 project & new-code metrics, rolling-window FNV-1a clone detection, LCOV/JaCoCo XML/Cobertura XML coverage import, hardened git-object `--new-code` Myers diffing, CycloneDX 1.6 & SPDX 2.3 SBOM export (`package-lock.json`, `go.mod`/`go.sum`, `Cargo.lock`, `gradle.lockfile`, `pubspec.lock`, `Package.resolved`), and OSV ZIP advisory matching.
- **Hardened Worker Pool & Content-Addressed Scan Cache:**
  Isolated `redline __worker` subprocesses (`RLIMIT_CORE=0`, `RLIMIT_NOFILE=16`, 16 MiB frame cap, watchdog kill, 3-strike circuit breaker) and opt-in `--cache[=DIR]` producing byte-identical Text, JSON, and SARIF 2.1.0 outputs.
- **PostgreSQL 17 API Server, Outbound GitHub App Bot & SolidJS UI:**
  Argon2id sessions (`SameSite=Strict` + `X-Redline-CSRF` + `Origin` + `admin`/`member` RBAC), pure-Blood RS256 GitHub App Check Runs + sticky PR comments pinned to `head_sha` (zero inbound webhooks, zero server-side repo cloning), split secretless fork-PR workflows, and a TanStack Router + SolidJS dashboard (`web/`).

## Pinned Toolchain Setup & Verification

```sh
export PATH="$HOME/.blood/bin:$PATH"
export BLOOD_CC="/opt/homebrew/opt/llvm/bin/clang" # macOS arm64 if /usr/bin/clang is Apple Clang 16.0
blood --version

# Blood workspace checks, tests (dev + release), lint, and binaries
blood pkg fetch
blood check --all-errors
blood test
blood test --release
blood lint core/ cli/ server/ spikes/

mkdir -p target
blood build redline_cli.main -o target/redline
blood build redline_server.main -o target/redline-server

# SolidJS + TanStack Router web UI verification
(cd web && bun install --frozen-lockfile && bun run typecheck && bun run test && bun run build)

# Needs Docker: server suite on PostgreSQL 17, then the whole stack end to end
sh scripts/test-live-db.sh
sh scripts/smoke-stack.sh
```

## Quick Start (Docker Compose Stack)

```sh
sh scripts/setup-dev.sh
docker compose -f deploy/compose.yaml up -d --build

docker compose -f deploy/compose.yaml exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > redline-ca.crt
curl -fsS --cacert redline-ca.crt https://localhost:8443/readyz

./target/redline scan . --format sarif --output redline.sarif
./target/redline sbom . --format cyclonedx --output sbom.cdx.json
```

## Documentation

- [`docs/usage.md`](docs/usage.md) — CLI commands, exit codes, `--cache`, `--jobs`, `--new-code`, baselines, SBOMs, and split fork-PR CI
- [`docs/rules.md`](docs/rules.md) — 174 built-in rules, cross-file taint, suppressions, and custom TOML 1.0 rule authoring
- [`docs/server.md`](docs/server.md) — Docker Compose + Caddy TLS deployment, settings, database roles, GitHub App setup, and secret rotation
- [`docs/operations.md`](docs/operations.md) — Checks, recovery, backup and restore, upgrades
- [`docs/compatibility.md`](docs/compatibility.md) — What stays stable between releases, and how to verify a release
- [`docs/pilot.md`](docs/pilot.md) — Onboarding repositories to the advisory pilot and measuring it
- [`docs/security.md`](docs/security.md) — Threat model, worker isolation boundaries, fork-PR untrusted upload posture, and Blood `v0.0.22` residual risks
- [`docs/api-contract.json`](docs/api-contract.json) — Frozen REST API, enum, deep-link, and CSRF contract shared between `redline-server` and `web/`
- [`docs/grammars/`](docs/grammars/) & [`docs/adr/`](docs/adr/) — Language grammar specifications (`kotlin`, `dart`, `swift`) and Architecture Decision Records
