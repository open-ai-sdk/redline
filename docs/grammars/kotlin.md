# Kotlin Grammar & Semantic Specification Note (`parsers/kotlin`, `semantic/kotlin`)

## Scope & Goals

Pure-Blood iterative explicit-stack Kotlin (`.kt`, `.kts`) AST parser and lexical `SemanticBinder` mapping onto Redline's shared Canonical IR (`IrArena`) and `SyntaxTable` (`Lang.Kotlin`), obeying strict `max_file_bytes`, `max_nesting_depth`, `max_parse_steps`, and per-file monotonic deadline guards.

## Lexing & Token Disambiguation

1. **Nested Block Comments:** Kotlin allows nested `/* ... /* ... */ ... */` comments (`LexerOptions.nested_block_comments = true`).
2. **Backtick Escaped Identifiers:** `` `when` `` or `` `should parse request` `` in test method names are treated as `Ident` tokens inside declaration and member positions.
3. **Triple-Quoted Raw Strings & String Templates:** `"""..."""` multiline strings and `"hello $user / ${user.id}"` templates emit `LexKind.TemplateLit` when containing `$` interpolations so intra/cross-file taint resolves interpolated symbols against `SemanticModel`.
4. **Null-Safety & Range Operators:** `?.` (safe call), `?:` (Elvis), `!!` (not-null assertion), `::` (callable reference), `..` and `..<` (ranges), `->` (lambda / `when` arrow).

## Handled Grammar Constructs -> Canonical IR Mapping

- **File Header:** `package com.example.api` (`ModuleDecl`), `import io.ktor.server.*` / `import foo.Bar as Baz` (`ImportDecl`).
- **Annotations:** `@RestController`, `@GetMapping("/orders")`, `@Suppress(...)` (`Attribute`).
- **Type Declarations:** `class`, `data class`, `sealed class`, `enum class`, `annotation class`, `value class` (`ClassDecl`), `interface` / `fun interface` (`InterfaceDecl`), `object` / `companion object` (`ClassDecl` with `ext("object", name, 0)`). Primary constructor parameters `(val repo: OrderRepo, private var limit: Int)` emit `ParamList` + `VarDecl` property bindings in class scope.
- **Functions & Extensions:** `suspend inline fun <T> ReceiverType.name(a: Int = 1): Ret = expr` or `{ ... }` -> `FunctionDecl` / `MethodDecl` (recording extension receiver type in `LangExt` and `SemanticModel.receiver_types`).
- **Properties & Locals:** `val` (`SymbolKind.Const`) and `var` (`SymbolKind.Var`), destructuring `val (a, b) = pair`, `by lazy { ... }` delegates.
- **Control Flow & Expressions:**
  - `if (cond) a else b` (`IfStmt` + `ElseClause`)
  - `when (subject) { x -> ...; else -> ... }` (`SwitchStmt` + `SwitchCase`, with `else` marked `tag: "default"` so `SyntaxTable` adds `+0` cyclomatic on `else`)
  - `for (item in items)`, `while (c)`, `do { ... } while (c)`, `try { ... } catch (e: Ex) { ... } finally { ... }`
  - **Trailing Lambdas:** `items.filter { it.isValid() }.map { x -> x.id }` parsed iteratively as `ClosureExpr` arguments attached to the preceding `CallExpr` (implicit `it` parameter declared in lambda scope when no `->` parameter list is written).

## Error Recovery & Resource Bounds

- Unrecognized tokens inside a block emit `ErrorNode`, increment `parse_errors`, and synchronize to the next statement boundary (`\n`, `;`, or balancing `}`) without panicking or recursing.
- Exceeding `max_nesting_depth` or `max_parse_steps` aborts immediately with `incomplete = true` and `WarningKind.NestingLimitExceeded` / `DeadlineExceeded`.
