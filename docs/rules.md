# Redline Rules, Taint Analysis & Custom TOML Rules

## Built-in Language Catalogs (174 Rules)

Redline ships **174 pure-Blood built-in rules** across 6 language families under reserved rule-ID prefixes:

| Language Family | Extensions | Reserved Prefix | Built-in Rules | Taint Sinks (`sql`, `command`, `path`, `xss`, `ssrf`, `redirect`, `code`) |
|-----------------|------------|-----------------|----------------|---------------------------------------------------------------------------|
| TypeScript / JavaScript | `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs` | `js/` | 32 | Express/Fastify/Hono/Fetch/DOM -> SQL, OS cmd, fs, XSS, SSRF, redirect, `eval` |
| Go | `.go` | `go/` | 31 | `net/http`, Gin, Echo, Fiber, Chi -> `database/sql`, `os/exec`, `os.*`, `http.Redirect`, `http.Get`, `w.Write` |
| Rust | `.rs` | `rs/` | 29 | Axum, Actix-web, Rocket -> `sqlx::query`, `std::process::Command`, `std::fs`, `Html`, `reqwest`, `Redirect::to` |
| Kotlin | `.kt`, `.kts` | `kt/` | 28 | Spring MVC, Jakarta Servlet, Ktor -> JDBC/`createNativeQuery`, `Runtime.exec`/`ProcessBuilder`, `File`/`Paths`, `respondText`, `respondRedirect` |
| Dart | `.dart` | `dart/` | 27 | Shelf, `dart:io` `HttpRequest` -> `rawQuery`/`execute`, `Process.run`, `File`, `setInnerHtml`, `http.get`, `Response.found` |
| Swift | `.swift` | `swift/` | 27 | Vapor `Request`, `URLComponents` -> `db.raw`/`sqlite3_exec`, `Process`, `FileManager`, `HTML`, `URLSession`, `req.redirect` |

## Intra-File & Cross-File Taint Analysis

1. **Lexical Scope Precision (`SemanticModel` `SymbolId`):**
   Every identifier reference resolves to its exact lexical `SymbolId`. Shadowed variables in inner scopes (Go inner `:=`, Rust `let x = "safe";`, Swift `if let` vs hoisted `guard let`, JS/Kotlin/Dart block scopes) never inherit taint from outer bindings of the same name.
2. **String Interpolation & Template Tracking:**
   Tracks taint across `+` concatenation, JS/TS `` `${x}` ``, Kotlin/Dart `"$x"` and `"${x}"`, and Swift `"\(x)"`.
3. **Argument-Slot Sink Precision:**
   Parameterized queries such as Go `db.Query("SELECT * FROM users WHERE id = $1", untrustedId)` inspect slot `0` (the constant SQL query string) rather than bind parameter slot `1`, avoiding false positives, whereas `http.Redirect(w, r, targetUrl, 302)` inspects slot `2` (`targetUrl`).
4. **Cross-File Taint Summaries (`ProjectTaintIndex`):**
   Propagates `param -> sink`, `param -> return`, and `returns_fresh_source` across module/package imports in all 6 languages via canonically sorted bounded fixed-point iteration (`<= 16` passes, `<= 12` witness hops) with shortest-witness-path tie-breaking. Every emitted `TaintStep` carries its own root-relative `file_path` and bounded `SourceSnippet`.

## Inline Suppressions

Redline honors inline, next-line, and file-level suppression comments across all 6 languages:

```ts
// redline-ignore-file js/console-log -- CLI entrypoint intentionally writes to stdout

// redline-ignore-next-line js/eval-detected -- sandboxed legacy test fixture
eval(code);

const legacy = eval(expr); // redline-ignore js/eval-detected
const compat = eval(expr); // NOSONAR
```

In Rust files, `#![allow(clippy::all)]` (file-level) and `#[allow(clippy::...)]` / `#[expect(clippy::...)]` (next-line) are also honored.

## Custom Declarative Rules (**TOML 1.0 Only**)

> [!IMPORTANT]
> Redline v1 accepts **TOML 1.0 (`.toml`) exclusively** for custom declarative rules (both via `--rules <file.toml>` and server-managed custom rules). `.yaml` / `.yml` rule files are rejected immediately to eliminate YAML parser attack surface.

All custom rule `regex` matchers execute through Blood's linear-time NFA/DFA engine (`pkg/regex`), preventing catastrophic backtracking (`ReDoS`), and each file enforces a deterministic rule evaluation step budget.

### Custom Rule Schema

Custom rule IDs **must** be namespaced (`<org-or-team>/<slug>`) and **cannot** use reserved built-in prefixes (`ts/`, `js/`, `go/`, `rs/`, `kt/`, `dart/`, `swift/`, `common/`):

```toml
[[rules]]
id = "acme/ban-raw-fetch"
lang = "ts"                   # ts | js | go | rust | kotlin | dart | swift
severity = "major"            # blocker | critical | major | minor | info
category = "code_smell"       # bug | vulnerability | code_smell
title = "Use internal apiClient wrapper instead of raw fetch()"
message = "Replace raw fetch() with apiClient.request() so retries and auth headers apply."
effort_minutes = 15
pattern = "fetch($URL)"       # AST pattern (`eval($X)`, `$EL.innerHTML = $V`, `$A == $A`)
# regex = "fetch\\("          # Optional linear-time `pkg/regex` source-line matcher
```

### Testing Custom Rules

`redline rules test` runs the scanner's own matcher on annotated source files. A comment annotates the next line:

```ts
// redline-match: acme/ban-raw-fetch
fetch(url);

// redline-no-match: acme/ban-raw-fetch
apiClient.request(url);
```

```sh
redline rules test --rules rules/custom.toml rules/fixtures/*.ts
```

It exits `1` if an expected match is missing, a forbidden match occurs, a tested rule matches an unannotated line, or a rule in the file has no matching fixture line. Several annotations can precede one line. Usage errors, unreadable files, and an annotation without a following line exit `2`.

### Server Rule Sync (`--pull-rules`) vs Split Fork-PR CI

- **Trusted branch / internal PR builds** with `REDLINE_TOKEN` can pass `--pull-rules --project <key> --url <https://redline.example>` to merge server-configured disabled rules and custom TOML rules at scan time.
- **Secretless fork-PR scans** (`--save-upload`) run without credentials and therefore **cannot** combine `--pull-rules` with `--save-upload`. Keep shared team rules checked into the repository (`redline.toml` + `--rules rules/custom.toml`) if they must run on untrusted fork pull requests.
