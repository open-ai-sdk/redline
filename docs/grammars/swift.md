# Swift Grammar & Semantic Specification Note (`parsers/swift`, `semantic/swift`)

## Scope & Goals

Pure-Blood iterative explicit-stack Swift 5.10 / Swift 6 (`.swift`) AST parser and lexical `SemanticBinder` mapping onto Redline's shared Canonical IR (`IrArena`) and `SyntaxTable` (`Lang.Swift`).

## Lexing & Token Disambiguation

1. **Nested Block Comments:** Swift supports nested `/* ... /* ... */ ... */` comments (`LexerOptions.nested_block_comments = true`).
2. **Multiline, Extended, & Interpolated Strings:** `"""..."""` multiline literals, `#"..."#` raw extended delimiters, and `"\(expr)"` string interpolations (classified as `LexKind.TemplateLit` when `\(` is present so taint analysis tracks interpolated variables).
3. **Backtick Escaped Keywords & Shorthand Closure Params:** `` `default` `` identifiers and `$0`, `$1` closure shorthand arguments (`allow_dollar_ident = true`).
4. **Swift Operators:** `?.`, `??`, `..<`, `...`, `->`, `===`, `!==`, prefix/postfix `?` and `!`, `#selector(...)`, `#available(...)`.

## Handled Grammar Constructs -> Canonical IR Mapping

- **Imports & Attributes:** `import Vapor`, `import struct Foundation.URL` (`ImportDecl`), `@MainActor`, `@Sendable`, `@discardableResult`, `@available(...)` (`Attribute`).
- **Nominal Types & Extensions:** `struct` (`StructDecl`), `class` / `actor` (`ClassDecl`), `enum` (`EnumDecl`), `protocol` (`InterfaceDecl`), `extension TargetType: Proto { ... }` (`ImplBlock`).
- **Functions, Initializers, & External/Internal Parameter Labels:**
  - `func fetchOrder(for externalId: String, limit: Int = 10) async throws -> Order` -> `FunctionDecl` / `MethodDecl`.
  - Swift's two-label parameter syntax `externalLabel internalName: Type` (including `_ internalName: Type`) records `internalName` as the lexical `Param` binding in `SemanticBinder` so function body references resolve `internalName` accurately!
  - `init?(...)`, `deinit`, `subscript(...)`, and computed property `get` / `set` / `didSet` blocks.
- **Scoping & Control Flow:**
  - **`guard let x = expr else { return }`:** parsed as `IfStmt` tagged `"guard"`; `SemanticBinder` binds `guard let` variables into the **enclosing** block scope (after the `else` exit block), whereas **`if let x = expr { ... }`** binds `x` strictly inside the `then` branch scope!
  - `let` (`SymbolKind.Const`) vs `var` (`SymbolKind.Var`), `defer { ... }`, `do { try ... } catch { ... }`, `switch` (`default:` marked `"default"`), `for x in seq where cond`, `while`, `repeat { ... } while cond` (`DoWhileStmt`).
  - **Trailing Closures:** `items.filter { $0.isActive }` and `{ [weak self] req in ... }` capture lists + `in` parameter headers -> `ClosureExpr` with `$0`/`$1` or named params bound in closure scope.

## Error Recovery & Resource Bounds

- Iterative brace/newline synchronization emits `ErrorNode` on malformed declarations and guarantees linear-time termination under `max_nesting_depth` and `max_parse_steps`.
