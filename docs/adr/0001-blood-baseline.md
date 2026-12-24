# ADR-0001: Blood Toolchain Baseline & Runtime Capability Spikes

- Status: accepted
- Date: 2026-12-24

## Context

Redline commits to a **100% pure-Blood** static analysis core (`redline_core`), CLI (`redline_cli`), and PostgreSQL-backed HTTP server (`redline_server`). Because `anomalyco/blood` is pre-alpha (`0.x`, zero backward-compatibility guarantee before `1.0`), Phase 1 pins a single verified Blood commit and empirically tests every stdlib, first-party package, and OS boundary primitive that Phases 2–7 rely upon before writing downstream parsers or server modules.

## Decision: Pinned Toolchain

- **Repository:** `https://github.com/anomalyco/blood.git`
- **Pinned tag & commit SHA:** `v0.0.22` — `0d07ddcf89721ce27cff19f8a346029fc0f28937` (`origin/production`), recorded in [`.blood-version`](../../.blood-version), [`workspace.blood`](../../workspace.blood), and [`package.lock`](../../package.lock).
- **Verified release archive SHA-256 digests (`seed.json` / `SHA256SUMS.txt`):**
  - `macos-arm64`: `c25990eff1787df0a1be04a66173f5f46c32d0c9c90766ec3b28a70d6f17d5c4`
  - `linux-x86_64`: `f2189452575967f00d754e8a9c67dc6a915f9d8e8110b65514dcf52547e20b7b`
  - `linux-arm64`: `2a40114ff137097ea3910351f8859762712af567d5d4387ccf92ed15071da468`
- **File extension & packaging model:** `.blood` source files organized via `workspace.blood` + per-package `package.blood` manifests (`batches` separating `src/` from `tests/`). Blood has no central package registry; first-party libraries under `pkg/*` resolve at `refs/tags/v0.0.22` (`0d07ddcf89721ce27cff19f8a346029fc0f28937`) with BLAKE3 content hashes locked in `package.lock`.
- **macOS arm64 Clang note:** Apple Command Line Tools `/usr/bin/clang` 16.0.0 lowers LLVM's `"probe-stack"="inline-asm"` attribute at `-O0` (`--dev` / default `blood test`) into an undefined `_inline-asm` symbol, whereas `--release` or `BLOOD_CC=/opt/homebrew/opt/llvm/bin/clang` (LLVM Clang 19+/23.x) compiles and links both `--dev` and `--release` cleanly.

## Empirical Spike Verdicts (`spikes/*_spike.blood`)

