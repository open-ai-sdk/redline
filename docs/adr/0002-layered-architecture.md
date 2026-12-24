# ADR-0002: Layered Modular Architecture & Zero-I/O Domain

- Status: accepted
- Date: 2026-12-24

## Context

Redline analyzes untrusted source repositories, lockfiles, git histories, coverage XML reports, and custom declarative TOML rule files, and serves reports over an authenticated HTTP API. Any bug in file traversal, process execution, decompression, or network handling must be isolated to a tiny, auditable surface, while parsing, semantic binding, rule matching, taint propagation, metrics, duplication, and quality-gate evaluation must remain 100% deterministic and testable in memory without host I/O.

## Decision

Enforce a strict downward-only layered architecture across the workspace (`shared <- domain <- infra <- app <- interface`):

| Layer | Location | Allowed Host Capabilities (`needs`) | Responsibility |
|-------|----------|-------------------------------------|----------------|
| **Interface** | `cli/src/*`, `server/src/api*`, `web/` | `Stdio`, `Env`, `Net`, `Signals` | CLI argument parsing, terminal-escaped text/JSON/SARIF/SBOM rendering, HTTP routing, auth/CSRF middleware |
| **Application** | `core/src/app/*`, `server/src/{ingest,issues,jobs}` | Delegated via `infra` services | Pipeline orchestration, `WorkerRequest`/`WorkerResponse` DTO boundary, transaction coordination |
| **Infrastructure** | `core/src/infra/*`, `server/src/{db,github,advisories}` | `Fs`, `Process`, `Net`, `Clock`, `Random` | Symlink-free bounded file walking, hardened git-object reads, worker subprocess IPC, PostgreSQL queries, outbound HTTPS |
| **Domain** | `core/src/domain/*` | **NONE (strictly zero I/O)** | Canonical IR, 6 AST parsers, `SemanticBinder` implementations, built-in & TOML rules, intra/cross-file taint, metrics, duplication, coverage parsers, Myers diff, quality gate |
| **Shared** | `core/src/shared/*` | **NONE** | Plain data models (`Span`, `Lang`, `Issue`, `IssueStatus`, `SourceSnippet`, `TaintStep`, `Metric`, `GateState`, `SyntaxTable`, `LockfileParser`), FNV-1a & SHA-256 fingerprinting |

### Automated Enforcement

1. **Blood capability & service checker:** Functions in `core/src/domain/` declare zero `needs { ... }` clauses; attempting to call any `std.sys.*` or `std.os.*` operation without `needs` fails compilation immediately.
2. **Architecture fitness test (`core/tests/architecture_test.blood`):** Walks every `.blood` file under `core/src/domain/` and fails loudly if any non-comment line references `std.sys.*`, `std.os.*`, `extern service`, `needs {`, `dbg(`, `http.`, `pg.`, `tls.io`, `redline_core.infra`, `redline_core.app`, `redline_cli`, or `redline_server`.

## Consequences

- Every parser, binder, rule, taint pass, coverage parser, and quality gate runs purely on in-memory byte/string slices and deterministic budgets, making property/fuzz testing and byte-identical caching straightforward.
- All filesystem, git subprocess, clock, and network effects must enter through explicit `infra` boundaries.
