# ADR-0003: Flat Canonical IR, SyntaxTable Hooks, and Per-Language Semantic Binders

- Status: accepted
- Date: 2026-12-24

## Context

Redline must ship 6 full AST parser families in pure Blood (TypeScript/JavaScript incl. JSX/TSX, Go, Rust, Kotlin, Dart, and Swift) with full static analysis: pattern & AST rules, intra-file and cross-file taint tracking, cyclomatic/cognitive complexity, parameter/function metrics, token-based clone detection, and inline suppressions — without recursive stack overflows or Blood ownership cycle hazards on hostile deeply nested inputs.

## Decision

1. **Flat Index-Based Canonical IR Arena (`NodeId(u32)`):**
   - Each parsed file produces an immutable flat arena of `IrNode` records addressed by `NodeId(u32)` (`0` reserved or root-indexed) with contiguous child index ranges, half-open byte spans `[start, end)`, and an O(log N) newline offset table mapping byte offsets to 1-indexed `(line, col)`.
   - Zero pointer cycles, zero reference counting, and zero recursive tree traversal: all AST walks (`walk()`) and Pratt/recursive-descent parser frames use explicit heap stacks bounded by a configurable nesting cap (emitting a structured `Warning` and incrementing `incomplete_files` on breach).
   - Language-specific grammar details that do not belong in universal `NodeKind` variants attach to a compact `LangExt` side-table keyed by `NodeId` rather than polluting shared node layouts or forcing raw source re-parsing.

2. **`SyntaxTable` with Explicit Per-Language Hooks:**
   - Shared engine passes (duplication token stream, generic pattern matching, function/file length, comment/suppression extraction) operate uniformly over Canonical IR + each language's `SyntaxTable`.
   - Because complexity and parameter semantics vary across grammars (e.g., Go grouped parameter lists `a, b, c int` count 3 parameters; Rust `loop`/`match` and Kotlin `when`/elvis `?:` differ in cyclomatic vs cognitive increments), `SyntaxTable` exposes explicit per-language complexity and parameter-counting hooks instead of hardcoding `match lang` branches inside `measures` or `rules/engine`.

3. **Per-Language `SemanticBinder` Contract:**
   - Every language implements `SemanticBinder` over its Canonical IR + `LangExt`, building lexical scope trees, declaration-to-reference bindings, shadowing resolution, import/export tables, and lightweight local/receiver type bindings (constructors and literals).
   - Intra-file taint (Phases 3 & 6) and cross-file symbol/taint summaries (Phase 7) consume `SemanticBinder` outputs so shadowed variables (`let x = taint; { let x = "safe"; sink(x); }`) do not trigger false positives.

## Consequences

- Adding a 7th language (e.g., Python) requires adding its parser, `LangExt` entries, `SyntaxTable` hooks, `SemanticBinder`, rule catalog, and `LockfileParser`, while `rules/engine`, taint propagation core, `duplication`, `report/`, server ingest, DB schema, and Solid UI remain untouched.
- Flat `Vec`-backed arenas play cleanly with Blood's zero-RC ownership model and serialize cleanly across the Phase 3/7 `WorkerRequest`/`WorkerResponse` boundary.