| Primitive / Requirement | Spike File | Blood Module | Verdict | Notes & Constraints |
|-------------------------|------------|--------------|---------|---------------------|
| PostgreSQL 17 wire client, `pg_advisory_lock`, parameterized queries, `Conn.tx` rollback | `spikes/pg_and_pool_spike.blood` | `pkg/pg` | **PASS** | Pure-Blood PostgreSQL v3.0 wire protocol + SCRAM-SHA-256; linear `pg.Conn` enforces explicit `close()`. `dial_tcp` dials IPv4 addresses. |
| Connection pooling & lease eviction | `spikes/pg_and_pool_spike.blood` | `pkg/pool` | **PASS** | `pool.Pool<pg.Conn>` supports ` ?Discard` linear connections via `LeaseTicket`, `release_if_healthy`, `evict_expired`, and `Pool.into_idle(move p)`. |
| Background timers & `SIGTERM` graceful drain | `spikes/pg_and_pool_spike.blood`, `server/src/main.blood` | `std.tasks`, `std.sys.Signals`, `pkg/http` | **PASS** | `Signals.open([.Int, .Term])` pairs directly with `http.serve_on_signals` (`drain_ms` default 5s) and `std.tasks` `race` / `sleep`. |
| HTTP server routing & in-process testing | `server/tests/health_test.blood` | `pkg/http` (`http.App`, `http.Call.Loopback`) | **PASS** | `http.App` + `http.Call.Loopback` tests `/healthz` (`200`) and `/readyz` (`200`/`503`) with zero socket overhead. |
| Outbound HTTPS/TLS 1.3, timeouts & SSRF IP guards | `spikes/http_and_archive_spike.blood` | `pkg/http`, `pkg/tls` | **PASS** | `ClientFetchConfig.default()` fails closed on cleartext `http://` and non-global RFC 6890 / cloud metadata IPs (`169.254.169.254`); `http.is_private` covers IPv4 & IPv4-mapped IPv6. |
| Streaming bounded gzip (bomb defense) | `spikes/http_and_archive_spike.blood` | `std.compress.gzip` | **PASS** | `gzip.Decoder.with_options(Options { max_out })` stages fixed `32 KiB + 64 KiB` window memory and aborts bombs with `Error.OutputTooLarge`. |
| Bounded OSV ZIP reader & zip-slip check | `spikes/http_and_archive_spike.blood` | `pkg/zip` | **PASS** | `zip.Archive.from_bytes_with` enforces `max_entries`, `max_archive_bytes`, `max_entry_bytes`, `max_inflated_bytes`, `max_inflate_bytes`, and `1032:1` DEFLATE ratio cap before inflating. |
| SHA-256, CSPRNG, Argon2id, constant-time compare | `spikes/crypto_spike.blood` | `std.crypto`, `std.sys.Random` | **PASS** | Pure-Blood `sha256`, `argon2id` (RFC 9106 v1.3 with `volatile_zero` memory wipe), `ct_eq` / `ct_eq_fixed`, and OS `getentropy` via `std.sys.Random`. |
| **RS256 JWT signing (GitHub App auth)** | `spikes/crypto_spike.blood` | `pkg/jwt`, `pkg/tls`, `std.bigint` | **PASS (CONFIRMED PURE-BLOOD RS256)** | `pkg/jwt` natively signs only `HS256`/`HS384`/`HS512`/`EdDSA`. User confirmed pure-Blood RS256 implementation for Phase 4 using `tls.DerReader` (PKCS#1/PKCS#8 PEM/DER), CRT modular exponentiation with blinding, `std.crypto.sha256`, and post-sign Bellcore consistency check via `tls.rsa_pkcs1_verify` (already spiked and verified on a 2048-bit OpenSSL key in `crypto_spike.blood`). |
| Child pipes (>256 KiB concurrent drain) & watchdog timeout kill | `spikes/process_and_sandbox_spike.blood` | `std.sys.Process`, `std.sys.IoChild` | **PASS** | `Process.run_status` polls stdout & stderr concurrently without 64 KiB pipe deadlock; `spawn_io(..., own_group: true)` + `wait_within` + `abort()` sends `SIGKILL` and reaps with zero zombies. |
| `RLIMIT_CORE=0`, `RLIMIT_NOFILE` & OS sandbox FFI | `spikes/process_and_sandbox_spike.blood` | `extern service` (`ffi: Ffi`) | **PASS (FFI CALLABLE)** | `getrlimit`/`setrlimit` work cleanly via typed `@repr(C) struct RLimit` + `extern service`. macOS `sandbox_init` (deprecated Apple API) and Linux `prctl`/`seccomp` require `ffi: Ffi` (`allow_ffi`), so Phase 7 will default to `rlimit` + isolated worker pipes and gate OS sandboxing behind opt-in `--sandbox`. |
| Strict TOML 1.0, XXE-safe XML scanner, linear-time regex, monotonic clock | `spikes/config_xml_clock_spike.blood` | `pkg/toml`, `pkg/xml`, `pkg/regex`, `std.sys.Clock` | **PASS** | `toml.parse_with(..., .V1_0)` rejects duplicate keys & depth > 64; `xml.Scanner` never loads DTDs or external entities (`&xxe;` stays literal); `pkg/regex` default DFA/PikeVM engine never backtracks; `Clock.now()` provides monotonic nanoseconds. |

## Residual Risks

- Blood `0.0.22` `std.crypto` and `pkg/tls` carry upstream's pre-alpha unaudited warning; Redline documents this transparently in `README.md` and Phase 7's `docs/security.md`, runs behind Caddy TLS in `deploy/compose.yaml`, and isolates untrusted repository parsing in resource-capped worker processes.
