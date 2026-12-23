# ElasticInput — Behavior Reference

This document describes every behavior of the ElasticInput component. Each section includes examples and references the unit test(s) that verify the claim.

---

## 1. Lexer (Tokenization)

The lexer converts raw input text into a stream of typed tokens with character offsets.

### 1.1 Field:Value Pairs

Input `status:active` produces tokens: `FIELD_NAME("status")`, `COLON(":")`, `VALUE("active")`.

- Character offsets are preserved: `FIELD_NAME(0,6)`, `COLON(6,7)`, `VALUE(7,13)`.
- **Tests:** `Lexer.test.ts` → "tokenizes a simple field:value pair", "preserves character offsets"

### 1.2 Quoted Values

Only **double quotes** (`"`) are recognized as phrase delimiters, consistent with Elasticsearch query_string syntax. Single quotes (`'`) are treated as regular characters (apostrophes). Unclosed double quotes are tokenized gracefully (the token runs to end-of-input). Escaped characters inside quotes (e.g., `\"`) are preserved.

- `status:"hello world"` → `FIELD_NAME`, `COLON`, `QUOTED_VALUE("\"hello world\"")`
- `name:'Jane'` → `FIELD_NAME`, `COLON`, `VALUE("'Jane'")` (single quotes are literal)
- **Tests:** `Lexer.test.ts` → "tokenizes quoted values", "treats single quotes as regular characters", "handles unclosed quotes gracefully", "handles escaped characters in quotes"

### 1.3 Boolean Operators

`AND`, `OR`, `NOT` are recognized as distinct token types. They are **case-insensitive** (`and`, `or`, `not` also work).

- **Tests:** `Lexer.test.ts` → "tokenizes AND operator", "tokenizes OR operator", "tokenizes NOT operator", "is case-insensitive for boolean operators"

### 1.4 Comparison Operators

After a colon, `>`, `>=`, `<`, `<=` are tokenized as `COMPARISON_OP`.

- `price:>100` → `FIELD_NAME("price")`, `COLON`, `COMPARISON_OP(">")`, `VALUE("100")`
- **Tests:** `Lexer.test.ts` → "tokenizes > after colon", "tokenizes >= after colon", "tokenizes < and <="

### 1.5 Parentheses

`(` and `)` produce `LPAREN` and `RPAREN` tokens. Nesting is supported.

- `(status:active AND level:ERROR)` tokenizes with field:value pairs inside parens.
- **Tests:** `Lexer.test.ts` → "tokenizes parentheses", "tokenizes nested parentheses", "tokenizes field:value inside parens", "tokenizes complex expression in parens"

### 1.6 Special Tokens

| Prefix | Token Type | Example |
|--------|------------|---------|
| `#` | `SAVED_SEARCH` | `#my-search` |
| `!` | `HISTORY_REF` | `!recent` |
| `*` | `WILDCARD` | `stat*`, `*` |

- Bare `#` and `!` are also valid tokens (for autocomplete).
- **Tests:** `Lexer.test.ts` → "tokenizes saved search (#)", "tokenizes bare # as saved search", "tokenizes history ref (!)", "tokenizes bare ! as history ref", "tokenizes wildcards", "tokenizes bare wildcard term"

### 1.7 Prefix Operators (`-`, `+`)

A `-` or `+` immediately before a term (field name, quoted string, paren, `#`, `!`) is tokenized as `PREFIX_OP`. Hyphens within field names (e.g., `last-contact`) are **not** treated as prefix operators.

- `-status:active` → `PREFIX_OP("-")`, `FIELD_NAME("status")`, `COLON`, `VALUE("active")`
- `last-contact:x` → `FIELD_NAME("last-contact")`, `COLON`, `VALUE("x")`
- `status:-inactive` → `FIELD_NAME("status")`, `COLON`, `VALUE("-inactive")` — the `-` after a colon is part of the value, **not** a prefix op. This supports the `field:-value` negated-value shorthand (equivalent to `field:(-value)` in Elasticsearch).
- **Tests:** `Lexer.test.ts` → "tokenizes - as prefix operator before a field", "tokenizes + as prefix operator before a field", "tokenizes - before a bare term", "tokenizes - before parenthesized group", "tokenizes - before quoted string", "tokenizes - before saved search", "preserves hyphen in mid-word field names", "treats - after colon as part of value, not prefix op", "treats + after colon as part of value, not prefix op", "does not treat standalone - as prefix op"

### 1.8 Whitespace

Whitespace is preserved as `WHITESPACE` tokens for lossless offset mapping. Leading and trailing whitespace is preserved.

Newlines (`\n`, `\r\n`) are treated as whitespace, allowing multi-line queries. A newline in the input is lexed as a `WHITESPACE` token and rendered as `<br>` in the highlighted output.

- `status:active\nAND name:John` → same tokens as the single-line version
- Multiple consecutive newlines are collapsed into a single whitespace token

- **Tests:** `Lexer.test.ts` → "preserves whitespace tokens", "handles leading whitespace", "handles trailing whitespace", "treats newlines as whitespace between terms", "handles multiple consecutive newlines", "handles \\r\\n (Windows line endings)", "preserves newlines in whitespace token values"

### 1.9 Boolean Operator Aliases (`&&`, `||`)

`&&` is an alias for `AND` and `||` is an alias for `OR`. They produce `TokenType.AND` and `TokenType.OR` respectively, with the original text preserved as the token value (`"&&"` or `"||"`).

- Works with and without spaces: `a&&b`, `a && b`
- Single `&` or `|` is not treated as an operator (consumed as part of a word)
- **Tests:** `Lexer.test.ts` → "tokenizes && as AND", "tokenizes || as OR", "tokenizes && without spaces", "tokenizes || without spaces", "mixes && and || in same query", "single & is not treated as operator"

### 1.10 Tilde Modifier (`~N`)

After a value or quoted string, `~` followed by optional digits is tokenized as a `TILDE` token. Used for fuzzy matching (on bare terms) and proximity/slop (on quoted phrases).

- `abc~1` → `VALUE("abc")`, `TILDE("~1")`
- `"hello world"~5` → `QUOTED_VALUE`, `TILDE("~5")`
- `field:value~2` → `FIELD_NAME`, `COLON`, `VALUE`, `TILDE("~2")`
- `abc~` → `VALUE("abc")`, `TILDE("~")` (no number)
- **Tests:** `Lexer.test.ts` → "tokenizes term~N as VALUE + TILDE", "tokenizes quoted phrase~N as QUOTED_VALUE + TILDE", "tokenizes ~ without number", "tokenizes field:value~N", "preserves offsets for tilde"

### 1.11 Boost Modifier (`^N`)

After a value or quoted string, `^` followed by optional digits (including decimals) is tokenized as a `BOOST` token.

- `abc^2` → `VALUE("abc")`, `BOOST("^2")`
- `abc^1.5` → `VALUE("abc")`, `BOOST("^1.5")`
- Combined: `abc~1^2` → `VALUE`, `TILDE("~1")`, `BOOST("^2")`
- **Tests:** `Lexer.test.ts` → "tokenizes term^N as VALUE + BOOST", "tokenizes field:value^N", "tokenizes ^ with decimal", "tokenizes ^ without number", "combined ~N^N produces VALUE + TILDE + BOOST"

### 1.12 Range Expressions (`[`, `{`)

`[` or `{` starts a range expression, emitted as a `RANGE` token. The lexer captures the full bracketed expression as one opaque token; internal parsing (bounds, `TO` keyword) happens in the Parser.

Elasticsearch `query_string` range syntax is supported:
- `[min TO max]` — inclusive both ends
- `{min TO max}` — exclusive both ends
- `[min TO max}` / `{min TO max]` — mixed inclusivity
- `*` for unbounded: `[* TO 100]`, `[100 TO *]`
- Bounds can be bare words or double-quoted strings
- `TO` is matched case-insensitively

The `-`/`+` prefix operators recognize `[` and `{` as valid following characters, so `-[abc TO def]` tokenizes as `PREFIX_OP` + `RANGE`.

- `created:[now-7d TO now]` → `FIELD_NAME`, `COLON`, `RANGE("[now-7d TO now]")`
- `created:{now-30d TO now}` → `FIELD_NAME`, `COLON`, `RANGE("{now-30d TO now}")`
- `name:(-[abc TO "abd"])` → `FIELD_NAME`, `COLON`, `LPAREN`, `PREFIX_OP`, `RANGE`, `RPAREN`
- Mixed brackets and unclosed ranges are handled gracefully
- **Tests:** `Lexer.test.ts` → "tokenizes [value TO value] as RANGE token", "tokenizes {value TO value} as RANGE token", "tokenizes mixed brackets", "tokenizes -[range] as PREFIX_OP + RANGE", "tokenizes name:(-[abc TO \"abd\"]) correctly", "tokenizes [* TO 100] as RANGE"

### 1.13 Single-Character Wildcard (`?`)

Words containing `?` are tokenized as `WILDCARD`, just like `*`. This supports Elasticsearch's single-character wildcard syntax.

- `qu?ck` → `WILDCARD("qu?ck")`
- `field:qu?ck` → `FIELD_NAME`, `COLON`, `WILDCARD` — cursor context correctly identifies the wildcard as a `FIELD_VALUE` with the wildcard text as the partial
- `?ello` → `WILDCARD("?ello")`
- Combined `te?t*` → `WILDCARD`
- **Tests:** `Lexer.test.ts` → "single-char wildcard (?)" suite (4 tests)

### 1.14 Regex Literals (`/pattern/`)

`/…/` produces a `REGEX` token. The lexer reads from the opening `/` to the closing `/`, handling `\/` escapes inside the pattern. If unclosed (no closing `/`), the text is emitted as a `VALUE` fallback.

- `/pattern/` → `REGEX("/pattern/")`
- `field:/joh?n/` → `FIELD_NAME`, `COLON`, `REGEX`
- `/pattern` (unclosed) → `VALUE("/pattern")`
- **Tests:** `Lexer.test.ts` → "regex literals (/pattern/)" suite (5 tests)

### 1.15 Backslash Escaping

Outside of quoted strings, `\` before any character causes both the backslash and the following character to be consumed as literal text. This prevents the escaped character from being treated as a special character (space, `:`, `(`, `)`, `!`, etc.).

- `hello\!world` → single `VALUE("hello\!world")`
- `first\ name:value` → `FIELD_NAME("first\ name")`, `COLON`, `VALUE("value")`
- `a\(b` → single `VALUE("a\(b")`
- `not\:afield` → single `VALUE("not\:afield")` (escaped colon is not a field separator)
- **Tests:** `Lexer.test.ts` → "backslash escaping" suite (5 tests)

---

## 2. Parser (AST)

The parser builds an AST from tokens using recursive descent with precedence: **OR < AND < NOT < Primary**.

### 2.1 AST Node Types

| Node Type | Example Input |
|-----------|--------------|
| `FieldValue` | `status:active` |
| `FieldGroup` | `status:(a b c)` |
| `BooleanExpr` | `a AND b`, `a OR b` |
| `Not` | `NOT x`, `-x` |
| `Group` | `(a OR b)` |
| `BareTerm` | `hello`, `"phrase"` |
| `SavedSearch` | `#my-search` |
| `HistoryRef` | `!recent` |
| `Regex` | `/pattern/` |
| `Range` | `[abc TO def]`, `{10 TO 100}` |
| `Error` | unexpected tokens |

Every node carries `start`/`end` for its whole text. `FieldValue` nodes also carry `valueStart`/`valueEnd`: the value text itself, inside the quotes of a quoted value and before any `~`/`^` modifier, so `text.slice(valueStart, valueEnd) === value`. For `field:` with nothing typed the two are equal (the offset after the colon or comparison operator). Range bounds keep their own `lowerStart`/`upperStart` offsets, which include the quotes (§9.16).

- **Tests:** `Parser.test.ts` → "FieldValue value offsets" suite: "cover the value token", "sit inside the quotes and before a modifier", "run to the end of an unclosed quote", "follow a comparison operator and stop before a boost", "cover a wildcard value", "are an empty span after the colon when nothing is typed"

### 2.2 Implicit AND

Adjacent terms without an explicit operator are treated as implicit AND.

- `status:active level:ERROR` → `BooleanExpr(AND, FieldValue, FieldValue)`
- **Tests:** `Parser.test.ts` → "parses implicit AND between adjacent terms"

### 2.3 Operator Precedence

`NOT` binds tightest, then `AND`, then `OR`.

- `a OR b AND c` → `OR(a, AND(b, c))`
- **Tests:** `Parser.test.ts` → "OR has lower precedence than AND", "NOT has higher precedence than AND"

### 2.4 Grouping

Parentheses override precedence. Empty and unclosed parens are handled gracefully.

- `(a OR b) AND c` → `AND(Group(OR(a, b)), c)`
- **Tests:** `Parser.test.ts` → "parses a grouped expression", "parses group overriding precedence", "parses nested groups", "handles empty parens gracefully", "handles unclosed parens gracefully"

### 2.5 Comparison Operators

`>`, `>=`, `<`, `<=` after a colon are stored in the `operator` field of `FieldValue` nodes.

- `price:>100` → `FieldValue(field="price", operator=">", value="100")`
- **Tests:** `Parser.test.ts` → "parses field:>value", "parses field:>=value", "parses field:<value", "parses field:<=value"

### 2.6 Prefix Operators in AST

`-term` becomes a `Not` node. `+term` is a passthrough (no transformation).

- `-status:active` → `Not(FieldValue("status", "active"))`
- **Tests:** `Parser.test.ts` → "parses -field:value as NOT", "parses +field:value (required)", "parses - before a group", "parses - before quoted string", "preserves hyphenated field names"

### 2.7 Offset Tracking

All AST nodes track `start` and `end` character offsets from the original input.

- **Tests:** `Parser.test.ts` → "tracks start and end offsets for field:value", "tracks offsets in boolean expression", "tracks offsets with prefix operator"

### 2.8 `&&` and `||` Aliases

`&&` and `||` parse identically to `AND` and `OR`, including precedence rules.

- `a && b` → `BooleanExpr(AND, a, b)`
- `a || b` → `BooleanExpr(OR, a, b)`
- `a && b || c` → `OR(AND(a, b), c)` (same precedence as AND/OR)
- **Tests:** `Parser.test.ts` → "parses a && b same as a AND b", "parses a || b same as a OR b", "respects precedence: a && b || c", "works with field:value pairs"

### 2.9 Fuzzy, Proximity, and Boost Modifiers

`BareTerm` and `FieldValue` nodes may have optional `fuzzy`, `proximity`, and `boost` fields:

| Modifier | Applies To | AST Field | Example |
|----------|-----------|-----------|---------|
| `~N` | Unquoted terms | `fuzzy` | `abc~1` → `fuzzy: 1` |
| `~N` | Quoted phrases | `proximity` | `"a b"~5` → `proximity: 5` |
| `^N` | Any term | `boost` | `abc^2` → `boost: 2` |

Modifiers can be combined: `abc~1^2` sets both `fuzzy: 1` and `boost: 2`.

The `end` offset of the node is extended to include the modifier tokens.

- **Tests:** `Parser.test.ts` → "parses bare term with fuzzy", "parses fuzzy 0", "parses fuzzy without number as 0", "tracks end offset including tilde", "parses field:value~N", "parses quoted phrase with proximity", "proximity on quoted field value", "parses bare term with boost", "parses decimal boost", "parses field:value^N", "tracks end offset including caret", "parses fuzzy + boost: abc~1^2", "parses proximity + boost"

### 2.10 Field-Scoped Groups

`field:(a b c)` is parsed as a `FieldGroup` node containing the field name and an inner expression. The inner expression is parsed with normal precedence rules (implicit AND, explicit OR, NOT, nested groups).

- `created:(a b c)` → `FieldGroup(field="created", expr=AND(AND(a, b), c))`
- `status:(active OR inactive)` → `FieldGroup(field="status", expr=OR(active, inactive))`
- `status:((a OR b) AND c)` → nested Group inside FieldGroup

Empty groups `field:()` produce a FieldGroup with an empty BareTerm. Unclosed groups are handled gracefully.

- **Tests:** `Parser.test.ts` → "field-scoped groups" suite (8 tests)

### 2.11 Regex Nodes

`/pattern/` produces a `Regex` AST node with the pattern (without delimiters). When used as a field value (`field:/pattern/`), the node's `start` extends to the field name.

- `/pattern/` → `Regex(pattern="pattern")`
- `field:/joh?n/` → `Regex(pattern="joh?n", start=0)`
- **Tests:** `Parser.test.ts` → "regex literals" suite (3 tests)

### 2.12 Range Nodes

`RANGE` tokens are parsed into `RangeNode` AST nodes. The parser splits the token's raw value on `TO` (case-insensitive) to extract lower/upper bounds, bracket types determine inclusivity, and bounds can be bare words, quoted strings, or `*` (unbounded).

- `[abc TO def]` → `Range(lower="abc", upper="def", lowerInclusive=true, upperInclusive=true)`
- `{abc TO def}` → both exclusive
- `[abc TO def}` → mixed inclusivity
- `name:[abc TO def]` → `Range(field="name", ...)`
- `name:(-[abc TO "abd"])` → `FieldGroup > Not > Range` (the key fix for the original bug)
- `[* TO 100]` → lower=`*`, upper=`100`
- Missing `TO` keyword → error pushed, best-effort RangeNode returned
- Unclosed bracket → error pushed
- **Tests:** `Parser.test.ts` → "range expressions" suite (10 tests)

### 2.13 Group Boost (`(...)^N`)

Groups and field groups can have a boost modifier after the closing parenthesis. The boost value is attached to the `Group` or `FieldGroup` node, and the node's `end` offset extends to include the boost.

- `(a OR b)^2` → `Group(boost=2, end=10)`
- `field:(a b)^3` → `FieldGroup(field="field", boost=3, end=13)`
- `(a)^1.5` → `Group(boost=1.5)`
- **Tests:** `Parser.test.ts` → "group boost" suite (4 tests)

### 2.14 Syntax Error Detection

The parser detects common structural/syntax mistakes and reports them via `parser.getErrors()`. These errors are accumulated separately from the AST so the parser can still return a valid tree. ElasticInput merges these with validator errors to show red squiggly underlines.

| Input | Squiggly On | Message |
|-------|-------------|---------|
| `(a b c` | `(` | "Missing closing parenthesis" |
| `field:(a b` | `(` | "Missing closing parenthesis" |
| `a ) b` | `)` | "Unexpected closing parenthesis" |
| `a AND` | `AND` | "Missing search term after AND" |
| `a OR` | `OR` | "Missing search term after OR" |
| `NOT` (alone) | `NOT` | "Missing search term after NOT" |
| `(a OR)`, `status:(active OR)` | `OR` | "Missing search term after OR" |
| `(a AND)`, `(a NOT)` | `AND`, `NOT` | "Missing search term after AND" / "… after NOT" |
| `AND a` | `AND` | "Unexpected AND" |
| `a OR AND b` | `AND` | "Unexpected AND" |
| `"hello world` | `"` | "Missing closing quote" |
| `status:"hello` | `"` | "Missing closing quote" |

Empty groups `()` are **not** flagged — the user is likely mid-typing. Properly closed quotes (`"hello"`, `'world'`) produce no error.

Each error detection consumes the problematic token and produces exactly one error. The parser continues from the next token. Existing deferred display hides errors at the cursor position, preventing flash during typing.

**An operator right before a group's `)`.** Inside a group, a `)` where a term is expected closes the group: the operator before it is reported, as it is at the end of the input, and the paren is not a stray one. So `(a OR)` is a closed group around `a` with one error on `OR`, and in `status:(active OR) x` the `x` is outside the group. This is the state the caret passes through when typing in auto-closed parens (`status:(active OR|)`). A `)` after an operator outside any group (`a OR ) b`) is still "Unexpected closing parenthesis".

- **Tests:** `Parser.test.ts` → "syntax errors" suite (incl. "reports the operator, not the paren, in …" (7 cases), "keeps what follows a group ending in an operator outside the group", "closes the inner group of nested groups when it ends in an operator", "keeps a boost on a group ending in an operator", "still reports a closing paren after an operator outside any group", "reports an operator before a missing closing paren as both errors")

---

## 3. Cursor Context Detection

`Parser.getCursorContext(tokens, cursorOffset)` determines what kind of input the user is entering based on cursor position.

### 3.1 Context Types

| Context | When | Example (cursor at `|`) |
|---------|------|------------------------|
| `EMPTY` | Empty or whitespace-only input | `\|` |
| `FIELD_NAME` | Typing a field name or at start of new term | `sta\|`, `AND \|`, `(\|` |
| `FIELD_VALUE` | After a colon, typing a value | `status:\|`, `status:act\|` |
| `OPERATOR` | After a complete value with space | `status:active \|` |
| `SAVED_SEARCH` | After `#` | `#my\|` |
| `HISTORY_REF` | After `!` | `!rec\|` |

### 3.2 Empty / Whitespace

- `""` at offset 0 → `EMPTY`
- `"   "` at any offset → `EMPTY`
- **Tests:** `CursorContext.test.ts` → "returns EMPTY for empty input", "returns EMPTY for whitespace-only input"

### 3.3 Field Name Context

Returned when typing a bare word that could be a field name.

- `sta|` → `FIELD_NAME`, partial=`"status"` (full token value)
- Cursor at position 0 in `status:active` → `FIELD_NAME`, partial=`"status"`
- After `AND ` → `FIELD_NAME`, partial=`""`
- After `-` prefix → `FIELD_NAME`, partial=`""`
- A bare wildcard word `asdfasdf*|` → `FIELD_NAME`, partial=`"asdfasdf*"`, token = the wildcard. No field name contains `*`, so nothing is offered; with a default field it becomes that field's value context with the wildcard as the partial (the value source decides). Inside a field group it is that field's value context. Previously it fell through to the empty-position default and offered every field. Tests: `CursorContext.test.ts` → "bare wildcard words"; `AutocompleteEngine.test.ts` → "bare wildcard words"
- Cursor before an orphan colon (no preceding field name): `|:blah`, `(|:blah)`, `acme AND |:blah` → `FIELD_NAME`, partial=`""`. This allows field autocomplete when the user forgot to type the field name before a colon.
- **Tests:** `CursorContext.test.ts` → "returns FIELD_NAME while typing a word", "returns FIELD_NAME with cursor mid-word", "returns FIELD_NAME after AND", "returns FIELD_NAME after OR", "returns FIELD_NAME after NOT", "returns FIELD_NAME while typing after AND", "returns FIELD_NAME at cursor before orphan colon at start of input", "returns FIELD_NAME at cursor before orphan colon after LPAREN", "returns FIELD_NAME at cursor before orphan colon after AND", "returns FIELD_NAME at cursor before orphan colon in grouped expression"

### 3.4 Field Value Context

Returned when the cursor is after a colon (or comparison operator) belonging to a field.

- `status:|` → `FIELD_VALUE`, fieldName=`"status"`, partial=`""`
- `status:act|` → `FIELD_VALUE`, fieldName=`"status"`, partial=`"active"` (full token value)
- `price:>|` → `FIELD_VALUE`, fieldName=`"price"`, partial=`""`
- **Whitespace between the caret and the next value separates them.** `status:| asdf` → partial=`""`, no token — the full value list shows and an accepted value is inserted at the caret (`status:active asdf`). The parse still reads `status: asdf` as `status` = `asdf` (whitespace after a colon is insignificant, as in Elasticsearch), but any keystroke at the caret detaches it, so autocomplete doesn't filter by it. `status: |asdf` (caret touching the value) and `status:|asdf` (no gap) keep partial=`"asdf"`. Applies to all field types, so `created:| 2024-01-01` opens the date picker empty. Tests: `CursorContext.test.ts` → "caret at the colon with whitespace before the next value" (4); `AutocompleteEngine.test.ts` → "caret at the colon with a space before the next value…"; `ColonGap.browser.test.tsx` → "`field:| value` offers the unfiltered list and inserts at the caret"
- **No value yet → no token, insert at the caret.** After a colon or comparison operator with no value (`status: |`, `status: | asdf`, `price:>|`), the context carries no token, so suggestions and the date picker insert exactly at the caret and leave the rest of the query untouched — including any whitespace gap (`is_vip: ` + `true` → `is_vip: true `). Autocomplete edits the query minimally; it does not normalize spacing. (The context used to report the operator token here: suggestions replaced it, eating the colon, and the date picker inserted at the colon's end — before a `>`.) Tests: `CursorContext.test.ts` → "caret past the colon with no value yet reports no token", "caret after a comparison operator reports no token"; `AutocompleteEngine.test.ts` → "after `field: ` with no value, suggestions insert at the caret…"; `ColonGap.browser.test.tsx` (5 tests)
- Works inside parens: `(status:act|)` → `FIELD_VALUE`
- Works after prefix op: `-status:act|` → `FIELD_VALUE`
- Works inside field groups: `status:(active OR |)` → `FIELD_VALUE`, fieldName=`"status"`. The `findEnclosingFieldGroup` helper scans backwards from the cursor to find an unmatched LPAREN preceded by `FIELD_NAME COLON`, tracking paren depth to skip nested groups. When an unmatched LPAREN is *not* preceded by `FIELD_NAME COLON` (i.e., a plain grouping paren), scanning continues outward through nested parens so that `status:((|))` and deeper nesting still resolve correctly.
- **The closing paren is the boundary.** `status:(active OR lead)|` is outside the group → `OPERATOR`, same as with a trailing space. A caret touching the end of a `)` anchors on the paren itself, so the enclosing-group scan balances it rather than starting from the last token inside. Still inside: `status:(active OR lead|)` (partial `lead`), `status:(active OR lead |)`, and `status:((a OR b)| OR c)` (inside the outer group). Ranges are deliberately different: `field:[a TO b]|` stays `RANGE` (§3.10), so the date picker can be re-opened by putting the caret after the `]`.
- **A selected value can ask for everything.** `getSuggestions(tokens, offset, { ignorePartial: true })` blanks the partial while keeping the token as the replacement range, for a caller that has the token selected and is about to replace it (value navigation, §14): `is_vip:true` with the value selected offers `true` and `false`, a bare word offers every field. Without a token it changes nothing. Tests: `AutocompleteEngine.test.ts` → "ignorePartial" suite (3)
- **Tests:** `CursorContext.test.ts` → "returns FIELD_VALUE right after colon", "returns FIELD_VALUE while typing value", "returns FIELD_VALUE after comparison operator", "returns FIELD_VALUE for field:value inside parens", "returns FIELD_VALUE for field:partial inside parens", "field group context" suite (24 tests, incl. "closing paren is a boundary"); `AutocompleteEngine.test.ts` → "right after a field group closes, offers operators — not that field's values"

### 3.5 Colon-Value Boundary

When cursor is exactly at the colon's end and a VALUE token follows, the context includes that VALUE token so replacements cover it.

- `status:active` at offset 7 → `FIELD_VALUE`, partial=`"active"`, token covers `(7,13)`
- `status:` at offset 7 → `FIELD_VALUE`, partial=`""`, no token
- **Tests:** `CursorContext.test.ts` → "returns FIELD_VALUE with cursor at colon end"; `ReplacementRange.test.ts` → "cursor at colon end with following value returns FIELD_VALUE with token", "cursor at colon end with no following value returns empty partial", "cursor at colon end in compound query picks up following value"

### 3.6 Operator Context

After a complete value followed by whitespace.

- `status:active |` → `OPERATOR`
- `(a OR b) |` → `OPERATOR`
- **Tests:** `CursorContext.test.ts` → "returns OPERATOR after a complete field:value", "returns OPERATOR after a quoted value", "returns OPERATOR after closing paren"

### 3.7 After Open Paren

Cursor at or after `(` returns `FIELD_NAME` (start of new sub-expression), **not** `OPERATOR`.

- `status:active (|` → `FIELD_NAME` (not OPERATOR)
- `(|` → `FIELD_NAME`
- **Tests:** `CursorContext.test.ts` → "cursor right after open paren suggests fields", "cursor after \"status:active (\" suggests fields, not operators", "cursor after \"a AND (\" suggests fields", "cursor inside paren with space suggests fields"

### 3.8 Saved Search / History Ref Context

- `#my|` → `SAVED_SEARCH`, partial=`"my"`
- `!rec|` → `HISTORY_REF`, partial=`"rec"`
- **Tests:** `CursorContext.test.ts` → "returns SAVED_SEARCH for #", "returns SAVED_SEARCH for #partial", "returns HISTORY_REF for !", "returns HISTORY_REF for !partial"

### 3.9 Prefix Operator Context

After a prefix operator (`-` or `+`), context is `FIELD_NAME`.

- `-|` → `FIELD_NAME`, partial=`""`
- `-sta|` → `FIELD_NAME`, partial=`"sta"`
- `-status:|` → `FIELD_VALUE`, fieldName=`"status"`
- **Tests:** `CursorContext.test.ts` → "returns FIELD_NAME after - prefix", "returns FIELD_NAME while typing after - prefix", "returns FIELD_VALUE for -field:", "returns FIELD_VALUE for -field:partial"

### 3.10 Range Expression Context

When the cursor is inside a RANGE token (`[... TO ...]`), context is `RANGE` with empty partial. The context now also includes `fieldName` (resolved by walking back through COLON to the preceding FIELD_NAME) and `token` (the RANGE token itself). For non-date fields this produces no autocomplete suggestions. For date fields, the date picker opens in range mode, pre-populated with the existing bounds.

- `field:[ab|c TO def]` → `RANGE`, partial=`""`, fieldName=`"field"`, token=`[abc TO def]`
- `[* TO |now]` → `RANGE`, partial=`""`, fieldName=`""` (standalone range, no field)
- `company:[a TO b]` with cursor on `b` → `RANGE`, no suggestions (non-date field)
- `created:[2024-01-01 TO 2024-12-31]` with cursor inside → `RANGE`, date picker opens in range mode with start=2024-01-01 and end=2024-12-31
- `field:[abc TO def] |` → `OPERATOR` (after complete range, outside the token)
- **Tests:** `CursorContext.test.ts` → "range expressions" suite (9 tests); `AutocompleteEngine.test.ts` → "range expression context" suite (6 tests)

---

## 4. Autocomplete Suggestions

### 4.1 Field Name Suggestions

Shown in `FIELD_NAME` and `EMPTY` contexts. Fields are scored and ranked:

| Match Type | Score | Example: partial=`"dat"` |
|------------|-------|--------------------------|
| Name starts with partial | 4 | — |
| Label starts with partial | 3 | — |
| Name contains partial | 2 | — |
| Label contains partial | 1 | `"Created Date"` (label contains "dat") |

Suggestion text includes a trailing colon: `"status:"`.

**Custom matching (`dropdown.filterFields`):** `(fields, partial) => FieldConfig[]` replaces the scoring above. It receives the visible fields (hidden ones already removed) and the raw partial — `''` at an empty position, where the default returns every field — and its return order is the dropdown order; `maxSuggestions` is applied afterwards. It is read per call (an inline function is fine) and applies only to field-name suggestions: values, operators, saved searches, history, and a default field's value list are untouched (the field list a default field shows alongside its values does use it). The built-in scoring is exported as `defaultFilterFields` for composing a fallback. Match highlighting in the dropdown is unchanged: the partial is bolded where it occurs as a substring of the label, so e.g. a subsequence match shows no bold.

- **Tests:** `AutocompleteEngine.test.ts` → "dropdown.filterFields (custom field matching)" and "defaultFilterFields" describe blocks; `FilterFields.browser.test.tsx` → "a subsequence fallback offers firstName for \"fn\"; without it nothing is offered"

**Hidden fields:** `FieldConfig.hide: true` excludes a field (and any of its aliases) from field-name suggestions. The field still validates normally — typing `hidden_field:value` produces no `UNKNOWN_FIELD` error, and value/type validation still applies. Useful for fields that exist in the schema but should not be advertised.

- **Tests:** `AutocompleteEngine.test.ts` → "suggests all fields on empty input", "filters fields by prefix (startsWith name)", "filters fields by prefix (startsWith label)", "matches fields by includes (name contains)", "matches fields by includes (label contains)", "ranks startsWith higher than includes", "appends colon to field suggestion text"; "hidden fields" suite (5 tests covering exclusion from empty/prefix suggestions, alias suppression, explicit-typing resolution, value-suggestions for hidden boolean fields). `Validator.test.ts` → "hidden fields" suite (4 tests covering no UNKNOWN_FIELD error, type validation still applied, alias suppression, genuine-unknown still flagged).

### 4.2 Field Value Suggestions

Shown in `FIELD_VALUE` context. Behavior depends on field type:

| Field Type | Behavior |
|------------|----------|
| `boolean` | Shows `true`, `false` filtered by partial |
| `date` | Opens a date picker (no text suggestions) |
| `number` | Shows hint: "Enter a number" (persists while typing) |
| `string` | No default hint — dropdown stays closed. Use `placeholder` for a custom hint. |
| `ip` | Shows hint: "Enter an IP address" (persists while typing) |

`FieldConfig.suggestions` has been removed. Field value suggestions are no longer statically defined on the field config. All field value suggestions for string fields come exclusively through the `fetchSuggestions` callback (see section 4.8).

For fields with a default hint (number, ip), the hint **stays visible while the user types** rather than disappearing after the first keystroke. This provides persistent context about what the field expects. String fields show no hint by default — consumers can add one via `FieldConfig.placeholder`.

The hint text is configurable per field via `FieldConfig.placeholder`:
- Custom string: `placeholder: "Search companies..."` — shown instead of the default
- `false`: `placeholder: false` — suppresses the hint entirely
- Omitted: uses the default type-based hint

When async results arrive (via `fetchSuggestions`), they replace the hint. When async results are empty, the hint is restored as a fallback.

For fully custom hint rendering (e.g. multiline rich content with instructions), the `dropdown.renderFieldHint` option accepts a callback `(field: FieldConfig, partial: string) => ReactNode | null`. When provided and returning a non-null value, the custom element replaces the default text hint in the dropdown. This works for **any field** in value position — if no hint suggestion already exists (e.g. the field has enum values or fetchSuggestions), a hint is injected at the top of the suggestion list. Returning `null` falls back to the default behavior. The callback receives the resolved `FieldConfig` (aliases are resolved to the canonical field).

- **Tests:** `AutocompleteEngine.test.ts` → "string field returns no value suggestions (values come from fetchSuggestions)", "suggests true/false for boolean fields", "shows date picker for date field", "shows hint for number field", "shows no hint for string field without placeholder", "shows hint for IP field", "shows no hint while typing in string field without placeholder", "keeps hint visible while typing in number field", "uses custom placeholder from field config", "custom placeholder stays visible while typing", "suppresses hint when placeholder is false"

### 4.3 Operator Suggestions

Shown in `OPERATOR` context (after a complete value + space). Suggests `AND`, `OR`, `NOT` **plus all field names** (since space acts as implicit AND).

- `status:active |` → `[AND, OR, NOT, #saved-search, !history, status:, level:, ...]`
- **Tests:** `AutocompleteEngine.test.ts` → "suggests operators after a complete value", "suggests operators after closing paren", "also suggests fields in operator context (implicit AND)", "suggests fields after closing paren with space"

### 4.4 Saved Search Suggestions

Shown in `SAVED_SEARCH` context (after `#`). The engine passes saved search results through **as-is** — no filtering by partial is performed. Filtering is the caller's responsibility. When `savedSearches` is a callback, it is called per-keystroke (debounced) with the current `partial` so the caller can do server-side filtering. When it is a static array, results are passed through unfiltered.

- `#vip|` → all saved searches are returned; caller filters by prefix
- **Tests:** `AutocompleteEngine.test.ts` → "suggests saved searches for #", "returns all saved searches regardless of partial (filtering is caller responsibility)", "includes # in suggestion text", "includes description"

### 4.5 History Suggestions

Shown in `HISTORY_REF` context (after `!`). The engine passes history results through **as-is** — no filtering by partial is performed. Filtering is the caller's responsibility. When `searchHistory` is a callback, it is called per-keystroke (debounced) with the current `partial` so the caller can do server-side filtering. When it is a static array, results are passed through unfiltered. Complex history queries (containing AND/OR) are wrapped in parentheses.

- `!API|` → all history entries are returned; caller filters by substring
- **Tests:** `AutocompleteEngine.test.ts` → "suggests history for !", "returns all history regardless of partial (filtering is caller responsibility)", "wraps history with boolean ops in parens", "does not wrap simple history in parens"

#### History Item Layout

History suggestions use a vertical two-row layout, unlike other suggestion types which are single-line horizontal:

- **Row 1**: The query text (or explicit label), wrapping up to 2 lines then truncated with `...` (CSS `-webkit-line-clamp: 2`). Long unspaced tokens wrap via `word-break: break-all`.
- **Row 2**: Timestamp (if present) on the left, `history` type badge on the right.
- When an explicit label is set (label differs from query), the `title` attribute on the item shows the full query text on hover.

### 4.6 `#` and `!` Hint Suggestions

The `#saved-search` and `!history` features are **opt-in** via `features.savedSearches` and `features.historySearch` (both default `false`). When disabled, `#` and `!` are treated as regular characters at the lexer level — no special tokenization, no autocomplete. When enabled, hint suggestions appear to inform the user about these features. These hints:

- Only appear when the partial is **empty** (start of a new expression)
- Disappear as soon as the user starts typing
- Do not appear in `FIELD_VALUE` context
- Are configurable via `dropdown.showSavedSearchHint` and `dropdown.showHistoryHint` (default to the feature flag value)
- Do not appear when no saved searches or history entries exist
- **Clickable:** Clicking the `#saved-search` or `!history` hint inserts the trigger character (`#` or `!`) into the input, focuses it, and immediately shows the corresponding saved search or history suggestions

- **Tests:** `AutocompleteEngine.test.ts` → "shows #saved-search hint on empty input when saved searches exist", "shows !history hint on empty input when history exists", "shows hints in operator context", "shows hints in field name context after AND", "does not show hints when no saved searches or history exist", "does not show #hint when showSavedSearchHint is false", "does not show !hint when showHistoryHint is false", "does not show hints when both are disabled", "does not show hints in field value context", "no hints when user has started typing a partial", "no hints when typing partial after AND", "hints appear after AND with no partial"

### 4.7 Suggestion Priority & Ordering

Suggestions are sorted by descending `priority`:

| Category | Priority | Position |
|----------|----------|----------|
| Operators (AND/OR/NOT) | 30 | First |
| Hints (#, !) | 20 | Middle |
| Fields | 10 | Last |

Within the same priority, items retain their relevance-based ordering.

- **Tests:** `AutocompleteEngine.test.ts` → "hints appear before fields on empty input", "in operator context: operators first, then hints, then fields", "suggestions have correct priority values"

### 4.8 Async Suggestions (`fetchSuggestions`)

When a `fetchSuggestions` prop is provided, the component calls it for field value suggestions in every `FIELD_VALUE` context. The function receives the field name and partial text and returns a `Promise<SuggestionItem[]>`.

`FieldConfig.asyncSearch` and `FieldConfig.asyncSearchLabel` have been removed. By default, every field value context triggers `fetchSuggestions` when the prop is provided. To opt a field out, set `suggestions: false` on its `FieldConfig` — the component will skip the async fetch entirely (no "Searching..." spinner, no debounce timer). If the callback has no data for a given field it should return an empty array; the engine then falls back to the type-based hint (e.g. "Enter a number") if one exists.

#### 4.8.1 Async Lifecycle & Dropdown Content

The dropdown content follows strict rules to prevent stale results from flashing:

| Phase | Dropdown Shows | Notes |
|-------|---------------|-------|
| First entry into field value | "Searching..." spinner | Loading indicator, subject to `loadingDelay` |
| Subsequent keystrokes (debounce pending) | Previous results, then "Searching..." after `loadingDelay` | Spinner timer restarts each keystroke, so rapid typing stays on last-good results |
| Debounce fires, fetch starts | Last-good results or "Searching..." (depending on delay) | Spinner appears once `loadingDelay` elapses without a resolved fetch |
| Fetch resolves (current) | New results | Fresh data replaces whatever was shown (results or spinner) |
| Fetch resolves (stale) | Ignored | Monotonic fetch ID prevents old results from overwriting newer ones |
| Fetch errors | Dropdown closes | No stale results left behind |
| Context changes (cursor moves away, different field) | Cleared | In-flight fetch cancelled, async state reset |
| A suggestion or a date is accepted | Closed, or the list for the new caret | The cycle for the old text is cancelled (see below) |

**Preservation is per completion task.** "Previous results" stay visible across keystrokes only while the user keeps typing within the *same* completion task, keyed on cursor context type + resolved field name (`completionTaskKey`; aliases resolve to the canonical name). When the task changes — field name → value (typed the `:`), value of field A → value of field B, value → new bare term — the held suggestions are discarded immediately and the dropdown closes until the spinner or fresh results arrive. Rationale: an item shown as selected must always be sensibly acceptable. A leftover completion for a finished task cannot be — its stale replace range, clamped to the current cursor, would eat typed input (e.g. the held `status` field suggestion accepted at `status:act|` produced `status: `). Same-task type-ahead (accepting a shown result for partial `a` while the fetch for `ac` is in flight) is deliberately preserved.

- **Tests:** `LoadingKeys.browser.test.tsx` → "discards held field-name suggestions when typing moves into the value", "keeps previous results usable while a same-task fetch is in flight (type-ahead)"; `suggestionGuards.test.ts` → "completionTaskKey" suite

**An accept ends the cycle.** Accepting a suggestion or a date, like any other replacement of the text by the component, cancels what is still queued for the old text: a fetch waiting on its debounce or in flight, a pending spinner, and a list show waiting for the next frame. Type-ahead makes this reachable, since the list accepted from can have a newer fetch behind it. Its values arriving afterwards do not reopen the list, neither after the accept nor after the search Enter runs.

- **Tests:** `LoadingKeys.browser.test.tsx` → "Enter in the frame the values arrive: the show still queued does not reopen the list", "Enter from a held list (open: 'always'): the fetch in flight does not reopen it", "Tab from a held list (open: 'input'): the fetch in flight does not reopen it", "Enter from a held list: the fetch still waiting on its debounce never opens one"

**So does a caret move, and a refused list.** A caret move that asks for no list of its own cancels the same queued work: Left, Right, Home, End, Page Up, Page Down, a click or a Tab between values with `open: 'input'` or `onNavigation: false`, and Up and Down in every mode (§7.9). A caret move whose list is deferred by `navigationDelay` cancels it at the move, so nothing for the old caret arrives during the delay. So does the `open` rule refusing a list: a callback's `false`, `'never'`, `'manual'` before Ctrl+Space, `'input'` on a caret move, an operator under the caret in `'always'`. Left running, the values arrived after the move and opened a list at the new caret, where Enter accepted the highlighted row over the wrong range (`status:act`, Home, Enter gave `active `). Focus is the exception: it moves no caret, and a list the app asks for right after focusing (`api.focus()` then `api.openDropdown()`) is kept.

- **Tests:** `LoadingKeys.browser.test.tsx` → "Home with a fetch pending (open: 'input'): its values open no list", "Home with a fetch pending (onNavigation: false): its values open no list", "Home with a fetch pending and a navigationDelay: its values open no list in the delay", "a click with a fetch pending (open: 'input'): its values open no list", "an open callback refusing the move: the fetch pending opens no list after it", "Up to another line with a fetch pending: its values open no list", "focus then api.openDropdown() opens the list in 'input' mode", "focus then api.openDropdown() outlives an open callback that refuses the focus"

#### 4.8.2 Staleness Guard

Each async fetch is tagged with a monotonic request ID. When results arrive, they are discarded if the ID does not match the latest request. This prevents slow responses from overwriting results from faster, newer requests.

#### 4.8.3 Loading Spinner

The "Searching..." loading item is a non-selectable dropdown entry with an animated CSS spinner. The loading indicator:

- Appears on every async context update (first entry AND subsequent keystrokes), subject to `loadingDelay`
- On subsequent keystrokes, the delay timer is **restarted** from scratch — so rapid typing never surfaces the spinner (last-good results stay visible); once the user pauses and the fetch drags past `loadingDelay`, the spinner replaces the stale results
- Only appears if the request is still the latest (checked via fetch ID)
- Is cleared when the fetch completes, errors, or the dropdown closes
- Uses the `placeholder` color for the spinner border
- **Tests:** `ElasticInputSuggestions.browser.test.tsx` → "shows Searching... on subsequent slow fetch"

**`dropdown.loadingDelay`** (default: `0`ms) — delays the "Searching..." spinner by the specified number of milliseconds. If the async fetch resolves before the delay elapses, the spinner is never shown. This prevents a distracting flash for fast-responding endpoints and — because the timer restarts on each keystroke — also prevents flashes during rapid typing. When set to `0`, the spinner appears immediately on every keystroke.

#### 4.8.4 Debouncing

Async fetches are debounced by `dropdown.suggestDebounceMs` (default: 200ms) to avoid excessive API calls during rapid typing.

#### 4.8.5 Error Handling

When `fetchSuggestions` throws or rejects, the dropdown shows an error message instead of silently closing. The error message is the exception's `message` property (or a generic fallback). The error item is non-interactive (not selectable, styled in the `error` color from `ColorConfig`).

- Stale errors (from aborted requests) are discarded, same as stale results.
- Typing again triggers a new fetch attempt — no manual retry needed.

#### 4.8.6 Async `savedSearches` and `searchHistory` Callbacks

The `savedSearches` and `searchHistory` props each accept either a static array or an async callback:

- `savedSearches?: SavedSearch[] | ((partial: string) => Promise<SavedSearch[]>)`
- `searchHistory?: HistoryEntry[] | ((partial: string) => Promise<HistoryEntry[]>)`

When provided as a callback, the function is called **per-keystroke** (debounced) with the current partial text (the characters typed after `#` or `!`). This allows server-side filtering before results are returned. The engine passes the results through as-is — it does not filter them again. When provided as a static array, results are passed through unfiltered regardless of the partial.

The `hasSavedSearchProvider` and `hasHistoryProvider` flags in `AutocompleteOptions` are set to `true` when a callback is provided, so that the `#saved-search` and `!history` hints appear in the dropdown even before the first async results arrive.

### 4.9 Dropdown Header (`dropdown.renderHeader`)

An optional header can be rendered above the suggestion list via the `dropdown.renderHeader` option. The callback receives the current `CursorContext` and returns a `ReactNode`, `null`, or `undefined`. When the return value is nullish, no header is shown.

The header is non-interactive (not selectable, not part of keyboard navigation). It's styled with smaller text, placeholder color, and a bottom border separating it from suggestions.

### 4.10 Bare Quoted Phrases — No Suggestions

When typing a bare quoted phrase (not after a colon), **no suggestions appear**. The quote character doesn't match any field name.

- `"hello|` → no suggestions
- `status:active "foo|` → no suggestions
- `status:"act|` → **does** show value suggestions (after colon)

- **Tests:** `AutocompleteEngine.test.ts` → "typing a bare double-quote shows no suggestions", "typing an unclosed quoted phrase shows no suggestions", "typing a closed quoted phrase shows no suggestions", "quote after a field:value pair shows no field suggestions", "unclosed quote after field:value shows no suggestions", "quoted value AFTER colon still shows field value suggestions", "bare single-quote is treated as regular text", "single-quoted phrase is treated as regular text"

### 4.11 Default Field (`defaultField` prop)

When `defaultField` is set, bare (unfielded) terms are treated as values of the named field for autocomplete, async fetch, and validation. This mirrors Elasticsearch's `default_field` query parameter.

The autocomplete engine remaps `FIELD_NAME` and `EMPTY` cursor contexts to `FIELD_VALUE` with `fieldName` set to the default field. This means:

- **Date field** → date picker appears on focus / bare input
- **Boolean field** → `true` / `false` suggestions
- **String/number/ip field** → value hints + `fetchSuggestions(defaultField, partial)` is called
- **Validation** → bare terms are type-checked against the default field (e.g. date format, number format)

Explicit `field:value` syntax is unaffected — the parser returns `FIELD_VALUE` with the explicit field name, bypassing the remap.

The prop accepts a string (`defaultField="created"`) or an object with options:
- `showFieldSuggestions` (default `false`): when `true`, field-name suggestions appear below value suggestions, helping users discover field overrides. For date fields, the date picker takes over regardless.

- **Tests:** `AutocompleteEngine.test.ts` → "defaultField" describe block; `Validator.test.ts` → "defaultField validation" describe block

---

## 5. Replacement Ranges

When a suggestion is accepted, its `replaceStart` and `replaceEnd` define what text to replace.

### 5.1 Field Name Replacement Includes Colon

When the cursor is on a `FIELD_NAME` token and a `COLON` follows, the replacement range extends past the colon. This prevents double-colon bugs (e.g., `status::x`).

- `status:active` with cursor on "status" → replacement range `(0, 7)` (includes colon)
- `stat` (no colon) → replacement range `(0, 4)`
- **Tests:** `ReplacementRange.test.ts` → "extends past colon for FIELD_NAME tokens", "does NOT extend past colon for VALUE tokens", "works for bare word", "extends past colon for FIELD_NAME inside parens", "extends past colon for FIELD_NAME after PREFIX_OP"

### 5.2 Double Colon Prevention

Re-selecting the same field when a colon already exists does not duplicate the colon.

- Click "status" in `status:x` → accept `status:` → result: `status:x` (not `status::x`)
- **Tests:** `ReplacementRange.test.ts` → "clicking field in \"status:x\" and re-selecting same field does not double colon", "replacement range in compound query does not double colon", "replacement range in parens does not double colon", "replacement range after PREFIX_OP does not double colon"

### 5.3 Double-Click Word Selection

Double-clicking a word in the editor selects the word without trailing whitespace. The browser's default double-click selects word + trailing space, which causes Delete/Backspace to remove adjacent spacing, and reads `status:active` as one word. The component intercepts `mousedown` with `detail === 2`, calls `preventDefault()`, and computes word boundaries itself (`getWordRangeAt` in `src/utils/wordRange.ts`) using syntax-aware delimiters (whitespace, `:`, `()`, `[]`, `{}`, `"`, operators).

- Double-click "value" in `filter:value abc` → selects "value" (not "value ")
- Backspace after → `filter: abc` (space preserved)
- Double-click "filter" in `filter:value` → selects "filter" (stops at `:`)
- The offset under the pointer comes from `offsetAtPoint` (`cursorUtils.ts`): the standard `caretPositionFromPoint` where it exists, else the older `caretRangeFromPoint`, so the gesture works in Firefox (which has only the standard method) and Safari (only the older one).
- **Drag after a double-click** extends the selection by whole words, as the browser's own double-click drag would: the double-clicked word stays selected and the selection grows to the word under the pointer (`getWordSpanBetween`), shrinking again as the pointer comes back. A pointer at the edge of a word takes that word (the left half of the colon in `status:active` belongs to `status`); between two spaces or syntax characters it extends the selection to the pointer, not past it. Dragging leftwards puts the selection's focus at the left end, so a Shift+Arrow afterwards extends that end. The pointer is clamped to the editor's box, so dragging past a side selects to that end of the nearest line. Held past the top or bottom of an editor that scrolls (`inputMaxHeight`), the editor scrolls toward the pointer and the selection extends as lines come into view (`createEdgeScroller` in `src/utils/edgeAutoScroll.ts`). The speed is native's: every animation frame the pointer's point is brought to the edge of the box, so the editor moves by the pointer's distance past the edge per frame, which is what Blink's own autoscroll does for a drag selection. (Headless Chromium instead extends a native selection into the hidden lines without scrolling, so the native comparison is not in the tests.)
- The gesture is `startRangeDrag` (`src/utils/rangeDrag.ts`), which needs nothing of the component: it tracks the mouse on the document from the intercepted mousedown until the button is released (that mouseup's default is prevented, or the browser would clear a selection it did not start), a new press lands anywhere (a release that never arrived, swallowed by a context menu), the window loses focus, or a move arrives with the button up. A release over the editor is followed by the browser's click, which syncs caret, selection and dropdown as any click does (§5.5); a release elsewhere syncs the same way from the drag's end, provided the editor still has focus — a drag ended by a blur leaves the blur handler's state alone. While the drag runs, the dropdown (its suggestions were for the one clicked token) closes as soon as the selection spans more than one token, not at the release. A single-click drag is the browser's own. Phones never produce the gesture.
- **Interruptions** follow native inputs (measured on a plain contentEditable and a textarea). A keystroke that changes the text ends the extension: the character replaces the selection and further movement selects nothing, while the release still ends the drag cleanly. Keys that only move the caret or the selection (Escape, arrows, PageUp/Down, Home/End) leave the drag running, and the next movement re-extends from the anchor by words again (Chrome continues by characters there, an artefact not copied). Focus stolen by a script leaves the drag running too, and the next movement brings focus back with the selection, as a native drag does. Scrolling with the wheel changes nothing until the next movement, which selects whatever is then under the pointer, as native does.
- **Tests:** `ElasticInput.browser.test.tsx` → "double-click selects word without trailing whitespace", "double-click + backspace preserves adjacent space", "selects the word without caretRangeFromPoint (Firefox has only caretPositionFromPoint)"; `OffsetAtPoint.browser.test.tsx`; `wordRange.test.ts`; `RangeDrag.browser.test.tsx` (the gesture on a bare contentEditable, including "a new press anywhere ends the drag (a release that never arrived)"); `EdgeAutoScroll.browser.test.tsx` (the scroller on a bare scrollable div); `SelectionDrag.browser.test.tsx` → "extends the selection by whole words", "scrolls the editor and extends the selection when dragged past its bottom edge", "closes the dropdown as soon as the selection spans several tokens", "puts the selection focus at the left end when dragging leftwards", "selects to the end of the text when dragged past the editor edge", "leaves a single-click drag to the browser", "a drag ended by a blur leaves the dropdown closed", and with real pointer input (a Playwright command in `vitest.browser.config.ts`, trusted events with click counts) "a double-click drag selects whole words", "a single-click drag is still the browser's, character by character", "a keystroke ends the extension, as in native inputs"

### 5.3.1 Triple-Click Clause Selection

Triple-clicking in the editor selects the whole clause at that offset, including prefix modifiers (`NOT`, `-`, `+`, `!`) and suffix modifiers (`^boost`, `~fuzzy`), plus one adjacent boolean connector so that deleting the selection leaves a syntactically valid query. The trailing connector is preferred; when the clause is the last operand, the leading connector is consumed instead. Implemented as a pure AST walk (`getClauseRangeAtOffset` in `src/parser/findClauseAtOffset.ts`) plus an `e.detail === 3` branch in `handleMouseDown`.

- Triple-click on `status:active` in `status:active AND type:user` → selects `status:active AND ` (trailing connector consumed)
- Triple-click on `type:user` in the same → selects ` AND type:user` (leading connector, last clause)
- Triple-click on `b:2` in `a:1 AND b:2 AND c:3` → deleting leaves `a:1 AND c:3`
- Triple-click on `status:active` in `NOT status:active AND b:2` → selects `NOT status:active AND ` (NOT included)
- Triple-click inside `(a:1 OR b:2)` → selects the whole group
- In plain mode (`plainModeLength` exceeded, AST is `null`), the handler falls through to browser default (typically selects the whole line) — no clause selection is attempted.
- **Drag after a triple-click** extends the selection by clauses: the operands from the triple-clicked clause through the one under the pointer, plus one connector by the same rule applied once to the merged span (trailing when content follows, else leading), so deleting the selection still leaves a valid query — in `a:1 AND b:2 AND c:3`, from `b:2` to `c:3` selects ` AND b:2 AND c:3`. A pointer between clauses or outside the query extends nothing. `getClauseSpanBetween` does the span; `getClauseRangeAtOffset` is the same call with anchor and pointer equal. The gesture itself is the one described in §5.3.
- **Tests:** `findClauseAtOffset.test.ts` (`getClauseRangeAtOffset` and `getClauseSpanBetween` suites); `ElasticInput.browser.test.tsx` → "selects clause + trailing connector on triple-click", "selects clause + leading connector when clause is last", "deletion of triple-click selection leaves a valid query", "includes NOT prefix in selection", "falls through to browser default in plain mode"; `SelectionDrag.browser.test.tsx` → "extends the selection by clauses and keeps one connector", "extends nothing while the pointer is between clauses", "a triple-click drag selects whole clauses" (real pointer input)

### 5.4 Selection-Aware Replacement

When the user has a browser selection (e.g., double-click to select a word), the effective replacement range is the **broader** of the token-based range and the browser selection range.

- Double-click "active" in `status:active` (selects chars 7–13) → replacement covers full selection
- Drag-select "active " (7–14, including trailing space) → replacement extends to 14
- **Tests:** `ReplacementRange.test.ts` → "double-clicking a value and accepting replaces it correctly", "collapsed cursor (no selection) uses token range only", "double-clicking value in multi-field query replaces only that value", "selection extending beyond token uses broader range", "selecting entire field:value pair and replacing field works"

### 5.5 Multi-Token Selection Suppresses Dropdown

When a selection spans multiple tokens (e.g. triple-click selecting `field:value`), the dropdown is suppressed because the cursor context is ambiguous. Single-token selections (e.g. double-click on a field name or value) proceed normally.

- Triple-click `email:asdf` (selects 0–10, spanning FIELD_NAME + COLON + VALUE) → dropdown closed
- Double-click `email` in `email:asdf` (selects 0–5, within FIELD_NAME) → field suggestions shown
- Double-click `asdf` in `email:asdf` (selects 6–10, within VALUE) → value suggestions shown
- During a double- or triple-click drag (§5.3) the dropdown closes as soon as the selection spans more than one token, not at the release
- **Tests:** `ReplacementRange.test.ts` → `getTokenIndexRange` suite (6 tests); `SelectionDrag.browser.test.tsx` → "closes the dropdown as soon as the selection spans several tokens"

### 5.6 Value Replacement Boundaries

Replacing a partial value does not affect adjacent tokens.

- `status:act AND x` → accept "active" → `status:active AND x`
- **Tests:** `ReplacementRange.test.ts` → "replacing partial value does not affect rest of query", "replacing value at end of input works"

---

## 6. Suggestion Chaining

After accepting a suggestion, the component immediately evaluates the new cursor position and shows the next appropriate suggestions. This applies to all acceptance methods: Tab key, Enter key (for non-field-value contexts), and mouse click. Mouse clicks on suggestions never trigger search submission — only keyboard Enter on field values submits.

### 6.1 Field → Value

Accepting a field suggestion (e.g., `status:`) immediately shows value suggestions for that field.

- Type `sta` → accept `status:` → enters `FIELD_VALUE` context (shows placeholder hint if configured, or empty if not)
- Type `is` → accept `is_vip:` → shows `[true, false]`
- Type `pri` → accept `price:` → shows hint "Enter a number"
- Type `cre` → accept `created:` → opens date picker
- **Tests:** `SuggestionChaining.test.ts` → "selecting \"status:\" enters FIELD_VALUE context with placeholder hint", "selecting \"is_vip:\" shows boolean suggestions", "selecting \"price:\" shows number hint", "selecting \"created:\" shows date picker", "selecting \"name:\" shows no suggestions (string field, no default hint)"

### 6.2 Value → Operator

After accepting a value and pressing space, operator suggestions appear.

- `status:active` + space → shows `[AND, OR, NOT, fields...]`
- **Tests:** `SuggestionChaining.test.ts` → "after accepting value and pressing space, operator suggestions appear"

### 6.3 Operator → Field

Accepting an operator suggestion shows field suggestions.

- `status:active ` → accept `AND ` → shows all field names
- **Tests:** `SuggestionChaining.test.ts` → "selecting \"AND \" after value suggests fields"

### 6.4 Full Query Building Flow

A complete query can be built step-by-step using only suggestion acceptance:

```
"sta" → status: → active → [space] → AND → level: → ERROR
```

- **Tests:** `SuggestionChaining.test.ts` → "builds \"status:active AND level:ERROR\" step by step"

### 6.5 Cursor Movement Updates Context

Moving the cursor (via arrow keys, mouse click, Home/End) recalculates the context and updates suggestions accordingly. Suggestions update on **any** caret position change, not just mouse clicks.

- Cursor in "status" of `status:active` → field name suggestions
- Cursor after ":" → value suggestions
- Cursor after "active " → operator suggestions
- **Tests:** `SuggestionChaining.test.ts` → "moving cursor from value to field shows field context", "moving cursor to after colon shows value context", "moving cursor to middle of value shows value context", "moving cursor to space after value shows operator context", "moving cursor into second field shows field context", "moving cursor into second value shows value context"

---

## 7. Keyboard Behavior

### 7.1 Trailing Space on Accept

When accepting a **complete term** (field value, saved search, or history ref) at the end of input, a trailing space is always appended regardless of whether Tab or Enter was used:

- `status:` → accept "active" → `status:active ` (with space)
- `#vip` → accept "#vip-active" → `#vip-active ` (with space)
- `!Err` → accept "level:ERROR" → `level:ERROR ` (with space)

A trailing space is **not** appended for:
- Field names: `sta` → accept "status:" → `status:` (no space; value entry follows)
- Operators: `status:active ` → accept "AND " → `status:active AND ` (operator already has space)
- Values not at end of input: no extra space inserted

- **Tests:** `SuggestionChaining.test.ts` → "Tab on field value at end of input appends trailing space", "Tab on field value NOT at end of input does NOT append space", "Tab on field name does NOT append space", "Tab on operator does NOT append space", "Tab on boolean value at end appends space", "Tab on saved search at end appends space", "Tab on history ref at end appends space", "Enter on field value at end appends trailing space", "full flow: Tab-accept values appends spaces for easy chaining"

### 7.2 Tab — Accept Suggestion

Tab accepts the currently highlighted suggestion. **Tab never submits the search** (by default).

#### 7.2.1 Custom Tab Behavior (`onTab`)

When the `onTab` prop is provided, **all** Tab key presses are intercepted (both with and without dropdown). The callback receives a `TabContext` with:

- `suggestion` — the currently highlighted acceptable suggestion, or `null` if nothing is selected (or if the selected item is a non-interactive hint/loading/error indicator)
- `cursorContext` — current `CursorContext` (what the user is typing)
- `query` — the current raw query string

The callback must return a `TabActionResult` object. Each action defaults to `false` when omitted:

| Action | Effect |
|--------|--------|
| `accept` | Accept the selected suggestion (no-op if `suggestion` is `null`) |
| `blur` | Move focus out of the input |
| `submit` | Trigger `onSearch` with the current (post-accept if applicable) query |

Actions execute in order: accept → submit → blur. When `accept` and `submit` are both true, the search is submitted with the **post-accept** query value.

Examples:
- `{}` — do nothing (Tab is swallowed, no action taken)
- `{ accept: true }` — accept suggestion only (same as default behavior)
- `{ blur: true }` — just tab out, don't accept
- `{ accept: true, blur: true, submit: true }` — accept, submit, then move focus

When `onTab` is **not provided**, default behavior applies: accept the selected suggestion if any, otherwise browser-default tab-out.

#### 7.2.2 Tab While Completions Are Still Loading

Tab is **blocked** (focus stays in the input, nothing is inserted) when a completion for the partial being typed may still arrive:

- async `fields` haven't resolved yet (`sourc` + Tab before the field list loads), or
- an async suggestion fetch (`fetchSuggestions`, saved searches, history) is in flight — including while the "Searching..." spinner shows.

Once the data lands, the dropdown opens with the partial's match auto-selected, and the next Tab accepts it — the same outcome as if the data had been loaded all along. For async fields specifically, resolution re-surfaces suggestions automatically when the editor is focused with a non-empty partial at the caret.

Guardrails against keyboard traps:
- Tab from an **empty or whitespace position** is never blocked (partial must be non-empty).
- **Shift+Tab** always moves focus.
- A **rejected** async fields loader clears the loading state, so Tab is not blocked when nothing will ever arrive.
- An inert item selected via arrow keys: Tab on the **spinner** holds focus (completion pending); Tab on an **error/no-results** item tabs out (nothing is coming). None of them can be accepted — accepting would wipe the typed partial (their `text` is empty). The same `isInertSuggestion`/`isAcceptableSuggestion` guards apply on Enter, `onTab` filtering, and inside `acceptSuggestion` itself.

- **Tests:** `LoadingKeys.browser.test.tsx` → "blocks Tab mid-partial, then completes once fields arrive", "does not block Tab from an empty input (no keyboard trap)", "does not block Tab after the fields loader rejects", "blocks Tab while the spinner shows, then accepts once results land", "ArrowDown onto the spinner + Tab does not wipe the partial"; `suggestionGuards.test.ts` → guard membership matrix

#### 7.2.3 Intercepting an Accept (`onAcceptSuggestion`)

`onAcceptSuggestion` is called just before a suggestion is inserted, whichever way it was accepted: Tab, Enter, a click, `onTab` returning `accept`, `api.submit()`, `api.acceptSuggestion()`. It also fires for the `#` / `!` trigger hints, and for **date picker picks** — a day, a range, a preset, Clear — with a synthetic suggestion: `type: 'date'`, `text` = what the picker would insert (`''` for Clear), the picker's replace range (the value or range being edited), no `event`; returning `false` or changing the value skips that insert too, and the picker closes as after a pick. It does not fire for items that cannot be accepted (inert items, informational hints). The context is:

- `suggestion` — the suggestion, with `replaceStart`/`replaceEnd` resolved to the range of `query` the default insert would replace
- `cursorContext` — the context it was offered for; use `cursorContext.type` (`FIELD_NAME`, `FIELD_VALUE`, …) to tell a field from a value, since a field suggestion's `type` is the field's data type
- `query` — the query before the insert
- `event` — the key press or click that triggered the accept; `undefined` when it came from the API

Returning nothing (or `true`) keeps the default insert. Returning `false` skips it, so the handler can make the edit itself with `api.set()` as a single undo step. The rest of the accept still runs against whatever the handler left: Enter on a field value submits, `api.submit()` searches, `onTab` actions apply, and otherwise suggestions are re-evaluated at the new caret. If the handler changed the value but did not return `false`, the default insert is skipped anyway — its offsets no longer apply.

- **Tests:** `OnAcceptSuggestion.browser.test.tsx` → "receives the suggestion, cursor context, query and replace range; no return keeps the default insert", "fires for Enter, a click, and api.acceptSuggestion()", "passes the triggering event: key press, click, or none from the API", "true is the same as no return", "Tab: encloses the field value in parens with the caret between them, as one edit", "Enter: encloses the field value in parens with the caret between them, as one edit", "click: same result", "mid-query: only the partial is replaced", "other suggestions still insert normally", "Enter on a value still submits, with the value the handler set", "api.submit() still searches, with the value the handler set", "false without an edit inserts nothing", "an edit without returning false is not followed by the default insert", "a date pick arrives as a synthetic date suggestion and inserts the date", "a preset arrives the same way", "returning false, or editing the value, skips the date insert"

### 7.3 Enter — Accept & Possibly Submit

Enter's behavior depends on what is being selected:

| Selection Type | Enter Behavior |
|----------------|----------------|
| Field value | Accept value **and submit search** |
| Field name | Accept only (no submit) |
| Operator | Accept only (no submit) |
| Saved search | Accept only (no submit) |
| History ref | Accept only (no submit) |

When no dropdown is open, Enter submits the search — and also cancels any pending async work (debounce timer, in-flight fetch, delayed spinner), so a superseded fetch can't pop the dropdown open over the search results. "Open" means visibly open (suggestions present), not just the internal flag — a stale flag over an emptied list can't swallow the submit. Close/clear paths also cancel any pending caret-following dropdown-show frame, so a frame armed by an earlier keystroke can't resurrect the dropdown state after a synchronous close. Enter with an **inert item** (spinner, error, no-results) highlighted closes the dropdown and submits the raw query. Enter is deliberately **not** blocked during loading windows (unlike Tab, §7.2.2): it means "search what I typed", which matches its behavior on non-matching partials with loaded fields.

Enter with the **date picker open** closes it and submits, the same as with the suggestion dropdown open and nothing selected. (Previously it matched no branch and fell through to the browser, which inserted a newline — e.g. at the end of a typed range, still RANGE context.) Tests: `DatePickerEnter.browser.test.tsx`.

- **Tests:** `SuggestionChaining.test.ts` → "Enter on field value sets shouldSubmit flag", "Enter on field value at end appends trailing space", "Enter on field name does NOT submit", "Enter on operator does NOT submit", "Enter on saved search does NOT submit"; `LoadingKeys.browser.test.tsx` → "Enter still submits the raw partial while fields load", "ArrowDown onto the spinner + Enter submits the raw query intact", "Enter during the silent debounce window leaves no ghost dropdown behind"

### 7.4 Ctrl+Enter — Always Submit

Ctrl+Enter (or Cmd+Enter on Mac) always submits the search, bypassing any autocomplete selection. The dropdown is closed first.

### 7.5 Selection Wrapping (VS Code Style)

When text is selected and the user types an opening bracket or quote character, the selected text is wrapped with the matching pair instead of being replaced. This is the same behavior as VS Code, JetBrains, and other modern editors.

| Key Typed | Wrap Result | Example |
|-----------|------------|---------|
| `(` | `(…)` | Select `a AND b` in `a AND b OR c` → `(a AND b) OR c` |
| `[` | `[…]` | Select `world` in `hello world` → `hello [world]` |
| `"` | `"…"` | Select `hello world` → `"hello world"` |
| `'` | `'…'` | Select `bar` in `foo bar` → `foo 'bar'` |
| `*` | `*…*` | Select `test` in `status:test` → `status:*test*` *(requires `features.wildcardWrap`; single value token only)* |

After wrapping, the original selection is preserved inside the new brackets/quotes (VS Code behavior). The selection spans from after the opening character to before the closing character, so the user can immediately see what was wrapped and continue editing.

**Wildcard wrap restriction:** The `*` wrap character (enabled by `features.wildcardWrap`) only activates when the selection spans exactly one token of type `VALUE` or `WILDCARD`. Multi-token selections, phrases, parenthesized groups, and field names are not eligible — pressing `*` with such a selection inserts normally. This prevents creating syntactically broken queries like `*status:active*`.

**Undo restores the pre-surround selection.** Pressing Ctrl+Z after a surround operation restores both the original text and the text selection that was active before wrapping. Redo restores the wrapped text with the inner selection. This is achieved by storing optional selection ranges (`selStart`) on undo entries.

When no text is selected, the bracket/quote character is inserted normally.

- **Tests:** `wrapSelection.test.ts` → 18 tests covering all pair types, positions (start/middle/end/entire), single character, selection preservation (`newSelStart`/`newSelEnd`), and ambiguity resolution scenarios; `undoStack.test.ts` → `preserves selStart on entries for selection-aware undo`

### 7.6 Escape — Close Dropdown

Escape closes the autocomplete dropdown or date picker without accepting anything.

### 7.6.1 Scroll Dismiss

Scrolling within the editor (via mouse wheel, scrollbar drag, or touch swipe) closes the autocomplete dropdown and date picker, matching native dropdown behavior. Scrolling within the dropdown itself (when it has its own scrollbar) does **not** dismiss it.

- **Tests:** `ElasticInput.browser.test.tsx` → "closes dropdown when editor is scrolled"

### 7.7 Typographic Character Normalization

Pasted and typed text is automatically normalized to replace typographic/smart characters with their ASCII equivalents. This prevents issues when queries are copied from Outlook, Word, Google Docs, or other rich-text sources.

| Character(s) | Normalized To | Source |
|--------------|---------------|--------|
| `\u201C` `\u201D` `\u201E` `\u201F` `\u2033` `\u00AB` `\u00BB` | `"` | Smart double quotes, guillemets |
| `\u2018` `\u2019` `\u201A` `\u201B` `\u2032` | `'` | Smart single quotes, apostrophes |
| `\u2013` `\u2014` | `-` | En dash, em dash |
| `\u2026` | `...` | Horizontal ellipsis |
| `\u00A0` `\u202F` `\u2007` | ` ` | Non-breaking / figure spaces |
| `\uFF01`–`\uFF5E` | ASCII equivalent | Fullwidth ASCII (CJK input) |
| `\r\n` | `\n` | Windows CRLF line endings |
| `\r` | `\n` | Stray carriage returns |

Normalization runs on both paste and regular input events. The original text is never stored — only the normalized version enters the lexer.

- **Tests:** `normalizeTypographic.test.ts` → 31 tests covering all character categories, line endings, and mixed input

### 7.8 Shift+Enter — Insert Newline (Multiline Mode)

When `features.multiline` is enabled (default: `true`), Shift+Enter inserts a line break into the query instead of submitting. This allows users to write multi-line queries for readability.

- Shift+Enter inserts a `<br>` via `document.execCommand('insertLineBreak')`
- The newline is treated as whitespace by the lexer — it does not change query semantics
- Ctrl+Enter always submits regardless of multiline mode
- Plain Enter still submits (or accepts a suggestion if the dropdown is open)
- When `features.multiline` is `false`, the input is single-line: Shift+Enter has no special behavior (falls through to default Enter handling), and a newline never survives in the value — each becomes one space, so terms stay separated and every offset stays valid. This covers pasted or dropped text, `defaultValue` / `value` / `api.setValue` / `api.set`, accepted suggestions, undo entries, and the value already present when the flag is turned off at runtime (collapsed as one edit: one `onChange`, one undo step, caret kept, no focus change). Turning it back on changes nothing.

- **Backspace/Delete in newline-only content:** When the editor contains only newlines (no text — `textContent` is empty), Backspace and Delete are handled in the keydown handler rather than relying on native browser behavior + `handleInput`. This is necessary because `getPlainText` cannot distinguish browser-artifact `<br>` from intentional newline `<br>` elements when `textContent` is empty. The handler computes the new text directly from `currentValueRef`, matching the Shift+Enter pattern.

- **Tests:** `multiline.test.ts` → "parses multiline queries correctly", "validates multiline queries same as single-line"; `ElasticInput.browser.test.tsx` → "removes one newline instead of clearing entire input", "backspace from single newline clears to empty"
- **Tests (single-line):** `Multiline.browser.test.tsx` → "collapses existing newlines to spaces as one edit, keeping the caret", "is one undo step, and undo cannot bring the newlines back", "does nothing when the value has no newline, and nothing when turned back on", "does not focus a blurred editor", "Shift+Enter inserts nothing", "pasted newlines become spaces", "defaultValue, api.setValue, api.set, and a controlled value", "multiline: true is unchanged — Shift+Enter still inserts a line break"; `multiline.test.ts` → "toSingleLine" describe block

### 7.9 Arrow Keys — Navigate / Move Cursor

- **ArrowUp/ArrowDown** with dropdown open: navigate suggestions (ArrowUp can deselect all items by going to index -1)
- **ArrowUp/ArrowDown** with no list to take them: move the caret as the browser does. The component follows the caret (the active filter mark moves with it) and cancels list work still pending for the old caret (§4.8.1), but asks for no list. One that opened would take the next press away from the caret, and moving several lines would need an Escape between each.
- **Tests:** `ActiveClause.browser.test.tsx` → "the mark follows Up and Down between lines"; `LoadingKeys.browser.test.tsx` → "Up to another line with a fetch pending: its values open no list"
- **ArrowLeft/ArrowRight/Home/End/PageUp/PageDown** (any time): move cursor and update suggestions for new position

### 7.10 Dropdown Selection Behavior

The dropdown's selected index determines which item is highlighted and which Enter/Tab would accept.

- **Empty partial** (cursor just landed in a position, nothing typed yet): no item is pre-selected (index = -1). The dropdown shows options but the user must arrow-down or click to select one. Enter/Tab fall through to their default behavior (Enter submits, Tab moves focus). `dropdown.autoSelect` changes this: `'always'` (alias `true`) pre-selects the first item even with an empty partial; `'input'` pre-selects only when typing caused the update, so a click, caret move, focus or Ctrl+Space never does, whatever the partial; `'never'` leaves the arrow keys as the only way to a highlight; `'partial'` (alias `false`) is this default. A callback `(ctx: DropdownOpenContext) => boolean` decides per update, with `ctx.source` saying what caused it (§7.12). A value-navigation landing (§14) never pre-selects, whatever the setting. Tests: `autoSelect.test.ts` (6); `AutoSelect.browser.test.tsx` → "'partial' (default) highlights a typed partial and keeps it across a caret move", "'input' highlights only when typing caused the update", "'always' highlights an empty-partial list, where the default does not", "'never' leaves the arrow keys as the only way to a highlight", "a callback and the open callback are both told the source"
- **Non-empty partial** (user has started typing): the first matching item is pre-selected (index = 0). Enter/Tab accept it immediately.
- **Informational hint selected** (a field without suggestions, like the demo's `age`, shows only a hint: a type placeholder such as "Enter a number" or a `renderFieldHint` hint; a typed partial highlights it like any first item): the hint is information, not a pick. Enter closes the dropdown and submits the query exactly as typed — the same string `api.submit()` sends. Tab exits the value: the caret moves to the end of the value token and the usual trailing space is added there (none when other text follows, none with `trailingSpaceOnAccept: false`), then the dropdown reopens with suggestions for the next position. Neither key inserts a space at a caret inside the value, so `age:*|abc` stays one token.
- **Tests:** `HintExit.browser.test.tsx` → "submits the query as typed with the caret inside the value", "submits the query as typed with the caret right after the colon", "matches api.submit()", "moves the caret past the whole value when pressed inside it", "adds no space when other text follows the value", "adds no space with trailingSpaceOnAccept off"; `trailingSpace.test.ts` (the trailing-space rule shared with accepts and date picks)
- **Arrow key wrapping**: ArrowDown on the last item wraps to the first; ArrowUp on the first item wraps to the last.
- **PageDown/PageUp**: jumps by one visible "page" of items (calculated from the dropdown's visible height divided by item height). PageDown clamps to the last item; PageUp clamps to the first (index 0, does not deselect).
- **Highlight and scroll move together**: the highlighted row is scrolled into view in a layout effect, so the scroll lands in the same commit as the highlight and no painted frame shows the highlight off screen. (A passive effect ran the scroll after paint, so one frame per keypress could show the list a page behind the highlighted row.) Each row is a memoized component (`SuggestionRow`), so a selection change re-renders only the row that lost the highlight and the one that gained it — with 500 rows and every option on (descriptions, type badges, match highlighting, a header) a keypress costs roughly a fifth of what re-rendering every row did. The rows' other props are stable; a consumer's inline `renderType`/`renderHistoryItem`/`renderSavedSearchItem` callback is what would re-render every row. The sheet's list scrolls the same way.
- **Tests:** `LargeDropdown.browser.test.tsx` → "the highlighted row is in view right after each synchronous Page Up or Page Down", "the sheet keeps the highlighted row in view right after a synchronous key press", "a selection change re-renders only the rows whose highlight changed"
- **Home/End** (when `dropdown.homeEndKeys` is `true`): Home jumps to the first item; End jumps to the last. Only intercepted when an item is already selected (index >= 0) — otherwise the keys pass through for normal text cursor movement.
- **Home/End** (when `dropdown.homeEndKeys` is `'once'`): as above, except the key passes through to the text caret when the highlight is already on the first (Home) or last (End) item. So End pressed twice reaches the end of the text; because a typed partial auto-selects the first item, Home usually passes through on the first press, and a single-item list passes both through. After a pass-through the dropdown re-evaluates for the new caret position like any other caret move. Decision logic is the pure `resolveHomeEndKey` (`src/utils/homeEndKeys.ts`).
- **Tests:** `homeEndKeys.test.ts` (9 tests across `false`/`true`/`'once'`); `HomeEndKeys.browser.test.tsx` → "End jumps to the last item first, then moves the text caret to the end", "Home moves the text caret immediately when the first item is already highlighted", "Home jumps to the first item when the highlight is elsewhere", plus unchanged-behavior cases for `true` and `false`
- **Loading state** ("Searching..." for async fields): no item is pre-selected. Enter closes the dropdown and submits the search (does not block on pending fetch). Same applies to error items.

- **Tests:** `SuggestionChaining.test.ts` → "number field returns a hint suggestion with empty text", "Tab on a hint should \"exit\" the field — trailing space confirms the value"

### 7.11 Ctrl+A — Smart Select All

When `features.smartSelectAll` is enabled (default: `false`):

1. **First Ctrl+A**: if the cursor is inside a bare term, field value, quoted value, or wildcard token, selects that token.
2. **Second Ctrl+A**: the selection already matches the token, so it falls through to normal browser select-all.
3. **Cursor not in an eligible token** (whitespace, operator, field name, range, etc.): falls through to normal select-all immediately.

A partial selection within an eligible token also expands to the full token on first press.

The smart select logic lives in `src/utils/smartSelect.ts` — expand the `SMART_SELECT_TYPES` set to include additional token types.

- **Tests:** `smartSelect.test.ts` → 20 tests covering bare terms, field values, quoted values, wildcards, second-press fallthrough, non-eligible tokens, and partial selection expansion

### 7.12 Alt+Shift+Arrow — Expand / Shrink Selection

When `features.expandSelection` is enabled (default: `false`):

- **Alt+Shift+Right** progressively expands the selection through the AST hierarchy. Each press widens the selection to the next enclosing node. Example for cursor in `active` of `(status:active OR name:john) AND tags:enterprise`:
  1. `active` (VALUE token)
  2. `status:active` (FieldValue AST node)
  3. `status:active OR name:john` (BooleanExpr inside group)
  4. `(status:active OR name:john)` (Group, including parens)
  5. Entire query (root BooleanExpr)

- **Alt+Shift+Left** shrinks the selection back down the hierarchy. Shrinking past the innermost level collapses back to a caret.

- **Any other key** resets the expansion state. Typing, cursor movement, and other keyboard shortcuts all clear the stack so the next expand starts fresh from the current position.

The expansion hierarchy is built by `getExpansionRanges()` in `src/utils/expandSelection.ts`. It collects all AST nodes containing the cursor, deduplicates identical ranges, and sorts by span size.

- **Tests:** `expandSelection.test.ts` → 14 tests covering bare terms, field values, boolean expressions, groups, negation, field groups, whitespace, operator positions, and deduplication

### 7.13 Paste Interception (`interceptPaste`)

The `interceptPaste` prop lets the consumer transform or cancel clipboard content before it is inserted. The callback receives the plain-text clipboard string and the original `ClipboardEvent`, and returns one of:

- A **string** — inserted instead of the original text
- **`null`** — the paste is cancelled (nothing is inserted)
- A **Promise** resolving to either — the component remains fully interactive while the promise is pending. No intermediate state is shown; text is inserted only when the promise resolves. If the promise rejects, the paste is silently cancelled.

This supports use cases like prompting the user for a transformation (e.g. joining newline-separated lists with `AND`), normalizing external formats, or blocking specific content.

When `interceptPaste` is not provided, paste works normally (typographic normalization is still applied).

### 7.14 Alt+Shift+F — Format Query

When `features.formatQuery` is enabled (default: `false`):

Pressing **Alt+Shift+F** pretty-prints the current query in-place using `formatQuery`. The cursor is placed at the end of the formatted result. If formatting produces no change, nothing happens.

Whitespace-only input is trimmed to an empty string by `formatQuery` (tested in `formatQuery.test.ts` → "trims whitespace-only input to empty string").

### 7.15 Select All on Keyboard Focus (`selectAllOnTabFocus`)

When `features.selectAllOnTabFocus` is enabled (default: `false`), gaining focus via keyboard (Tab/Shift+Tab) selects the entire pre-existing query — typing then replaces it, matching native inputs. Mouse/touch focus places the caret normally; an empty input is a no-op; the dropdown stays closed (a full selection spans multiple tokens — same ambiguity rule as triple-click).

Modality detection: document-level `keydown` and `pointerdown` timestamps — focus counts as a Tab only when it arrives within 300ms of a Tab keydown (Alt/Ctrl/Meta+Tab excluded) with no pointerdown since. Focus with neither signal leaves the caret as it is: the window regaining focus after alt-tab (the browser restores the previous caret, as native inputs do) and `api.focus()` (like `input.focus()`). Tabbing in from the browser's own UI (address bar) is not detected, since that keydown never reaches the page. (`:focus-visible` can't be used: browsers apply it to editable elements on every focus.)

- **Tests:** `SelectAllOnTabFocus.browser.test.tsx` → "Tab into a pre-filled input selects the whole query; typing replaces it", "tabbing between two instances selects each one in turn", "mouse click places the caret without selecting", "Tab into an empty input is a no-op selection-wise", "survives the collapseOnBlur expand rebuild", "Shift+Tab into a pre-filled input selects too", "the window regaining focus restores the caret instead of selecting", "Tab after returning to the window still selects", "api.focus() places the caret without selecting, like input.focus()", "is off by default"

---

### 7.16 Copy and Cut

Copy and cut (Ctrl+C / Ctrl+X, the context menu, the bar menu's fallback) put only the selected query text on the clipboard, as `text/plain`, taken from the value by the selection's character range. The browser's own copy would add a `text/html` flavour with the spans' colours and the active clause's stylesheet styles inlined, which rich-text targets such as Outlook or Word keep when pasting. Cut then deletes the selection through the paste path, so it is one undo step and the dropdown re-evaluates as after any edit. With nothing selected the event is left to the browser. Drag-and-drop out of the editor is left to the browser too.

- **Tests:** `CopyCut.browser.test.tsx` → "puts only the selected query text on the clipboard", "keeps the line breaks of a multiline value", "leaves the event to the browser with nothing selected", "copies the selection and removes it as one undo step"

## 8. Dropdown Positioning

The autocomplete dropdown and date picker are rendered via `ReactDOM.createPortal` to `document.body` with fixed positioning based on the caret's `getBoundingClientRect()`.

### 8.1 Position Calculation

- Position is derived from the browser's `Selection` API: `range.getBoundingClientRect()`
- Dropdown appears below the caret by default, flips above if insufficient viewport space below
- Clamped to viewport edges (no overflow left/right)

**Flip-up anchoring:** the initial flip *decision* uses an estimated dropdown height (suggestion count × 32px, capped at `dropdownMaxHeight`; 350px for the date picker), but the flipped dropdown's *placement* does not. `getDropdownPosition` returns `flipped: true` with `top` set 4px above the caret, and the renderer applies `transform: translateY(-100%)` so the browser pins the dropdown's **bottom edge** to that anchor regardless of actual rendered height. This mirrors the drop-down direction, which anchors the top edge 4px below the caret. Previously the top edge was precomputed as `caretTop − estimatedHeight`, so custom styles that made rows shorter than 32px (reduced `dropdownItemPadding`, smaller fonts) left a gap between the dropdown and the input equal to the estimation error. Applies to both the suggestion dropdown and the date picker portal. Tested in `ElasticInput.browser.test.tsx` ("drop-up positioning" — flipped dropdown hugs the input when item styles are smaller than the 32px estimate).

**Post-render flip re-check:** because the height estimate counts a custom hint (`renderFieldHint`) as a single 32px row, the initial flip decision can be wrong for tall custom content. After the dropdown or date picker renders, a layout effect measures the actual height and calls `adjustFlippedPosition` (`domUtils.ts`): an unflipped dropdown that overflows the viewport bottom flips up if it fits above; a flipped dropdown that overflows the viewport top flips back down if it fits below. Direction only changes when the other side actually fits, so the correction converges and cannot oscillate. A flipped dropdown that would *also* fit below stays flipped (no jumping on borderline heights). Tests: `dropdownPosition.test.ts` (`adjustFlippedPosition`), `ElasticInput.browser.test.tsx` ("flips above when tall renderFieldHint content overflows below the viewport").

### 8.2 Full-Width Dropdown Mode (`dropdown.alignToInput`)

When `dropdown.alignToInput` is `true`, the suggestion dropdown spans the full width of the input container and is affixed to its bottom edge, rather than following the caret. The `fixedWidth` override disables the default min/max width constraints.

Custom dropdowns like the date picker are **excluded** from full-width mode — they remain compact and caret-relative even when `dropdown.alignToInput` is true. This prevents rendered components from being stretched to the full input width.

### 8.3 Dropdown Open (`dropdown.open`)

Controls when the autocomplete dropdown appears. Accepts either a string constant or a callback function. The previous property name `dropdown.mode` is deprecated but still supported as a fallback (`open ?? mode ?? 'always'`).

#### String constants

| Constant | Behavior |
|----------|----------|
| `'always'` (default) | Dropdown appears automatically as the user types, based on cursor context. If dismissed (e.g. via Escape), **Ctrl+Space** (Cmd+Space on macOS) restores it. Suppressed when the caret is on or inside a boolean keyword (`AND`/`OR`/`NOT`/`&&`/`||`) or a fuzzy/boost suffix (`~N` / `^N`) — inserting an autocomplete mid-operator would never make sense. Prefix operators (`+`/`-`/`!`) are **not** suppressed, since they normally precede a field or value the user still wants autocomplete for. Tested in `ElasticInputSuggestions.browser.test.tsx` ("always-mode operator suppression"). |
| `'input'` | Dropdown appears only while a term is being typed (or deleted/pasted into). Typing whitespace (space, tab) or a closing delimiter (`)`, `]`, `}`) dismisses the dropdown. Navigation events (click, arrow keys, focus) never trigger the dropdown. **Ctrl+Space** always works as a manual override. |
| `'never'` | Dropdown is completely disabled. No suggestions, date picker, or hints are shown. |
| `'manual'` | Dropdown only appears after the user presses **Ctrl+Space** (or Cmd+Space on macOS). Once activated, the dropdown stays open for the current context type. When the context changes (e.g. moving from a field name to a field value), the dropdown is dismissed and must be re-activated with another Ctrl+Space. Escape also dismisses it. |

The `manualActivationContextRef` tracks which context type was activated (for `'manual'` mode). When `updateSuggestionsFromTokens` detects a context change, it clears the ref and hides the dropdown. `closeDropdown` also resets the ref.

**`'input'` mode detection:** In `handleInput`, after computing the new text and cursor position, the character immediately before the cursor is checked. If it is whitespace, a closing delimiter (`)`, `]`, `}`), or the cursor is at position 0 (`atTermBoundary`, evaluated in `updateSuggestionsFromTokens` so a callback returning `'input'` gets the same rule), the dropdown is suppressed and any fetch the previous keystroke started is dropped: a caret touching the end of a group or range is a boundary like one after a space, since nothing typed there can extend the term (previously `(a)|` offered every field, glued to the paren). Otherwise (letter, digit, colon, opening paren or quote, etc.) the normal `'always'` path runs. This handles typing, deletion, and paste uniformly. Tests: `textUtils.test.ts` → "atTermBoundary"; `InputModeBoundary.browser.test.tsx` (3). Navigation (click, arrow keys, focus) does not open the dropdown but **does close it** if currently open — the `triggerSuggestionsFromNavigation` wrapper calls `closeDropdown` when `triggerOnNavigation` is false and the dropdown or date picker is visible. This prevents stale dropdowns from lingering after the user clicks to a different position.

#### Callback form

When `dropdown.open` is a function, it receives a `DropdownOpenContext` and returns a tri-state value:

```ts
(ctx: DropdownOpenContext) => boolean | null
```

| Return value | Meaning |
|-------------|---------|
| `true` | Force the dropdown open (override engine decision) |
| `false` | Force the dropdown closed |
| `null` | Let the engine decide (same as no callback) |
| `'always'` / `'input'` / `'manual'` / `'never'` | Apply that preset's behavior to this evaluation — the callback handles its own cases and inherits the preset's rules and future fixes. `'manual'` works with Ctrl+Space as usual (the activation context is recorded in every mode). |

The `DropdownOpenContext` contains:

| Field | Type | Description |
|-------|------|-------------|
| `trigger` | `'input' \| 'navigation' \| 'ctrlSpace' \| 'modeChange'` | What caused the suggestion update. `'ctrlSpace'` also covers `api.openDropdown()` and the bar |
| `source` | `DropdownSource` | What exactly caused it, finer than `trigger`: `typing`, `ctrlSpace`, `api`, `bar`, `click`, `arrowKeys`, `focus`, `accept`, `valueNavigation`, `fieldsLoaded`, `modeChange`. The same context goes to an `autoSelect` callback (§7.10). Tests: `AutoSelect.browser.test.tsx` → "a callback and the open callback are both told the source" |
| `context` | `CursorContext` | Current cursor context (field name, value, operator, etc.) |
| `tokens` | `Token[]` | The query's tokens as the engine saw them, for token-based helpers such as `isOnOperatorToken` |
| `suggestions` | `Suggestion[]` | Suggestions the engine computed |
| `isOpen` | `boolean` | Whether the dropdown is currently open |
| `value` | `string` | Current query string |
| `selectionStart` | `number` | Start offset of text selection/caret |
| `selectionEnd` | `number` | End offset of text selection/caret (same as `selectionStart` when no selection) |

When the callback returns `true`, `false`, or `null`, the preset logic (including the `'manual'` state machine and the `'input'` momentum rule) is bypassed entirely: the callback receives every trigger and has full control. Returning a preset name runs that preset's logic for the evaluation instead. The preset rules are also exported for use inside a callback: `atTermBoundary(value, selectionStart)` (the `'input'` rule) and `isOnOperatorToken(tokens, selectionStart)` (the `'always'` suppression).

**Common callback patterns** (tested in `DropdownOpen.test.ts`):

- **Manual-like:** `(ctx) => ctx.trigger === 'ctrlSpace' ? null : false` — only show on Ctrl+Space
- **Suppress when empty:** `(ctx) => ctx.suggestions.length > 0 ? null : false` — hide when no suggestions
- **Field-value only:** `(ctx) => ctx.context.type === 'FIELD_VALUE' ? null : false` — only show in field value positions
- **Sticky:** `(ctx) => ctx.isOpen ? true : null` — once open, keep open until explicitly closed
- **Suppress on boolean operators:** `(ctx) => ctx.context.type === 'OPERATOR' ? false : null` — hide when cursor is on AND/OR/NOT
- **Preset with an exception:** `(ctx) => ctx.context.type === 'FIELD_VALUE' ? false : 'always'` — never for values, otherwise the built-in `'always'` behavior

- **Tests (presets from a callback):** `DropdownOpenPreset.browser.test.tsx` → "'input': opens while typing a word, closes at a boundary and on caret movement", "'always': open after a term, closed on an operator; the callback's own rule still applies", "'never' closes; 'manual' opens only on Ctrl+Space and closes when the context changes", "receives the tokens the engine saw", "closes at a closing paren and after a space, opens on the next word"; `textUtils.test.ts` → "isOnOperatorToken"

### 8.3.1 Dropdown Trigger Options

Fine-grained controls for dropdown appearance timing and content, applied within `dropdown.open: 'always'` or `'input'`. These settings have no effect when `dropdown.open` is `'never'` or `'manual'`. When `dropdown.open` is a callback, these settings are ignored (the callback has full control). Ctrl+Space manual activation always works regardless of these settings. Note: `dropdown.onNavigation` and `dropdown.navigationDelay` are ignored in `'input'` mode (navigation never triggers).

#### `dropdown.showOperators` (default: `true`)

When `false`, boolean operator suggestions (AND, OR, NOT) are filtered from the dropdown. Fields and other suggestions in operator context are still shown — only the operator items themselves are removed. Filtering happens in `updateSuggestionsFromTokens` right after `getSuggestions()` returns, before any downstream processing.

#### `dropdown.onNavigation` (default: `true`)

When `false`, navigation events (click, arrow keys, Home/End, focus) do not open the dropdown. The dropdown only appears in response to typing (input events and paste). However, if the dropdown is currently open (e.g. from Ctrl+Space or a previous typing event), navigation will **close** it to prevent stale dropdowns. Ctrl+Space always works regardless. The `triggerSuggestionsFromNavigation` wrapper gates `handleKeyUp`, `handleFocus`, and `handleClick`; the typing path (`processInput` via `updateSuggestionsRef`) bypasses it entirely.

#### `dropdown.navigationDelay` (default: `0`)

Delay in milliseconds before the dropdown appears on navigation events. Typing always shows immediately with no delay. If the user types before the delay elapses, the `navDelayTimerRef` timer is cancelled in `handleInput` and the dropdown shows immediately from the typing event. Ignored when `onNavigation` is `false`. The timer is also cleaned up in `closeDropdown` and on component unmount. A fetch still pending for the old caret is cancelled at the move, not after the delay (§4.8.1).

A caret move also hides the list or date picker that is up, at once: it was for the old caret, and the list for the new one appears after the delay. Left up through the delay, its highlighted row could be accepted at the new caret, replacing the text between its term and the caret (`status:act`, Home, Enter gave `active `). Focus hides nothing, so a list the app asks for right after focusing shows without the delay.

- **Tests:** `LoadingKeys.browser.test.tsx` → "Home with a list up and a navigationDelay: the list goes at once, and Enter searches the text as typed", "with a navigationDelay the list for the new caret still comes after it", "Home with a fetch pending and a navigationDelay: its values open no list in the delay", "focus then api.openDropdown() is not held back by a navigationDelay"

### 8.4 Deferred Positioning

To prevent a visible flash where the dropdown appears at a stale position before snapping to the correct one, positioning is deferred via `requestAnimationFrame`. The dropdown's suggestions and context are set first (with `showDropdown: false`), then after the DOM has painted, the position is calculated and the dropdown becomes visible.

### 8.4.1 Reposition on Resize / Scroll

When the dropdown or date picker is visible, the component listens for `window` resize and scroll events (with capture, to catch nested scrollable containers) and recalculates the position. Full-width dropdowns recompute from the container rect; caret-relative dropdowns (including date picker) recompute from the caret rect.

### 8.5 Date Picker

The date picker appears when a date-type field's value is being entered. It supports single date and date range selection.

#### 8.5.1 View Levels (Zoom Out)

Clicking the header label (month/year) zooms out to a higher-level view:

| View Level | Header Label | Grid | Click Header → |
|------------|-------------|------|----------------|
| Days | "March 2026" | Calendar days (7 cols) | → Months |
| Months | "2026" | 12 month names (3 cols) | → Years |
| Years | "2020–2029" | 12 years incl. adjacent decade (3 cols) | (no further zoom) |

Selecting a month in the months view drills down to days. Selecting a year in the years view drills down to months.

The left/right arrows navigate by month, year, or decade depending on the current view level.

- **Tests:** `DatePicker.test.ts` → "days view shows month+year header", "months view shows year header", "years view shows decade range header", "zoom out from days goes to months", "zoom out from months goes to years", "cannot zoom out from years", "selecting a year zooms into months", "selecting a month zooms into days"

#### 8.5.2 Years Grid

The years view shows 12 cells: the 10 years of the current decade plus one year from the adjacent decades on each side (shown dimmed). For decade 2020–2029, the grid shows 2019, 2020–2029, 2030.

- **Tests:** `DatePicker.test.ts` → "generates 12 years centered on the decade", "first and last years are out-of-range (adjacent decades)"

#### 8.5.3 Navigation

| View Level | `<` / `>` (single step) | `<<` / `>>` (big step) |
|------------|------------------------|----------------------|
| Days | ±1 month (wraps year) | ±1 year |
| Months | ±1 year | ±10 years (decade) |
| Years | ±10 years (decade) | ±100 years (century) |

The `<<`/`>>` buttons (`«`/`»`) appear at the outer edges of the header, flanking the single-step `<`/`>` buttons.

- **Tests:** `DatePicker.test.ts` → "prev/next at days level changes month", "prev/next at days level wraps year", "prev at days level wraps year backward", "prev/next at months level changes year", "prev/next at years level changes by decade"

#### 8.5.4 Single / Range Mode

- **Single mode**: Clicking a day emits `YYYY-MM-DD`.
- **Range mode**: First click sets range start, second click sets range end. Emits `[YYYY-MM-DD TO YYYY-MM-DD]`. Reversed selections are auto-corrected.
- **Initial values**: The picker accepts `initialMode`, `initialStart`, and `initialEnd` props. When the cursor is inside an existing range expression on a date field (e.g., `created:[2024-01-01 TO 2024-12-31]`), the picker opens in range mode with the bounds pre-populated. When clicking into an existing single date value (e.g., `created:2024-01-15`), the picker opens in single mode with that date highlighted (blue background, white text via `daySelected` style). In range mode, the view navigates to the **end** date's month (so `[now-365d TO now]` shows the current month, not a month a year ago). In single mode, the view navigates to the selected date's month. Empty contexts (`created:` with no value) open with no date pre-selected. **Tests:** `DatePickerRangeTransition.test.ts` → "range view should navigate to end date month (bug #1)" suite
- **Range → single transition**: When the picker is already open and the init state changes (mode switch or different date), the picker is forced to remount so `useState` picks up the fresh initial values. The `shouldRemountDatePicker` function compares mode and date timestamps between previous and new init; when any differ, `showDatePicker` is set to `false` before the rAF re-opens it. **Tests:** `DatePickerRangeTransition.test.ts` → "shouldRemountDatePicker" suite (6 tests), "full paste-over-range scenario" suite (3 tests), "single date highlight on reopen" suite (3 tests)
- **Range hover preview**: After the first click (start selected, end pending), hovering over any date highlights the preview range between start and the hovered date. This works across all view levels:
  - **Days view**: individual day cells in the preview range get the in-range highlight.
  - **Months view**: month cells whose month falls between start and hovered month are highlighted.
  - **Years view**: year cells between start year and hovered year are highlighted.
  - Hovering backward (before the start date) works — preview shows the reversed range. Leaving the calendar clears the preview.
- Presets are shown in a 2-column grid below the calendar. Each preset can have a `type` property: `'single'` (shown only in single mode), `'range'` (shown only in range mode), or omitted (shown in both modes). Built-in presets (Today, Last 7 days, etc.) are all `type: 'range'`. The preset section is hidden when no presets match the current mode. The date picker dropdown has no max-height constraint so presets are visible without scrolling.
- When a preset has an empty `value` (e.g. a "Clear" preset), no trailing space is injected — the value is replaced with just the empty string.

- **Adjacent month days**: The calendar grid shows grayed-out days from the previous and next months to fill partial weeks. Previous month days appear before the 1st (e.g. if the month starts on Wednesday, Sunday–Tuesday show the previous month's last days). Next month days fill after the last day of the month to complete the row. Adjacent days are clickable and select the date without navigating away from the current month view. Styled with `dayOtherMonth` (opacity: 0.3). **Tests:** `DatePicker.test.ts` → "adjacent month days grid computation"

- **Tests:** `DatePicker.test.ts` → "single mode formats as YYYY-MM-DD", "range format is [start TO end]", "range with reversed dates orders correctly", "hover date creates a preview range with isDateInRange", "hover preview works when hovering before the start date (reversed)", "no preview when hoverDate is null (mouse left the calendar)", "month-level preview", "year-level preview"

#### 8.5.5 Replacement Range Capture

When the date picker opens, the replacement range (start/end character offsets) is captured from the current context token and stored in `datePickerReplaceRef`. When the user selects a date, `handleDateSelect` uses this saved range instead of re-computing from the current cursor position. This prevents the bug where the cursor drifts (e.g., after clicking inside the picker) and the date gets inserted at the wrong position instead of replacing the existing value. For RANGE contexts the replacement covers the entire `[... TO ...]` expression; for FIELD_VALUE contexts it covers the value token; for empty contexts (no value after colon) it inserts at the cursor position. **Tests:** `DatePickerRangeTransition.test.ts` → "replacement range for date picker (bug #2)" suite

#### 8.5.6 Trailing Space After Date Selection

When a date value is selected from the date picker and the cursor is at the end of the input (or only whitespace follows), a trailing space is appended after the inserted value. This enables seamless continuation of the query without manually pressing space.

---

### 8.6 Sheet Presentation (`dropdown.presentation`)

The floating, caret-anchored dropdown suits a pointer. On a phone the on-screen keyboard leaves little room, rows are small for a finger, and there is no Ctrl+Space to bring a dismissed list back. `dropdown.presentation` chooses between:

| Value | Behavior |
|-------|----------|
| `'floating'` | The dropdown and date picker portals described above |
| `'sheet'` | A **bar** inside the input box, below the text, plus a **bottom sheet** on demand |
| `'auto'` (default) | `'sheet'` while `SHEET_MEDIA_QUERY` — `(max-width: 640px), ((pointer: coarse) and (max-height: 500px))` — matches: portrait phones by width, landscape phones by height (tablets, 768px+ on the short side, fall through), else `'floating'`; tracked live across rotation and resize. Known limit: a landscape phone with the keyboard open shows about 70 CSS px of page, so the bar sits below the fold (scroll to reach it) and the sheet gets what is left. (`sheetMediaQuery.test.ts` → "selects the sheet for portrait phones by width and landscape phones by height on a coarse pointer") |

**The bar** (`.ei-bar`, `classNames.bar`) renders while the editor is focused (unless `open` is `'never'`) in a body portal anchored to the container, like the dropdown: the container's full width, flush under its bottom edge, or flipped above its top edge when the visible viewport has no room below and more room above — the dropdown's own `getDropdownPosition`, given the container's rect and a zero gap. It is drawn as part of the box: it overlaps the container's border on the shared side by the border width, the container squares the two corners it joins (`onFlip` tells it which side), and the bar carries the other borders in the focus colour, the shared edge as a `dropdownBorderColor` divider, the corners (`inputBorderRadius`) and the focus shadow, clipped at the seam so it does not tint the box. It follows scroll, resize, the visual viewport (the keyboard) and the container's own size (a `ResizeObserver`, so a growing multiline editor pushes it down) through `useReposition`, the hook the dropdown, date picker and sheet share, and is re-read after every render; `useBodyPortal` is the shared portal container. The input box never changes size: a bar in the flow made the box a row taller while focused and widened shrink-to-fit parents such as table cells to the chip strip. `isInternalNode` treats it as part of the component. It stays put between completion steps — a bar that came and went with the list would move on every accept. It holds a button and the acceptable suggestions as chips:

- The button (`.ei-bar-open`) says what the sheet would show: "N suggestions", or the state when nothing is acceptable — "Searching...", "No matches", an error, a field hint such as "Enter a number", "No suggestions" — or "Pick a date" for a date field (`barStatusLabel`). While nothing is open at all (nothing requested yet under `'input'`/`'manual'`/a callback, or a dismissed list) it says "Suggestions": an offer, not a result. Tapping it toggles the sheet; opening it with nothing to show first requests suggestions the way Ctrl+Space does, so `'manual'` mode and a dismissed list work without a keyboard shortcut. Closing the sheet with its × or backdrop keeps whatever that request produced in the bar; Escape dismisses the list as it does the floating dropdown.
- The chips (`.ei-chip`, in a horizontally swipeable strip whose scroll position survives re-renders of the same list; an edge that hides more chips fades out through `mask-image`) accept on tap, through the same path as a dropdown click. The highlighted suggestion (the one Enter / the keyboard's Search key would accept) is `.ei-chip--selected`. Inert items and informational hints have no chip.
- **Placement** (`dropdown.barPlacement`, default `'floating'`): `'inline'` renders the same bar as a second row inside the box — the container wraps, grows by that row while focused, and pushes what is below instead of covering it — with `contain: inline-size` so shrink-to-fit parents such as table cells do not widen to the chips. Floating covers what is below the input; inline pushes it. No corner squaring, no portal, no listeners in that mode.
- **Touch gestures belong to the bar.** Android Chrome attributes a long press on a chip to the editable text just above it (touch adjustment within the finger's contact area) and starts a caret drag with the magnifier instead of a swipe. So the bar cancels `touchstart` (a non-passive native listener) and sets `touch-action: none`, which keeps the browser's gesture recognizer out entirely — no long press, text selection, native scroll or synthetic mouse/click — and rebuilds the two gestures it needs from pointer events: a pan (more than 6px) that started in the strip scrolls it (no fling), and a tap activates the button or chip it landed on — or, when it landed on the row's padding, the control at that x (the whole 44px+ row is the hit zone for its 36px controls). The editor never loses focus. Mouse input keeps the native click path. While a pointer — touch or mouse — is down on a control it shows a pressed state (`data-pressed`, a 3% scale-down and a darker fill), cleared on release, on cancel, when the pointer leaves the bar, and as soon as a pan starts; the cancelled `touchstart` would otherwise leave touches with no feedback at all. Trade-off: a vertical page scroll cannot start on the bar. Out of reach of this: Android's caret handle, drawn about 13px below the text line right after a tap into the text, overlaps the top few pixels of the chips, and a swipe that starts on the handle moves the caret (Chrome consumes it before the page sees a touch). The input's bottom padding, the shared border and the bar's top padding (8px on coarse pointers) keep the chips clear of it; the handle hides on typing anyway.
- **The ⋯ button** (`.ei-bar-more`, at the right end) opens the **actions menu**: the sheet sized to its rows (`.ei-action`). Its first row is an editing group of equal segments (`.ei-action-segment`) — Cut (copies the whole query, then clears it through `api.setValue('')`: one undo step), Copy (the async clipboard, or a select-all plus `execCommand('copy')` where that is missing) and Select all, all three disabled while the input is empty. There is no Paste: reading the clipboard needs a permission prompt on Android Chrome, and the keyboard's own paste works. Then "Saved searches" (inserts `#`) and "History" (inserts `!`) when those features are enabled, "Clear" (disabled while the input is empty; `api.setValue('')`, so it is one undo step), then the consumer's `barActions` in order. A trigger is inserted at the caret — replacing a selection — through the same path as typing it, with a space before it when it would otherwise join a term and one after it when a term follows; its list then shows in the sheet, which switches from the menu in place. A consumer action gets `{ query, api }` after the menu has closed. The menu closes on a pick, its ×, the backdrop, Escape (the suggestion list under it stays) and blur.
- Arrow keys, Home/End, Enter, Tab and Escape behave exactly as with the floating dropdown — only the rendering differs.

**The sheet** (`.ei-sheet`, `classNames.sheet`) is a portal that takes nearly the whole *visible* viewport — from 48px below its top to its bottom, so above the on-screen keyboard, following visual-viewport resize/scroll — over a translucent backdrop (`.ei-sheet-backdrop`) — a `role="dialog"` with `aria-modal` and the title as its label, with a drag handle (`.ei-sheet-handle`), a 180ms slide-up (none under `prefers-reduced-motion`), and a downward touch swipe of more than 80px on its header closes it (the sheet follows the finger and snaps back otherwise); the user opted in by tapping the bar, which licenses the space, like a native `<select>` on a phone. Its header shows the title, the current query (`.ei-sheet-detail`, since the sheet covers the input) and a 44px ×; its body scrolls the same suggestion rows as the dropdown at 48px minimum height, the date picker, or "No suggestions". It opens from the bar's buttons only, never on its own (the ⋯ menu uses the same sheet, sized to its rows). **A pick closes it** — the user chose one thing, as with a native `<select>` — except two cases: a field whose `FieldConfig.followUp` is `true` keeps it open to pick that field's value next (the value list, or the date picker for a date field; picking the value then closes it), and the `#`/`!` hints, whose whole point is the list they open. While it stays open the body changes in place, including through the async spinner, rather than unmounting and remounting. It also closes on its ×, a tap on the backdrop, Escape, blur, or an Enter that submits. Tapping inside it keeps the editor focused. `isInternalNode` treats it as part of the component.

- **Tests:** `SheetPresentation.browser.test.tsx` → "is there while focused, says \"Suggestions\" while nothing is open, and never shows the floating dropdown", "floats under the input: the box keeps its size, the bar spans its width just below, outside the container", "prefix and suffix stay on the first text line beside a long wrapped query", "flips above the input when the viewport has no room below", "follows the input as the editor grows", "shows a count button and chips; a chip accepts and the next step takes over", "describes inert states instead of a count", "the chip strip scrolls horizontally when the chips don't fit", "cancels touchstart (no native long press, scroll or click) and declares touch-action: none", "a touch pan scrolls the strip and accepts nothing", "a touch tap on a chip accepts it; on the button it opens the sheet", "a mouse click still accepts through the native click path", "a touch tap on ⋯ opens the actions menu", "the whole row is the hit zone: a touch on the padding above a chip accepts it", "shows a pressed state while a touch or mouse is down on a control, not during a pan", "fades the strip edge that hides more chips", "a strip that fits has no fade", "the sheet is a labelled modal dialog with a drag handle and an entrance animation", "a downward swipe on the header closes the sheet; a short one snaps back", "in 'manual' mode the button requests suggestions, like Ctrl+Space", "takes nearly the whole viewport, echoes the query, and shows tall rows", "a pick closes the sheet by default; the bar shows the next step", "a followUp field keeps the sheet open for its value, in place (no remount), then closes", "a followUp date field goes straight to the picker; picking a day closes the sheet", "a field without followUp closes the sheet even when others have it", "the chip strip keeps its scroll position across re-renders of the same list", "closes on ×, on the backdrop, and on Escape — the bar stays while focused", "closes on blur, and after Enter submits", "keyboard still works: ArrowDown moves the highlight, Enter accepts it", "shows the date picker in the sheet for a date field", "floats at desktop width and uses the sheet below 640px", "'floating' stays floating at phone width", "renders the bar as a second row inside the box, which grows by that row", "keeps the chips out of a shrink-to-fit parent's width", "prefix and suffix stay beside a long wrapped query", "opens a content-sized sheet; Clear empties the input and closes it", "lists Saved searches and History when enabled; Saved searches inserts # after a space and opens the list", "History inserts ! as-is at the start; Clear is disabled while empty", "a trigger inserted between terms gets a space on each side it needs, replacing a selection", "barActions follow the built-ins and receive the query and the api", "the editing row: Cut copies and clears (one undo step), Copy writes the query, Select all selects it", "closes on Escape (the list stays), on its ×, and on blur"

## 9. Validation

Validation runs on the AST and produces errors with character offsets for squiggly underline display. Errors are **deferred** — they only display after the cursor leaves the error range.

### 9.1 Squiggly Underlines

Validation errors are rendered as red wavy underlines beneath the invalid text. The wave pattern uses an SVG-based `background-image` with a smooth sinusoidal curve (8px wavelength) for a clear, readable underline.

The squigglies are measured with DOM `Range.getClientRects()` in the editor's **content space** (its box plus its scroll offsets) and rendered in a layer (`ei-squiggles`) that is clipped to the editor's box and offsets them by the current scroll, so in an editor with `inputMaxHeight` they move with the text as it scrolls and are never drawn beyond the box. A squiggle whose line is scrolled out of view is not rendered, and neither is the tooltip of a hovered error once its line scrolls out; the hover hit test works in the same content space. For errors spanning multiple lines, each line gets its own squiggly underline (one rect per line), preventing the single-bounding-box problem where a multi-line range would produce a squiggly covering the entire width of the input.

- **Tests:** `SquiggleScroll.browser.test.tsx` → "draws only the squiggles whose lines are in view, inside the box", "moves the squiggles with the text as the editor scrolls", "hovering a scrolled-in error shows its tooltip, which goes once the line scrolls out"

DOM measurements for squiggly positions are **debounced** (150ms) to avoid layout thrashing during rapid input. A maximum of 30 errors are measured per cycle to cap the cost of large queries with many validation errors. When errors clear entirely (e.g., deleting all text), squigglies are removed immediately without waiting for the debounce.

Programmatic DOM changes (undo/redo, suggestion acceptance, surround wrapping) update `currentValueRef` before modifying `innerHTML`. The `handleInput` callback uses a text-comparison guard (`text === currentValueRef.current`) to skip spurious `input` events from these programmatic changes while still processing genuine user edits (e.g., select-all + Delete). This replaces the previous `isUndoRedoRef` flag approach which could leave the flag stuck when `innerHTML` changes didn't fire `input` events, causing subsequent user edits to be silently dropped.

### 9.2 Hover Tooltips

Hovering over a squiggly underline displays a styled tooltip with the error/warning message. The tooltip:

- Appears just below the squiggly wave by default, or flips above the text line if below would exit the viewport
- Never covers the text line the mouse is hovering over
- Positioned horizontally near the mouse cursor, clamped inside the viewport (`left` is clamped from the tooltip's layout width in a layout effect, so the clamp is idempotent per move and lands before paint; hover state is a single object so each move renders once). Tests: `TooltipClamp.browser.test.tsx`
- Uses the configured error/warning color for the border and text
- Respects the configured font family and z-index from `StyleConfig`
- Has a widened hover target area (16px height) for easier mouse targeting
- Works correctly for very long squigglies spanning hundreds of clauses — the tooltip stays near the mouse rather than anchoring to the start of the underline

### 9.3 Deferred Display

Errors are only shown visually after the cursor leaves the error range. This prevents distracting underlines while the user is still typing.

- Cursor within error range → error hidden
- Cursor at error start or end → error hidden
- Cursor outside all error ranges → all errors shown
- Multiple errors: each independently shown/hidden based on cursor position
- External errors (§9.4.1) are never deferred

- **Tests:** `ValidationSquiggles.test.ts` → "hides error when cursor is within error range", "hides error when cursor is at error start", "hides error when cursor is at error end", "shows error when cursor is past error range", "shows error when cursor is before error range", "shows one error and hides another based on cursor position", "shows all errors when cursor is outside all error ranges", "hides value error when cursor is on the value being typed", "shows value error once cursor moves to next term"

### 9.3.1 Blur Releases All Deferred Errors

When the input loses focus (blur), `cursorOffset` is set to `-1`, which causes all deferred errors to become visible. This ensures errors are always shown when the user is not actively editing.

- Input focused, cursor at end of `status:bad` → error on "bad" hidden (cursor within range)
- Input blurred → error on "bad" shown (cursorOffset = -1, outside all ranges)

### 9.3.2 Blur Cancels In-Flight Async Suggestions

When the input loses focus, any pending async suggestion fetch (field values, saved searches, history) is aborted. This prevents the dropdown from appearing on a blurred input with stale or mis-positioned results. The abort controller is signalled, debounce timers are cleared, and the loading delay timer is cancelled. An accepted suggestion shows the next list a frame later; when the focus has left the component in that frame, it does not (it used to open on the blurred input, most often in Firefox). Nor when text was typed in that frame: that text already has its own list, which the accept's would replace with one for the text before it. See `ElasticInputSuggestions.browser.test.tsx` "blur cancels async suggestions", including "a blur in the same frame as an accept leaves the list closed", and "text typed in the same frame as an accept keeps its own list".

### 9.3.3 Blur Not Blocked by Paren Highlighting

When the input loses focus, the paren-matching effect re-renders highlighted HTML to clear paren highlights. Previously, this also restored the caret position via `setCaretCharOffset`, which calls `Selection.addRange()` — re-focusing the contentEditable and trapping focus. Now, caret restoration is skipped when the editor is not focused. The same guard is applied in `applyHighlight` (called from `processInput`) to prevent controlled `value` prop updates or initial mount from stealing focus. See `ElasticInput.browser.test.tsx` "blur with parentheses".

### 9.3.4 Controlled Value Prop Clears Editor DOM

When the `value` prop changes (e.g. parent calls `setState('')`), the controlled-value effect calls `processInput` which clears the editor's `innerHTML` via `applyHighlight`. However, the paren-match effect (which runs in the same React effect flush) reads tokens from `stateRef.current.tokens`. Since `setTokens` is asynchronous, the paren-match effect could see stale tokens and rebuild the old highlighted HTML, overwriting the cleared editor. Fix: `processInput` now updates `stateRef.current.tokens` synchronously so all effects in the same flush see the correct token count. See `ElasticInput.browser.test.tsx` "controlled value reactivity".

### 9.3.5 Controlled Value: Only a Changed Prop Is an External Edit

The controlled-value sync applies the `value` prop only when the prop itself differs from the one it last saw; an equal value is the parent echoing `onChange`. The sync also re-runs whenever its callbacks change identity (an inline `onChange`, `onValidationChange`, `colors`, `parseDate`, …), and the same value passed again can be *older* than the editor: a keystroke the parent has not rendered yet. Comparing that older value with the editor and resetting to it undid the keystroke and announced the old value through `onChange`. Depending on the React version the character was lost, or stayed on screen with the caret one position back so that later characters landed before it (`red ribbon` typed as `red ribonb`). It took a re-render committing just before a keystroke, with that render's effects still pending, so neither slow nor fast typing showed it.

The sync is a layout effect: the comparison is made at commit and cannot run after later input. As a passive effect, two keys handled back to back on a legacy root (`ReactDOM.render` on React 18) lost the second one the same way, through the parent's echo of the first.

- A re-render with an unchanged `value` never touches the editor, even when the editor differs from it. An app that stores the query only on search keeps what the user typed across its re-renders.
- A changed `value` replaces the text as before, as its own undo entry (§11.2).
- The parent must still update `value` synchronously from `onChange`, as for any controlled input: a changed value that trails the editor (a debounced or deferred state) is applied as an external edit.

- **Tests:** `ControlledValueRace.browser.test.tsx` → "a keystroke delivered before a re-render's effects have run is kept", "a re-render with the same value never resets an editor that is ahead of it", "a changed value still replaces the text, whatever the editor held"

### 9.3.6 Effects Never Rewrite Unprocessed Input

Between the browser inserting or deleting a character and the component handling its `input` event, the editor's text is ahead of everything the component has stored. React 16.9–17 flush pending effects exactly there, just before dispatching `input`. An effect that rewrote the editor from stored state erased the character (or restored a deleted one), and the input handler then saw no change: the keystroke vanished without an `onChange`. It took a prop that re-ran such an effect on every parent render (an inline `colors`, or a `fields` array of freshly built objects) and a keystroke before that render's effects had run. Every keystroke re-renders a controlled parent, so two keys in quick succession were enough.

`hasUnprocessedInput()` is true while the focused editor's text is not what the stored value renders to. The comparison (`rendersAs`) allows for the two cases where they differ at rest: a carriage return renders as a line break, and a value of only line breaks leaves the editor without text. The four effects that write the editor from stored state skip the write while it is true, because the pending input re-processes the whole text with the current props a moment later: the caret-move re-highlight (§9.5.4, §9.5.7), the re-process after a fields change, the newline collapse when `multiline` turns off (§7.8) and the re-validation on validation props (§10.1). An open IME composition meets the same test.

- **Tests:** `RerenderInputRace.browser.test.tsx` → "a keystroke right after a parent re-render, effects before the input event" and "…, effects after the input event" suites (18 each, "is kept with an inline …" for `onChange`, `onValidationChange`, the event handlers, `onTab`/`onAcceptSuggestion`, `colors`, `classNames`, `styles`, `fields` as a new array and as new objects, `features`, `dropdown`, `validateValue`, `parseDate`, `defaultField`, `savedSearches`/`searchHistory`, `fetchSuggestions`, `datePresets`/`prefix`/`suffix`, `interceptPaste`), "stays deleted with an inline colors"; `textUtils.test.ts` → "rendersAs" suite (4)

### 9.4 External Error Access

Validation errors are accessible outside the component in two ways:

1. **`onValidationChange` callback** — fires on every input change with the current error array
2. **`api.getValidationErrors()`** — returns errors on demand via the imperative API

Each error has: `{ message: string, start: number, end: number, field?: string, severity?: 'error' | 'warning', type?: ValidationErrorType }`

#### Error Types (`ValidationErrorType`)

| Type | When | Examples |
|------|------|----------|
| `SYNTAX_ERROR` | Parser errors, missing values, invalid modifiers/operators, empty range bounds, boolean ranges | Unclosed quote, `status:`, `status:active~5`, `status:>active` |
| `UNKNOWN_FIELD` | Field not in the fields list | `bogus:value`, `bogus:[1 TO 10]`, `bogus:(a OR b)` |
| `INVALID_VALUE` | Type-specific validation failures | `price:abc`, `created:notadate`, `is_vip:maybe`, `ip:notanip` |
| `AMBIGUOUS_PRECEDENCE` | Mixed AND/OR without parentheses (warning severity) | `a AND b OR c` |
| `CUSTOM` | Errors from the `validateValue` callback | Per-consumer logic |
| `EXTERNAL` | Errors set through `api.setValidationErrors` (§9.4.1) | A backend rejecting a submitted query |

- **Tests:** `Validator.test.ts` → "error types" describe block

- **Tests:** `ValidationSquiggles.test.ts` → "errors include field name for field-specific errors", "errors include field name for unknown fields", "returns empty array for valid input", "returns empty array for empty input"

#### 9.4.1 Setting Errors From Outside (`api.setValidationErrors`)

`api.setValidationErrors(errors, forQuery?)` adds errors the component could not compute itself — typically a backend's response to a submitted query — on top of the built-in ones. They take the usual `{ message, start, end, severity? }` shape, with offsets into the text currently in the input (clamped to it).

- **Shown immediately.** External errors skip deferred display (§9.3): they are underlined even with the caret inside their range, since they describe a query that was already submitted.
- **Reported like any other error.** They appear with `type: 'EXTERNAL'` in `api.getValidationErrors()`, `onValidationChange`, and the slot `status.errors`; an error-severity one makes `status.isValid` false, a warning does not.
- **Dropped at the next text change.** Their offsets describe one exact text, so any edit (typing, `setValue`/`set`, undo, accepting a suggestion) removes them, and they do not return if the text later matches again. Caret movement and blur leave them in place.
- **Each call replaces the previous external errors**; `[]` clears them. Built-in errors are untouched.
- **`forQuery` (optional)** — when given, the call is ignored unless the input still holds exactly that text. Use it to discard responses that arrive after the user typed on. Without it the errors are applied unconditionally.
- Works in plain mode.

- **Tests:** `ExternalErrors.browser.test.tsx` → "underlines immediately, even with the caret inside the error range", "is reported with type 'EXTERNAL' through getValidationErrors and onValidationChange", "makes the slot status invalid; a warning does not", "is dropped at the next edit and does not come back when the text returns", "is dropped by undo", "survives caret movement and blur", "forQuery: ignored when the input holds different text, applied when it matches", "each call replaces the previous external errors; [] clears them", "sits alongside built-in errors, which outlive it", "clamps offsets to the text", "works in plain mode"; `ValidationSquiggles.test.ts` → "are never deferred, wherever the cursor is", "normalizeExternalErrors stamps the type and keeps the other properties", "normalizeExternalErrors clamps offsets to the text and keeps end >= start"

### 9.5 Error Positions

Errors are placed precisely on the relevant part of the input:

| Error Type | Underlined Text | Example |
|-----------|----------------|---------|
| Unknown field | Field name | `unknown` in `unknown:value` |
| Invalid number | Value | `abc` in `price:abc` |
| Invalid boolean | Value | `maybe` in `is_vip:maybe` |
| Invalid IP | Value | `notanip` in `ip:notanip` |
| Custom validator | Value | `10` in `rating:10` |
| Invalid comparison | Value | `active` in `status:>active` |

Value errors use the node's `valueStart`/`valueEnd` (§2.1), so quotes and modifiers are left out: `abc` in `price:"abc"^2`.

- **Tests:** `ValidationSquiggles.test.ts` → "unknown field error covers the field name", "invalid number error covers the value", "invalid boolean error covers the value", "invalid IP error covers the value", "custom validator error covers the value", "multiple errors have correct non-overlapping positions", "comparison op on non-numeric/date field produces error on value", "custom validator error sits inside the quotes", "custom validator error stops before a boost", "invalid value error covers the value, not its quotes or boost"

### 9.6 Field Validation

- Unknown field names are flagged
- Field aliases: if a `FieldConfig` has `aliases: ['contact_name']`, then `contact_name:value` is treated identically to `name:value` — no "Unknown field" error, and the canonical field's type/validation rules apply.
- **Tests:** `Validator.test.ts` → "flags unknown fields"; "field aliases" suite (6 tests covering alias resolution, type validation through aliases, and field groups)

### 9.7 Type Validation

| Field Type | Valid | Invalid |
|------------|-------|---------|
| `boolean` | `true`, `false` | Anything else |
| `number` | Integers, decimals, negatives | Non-numeric strings |
| `date` | Date math (`now-7d`, `now/d`), the built-in formats below, or what `parseDate` accepts (§9.17) | Anything else |
| `ip` | Valid IPv4, wildcards (`192.168.*`) | Malformed addresses |
| `string` | Anything | — |

**A lone `*` is valid for every type.** `created:*`, `price:*` and `is_vip:*` ask whether the field has any value (Elasticsearch rewrites a pure `*` to an exists query), so the type check is skipped. The same holds for a `*` term in a field group (`created:(* OR 2024-01-01)`) and for a bare `*` under a typed `defaultField`. Everything else is still checked against the type: a quoted `"*"` (a literal), a `*` after a comparison operator (`created:>*`), `**` and patterns such as `price:1*`. `validateValue` still receives the `*`, and its verdict stands.

**Built-in date formats** (`isValidDateString`, used when no `parseDate` is given):

- `YYYY-MM-DD`, `YYYY/MM/DD`, `MM/DD/YYYY` (month first) and ISO 8601 date-times starting `YYYY-MM-DDT`. Their month and day are checked as calendar values: the month is 1–12 and the day exists in that month, leap years included. `23/33/2022`, `2022-13-45` and `2022-02-31` are errors. The time part of a date-time is not range-checked.
- Anything else the browser's `Date.parse` accepts is still valid (`March 7 2024`, a bare year). This fallback is loose and varies by engine; it is kept so that values Elasticsearch accepts are not flagged.

- **Tests:** `Validator.test.ts` → "flags invalid numbers", "accepts valid numbers", "flags invalid booleans", "accepts valid booleans", "flags invalid IP addresses", "accepts valid IP addresses", "accepts wildcard IP", "flags invalid dates", "accepts valid date formats", "flags a date in a built-in shape that does not exist"; "A lone * as a value (the field has any value)" suite; `DatePicker.test.ts` → "isValidDateString" suite ("rejects a numeric date that does not exist", "knows leap years", "checks the date of an ISO 8601 date-time")

### 9.8 Comparison Operator Validation

Comparison operators (`>`, `>=`, `<`, `<=`) are only allowed on `number` and `date` fields.

- `price:>100` ✓
- `created:>2024-01-01` ✓
- `status:>active` ✗
- **Tests:** `Validator.test.ts` → "flags comparison operator on non-numeric/date field", "allows comparison operator on number field", "allows comparison operator on date field"

### 9.9 Custom Validation (`validateValue` prop)

Custom validation is provided via a single top-level `validateValue` prop on `ElasticInput`, rather than per-field `validate` callbacks on `FieldConfig`. The callback receives a `ValidateValueContext` with:

- `value` — the raw value string
- `position` — `'field_value'`, `'range_start'`, `'range_end'`, `'bare_term'`, or `'field_group_term'`
- `fieldName` — the field name (absent for bare terms)
- `fieldConfig` — the resolved `FieldConfig` (absent for bare terms)
- `quoted` — whether the value is double-quoted
- `operator` — comparison operator if present (e.g. `>`, `>=`; only for `field_value`)
- `inclusive` — for range bounds, whether the bracket is inclusive (`[`/`]`) or exclusive (`{`/`}`)

Return values:
- `null` — valid, no issue
- `string` — error message (red squiggles)
- `{ message: string, severity: 'error' | 'warning' }` — explicit severity control. Warnings render as amber squiggles.

The callback is passed to `Validator.validate(ast, validateValueFn?)`, not to the constructor, so changing it doesn't require re-instantiating the Validator. Inside `ElasticInput`, the callback is stored in a ref to avoid stale closures.

The `ValidateValueContext`, `ValidationResult`, `ValidateReturn`, and `ValidateValueFn` types are exported for consumers.

- **Tests:** `Validator.test.ts` → "runs custom validateValue callback", "passes custom validateValue for valid value", "ValidateValueContext in validateValue callback" suite, "Validation warnings (ValidationResult return type)" suite

### 9.10 Nested Validation

Validation recurses through boolean expressions, groups, and NOT nodes. Multiple errors are collected.

- **Tests:** `Validator.test.ts` → "validates nested boolean expressions", "validates inside groups", "validates inside NOT", "collects multiple errors"

### 9.11 Modifier Validation

Fuzzy, proximity, and boost modifiers are validated for valid ranges:

| Modifier | Valid Range | Error |
|----------|-----------|-------|
| `~N` (fuzzy) | 0, 1, or 2 | "Fuzzy edit distance must be 0, 1, or 2" |
| `~N` (proximity) | ≥ 0 | "Proximity value must be non-negative" |
| `^N` (boost) | > 0 | "Boost value must be positive" |

- **Tests:** `Validator.test.ts` → "accepts valid fuzzy value (0-2)", "flags fuzzy value > 2", "accepts valid boost value", "flags boost value <= 0", "flags fuzzy > 2 on bare term", "accepts valid proximity on bare quoted phrase", "accepts combined fuzzy + boost"

### 9.12 Range Validation

Range expressions (`RangeNode`) are validated by checking each bound against the field's type. Wildcard bounds (`*`) are skipped.

| Field Type | Validation | Example |
|------------|-----------|---------|
| `number` | Both bounds must be numeric | `price:[10 TO 100]` ✓, `price:[abc TO def]` ✗ |
| `date` | Both bounds must be valid dates | `created:[now-7d TO now]` ✓, `created:[invalid TO now]` ✗ |
| `boolean` | Ranges not supported | `is_vip:[true TO false]` ✗ |
| `string`, `ip` | No validation (lexicographic OK) | `name:[abc TO def]` ✓ |

Rounding syntax (`now/d`, `now-1d/d`) is accepted for date ranges — both by `validateSingleDate` and by the `isValidDateString` fallback it wraps (tested in `DatePicker.test.ts` → "accepts rounding syntax"). Unknown fields produce an "Unknown field" error.

Ranges inside `FieldGroup` nodes are validated against the group's field config.

#### Per-bound error offsets

Validation errors on range bounds are positioned on the **specific bound** (lower or upper), not on the entire range expression. `RangeNode` includes `lowerStart`/`lowerEnd`/`upperStart`/`upperEnd` character offsets computed by the parser. For `price:[abc TO def]`, the error on `abc` highlights only characters 7-10, and `def` highlights 14-17.

The top-level `validateValue` callback receives range bounds with `position: 'range_start'` or `'range_end'`, along with `inclusive` indicating bracket type and `fieldConfig` for the range's field.

- **Tests:** `Validator.test.ts` → "Range validation" suite, "Per-bound range validation offsets" suite, "ValidateValueContext in validateValue callback" suite

### 9.13 Field-Scoped Group Validation

When a `FieldGroup` node is encountered (e.g., `created:(a b c)`), each bare term inside the group is validated against the group's field config as if it were an individual `field:value` pair.

- `created:(a b c)` → 3 errors (each value is not a valid date)
- `created:(2024-01-01 now-7d)` → no errors
- `status:(active OR bogus)` → 1 error on "bogus"
- `price:(abc 100 xyz)` → 2 errors on "abc" and "xyz"

Nested groups are validated recursively: `created:((a OR b) AND c)` validates all 3 terms. NOT inside a group is also handled: `created:(NOT invalid)` validates "invalid".

Unknown fields in groups produce a single "Unknown field" error without descending into the inner expression.

- **Tests:** `Validator.test.ts` → "Field-scoped group validation" suite (10 tests)

### 9.14 Star Field (`*`) Bypass

`*` as a field name means "all fields" and bypasses all field-specific validation. No unknown-field error is produced, and no type validation is applied.

- `*:value` → no errors
- `*:*` → no errors
- `*:(a OR b)` → no errors
- **Tests:** `Validator.test.ts` → "Star (*) as field name" suite (3 tests)

### 9.15 Group Boost Validation

Boost on groups and field groups is validated the same as on terms: must be positive (> 0).

- `(a OR b)^2` → no errors
- `(a)^0` → "Boost value must be positive"
- `field:(a b)^3` → no errors
- `field:(a)^0` → "Boost value must be positive"
- **Tests:** `Validator.test.ts` → "Group boost validation" suite (4 tests)

### 9.16 Ambiguous Precedence Warnings

Mixing AND and OR at the same expression level without parentheses produces a **warning** (not an error). The warning message is: "Ambiguous precedence: mix of AND and OR without parentheses. Add parentheses to clarify."

The detection works by traversing `BooleanExpr` chains at the same level (stopping at `Group` boundaries). If both AND and OR operators are found, a warning is emitted with `severity: 'warning'`.

| Input | Warning? | Reason |
|-------|----------|--------|
| `a AND b OR c` | Yes | Mixed AND/OR |
| `a AND b AND c` | No | Same operator |
| `a OR b OR c` | No | Same operator |
| `(a AND b) OR c` | No | Parens clarify |
| `a AND b OR c AND d` | Yes | Mixed chain |
| `(a AND b OR c)` | Yes | Inside group, still mixed |

Warning squiggles are rendered with an amber/yellow color (`warning` color key) instead of red, matching the severity level. Tooltips also use the warning color.

- **Tests:** `Validator.test.ts` → "Ambiguous precedence warnings" suite (8 tests)

### 9.17 Custom Date Parser (`parseDate` prop)

The `parseDate` prop hands date validity to the app. The parser receives a string and returns a `Date` if it is a valid date; `null`, `undefined` or an Invalid Date means it is not.

**Validation:** When a parser is given it decides alone (`validateSingleDate`): a value it does not return a real `Date` for is an error, `"<value>" is not a valid date.`, and the built-in formats of §9.7 are not tried. Only date math (`now`, `now-7d`, `now-1d/d`) stays valid without asking it, as does a lone `*`. The parser therefore has to accept every format the app allows, including the `YYYY-MM-DD` the calendar inserts (§8.5.4) and the values of any `datePresets` that are not date math. The built-in check cannot know, for one, whether `03/04/2022` is March or April; an app that supplies a parser owns that.

**Date picker initialization:** `computeDatePickerInit` tries the custom parser first and falls back to the built-in `parseDate` when it returns no real date, so the picker still opens on `now-7d` or an ISO date. The fallback only places the calendar; it does not make the value valid.

| Input | No custom parser | Parser accepting only "yesterday" |
|-------|-----------------|-------------------------------------|
| `created:yesterday` | Error: not a valid date | Valid |
| `created:2024-01-15` | Valid | Error: the parser returned null |
| `created:now-7d` | Valid | Valid (date math is built in) |
| `created:[yesterday TO now]` | Error on "yesterday" | Valid |

- **Tests:** `Validator.test.ts` → "accepts dates via custom parseDate function", "custom parseDate applies to range bounds", "custom parseDate applies inside field groups", "a custom parseDate decides alone: its null rejects what the built-in check accepts", "date math and a lone * stay valid with a custom parseDate", "undefined or an Invalid Date from parseDate is a rejection"; `RevalidateOnPropChange.browser.test.tsx` → "parseDate: a custom parser rejects a value the built-in one accepts"
- **Tests:** `DatePickerRangeTransition.test.ts` → "custom parseDateFn" suite (4 tests)

### 9.18 Non-Validated Cases

- Bare terms have no built-in type validation, but the `validateValue` callback is still called with `position: 'bare_term'` for custom validation
- Empty field groups (`field:()`) pass validation
- Null AST (empty input) passes validation
- **Tests:** `Validator.test.ts` → "does not validate bare terms" (no built-in errors), "returns no errors for null AST", "Incomplete expression errors" suite, "passes bare_term context for unfielded terms" (validateValue callback)

### 9.4.1 Incomplete Expression Errors

The validator flags structurally incomplete expressions that would produce empty or broken Elasticsearch queries:

| Pattern | Example | Error Message |
|---------|---------|---------------|
| Field with missing value | `name:` | `Missing value after "name:"` |
| Comparison op with missing value | `price:>` | `Missing value after "price>"` |
| Empty range lower bound | `price:[ TO 100]` | `Missing lower bound in range` |
| Empty range upper bound | `price:[0 TO ]` | `Missing upper bound in range` |

Wildcard range bounds (`*`) are not flagged — `[* TO 100]` is valid Elasticsearch syntax.

- **Tests:** `Validator.test.ts` → "Incomplete expression errors" suite

---

## 9.5. Syntax Highlighting

### 9.5.1 Regex Syntax Highlighting

REGEX tokens (`/pattern/`) are sub-highlighted with distinct colors for internal regex syntax elements:

| Element | Example | Color Key |
|---------|---------|-----------|
| Delimiters | `/` | `regexDelimiter` |
| Character classes | `[abc]`, `[^0-9]` | `regexCharClass` |
| Group parens | `(`, `)`, `(?:`, `(?=` | `regexGroup` |
| Escape sequences | `\d`, `\w`, `\.` | `regexEscape` |
| Quantifiers | `+`, `*`, `?`, `+?`, `{1,3}` | `regexQuantifier` |
| Anchors | `^`, `$` | `regexAnchor` |
| Alternation | `\|` | `regexAlternation` |
| Literal text | `abc` | `regexText` |

The sub-tokenizer handles nested structures (escapes inside character classes, non-capturing groups `(?:...)`, lookaheads `(?=...)`, `(?!...)`, lookbehinds `(?<=...)`, `(?<!...)`, and lazy quantifiers `+?`, `*?`).

- **Tests:** `regexHighlight.test.ts` → 20 tests covering all element types, nesting, and edge cases

### 9.5.2 Range Syntax Highlighting

RANGE tokens are sub-highlighted with distinct colors for each part:

| Element | Example | Color Key |
|---------|---------|-----------|
| Brackets | `[`, `]`, `{`, `}` | `operator` |
| `TO` keyword | `TO` | `booleanOp` |
| Bare bounds | `abc`, `100` | `fieldValue` |
| Quoted bounds | `"abd"` | `quoted` |
| Wildcard bound | `*` | `wildcard` |
| Whitespace | spaces | (no color) |

No new `ColorConfig` properties are needed — existing color keys are reused.

### 9.5.3 Per-Field-Type Value Colors (`valueTypes`)

The `colors.valueTypes` object maps field types to colors, overriding the default `fieldValue` color for values belonging to typed fields:

```typescript
colors={{ valueTypes: { string: '#0550ae', number: '#0a3069', date: '#8250df', boolean: '#cf222e', ip: '#116329' } }}
```

- Applies to `VALUE`, `QUOTED_VALUE`, `RANGE`, `REGEX`, and `WILDCARD` tokens that follow a `FIELD_NAME:` pair.
- Works inside field groups: `status:(active OR inactive)` — both values get the `string` color.
- Bare terms (no field) are unaffected — they use the default `text` color.
- Values for unknown fields (not in `fields`) are unaffected — they use the default `fieldValue` color.
- Omitted type keys fall back to `fieldValue`.
- Fields that resolve asynchronously (or change identity at runtime, e.g. switching field sets) apply their type colors to all subsequent highlighting — the highlight callbacks track the current field-type map rather than the one captured at mount.

- **Tests:** `CssClasses.test.ts` → "valueTypes per-field-type coloring" (7 tests); `AsyncFieldsHighlight.browser.test.tsx` → async-resolved fields color keystrokes typed after resolution

### 9.5.4 Matching Parenthesis Highlighting

When the cursor is adjacent to a parenthesis, both the paren and its matching counterpart are highlighted with a background color (`matchedParenBg`) and bold weight. This follows standard IDE bracket matching rules:

1. **Check "after" first (left of caret):** If the character immediately before the cursor is a paren, that pair is highlighted.
2. **Then check "before" (right of caret):** If no paren was found at step 1, check the character at the cursor position.
3. **"After" takes precedence** — if cursor is between `)(`, the `)` on the left is matched.

Matching respects nesting: `((a))` with cursor after inner `(` matches the inner `)`, not the outer one. Unmatched parens (e.g. `(a b` with no closing paren) produce no highlight. Parens inside quoted strings or regex are ignored (they are not `LPAREN`/`RPAREN` tokens). When the input is blurred (cursor offset -1), no matching is performed.

- **Tests:** `parenMatch.test.ts` → 12 tests covering basic matching, nesting, priority, unmatched, and edge cases

### 9.5.5 Large Input Performance

For large inputs (hundreds of tokens), two optimizations prevent browser lock-up:

**Debounced highlight rebuild:** When the input has >80 tokens, the `innerHTML` replacement (which destroys and rebuilds all spans) is debounced by 60ms during active typing. The browser natively handles the text edit within existing spans, so highlighting stays visually intact with slightly stale token boundaries until the debounced refresh. Programmatic updates (`setValue`, controlled value, initial load) bypass the debounce and highlight immediately.

**DOM simplification for bulk selection operations:** When the editor has >40 child nodes and the user is about to delete or replace a large selection (>20 characters), the component strips all syntax-highlighting spans down to plain text before the browser processes the edit. This prevents forced reflow from the browser splitting/merging hundreds of styled spans. Single-character edits (backspace/delete at a cursor position, or small selection replacements) are not stripped — they only touch 1-2 spans and are fast natively.

### 9.5.6 Theme Transition Re-highlighting

When the `colors` prop changes (e.g. switching between light and dark themes), the inline-styled HTML in the contentEditable editor must be regenerated with the new color values. The paren matching effect tracks the previous `colors` reference and forces a `buildHighlightedHTML` re-render when it changes, bypassing the paren-match-key early-return optimization. Without this, the old color values remain baked into the HTML spans until the next text edit.

Because `colors` is compared by identity, consumers should pass a **stable object** (module constant or memoized). A fresh `colors` object every render forces a full `innerHTML` rewrite on every keystroke.

### 9.5.7 Caret Preservation Across innerHTML Rewrites

Every `innerHTML` rewrite detaches the live DOM selection, so each rewrite path saves the caret offset before the swap and restores it after. The save/restore is gated on **real DOM focus** (`document.activeElement === editor`), never on the component's `isFocused` state. The two can disagree: a blur event the component processes while DOM focus never actually leaves the editor (window blur, an extension's capture listener swallowing the refocus event) leaves `isFocused` false while keystrokes still land in the editor. Gating on state in that situation skipped the restore, the selection died, and Chrome re-seeded the caret at the removed token's slot in the parent — position 0 for a single-token query — so every subsequent character typed in **backwards** (`source` → `ecruos`). The DOM-focus gate keeps the original protection (no range is ever set on a genuinely blurred editor, which would re-focus it) while making the rewrite safe regardless of focus-state desync.

- **Tests:** `ReverseTyping.browser.test.tsx` → "typing continues forward after a blur event that never moved DOM focus", "caret stays live across multiple keystrokes in the desynced state"

---

### 9.5.7 Active Clause Highlighting

The *filter* the caret is in is marked so a user can see which filter the value they are editing belongs to. The finder (`findFilterNode`) descends through boolean operators, `(…)` groups and `NOT` and stops at the innermost node that owns a field: a `field:value`, a `field:(…)` group, a range, or — at the top level — a bare term, regex, `#`/`!` reference or error node. Inside a field group everything belongs to the group's field, so the whole group is the filter wherever the caret is in it (a bare term, the space, the `OR`); the exception is a nested `field:value` or `field:[range]` with its own field, which overrides the group's field in query_string and is its own filter. So in `name:john smi|th` only `smith` is marked (it does not apply to `name`); in `name:(john smith spring|field illinois)` the whole group is; in `(a:b AND c:(d OR |e)) OR f:g` just `c:(d OR e)` — not the outer group, which once a query is several parens deep says little about the value at the caret; in `status:(status:in|active || active)` just `status:inactive`. A caret on a plain group's parenthesis or on the `NOT` keyword marks nothing, like `AND`/`OR` between clauses. This is a narrower unit than the *clause* of clause navigation, triple-click and expand-selection (`getClauseRangeAtOffset`), which is the whole operand at its level. Every span of the filter, whitespace included so a background reads as one block, gets `ei-clause--active` plus `classNames.activeClause`. Nothing is styled by default: unlike the rest of the component's inline styling, this mark is left to the consumer's stylesheet (`.ei-clause--active { background: … }`; `color` and `font-weight` are inline on token spans, so a rule for those needs `!important`). The filter's end is inclusive, so `name:john|` is still inside it; while text is selected nothing changes. The mark rides the paren-match re-highlight: the editor's HTML is rebuilt only when the active clause or the paren match changes (`getActiveClauseRangeAtOffset`), so caret moves cost one AST walk. When the editor blurs, the active clause and the paren match are removed from the spans in place (`clearCaretMarks`) rather than by a rebuild, so the selection a blurred editor keeps survives: Tab away and back returns to the same caret, and `api.getSelection` still reports it after focus moved to a button. Plain mode has no highlighting, so no active clause.

- **Tests:** `activeClause.test.ts` → "finds the filter the caret is in, end inclusive", "descends into groups and NOT, stops at the filter", "a nested field:value inside a field group is its own filter", "nothing on a group's parens, NOT, between clauses, outside the text, or without an AST", "marks every span of the clause, whitespace included, with the class", "leaves spans outside the clause alone", "marks the matched parens with a class"; `ActiveClause.browser.test.tsx` → "a bare term after a field value is its own clause", "the caret inside a field group marks the whole group", "inside nested parens the mark is the innermost filter, not the outer group", "nothing is active between clauses or when blurred", "classNames.activeClause reaches the spans for a stylesheet", "blur strips the marks in place and keeps the selection"

## 10. Configuration Options

### 10.1 Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `fields` | `FieldConfig[] \| () => Promise<FieldConfig[]>` | required | Field definitions (static or async loader) |
| `onSearch` | `(query, ast, event?) => void` | — | Called on submit (Enter on value, Ctrl+Enter); `event` is the triggering keyboard/mouse event when available |
| `onChange` | `(query, ast) => void` | — | Called on every input change |
| `onValidationChange` | `(errors) => void` | — | Called when validation errors change |
| `value` | `string` | — | Controlled value; a change to the prop replaces the text, see §9.3.5 |
| `defaultValue` | `string` | — | Initial uncontrolled value |
| `savedSearches` | `SavedSearch[] \| () => Promise` | — | Saved search data or async loader |
| `searchHistory` | `HistoryEntry[] \| () => Promise` | — | History data or async loader |
| `fetchSuggestions` | `(field, partial) => Promise` | — | Async value suggestion provider |
| `colors` | `ColorConfig` | `DEFAULT_COLORS` | Syntax highlighting colors |
| `styles` | `StyleConfig` | `DEFAULT_STYLES` | Structural/layout style overrides |
| `placeholder` | `string` | — | Placeholder text |
| `className` | `string` | — | CSS class for outer container |
| `style` | `CSSProperties` | — | Inline styles for outer container |
| `inputRef` | `(api) => void` | — | Provides imperative API handle |
| `dropdown` | `DropdownConfig` | `{}` | Dropdown behavior, rendering, and content; see sub-properties below |
| `features` | `FeaturesConfig` | `{}` | Feature toggles for optional editing behaviors; see sub-properties below |
| `onKeyDown` | `(e: React.KeyboardEvent) => void` | — | Called before internal keyboard handling; `preventDefault()` skips internal handling |
| `onFocus` | `() => void` | — | Called when focus enters the component from outside; internal focus moves (editor ↔ slots) don't re-fire it; see §10.4 |
| `onBlur` | `() => void` | — | Called when focus leaves the component entirely; internal focus moves don't fire it; see §10.4 |
| `prefix` | `ReactNode \| (status: InputStatus) => ReactNode` | — | Content inside the input box, before the editor; see §10.4 |
| `suffix` | `ReactNode \| (status: InputStatus) => ReactNode` | — | Content inside the input box, after the editor; see §10.4 |
| `onTab` | `(context: TabContext) => TabActionResult` | — | Override Tab key behavior; see §7.2.1 |
| `onAcceptSuggestion` | `(context: AcceptSuggestionContext) => boolean \| void` | — | Called before a suggestion is inserted; return `false` to skip the default insert; see §7.2.3 |
| `datePresets` | `{ label, value, type? }[]` | built-in (range) | Custom date picker presets; `type` filters to `'single'`/`'range'`/both; `[]` hides presets |
| `validateValue` | `(ctx: ValidateValueContext) => ValidateReturn` | — | Custom validation callback for all value types |
| `parseDate` | `(value: string) => Date \| null \| undefined` | — | Custom date parser: decides alone which date values are valid (§9.17); also places the date picker |
| `plainModeLength` | `number` | — | Character count threshold; when exceeded, the input degrades to plain text (no highlighting, autocomplete, or validation). Omit to disable; `0` = always plain. |
| `interceptPaste` | `(text, event) => string \| null \| Promise<…>` | — | Intercept paste before insertion; see §7.14 |
| `mode` | `'editor' \| 'simple'` | `'editor'` | `'simple'` shows the query as a row of boxes, one per top-level filter; the text is still the query. See §16 |
| `boxes` | `BoxesConfig` | — | Simple mode's settings: `tabOnText` (§16.8), `toSimple` and `toEditor` (§16.11). Not read in editor mode |
| `defaultField` | `string \| DefaultFieldConfig` | — | Implicit field for bare terms; see §4.11 |

#### `DropdownConfig` Sub-Properties

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `mode` | `'always' \| 'input' \| 'never' \| 'manual'` | `'always'` | When the dropdown appears; see §8.3 |
| `alignToInput` | `boolean` | `false` | Full-width dropdown affixed to input bottom; see §8.2 |
| `presentation` | `'floating' \| 'sheet' \| 'auto'` | `'auto'` | Floating dropdown, or a bar + bottom sheet for phones; `'auto'` = sheet below 640px wide or, on coarse pointers, 500px tall; see §8.6 |
| `barPlacement` | `'floating' \| 'inline'` | `'floating'` | Sheet presentation's bar: flush under the box as a portal, or a second row inside it (grows the box, pushes content below); see §8.6 |
| `maxSuggestions` | `number` | `10` | Max suggestions shown |
| `suggestDebounceMs` | `number` | `200` | Debounce for async suggestions |
| `showSavedSearchHint` | `boolean` | `features.savedSearches` | Show `#saved-search` hint in dropdown |
| `showHistoryHint` | `boolean` | `features.historySearch` | Show `!history` hint in dropdown |
| `showOperators` | `boolean` | `true` | Show AND/OR/NOT suggestions; see §8.3.1 |
| `filterFields` | `(fields, partial) => FieldConfig[]` | built-in scoring | Replaces field-name matching; see §4.1 |
| `onNavigation` | `boolean` | `true` | Show dropdown on click/arrow/focus; see §8.3.1 |
| `navigationDelay` | `number` | `0` | Delay (ms) before dropdown on navigation; see §8.3.1 |
| `renderFieldHint` | `(field, partial) => ReactNode` | — | Custom rich-content hint renderer for field values |
| `renderHistoryItem` | `(entry, isSelected) => ReactNode` | — | Custom renderer for history suggestion items |
| `renderSavedSearchItem` | `(search, isSelected) => ReactNode` | — | Custom renderer for saved search suggestion items |
| `renderHeader` | `(context: CursorContext) => ReactNode` | — | Optional header above the suggestion list; see §4.9 |
| `renderNoResults` | `(ctx: { cursorContext, partial }) => ReactNode` | — | Custom "no results" message; null hides the dropdown. Called only when a source was searched and came back empty: an async fetch that returned nothing, or one of the engine's lists (field names, boolean values, saved searches, history). Not called where nothing was searched — a field with `suggestions: false`, any non-boolean field value when no `fetchSuggestions` is provided, or inside a range (`hasSyncSuggestionSource`). Tests: `NoResults.browser.test.tsx` (6); `suggestionGuards.test.ts` → "hasSyncSuggestionSource" |
| `renderType` | `boolean \| (type, suggestion) => ReactNode` | `true` | Controls the type badge in dropdown items; `false` hides it, callback customizes per-item |
| `autoSelect` | `boolean \| 'partial' \| 'always' \| 'input' \| 'never' \| (ctx) => boolean` | `'partial'` | When the first suggestion is pre-highlighted; `true` is `'always'`, `false` is `'partial'`; see §7.10 |
| `homeEndKeys` | `boolean \| 'once'` | `false` | Home/End navigate to first/last dropdown item when one is selected; `'once'` lets the key through to the text caret when already at that end; see §7.10 |

#### `FeaturesConfig` Sub-Properties

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `multiline` | `boolean` | `true` | Shift+Enter inserts line breaks; `false` keeps the input single-line (newlines become spaces); see §7.8 |
| `smartSelectAll` | `boolean` | `false` | First Ctrl+A selects current token, second selects all; see §7.11 |
| `expandSelection` | `boolean` | `false` | Alt+Shift+Arrow expands/shrinks selection through AST; see §7.12 |
| `wildcardWrap` | `boolean` | `false` | Allow `*` as a selection wrap character for single value tokens; see §7.5 |
| `formatQuery` | `boolean` | `false` | Enable Alt+Shift+F to pretty-print the query in-place; see §7.14 |
| `savedSearches` | `boolean` | `!!savedSearches` | Enable `#name` saved-search syntax and autocomplete; when false `#` is a regular character. Defaults to `true` when a `savedSearches` prop is provided. |
| `historySearch` | `boolean` | `!!searchHistory` | Enable `!query` history-search syntax and autocomplete; when false `!` is a regular character. Defaults to `true` when a `searchHistory` prop is provided. |
| `selectAllOnTabFocus` | `boolean` | `false` | Keyboard focus (Tab) selects the whole query; mouse focus places the caret; see §7.15 |
| `datePickerWheelNavigation` | `boolean` | `false` | Mouse wheel over the date picker steps its view (month/year/decade per tick); see §15 |

#### Prop Identity Stability

Most props are identity-insensitive by design: event handlers and renderers only re-create internal `useCallback`s, `validateValue` is read through a ref (but see *Re-validation on prop change* below), and `dropdown`/`features` are destructured to primitives on every render. Props compared by identity, and the library's built-in resilience for each:

- **`fields` (array)** — the resolve effect shallow-compares the incoming array against the current resolved fields (same length, same **elements by reference**, via `arrayShallowEqual`) and keeps the previous state when equal, so identity-only churn — a new array per render built from stable element references (`[...FIELDS]`, `FIELDS.filter(...)`) — does **not** fire the rebuild effect (new `AutocompleteEngine`, new `Validator`, full `processInput`: re-lex, re-parse, re-validate, editor `innerHTML` rewrite). The compare is by element reference, not structure: a fully-inline literal that re-creates the element **objects** every render (`fields={[{ name: 'status', … }]}`) still rebuilds per render.
- **`fields` (async loader)** — the loader itself is still invoked per identity change (an unstable function re-fetches per render; see *Async Field Loading* below), but its **result** goes through the same shallow compare: a loader resolving to a fresh array of the same element references (e.g. spread of a module-level cache) no longer triggers the rebuild/reprocess after resolution — this also breaks the resolve→rebuild→re-render fetch loop for cached loaders.
- **`colors`** — a dependency of the paren-match re-highlight effect; identity churn bypasses the match-key dedup (`colorsChanged`) and rewrites the editor `innerHTML` on every keystroke. See §9.5.6 and §9.5.7 — unstable `colors` was the amplifier that sustained the reverse-typing bug.
- **`dropdown.open` (callback form)** — a dependency of the proactive-close effect; each new identity re-invokes it with `trigger: 'modeChange'`, and a `false` return closes the dropdown and clears suggestions.
- **`defaultField` (object form)** — normalized into a config memoized on its primitive members (`name`, `showFieldSuggestions`), so a fresh inline object per render does not re-run the `setDefaultField` effect.

#### Re-validation on prop change

Props that change what counts as valid re-validate the current text when they change, without waiting for the next edit — the same way a `fields` change re-processes it:

- **`validateValue`, `parseDate`, `defaultField`** — the current text is re-validated in place: no undo entry, no `onChange`; `onValidationChange`, `api.getValidationErrors()`, the slot status and the squigglies update. Nothing is published when the resulting errors are structurally identical, so an inline `validateValue` (a new identity every render) costs a re-validation per render but cannot feed an update loop. Give it a stable reference to avoid that cost.
- **`plainModeLength`** — if the change moves the current text across the threshold, it is fully re-processed (highlighting on or off), like a fields change; `onChange` fires with the unchanged value in that case.

- **Tests:** `RevalidateOnPropChange.browser.test.tsx` → "validateValue: errors appear and disappear without an edit; onChange does not fire", "an inline validateValue (new identity every render) does not loop or re-report", "parseDate: a custom parser accepts a value the built-in one rejects", "defaultField: bare terms are re-checked against the new default field", "plainModeLength: the text moves in and out of plain mode", "an unrelated re-render with the same props re-validates nothing"; `Validator.test.ts` → "errorsEqual" describe block

Internally, the retained engine/validator instances are lazy-initialized (`useLazyRef`): constructed exactly once on first render — `useRef(new …)` would evaluate the constructor on every render — and replaced only by the rebuild effect. `setDefaultField` runs in an effect, never in the render body.

Consumers should still hoist `fields`, `colors`, and `dropdown.open` to module scope or memoize them — the resilience covers identity churn of the `fields` **array**, not of its elements, and `colors`/`dropdown.open` have no content-compare. The README's *Prop Stability* section is the consumer-facing version of this rule.

- **Tests:** `PropStability.browser.test.tsx` → "an identity-changed but content-equal fields array does not rebuild or reprocess", "a content-changed fields array still rebuilds and re-validates", "an unstable async loader resolving to content-equal fields does not reprocess", "useLazyRef runs the initializer exactly once across re-renders"; `arrayShallowEqual.test.ts` → compare semantics (reference equality, length, order); `ReverseTyping.browser.test.tsx` → both tests use a deliberately unstable `colors` harness to exercise the per-keystroke rewrite path

#### Async Field Loading

When `fields` is an async function (`() => Promise<FieldConfig[]>`), the component starts with an empty field list while loading. During this time:
- No "Unknown field" errors are raised (there are no known fields to compare against)
- A suggestion request for a field-name context (typing a partial, Ctrl+Space, `api.openDropdown()`, the sheet bar's button) goes through the **same async path as value fetches**: the fields loader is one more `AsyncSource` beside `fetchSuggestions`, async `savedSearches` and async `searchHistory`. It shows the "Loading fields..." spinner row after `loadingDelay`, keeps the task/abort rules, and lists the fields once the engine has them (a readiness promise settled after the engine rebuild); no keystroke debounce applies to it. The sheet bar's button reads the same row. The loader is called once per `fields` identity; a **re-run** (a new identity) is treated the same way as the first load: requests during it wait, a list already showing for the same completion task holds until `loadingDelay` passes and then gives way to the spinner, and validation and highlighting keep using the fields the engine has meanwhile. (An unstable loader identity therefore shows the spinner on every slow re-run; stabilise the identity.) When a re-run's result differs and nothing is waiting, an open list refreshes in place with the new fields.
- The input is fully functional — users can type freely
- Tab is blocked mid-partial so a fast typist isn't kicked out of the input before completions can appear (see §7.2.2); the loading state is tracked explicitly, so a consumer passing a static empty `fields` array is never affected
- If the loader **rejects**, the loading state clears (Tab unblocks), the field list stays empty, and a pending request shows the error row with the loader's message
- **Tests:** `AsyncFieldsOpen.browser.test.tsx` → "focus + openDropdown right after mount shows the spinner, then the fields", "a partial typed during the load completes once the fields arrive", "a rejected loader shows the error row and unblocks", "the sheet bar reads the loading row too", "a slow re-run of the loader shows the spinner, then the new list", "a list already showing holds through loadingDelay before the spinner replaces it", "a re-run that changes the fields refreshes an open list in place", "a request after the load is immediate, as before"

Once the promise resolves, the engine and validator are rebuilt and the current input is re-validated with the loaded fields. The async function should be memoized (e.g. with `useCallback`) to avoid re-fetching on every render.

#### Field Aliases

Each `FieldConfig` can declare `aliases: string[]`. An alias is treated identically to the canonical field name for all purposes:
- No "Unknown field" validation error
- Type validation uses the canonical field's rules (e.g. `cost:abc` validates as number if `cost` is an alias of a `number` field)
- Value autocomplete resolves to the canonical field's suggestions
- `fetchSuggestions` receives the canonical field name, not the alias
- Alias names are matchable in field autocomplete (typing `contact_` matches a field with alias `contact_name`)

- **Tests:** `Validator.test.ts` → "field aliases" suite; `AutocompleteEngine.test.ts` → "field aliases" suite

#### `asyncSearch` and `asyncSearchLabel` (removed)

`FieldConfig.asyncSearch` and `FieldConfig.asyncSearchLabel` have been removed. All field value contexts now trigger `fetchSuggestions` when the prop is provided — there is no per-field opt-in flag. If the callback returns an empty array for a given field, the engine falls back to the type-based hint (e.g. "Enter a number" for number fields). See §4.8 for the full async lifecycle.

### 10.2 Style Configuration

The `styles` prop accepts a `StyleConfig` object for structural/layout customization. All properties are optional; defaults come from `DEFAULT_STYLES`. A `DARK_STYLES` preset is also exported for dark-mode layouts.

| Property | Type | Default | Description |
|----------|------|---------|-------------|
| `fontFamily` | `string` | `'SF Mono', 'Fira Code', ...` | Shared font across input and dropdown |
| `fontSize` | `string` | `14px` | Base font size for the input |
| `inputMinHeight` | `string` | `40px` | Minimum input height (border-box, applied to the container) |
| `inputMaxHeight` | `string` | `none` | Maximum editor height before its text scrolls (applied to the editor, which owns `overflow: auto`; a `max-height` on the container does nothing because a flex row cannot shrink its items — `InputMaxHeight.browser.test.tsx` → "caps the editor and scrolls its text; the container never overflows") |
| `inputPadding` | `string` | `8px 12px` | Editor text padding (the placeholder mirrors it verbatim) |
| `inputBorderWidth` | `string` | `2px` | Input border width |
| `inputBorderColor` | `string` | `#d0d7de` | Input border color |
| `inputBorderRadius` | `string` | `8px` | Input border radius |
| `inputFocusBorderColor` | `string` | `#0969da` | Border color on focus |
| `inputFocusShadow` | `string` | `0 0 0 3px rgba(...)` | Box shadow on focus |
| `dropdownBorderColor` | `string` | `#d0d7de` | Dropdown border color |
| `dropdownBorderRadius` | `string` | `8px` | Dropdown border radius |
| `dropdownShadow` | `string` | `0 8px 24px rgba(...)` | Dropdown box shadow |
| `dropdownMaxHeight` | `string` | `300px` | Dropdown max height |
| `dropdownMinWidth` | `string` | `200px` | Dropdown min width |
| `dropdownMaxWidth` | `string` | `400px` | Dropdown max width |
| `dropdownZIndex` | `number` | `99999` | Dropdown z-index |
| `dropdownItemPadding` | `string` | `6px 12px` | Dropdown item padding |
| `dropdownItemFontSize` | `string` | `13px` | Dropdown item font size |
| `typeBadgeBg` | `string` | `#eef1f5` | Type badge background |
| `typeBadgeSelectedBg` | `string` | `rgba(255,255,255,0.2)` | Type badge background when selected |
| `typeBadgeColor` | `string` | `#656d76` | Type badge text color |
| `typeBadgeSelectedColor` | `string` | `#ffffff` | Type badge text color when selected |

`DARK_STYLES` overrides border colors, focus colors, shadows, and badge colors for dark backgrounds.

The border, radius, background, min-height, and focus ring are applied to the **container** (`.ei-container`), not the editor — see §10.4 for the element structure. The `input*` style keys keep their names and their visual meaning. Both container and editor set `box-sizing: border-box` explicitly, so sizing does not depend on the consumer's global CSS reset.

The placeholder overlays the editor inside the editor wrap and inherits `inputPadding` verbatim (including `calc()` values), so it aligns exactly with where typed text appears.

- **Tests:** `InlineStyles.test.ts` → "getInputContainerStyle — container owns the chrome", "getEditableStyle — editor is chrome-less", "getPlaceholderStyle — mirrors editor padding, no parsing"

### 10.3 ElasticInputAPI (via `inputRef`)

| Method | Description |
|--------|-------------|
| `getValue()` | Returns current input text |
| `setValue(value)` | Sets input text programmatically |
| `focus()` | Focuses the input. The caret or selection is the one the editor had when it lost the focus, as on a Tab back in; see `getSelection()` |
| `blur()` | Blurs the input |
| `isFocused(scope?)` | Whether focus is inside the component: the editor, slot content, or the dropdown/date picker (same meaning as `InputStatus.isFocused`). `isFocused('editor')` is true only while the text editor itself has focus. Read from the DOM, so it is already current inside `onFocus`/`onBlur`. |
| `getAST()` | Returns current parsed AST |
| `getValidationErrors()` | Returns current validation errors, including external ones |
| `setValidationErrors(errors, forQuery?)` | Layers external errors (e.g. from a backend) on top of the built-in ones; see §9.4.1 |
| `getSelection()` | Returns the caret or selected range as `{ start, end }` character offsets (`start === end` for a caret, always `start <= end`), read live from the DOM. Returns `null` when the page's selection is not inside the editor. It still reports the editor's selection after focus moves to something that takes no selection of its own, such as a button. **Across a blur:** Chromium and Firefox keep a blurred editor's selection and return to it on a focus by script or keyboard. WebKit clears it before the blur event and starts such a focus at offset 0 (seen in Playwright's WebKit; not checked in Safari itself), so the editor remembers its last selection: `getSelection()` reports it while nothing else on the page is selected, and the focus puts it back. A click places the caret where it lands, a text changed while blurred gets no old selection, and where the browser still has the selection nothing is touched. |
| `setSelection(start, end)` | Selects a character range. Focuses the input if it is not already focused. A selection made in the same frame as a focus is kept: the focus reads the whole range back from the DOM a frame later, where it used to record only the caret, which left the ⋯ menu inserting `#` or `!` beside the selection instead of in its place. |
| `submit()` | Submits through the same path as Enter: a highlighted real suggestion is accepted first, then `onSearch` fires with the resulting query; with nothing highlighted, the dropdown closes and `onSearch` fires with the query as-is. Guarantees an external button never submits a different string than the Enter key would. |
| `openDropdown()` | Shows suggestions for the current caret position — the Ctrl+Space action. Opens in `'manual'` and `'input'` modes too; a `dropdown.open` callback sees `trigger: 'ctrlSpace'`. Reads the live caret, so it is correct right after `setValue()`. No-op when the input is not focused or `dropdown.open` is `'never'`. |
| `closeDropdown()` | Closes the suggestion dropdown or date picker and cancels any pending suggestion fetch. |
| `acceptSuggestion()` | Accepts the highlighted suggestion without submitting — the default Tab action (trailing space after a complete term, suggestions re-evaluated at the new caret). Returns `false` and changes nothing when the dropdown is closed, nothing is highlighted, or the highlighted item is inert or a non-trigger hint. `getValue()`, `getAST()` and `getValidationErrors()` reflect the accepted text immediately. |
| `set({ value?, selection? })` | Updates the value and/or selection as one edit: one undo entry, one `onChange`. `selection` is a caret offset or `{ start, end }`, clamped to the value. Omitted properties are left unchanged; setting the current value again does nothing. Closes the dropdown. Never steals focus — the selection is applied only while the input is focused. API reads are current immediately afterwards. |

- **Tests (`submit`):** `Slots.browser.test.tsx` → "submits the post-accept query when a value suggestion is highlighted (Enter parity)", "accepts a highlighted field name, then submits the result", "submits the raw query when no dropdown is open", "submits the raw query and closes the dropdown when nothing is highlighted", "submits the raw query when a no-results item is highlighted"
- **Tests (`isFocused`):** `Slots.browser.test.tsx` → "is true while focus is in the editor or slot content, and already current inside onFocus/onBlur", "'editor' scope is true only while the text editor itself has focus"
- **Tests (`getSelection`):** `ApiSet.browser.test.tsx` → "returns the caret as a collapsed range", "round-trips with setSelection and set", "reflects a keyboard selection, ordered start to end", "is null when the selection is not in the editor", "still reports the selection after focus moves to a button" ; "the selection across a blur" suite (6): "is still reported after api.blur(), and api.focus() returns to it", "a selection made by the keyboard is remembered too", "Tab away and Shift+Tab back returns to it", "a click puts the caret where it lands, not back where it was", "is not given back to a text that changed while the editor was blurred", "selectAllOnTabFocus still selects everything on a Tab in"
- **Tests (`setSelection`):** `SheetPresentation.browser.test.tsx` → "a selection made in the same frame as the focus is the one replaced"
- **Tests (`openDropdown`):** `ImperativeDropdown.browser.test.tsx` → "opens in 'manual' mode, where typing alone does not", "called from onSearch, brings the dropdown back after Enter accepts and submits", "without it, the dropdown stays closed after Enter accepts and submits", "uses the live caret after api.setValue in the same tick", "reports trigger 'ctrlSpace' to a dropdown.open callback", "does nothing when dropdown.open is 'never'", "does nothing when the input is not focused"
- **Tests (`closeDropdown`):** `ImperativeDropdown.browser.test.tsx` → "closes the suggestion dropdown", "closes the date picker"
- **Tests (`acceptSuggestion`):** `ImperativeDropdown.browser.test.tsx` → "accepts a highlighted field name", "accepts a highlighted value with a trailing space and does not submit", "returns false and changes nothing when no suggestion is highlighted", "returns false for a highlighted inert item", "from onKeyDown: Enter accepts without submitting, and the API reads are already current"
- **Tests (`set`):** `ApiSet.browser.test.tsx` → "sets value and caret as one edit: one onChange, one undo step", "accepts a selection range and clamps it to the value", "selection only: moves the caret without an onChange or an undo entry", "setting the current value again does nothing", "value only: leaves the caret where it was", "closes the dropdown", "does not steal focus when the input is unfocused", "API reads are current immediately, even inside a React event handler"

### 10.4 Prefix/Suffix Slots (`prefix`, `suffix`)

The input's chrome (border, radius, background, min-height, focus ring) lives on the **container**, which is a flex row. Slot content renders as flex siblings of the editor, *inside* the bordered box:

```
.ei-container            ← border, radius, background, focus ring, min-height (border-box)
  .ei-prefix             ← optional prefix slot
  .ei-editor-wrap        ← position:relative; hosts placeholder + squiggles
    .ei-editor           ← contentEditable; transparent, borderless; own text padding
    .ei-placeholder
    .ei-squiggly …
  .ei-suffix             ← optional suffix slot
```

Behavior:
- **Space is reserved by layout.** Text, placeholder, and squiggles never run under slot content — no padding math needed.
- **Slot content is vertically centered on the first text row** (`min-height: calc(inputMinHeight − 2 × inputBorderWidth)`) and pinned to the top (`align-self: flex-start`) so it doesn't drift when the input grows to multiple lines.
- **A long query never pushes a slot to its own line.** The editor wrap's flex basis is 0 (`flex: 1 1 0%`), so it takes only the width the slots leave and wraps its text there; with a content-sized basis a wrapping container (the sheet bar used one) dropped the suffix under the text. (`SheetPresentation.browser.test.tsx` → "prefix and suffix stay on the first text line beside a long wrapped query")
- **Render props receive live `InputStatus`**: `{ value, ast, errors, isValid, isLoading, isOpen, isFocused }`. `isValid` uses the exported `isQueryValid()` helper (warnings don't block; omitted `severity` counts as error). `isLoading` is true while the "Searching..." spinner is showing.
- **Clicking slot content keeps editor state intact.** The slot wrapper prevents default on mousedown (except for focus-needing controls: `input`, `textarea`, `select`, `[contenteditable]`), so the editor keeps focus, caret, and any open dropdown; button clicks still fire. Clicking empty slot area focuses the editor with the caret at the end.
- **Internal focus moves are not blurs.** Focus handlers live on the container; when focus moves between the editor, slot content, or the dropdown/date-picker portals (checked via `relatedTarget`), the dropdown stays open, async work continues, and `onFocus`/`onBlur` don't re-fire. Only focus leaving the component entirely triggers teardown (close dropdown, cancel async, show all squiggles).
- A render prop returning `null`/`false` renders no slot wrapper (no reserved space).

- **Tests:** `Slots.browser.test.tsx` → "renders slot content inside the bordered container without overlapping text", "clicking a suffix button keeps editor focus and the open dropdown", "render prop receives live status — validity drives disabled state", "squiggles align with error text when a prefix shifts the editor", "focus moving editor → suffix button keeps dropdown and focus state; leaving tears down"; `InlineStyles.test.ts` → container/editor/slot/placeholder style suites; `Validator.test.ts` → "isQueryValid" suite

---

## 10.5 Plain Mode (`plainModeLength`)

When the input text length reaches or exceeds `plainModeLength`, the component switches to plain mode:

- **Lexer, Parser, Validator** are skipped entirely — no tokens, no AST, no validation errors.
- **Syntax highlighting** is removed — the editor shows unstyled plain text.
- **Autocomplete dropdown** is closed and not triggered.
- **Validation squiggles** are cleared.
- **`onChange`** still fires on every keystroke with `ast: null`.
- **`onSearch`** still fires on Enter/Ctrl+Enter with `ast: null`.

When the text drops back below the threshold (e.g. user deletes content), highlighting, autocomplete, and validation resume automatically.

The editor shows the value however it arrived — typed, present on mount (`value` / `defaultValue`), or set programmatically (`api.setValue`, `api.set`, a controlled `value` change) — and a programmatic change never focuses a blurred editor.

- **Tests:** `PlainMode.browser.test.tsx` → "mount with a long value", "mount with a long defaultValue", "api.setValue on an empty editor", "a controlled value change from empty", "one long value replaced by another", "api.set places the caret in the plain text", "does not focus a blurred editor", "typing past the threshold keeps the text and the caret", "a short value after a long one is highlighted again"

Edits that rewrite the editor directly follow the same rule: undo/redo, wrapping a selection, format, and accepting a suggestion that takes the text over the threshold all leave it plain (no tokens, `ast: null`). Undoing back below the threshold highlights again.

The dropdown never opens in plain mode — not on focus, caret movement, Ctrl+Space, or `api.openDropdown()`.

- **Tests:** `PlainMode.browser.test.tsx` → "undo and redo over the threshold", "undo back below the threshold highlights again", "wrapping a selection in parens", "formatting the query", "accepting a suggestion that crosses the threshold", "on focus, caret movement, Ctrl+Space, or api.openDropdown()"

Omit `plainModeLength` to disable this behavior. `0` means always plain.

- **Tests:** `PlainMode.browser.test.tsx` → "is always plain"

## 10.6 Touch and Mobile

Phones and tablets get the same component with a few adjustments:

- **Keyboard attributes:** the editor sets `autocapitalize="off"`, `autocorrect="off"`, `spellcheck="false"` and `enterkeyhint="search"`, so the on-screen keyboard neither capitalizes nor rewrites tokens, and its return key is labeled for what Enter does. (Smart quotes and dashes the keyboard still inserts are normalized on input — see `normalizeTypographicChars`.)
- **16px editor font on coarse pointers:** when `(pointer: coarse)` matches and `styles.fontSize` is not set, the editor font is 16px instead of 14px — iOS zooms the page into any editable below 16px on focus. An explicit `fontSize` is always respected (`resolveTouchStyles`). Decided once, on mount.
- **Tap-to-show error tooltips:** there is no hover on touch, so a touch or pen tap on an error (with a wider hit area below the text than the mouse gets) pins its tooltip. The tap also lands the caret inside the error, which deferred display (§9.3) would normally hide — a pinned error stays underlined and shown regardless. A tapped-open tooltip sits above the text line (the finger and, on Android, the caret handle are right below the tap point), or below with 24px of handle clearance when there is no room above. The next tap anywhere or an edit dismisses it; caret moves do not. The compatibility mouse events a browser fires after a tap are ignored for 800ms so they cannot undo the tapped state. Mouse behavior is unchanged.
- **Visual-viewport positioning:** the dropdown, the date picker, and the tooltip measure free space against `window.visualViewport` (`getVisibleViewport`), not `window.innerHeight`. With the on-screen keyboard up, only the visual viewport shrinks — on iOS and on Android (`interactive-widget=resizes-visual`) `innerHeight` is unchanged — so the old check placed the dropdown under the keyboard. They also reposition on visual-viewport `resize`/`scroll` (keyboard opening, pinch zoom). The dropdown opens below the caret unless only above fits, and on the roomier side when neither does; its height is capped to the space on that side (`DropdownPosition.maxHeight`, floored at 96px) so it scrolls rather than leaving the visible area — the date picker likewise scrolls inside the cap.
- **44px dropdown rows on coarse pointers:** the floating dropdown passes `itemMinHeight: 44` to its rows when `(pointer: coarse)` matches (tablets, landscape phones), so a row is a finger-sized target; the sheet uses 48px. (`SuggestionItems.test.ts` → "applies minHeight to every row (finger-sized rows on touch devices)", "leaves the row height alone without minHeight (the pointer dropdown)")
- **Finger-sized date picker on coarse pointers:** the picker (floating or in the sheet) renders with `touch` when `(pointer: coarse)` matches — 42px day cells at 16px, 44px month arrows and label, a 40px Single/Range toggle and 44px preset rows (`getDatePickerStyle(colors, styles, touch)`; `DatePickerTouch.test.ts` → "keeps the pointer sizes by default", "grows the controls to finger size for coarse pointers")

- **Simple mode on touch** has its own notes in §16.12: the box rules are also applied from `beforeinput`, since an on-screen keyboard's `keydown` names no key for a character.

- **Tests:** `MobileInput.browser.test.tsx` → "turns off autocapitalize/autocorrect and labels the return key Search", "a touch tap on the error shows the message and keeps it until the next tap", "a tapped-open tooltip sits above the line, clear of the finger and the caret handle", "falls back to below the caret handle when there is no room above", "typing dismisses a tapped-open tooltip", "a mouse tap (pointerType mouse) changes nothing — hover still rules", "getVisibleViewport reports the visual viewport", "flips above the caret when the visible area (not innerHeight) has no room below", "reports the space on the chosen side, and picks the roomier side when neither fits", "keeps the dropdown inside a narrow visible width"; `dropdownPosition.test.ts` → "adjustFlippedPosition with the on-screen keyboard up"; `InlineStyles.test.ts` → "resolveTouchStyles"

## 11. Undo / Redo

The component implements a custom undo/redo stack that operates at the semantic level rather than relying on the browser's built-in `execCommand` undo.

### 11.1 Typing Group Debounce

Consecutive single-character edits within 300ms are grouped into one undo entry. If the user pauses for 300ms+, the next keystroke starts a new group.

- **Implementation:** `handleInput` in `ElasticInput.tsx` uses `replaceCurrent()` for small changes within the timer window, `push()` when the timer has expired.
- **Tests:** `undoStack.test.ts` → "replaceCurrent updates the current entry"

### 11.2 Transactional Operations

The following operations each push a distinct undo entry, breaking any current typing group:

- Accepting an autocomplete suggestion
- Selecting a date from the date picker
- Selecting a history ref (`!`) or saved search (`#`)
- Paste (typing group is broken before the paste text is inserted)
- `api.setValue(v)` and a changed controlled `value` prop — a programmatic replacement is an edit, so Ctrl+Z returns to what was there before it (e.g. an `onSearch` handler that translates the query and sets it back: Ctrl+Z restores the typed query, not the state before the last typed keystrokes). Setting the current value again adds nothing (stack deduplication); a parent merely echoing `onChange` is therefore a no-op.

- **Implementation:** `recordUndoEntry()` clears the typing group timer and pushes a new entry; used by `applyNewValue()`, `api.setValue`, and the controlled-value effect.
- **Tests:** `UndoSetValue.browser.test.tsx` → "onSearch translating the query via api.setValue: Ctrl+Z restores the typed query", "api.setValue with the same value adds no undo entry", "a controlled value change from the parent is undoable"

### 11.3 Undo (Ctrl+Z)

Pressing `Ctrl+Z` (or `Cmd+Z` on macOS) reverts to the previous undo entry, restoring both the text content and cursor position. The editor is re-lexed, re-parsed, and re-validated without recording the restoration as a new undo entry.

- **Tests:** `undoStack.test.ts` → "undo returns previous entry", "undo returns null when at beginning"

### 11.4 Redo (Ctrl+Y / Ctrl+Shift+Z)

Pressing `Ctrl+Y` or `Ctrl+Shift+Z` moves forward in the undo stack. Works symmetrically with undo.

- **Tests:** `undoStack.test.ts` → "redo returns next entry after undo", "redo returns null when at end"

### 11.5 Redo Discard on New Input

Typing new text after an undo discards all redo entries ahead of the current position.

- **Tests:** `undoStack.test.ts` → "push after undo discards redo entries"

### 11.6 Stack Size Limit

The undo stack is capped at 100 entries. When exceeded, the oldest entry is trimmed.

- **Tests:** `undoStack.test.ts` → "respects maxSize"

### 11.7 Deduplication

Pushing a value identical to the current entry only updates the cursor position — it does not create a new undo step.

- **Tests:** `undoStack.test.ts` → "deduplicates identical values (updates cursor only)"

## 12. CSS Classes

The component adds static CSS class names (prefixed `ei-`) to all key DOM elements for external CSS targeting. No CSS is shipped — classes are purely hooks for consumer stylesheets.

### 12.1 Static Classes

All elements receive static `ei-*` classes unconditionally. These are always present regardless of props.

| Element | Class(es) |
|---------|-----------|
| Outer container | `ei-container` |
| Editor wrap (placeholder/squiggle host) | `ei-editor-wrap` |
| contentEditable editor | `ei-editor` |
| Placeholder text | `ei-placeholder` |
| Prefix slot wrapper | `ei-prefix` |
| Suffix slot wrapper | `ei-suffix` |
| Dropdown container | `ei-dropdown` |
| Dropdown header | `ei-dropdown-header` |
| Dropdown item | `ei-dropdown-item` |
| Dropdown item (selected) | `ei-dropdown-item--selected` |
| Dropdown item (hint) | `ei-dropdown-item--hint` |
| Dropdown item (error) | `ei-dropdown-item--error` |
| Dropdown item (loading) | `ei-dropdown-item--loading` |
| Dropdown item (history) | `ei-dropdown-item--history` |
| Dropdown item (saved search) | `ei-dropdown-item--saved-search` |
| Item label | `ei-dropdown-item-label` |
| Item description | `ei-dropdown-item-desc` |
| Item type badge | `ei-dropdown-item-type` |
| Loading spinner | `ei-dropdown-spinner` |
| Match highlight | `ei-highlight-match` |
| Token span | `ei-token ei-token--{type}` |
| Active clause | `ei-clause--active` (+ `classNames.activeClause`) on every span of the filter the caret is in (§9.5.7) |
| Simple mode: a box | `ei-box`, with `ei-box--active` (the caret is in it), `ei-box--selected` (selected as a whole) and `ei-box--open` (the word being typed, no × yet) (§16.2) |
| Simple mode: parts of a box | `ei-box__remove` (the ×), `ei-box__label`, `ei-box__value`, `ei-box__paren` (a hidden paren) |
| Matched parens | `ei-paren--matched` on the two parens the caret's paren match highlights |
| Regex sub-part | `ei-regex-part ei-regex-part--{type}` |
| Range sub-part | `ei-range-part ei-range-part--{type}` |
| Squiggle layer (clipped to the editor box) | `ei-squiggles` |
| Validation squiggly | `ei-squiggly` + `ei-squiggly--error` or `ei-squiggly--warning` |
| Validation tooltip | `ei-tooltip` |
| Date picker portal | `ei-datepicker-portal` |
| Date picker container | `ei-datepicker` |
| Standalone calendar container | `ei-calendar` |
| Date picker toggle | `ei-datepicker-toggle` |
| Date picker header | `ei-datepicker-header` |
| Date picker days grid | `ei-datepicker-days` |
| Date picker day button | `ei-datepicker-day` + `ei-datepicker-day--today` / `--selected` / `--in-range` / `--other-month` |
| Date picker presets | `ei-datepicker-presets` |

Token type class suffixes (kebab-case of `TokenType`): `field-name`, `colon`, `value`, `quoted-value`, `and`, `or`, `not`, `comparison-op`, `lparen`, `rparen`, `saved-search`, `history-ref`, `prefix-op`, `wildcard`, `regex`, `range`, `tilde`, `boost`, `unknown`.

### 12.2 Custom Class Names (`classNames` prop)

The `classNames` prop on `ElasticInputProps` accepts a `ClassNamesConfig` object. Custom classes are appended after the static `ei-*` classes.

```ts
interface ClassNamesConfig {
  container?: string;
  editorWrap?: string;
  editor?: string;
  prefix?: string;
  suffix?: string;
  placeholder?: string;
  dropdown?: string;
  dropdownHeader?: string;
  dropdownItem?: string;
  token?: string;
  squiggly?: string;
  tooltip?: string;
  datePicker?: string;
}
```

The existing top-level `className` prop still applies to the outer container alongside `classNames.container`. All three sources are joined: `ei-container ${className} ${classNames.container}`.

- **Tests:** `CssClasses.test.ts` — token class output, regex/range part classes, custom tokenClassName pass-through; `cx.test.ts` — class joining utility

---

## 13. Clause Navigation (Ctrl+Alt+Arrow)

When `features.clauseNavigation` is enabled, **Ctrl+Alt+Left/Right** navigates between logical clauses in the query, selecting each clause as the cursor moves through them.

### 13.1 Stop Collection

The AST is walked to produce an ordered list of "clause stops" — character ranges to select. The rules:

| Node type | Behavior |
|-----------|----------|
| Leaf nodes (`FieldValue`, `BareTerm`, `SavedSearch`, `HistoryRef`, `Regex`, `Range`, `Error`) | Single stop |
| `Group` with multiple clauses | Stop on group → enter → recurse contents → exit back to group |
| `Group` with single clause | Stop on group only (no enter) |
| `FieldGroup` | Stop on whole thing → enter → recurse contents → **no exit back** |
| `Not` | Stop on whole thing → enter inner expression → **no exit back** |
| `BooleanExpr` | Flatten left/right and recurse each side |

Examples:
- `a AND b AND c` → stops: `['a', 'b', 'c']`
- `(a b) c` → stops: `['(a b)', 'a', 'b', '(a b)', 'c']` (enter group, then exit)
- `NOT x y` → stops: `['NOT x', 'x', 'y']` (enter NOT, no exit back)
- `status:(a OR b) c` → stops: `['status:(a OR b)', 'a', 'b', 'c']` (enter field group, no exit back)
- `(a) b` → stops: `['(a)', 'b']` (single-clause group, no enter)

### 13.2 Navigation

`findNextClauseStop` advances forward or backward through the stop list by index. When no stop is active (index = -1), it finds the nearest stop from the cursor position in the given direction.

The active stop index resets to -1 on any typing input, so the next Ctrl+Alt+Arrow finds the nearest clause from the current cursor.

- **Tests:** `clauseNavigation.test.ts` — "collectClauseStops" (11 tests), "findNextClauseStop" (10 tests)

---

## 14. Value Navigation (Tab)

When `features.valueNavigation` is enabled, **Tab** selects the next value and **Shift+Tab** the previous one. At either end the key is left to the browser, which moves focus out of the input, so there is no keyboard trap. `true`, or a `ValueNavigationOptions` object with `select`, `contiguousTerms` and `end` (§14.5). Phones have no Tab key.

### 14.1 Value Stops

`collectValueStops(ast, text, options)` lists the query's values in document order. A stop is a value, not a clause, and each carries `kind`, `field`, `inner` (the value text) and `outer` (everything that applies to it); `select` picks which of the two a landing selects:

| Node | `select: 'value'` (default) | `select: 'whole'` |
|------|------------------------------|-------------------|
| `f:v`, `f:>=v`, `f:"a b"~2` | the value text: inside the quotes, before `~`/`^` | with the quotes and modifiers: `"a b"~2` |
| `f:(a b)^2` | `a b` (one stop, not walked into) | `(a b)^2` |
| bare term, `"q"^3`, `>5` | the term: inside quotes, before modifiers | with them |
| `[1 TO 10]`, `{1 TO 10}` | two stops, `1` and `10` (inside their quotes) | one stop, `[1 TO 10]` |
| `#saved`, `!history` | `saved`, `history` | with the sigil |
| `/re/` | `re` | `/re/` |
| `f:` with nothing typed | a zero-width stop after the colon (or operator) | same |
| `(…)`, `NOT …`, `-…` | walked into; not stops themselves | |
| error nodes | skipped | |

`contiguousTerms` merges runs of bare terms with only whitespace between them into one `terms` stop, quotes and modifiers included: `standalone value` is one value, `x AND y` stays two.

- **Tests:** `valueNavigation.test.ts` → "collectValueStops" suite (7): "lists values, bare terms and group contents in document order", "'value' lands inside quotes, parens and brackets and before modifiers", "'whole' takes everything that applies to the value, and a range as one stop", "walks into groups and negation, which are not stops themselves", "gives an unfilled filter a zero-width stop after the colon", "skips error nodes and yields nothing for an empty query", "contiguousTerms merges bare terms separated by whitespace only"

### 14.2 Movement

`findValueStop(stops, selStart, selEnd, direction)` needs no stop index — the selection says where you are:

- **Tab** takes the first stop ending after the selection end; **Shift+Tab** the last stop starting before the selection start. An exactly selected stop is skipped, so the key moves on from it.
- A caret inside a value selects that value first, in either direction; the next press moves on.
- A selection holding whole stops (select all, a drag) goes to its first stop on Tab and its last on Shift+Tab — without this, `selectAllOnTabFocus` would tab straight back out.
- Nothing that way → `null`: the key is not prevented and focus leaves in the Shift key's direction (Tab first goes to the end of the text when `end` is on, §14.5).

- **Tests:** `valueNavigation.test.ts` → "findValueStop" suite (6): "Shift+Tab from the end walks back through the values, then has nowhere to go", "Tab from the start walks forward, then has nowhere to go", "a caret inside a value selects that value first, in either direction", "a selection holding stops goes to its first or last one", "lands on a zero-width stop and moves on from it", "returns null without stops"

### 14.3 Landing

The stop is selected, scrolled into view, and suggestions are requested as a navigation with `ignorePartial` (§3.4) and `source: 'valueNavigation'` (§7.12):

- A one-token stop opens the field's **full list** — what the caret right after `field:` would get — with **nothing pre-highlighted**, whatever `dropdown.autoSelect` says (§7.10). Tab therefore keeps moving; once the user types or presses Down there is a highlight, and Tab accepts it as always, so the visible state and the key agree.
- A multi-token stop (group contents, a `'whole'` value with its modifiers) opens nothing: no one context (§5.5).
- Whether the list opens at all follows `dropdown.onNavigation` and `dropdown.open` as for any navigation; an `open` callback can single the landing out by `source`.
- Typing replaces the selected value; Enter, a click or the arrows then Tab take a row and replace it.

### 14.4 Precedence

With the dropdown open, Tab accepts a highlighted suggestion first (§7.10). `onTab` takes over entirely when given. The guard that holds Tab while a completion may still arrive still runs before navigation; Shift+Tab is never held. Plain mode and an unparseable query have no stops, so Tab leaves the input as before. Clause navigation (§13) is unaffected.

- **Tests:** `ValueNavigation.browser.test.tsx` → "Shift+Tab walks back through the values, then leaves the input backwards", "Tab walks forward through the values, then leaves the input forwards", "a landing opens the field's full list with nothing highlighted; arrows then Tab take a row", "typing after a landing replaces the value", "'whole' selects quotes and modifiers, and a multi-token stop opens no list", "contiguousTerms lands on a run of bare terms as one value", "a whole-query selection goes to the first value on Tab", "onTab takes precedence", "is off by default: Tab leaves the input"; `autoSelect.test.ts` → "a value-navigation landing never pre-highlights, whatever the setting"

### 14.5 The End of the Text (`end`)

With `valueNavigation: { end: true }` (default `false`), the end of the text is a stop: the place to type the next term. `findEndStop(text, selStart, selEnd, lexerOptions)` gives it when Tab has no value ahead.

- **Tab** with no value ahead puts the caret at the end of the text. A text that does not end in whitespace gets one space added first, as one edit and one undo entry (`onChange` fires), whatever `trailingSpaceOnAccept` says. The result is the same whether or not the space was there, so the user does not have to know.
- From an **empty end** (a collapsed caret with only whitespace after it and whitespace, or nothing, before it) Tab is left to the browser and focus leaves, so there is still no keyboard trap. A caret right after a hand-typed last value (`b:2|`) is not there yet: the first Tab steps to the end, the second leaves.
- The landing requests suggestions as the others do (`source: 'valueNavigation'`): the list for a new term may open, with nothing pre-highlighted, so the next Tab leaves instead of accepting a row. After an added space the list is shown a frame later, and only if the editor still has focus and the same text.
- **Shift+Tab** from the end selects the last value (§14.2). There is no such stop going backwards: Shift+Tab from the first value leaves.
- A text ending in an unclosed quote, regex or range has no end to go to, since the space would become part of that value: Tab leaves as with `end` off. An unclosed group still has one.
- Plain mode is unaffected.

- **Tests:** `valueNavigation.test.ts` → "findEndStop" suite (5): "goes to the end of the text, adding the space when it is missing", "uses the space that is already there", "returns null from an empty end, so focus leaves", "returns null when an unclosed quote, regex or range would take the space", "an unclosed group still has an end"; `ValueNavigation.browser.test.tsx` → "the end of the text as a stop (end)" suite (7): "Tab from the last value goes to the end of the text, and the next Tab leaves", "a missing space is added, as one undo entry", "a caret right after a typed last value steps to the end first", "nothing is highlighted at the end, so the next Tab leaves", "a blur in the same frame as the step to the end leaves the list closed", "Shift+Tab from the end selects the last value", "an unclosed quote has no end to go to: Tab leaves"

---

## 15. Standalone Calendar Component


`Calendar` (exported) is the pure date grid used inside ElasticInput's date picker: fully controlled (`mode`, `start`, `end`, `onChange` with Date objects), no mode toggle, no presets, no query-syntax serialization, no chrome — put it in your own popover/panel. `children` render below the grid (preset buttons, clear actions). In range mode the in-progress first click renders internally and only completed selections fire `onChange` (sorted ascending); `end` is ignored in single mode. The view auto-navigates when the controlled selection changes.

**Wheel navigation** (`wheelNavigation`, default `false`; opt-in for ElasticInput's date picker via `features.datePickerWheelNavigation`): mouse wheel over the calendar steps the view one unit per tick at the current level — month in days view, year in months view, decade in years view; down = forward, up = back. Page scroll is suppressed over the calendar. Deltas accumulate to a threshold (a mouse tick is one step; a trackpad stream steps once per threshold; a fling is capped at one step per event).

- **Tests:** `Calendar.browser.test.tsx` → "wheelNavigation" suite (days/months/years stepping, page-scroll suppression, trackpad accumulation and line-mode deltas, off by default)

The internal `DateRangePicker` composes Calendar with the input's concerns: the single/range toggle, query-syntax presets (`now-7d`, `[a TO b]`), and string serialization via `formatDate`.

- **Tests:** `Calendar.browser.test.tsx` → "Calendar (standalone)" suite (6 tests) and "DateRangePicker composition via ElasticInput" (toggle + calendar + presets render; day click inserts `YYYY-MM-DD`; preset click inserts its query value)

---

## 16. Simple Mode (`mode: 'simple'`)

`mode: 'simple'` shows the query as a flat row of **boxes**: one per top-level filter, each with a × that removes it and its field name as a label. It is for users who find a list of filters simpler than query syntax. The default, `mode: 'editor'`, is the text editor the rest of this document describes.

**The text is still the query.** Boxes are a view derived from the AST on every parse; nothing is stored beyond the query string. `value`, `defaultValue`, `onChange`, `onSearch`, `onValidationChange`, the imperative API, undo, validation, squiggles and suggestions work on the same text as in the editor. What changes is where the caret and a selection may be, what the keys do at the edges of a box, and a few edits the mode makes itself (§16.10). Its settings are in the `boxes` prop (`BoxesConfig`). The `features` flags that are about selection are not read (§16.13). Plain mode (§10.5) has no highlighting and so no boxes.

In the examples `|` is the caret, `[…]` a box, `⟦…⟧` a box selected as a whole, and `⟨…⟩` text that is in the query but not shown.

### 16.1 What a Box Is

A box is a **top-level operand**: a direct operand of the root boolean chain (implicit AND from whitespace, or an explicit `AND`/`OR`), with a run of bare terms merged into one. Explicit operators and the whitespace between operands are in no box. `collectBoxes(ast, text)` (exported, with the `Box` type) lists them in document order.

A box has a **frame** and a **value region**. The frame is everything that is not the value: the × (which is not text), a negation prefix, the field name with its colon, and the parens of a group. The value region is the editable part. The caret never rests in the frame, the frame is never deleted in part, and a field name is not editable in place: to change it, remove the box and add another.

| Top-level operand | Frame | Value region | Notes |
|---|---|---|---|
| `status:active`, `name:"jon smith"~2` | `status:` | `active`, `"jon smith"~2` | quotes and modifiers belong to the value |
| `price:>=30` | `price:` | `>=30` | the comparison operator is typed as part of the value |
| `status:(active lead)` | `status:` `⟨(⟩` … `⟨)⟩` | `active lead` | the parens are in the text, not shown: `[status: active lead]` |
| `status:(a b)^2`, `(a b)^2` | `status:` / none | `(a b)^2` | a group whose `)` carries a modifier keeps its parens in view, in the value |
| `created:[2024 TO 2025]` | `created:` | `[2024 TO 2025]` | |
| `status:` with nothing typed, `status:()` | `status:` | empty | stays when the caret leaves it; removed when the search is submitted (§16.10) |
| `-status:active`, `NOT status:active` | `-` `status:` | `active` | a prefix joins the frame of a filter or a group; on a bare term it is part of the term |
| `free words here`, `"a phrase" more` | none | the run | one box for a run of bare terms |
| `(a -b x:y)` | `⟨(⟩` … `⟨)⟩` | `a -b x:y` | one box without a label |
| `#saved`, `!history`, `/re/` | none | the whole thing | |
| `status:(a b`, `(a b` | `status:` / none | `(a b` | a `(` with no `)` yet stays in the value, in view, so it can be seen and closed |
| a stray `)`, a dangling `AND` | | | no box: text the parser reports without a node stays as it is, with its squiggle |

Any text renders. Nothing is rejected or rewritten when a value arrives: `status:active OR status:lead` is `[status: active] OR [status: lead]`, and `status:(active OR)` is `[status: active OR]` with the squiggle on `OR`.

- **Tests:** `collectBoxes.test.ts` → "collectBoxes" suite (26), among them "makes one box per top-level operand, in document order", "leaves explicit operators and whitespace outside the boxes", "puts the label and colon in the frame and the value, quotes and modifiers in the value region", "keeps a comparison operator in the value region", "hides the parens of a field group", "keeps the parens visible, and in the value, when the group carries a modifier", "keeps the paren of an unclosed group in the value, and does not take a nested group’s paren for its own", "hides the closing paren of a group that ends in an operator", "puts a negation prefix in the frame of a filter or group", "merges a run of bare terms into one box, prefixes, phrases and modifiers included", "leaves text the parser dropped (a stray paren, a dangling operator) unboxed", "never overlaps boxes and keeps every value region and hidden paren inside its box"; `SimpleMode.browser.test.tsx` → "wraps each top-level operand in a box and leaves the text as it is"

### 16.2 Rendering

A box has no border. Its frame carries the look:

- **The ×** is a round badge with the cross cut out of it, at the left of the box. It is an empty, non-editable element placed in the box's left padding, out of the text flow, so the text gains no character and the badge is never left alone at the end of a line. Its shape is a CSS mask over `currentColor`, so its `color` recolours it.
- **The label** is the field name and colon, bold and muted. A negation prefix has the same look.
- **The value** is plain text in the usual colours, with paren matching, squiggles and suggestions as in the editor.
- **Hidden parens** are rendered at no width and are not editable, so a group's value reads as a run of words.
- **The active box** is the one the caret is in: its label and × take `colors.boxActive`. The × also takes that colour under the pointer.
- **A box selected as a whole** (§16.5) shows a tinted pill, `colors.boxSelected`. The selection on its value is real, so copy and typing act on it, but the browser's own highlight is not painted inside the pill. A value selected as text shows the ordinary highlight and no pill.
- **The word being typed** at the end of the text, a single bare term with the caret in it or a group whose `(` is not closed yet, is the **open box**: it is drawn without its × until the caret leaves it (a space, Enter, Tab, an arrow, a click elsewhere, a blur). It is text, not a box yet (§16.5, §16.7).
- A box is `display: inline`: a long one flows across lines like text, and the editor is the same height with and without boxes.
- A squiggle is measured on the text, so an error that starts a box underlines the field name and not the ×.

Colours: `colors.boxLabel`, `boxRemove`, `boxActive`, `boxSelected`. Classes for a stylesheet: `ei-box`, `ei-box--active`, `ei-box--selected`, `ei-box--open`, `ei-box__remove`, `ei-box__label`, `ei-box__value`, `ei-box__paren`. The × and the label are coloured by an inline `color`, so a stylesheet rule on them needs `!important`:

```css
.ei-box__remove:hover { color: crimson !important; }
.ei-box--active > .ei-box__remove,
.ei-box--active > .ei-box__label { color: teal !important; }
```

- **Tests:** `SimpleMode.browser.test.tsx` → "simple mode: rendering" (4): "shows a group’s parens at no width, and keeps them when the group has a boost", "does not change the height of the input, and renders no boxes in editor mode", "marks the box the caret is in"; "simple mode: the × and its colour" (5): "is a disc in its CSS colour, with the cross cut out of it", "takes the active colour, as the label does, in the box the caret is in", "darkens to the active colour under the pointer, and the label does not", "the hover colour is the input’s own colors.boxActive", "a stylesheet recolours it on hover, and with the label in the active box"; "simple mode: the selected box" (2): "shows the pill alone: the selection on its value paints no highlight of its own", "a value selected as text keeps the browser’s own highlight"; "simple mode: squiggles": "an error on a field name underlines the name and not the box’s ×"; `SimpleModeTyping.browser.test.tsx` → "has no × while the caret is in it, and gets one when the caret leaves or the input blurs", "only the open word moves when its × goes: the boxes before it stay put"

### 16.3 Where the Caret and a Selection May Be

Every caret move is **snapped**: a caret that lands in a frame goes to the nearer edge of that box's value region. The position just before a label and the one just after a hidden `)` count as frame, since typing there would join onto the frame. Snapping follows the browser's `selectionchange`, so a caret set through the API is snapped too.

A selection is one of two things:

- **Inside one value.** A selection that touches a single box is cut back to its value: `sta[tus:act]ive` becomes `status:[act]ive`. The whitespace beside the box counts as the box, so a drag that overshoots the value's end stays in the value. A selection that lies wholly in a frame (a double-clicked label) becomes the value.
- **Whole boxes.** A mouse selection across boxes grows to whole boxes when the button is released: `st[atus:active name:j]on` becomes `[status:active name:jon]`. That is what Backspace, Delete, typing, cut, paste and copy then act on. Free text it ends in (an `OR`) is taken as selected. The end that was being moved stays the moving end.

A press is snapped at its release, by the release itself and not by the `click` that usually follows it. No click comes when the press ends outside the input, or when the content was rebuilt under the press, which happens a frame after the press that gives the input focus. A press that is cancelled is snapped too: a long press on a touch screen ends in `pointercancel`, having selected a word by then.

**Everything selected** is left alone when it was not made by a press: Ctrl+A (§16.5), the browser's own Select all, and a selection set through the API. In an input with one box it is that box with its label, not the box's value again.

A selection across boxes set through the API is left as it was set, and a key on it still acts on whole boxes.

- **Tests:** `boxKeys.test.ts` → "snapping" suite (8): "moves a caret in a frame to the nearer edge of the value region", "leaves a caret in a value region or in free text where it is", "clamps a selection inside one box to its value region", "turns a selection wholly in a frame (a double-clicked label) into the value", "clamps a selection that takes the whitespace beside its one box along (a drag that overshoots)", "leaves a selection across boxes alone", "leaves alone a selection that takes free text along with its one box, or no box at all"; "coversAll: a select all" suite (2); "widening and removal" → "widens a selection to whole framed boxes it partly covers", "leaves a selection inside one value region as it is"; `SimpleMode.browser.test.tsx` → "simple mode: the caret stays out of frames" (4): "a click on a label puts the caret at the value’s start", "typing after a click on a label goes into the value", "a selection set into a frame is moved to the value", "a triple-click on a box selects its value region"; `SimpleModePointer.browser.test.tsx` → "simple mode: the pointer released" (9): "a click on a label of an input without focus puts the caret in the value", "the list after that click is the value’s, not the field name’s", "a drag that gives the input focus is snapped when it is released", "a drag released outside the input is snapped", "a drag across boxes takes whole boxes when it is released", "and keeps its direction, so Shift+Arrow goes on from where it was released", "free text it ends in is taken as selected", "a drag from a value past the end of its box stays in the value", "a drag inside one box is the value’s part of it, as before"; "everything selected other than by a press stays selected in a one-box input (the browser’s Select all, the API)"

### 16.4 Mouse

| Action | Result |
|---|---|
| Click in a value | the caret there; ordinary text editing |
| Click the label, a prefix or a hidden paren | the caret at the value's start |
| Click the × | the box is removed (§16.6): one `onChange`, one undo entry, the list closes |
| Double-click in a value | the editor's word selection (§5.3), within the value |
| Double-click on the frame | the value is selected |
| Triple-click | the value region; the editor's clause selection (§5.3.1) is not used |
| Drag | §16.3: the value's part inside one box, whole boxes across several |
| Click to the right of or below the last box | the end of the text, where the next filter is typed; a space is added when the text does not end with one (§16.10) |
| Click between two boxes | the caret goes to the nearer value edge: the one space between boxes has no caret position of its own |

- **Tests:** `SimpleMode.browser.test.tsx` → "a click on a box’s × removes the box in one change", "a triple-click on a box selects its value region"; `SimpleModeKeys.browser.test.tsx` → "a click past the last box goes to the end of the text, adding the space to type after", and the suites of §16.3

### 16.5 Arrow Keys, Home, End and Ctrl+A

The edges of a value region are a box's boundaries; the keys skip the frames and the space between boxes, so boxes behave as big characters.

**Left and Right walk one line of stops, and each undoes the other.** The stops are the caret positions in each value and, before each value, its box selected as a whole: `a:1|` → `⟦b: 2⟧` → `b:|2`, and back the same way. Free text between boxes (an `OR`) adds its own caret positions.

| Situation | Result |
|---|---|
| Left, caret at a value's start | the box is selected as a whole (the pill; the selection is its value) |
| Left, a box is selected | the caret at the previous box's value end, or at the end of free text between them; nothing on the first box |
| Right, caret at a value's end | the next box is selected; free text in between is stopped at first |
| Right, a box is selected | the caret at that box's value start |
| Right, caret at the last box's value end | the end of the text, a space added when there is none (§16.10) |
| A box with an empty value | stepped over: it has no selected stop |
| The word being typed (the open box) | no selected stop: Left at its start goes to the previous box's value end, and Right from there comes back as a caret at its start. Free text of more than one word, or a word that is not at the end, is a box and has the stop |
| Left / Right elsewhere | the browser's, a character at a time |
| Home / End, caret in a value | the value's start / end (with Shift, selecting to it); the browser's outside a box. While the dropdown is open, `homeEndKeys` takes them first |
| Ctrl+A, caret in a value | the value, then everything on the second press. `features.smartSelectAll` is not read |

**Shift+Left and Shift+Right** are the browser's inside a value, a character at a time, as far as the value's edge. Past that they take boxes:

- With the moving end at the value's edge, the box is selected as a whole.
- From a selected box, the box before it (Shift+Left) or after it (Shift+Right) is taken too: `[a:1 status:active]`.
- With several boxes selected, the end that was moved last takes one more box or gives one up; with one left, it is that box selected as a whole. A selection the mouse left across boxes moves the same way.
- Free text between boxes is crossed a character at a time, the space beside a box skipped. A box with an empty value has no stop of its own: its neighbour is taken with it.
- The word being typed is text: nothing happens at its edges, and it is not taken along from the boxes. From the empty end of the text, Shift+Left takes the last box.
- At the first and the last box nothing happens.

- **Tests:** `boxKeys.test.ts` → "boxKeyAction: arrows" suite (13): "Left at a value start selects the box; Left again goes to the previous box’s value end", "Right at a value end selects the next box; Right again puts the caret at its value start", "the selected box is one stop between two values, the same in both directions", "steps over a box with an empty value without selecting it", "the word being typed at the end has no stop where it is selected as a whole", "free text that is a box keeps that stop: more than one word, or not at the end", "stops in free text between boxes when there is any", "Right past the last box goes to the end of the text, adding the space to type after", "Home and End go to the edges of the value region"; "boxKeyAction: Left undoes Right" suite (a walk over several queries, "stops at each box selected as a whole, once, on the way", "walks straight into and out of the word being typed"); "boxKeyAction: Shift+Arrow" suite (11): "is the browser's inside a value, as far as its edge", "at the value's edge selects the box as a whole", "then takes a box more at each press", "and gives one up when the moving end comes back, down to one box as a whole", "stops where there is nothing more to take", "moves a selection the mouse left across boxes by boxes too, whatever it half covers", "crosses free text between boxes a character at a time", "from free text takes the box beside it, the space between them skipped", "a box with an empty value has no stop of its own: its neighbour is taken with it", "the word being typed is text: it is not taken, and nothing is taken from it", "never leaves half a frame selected, always moves, and ends"; "boxKeyAction: Ctrl+A" suite (2); `SimpleModeKeys.browser.test.tsx` → "simple mode: arrows" (10): "Left at a value’s start selects the box, then goes to the previous box’s value end", "Right at a value’s end selects the next box, then puts the caret at its value’s start", "Left retraces Right stop for stop across a whole query, never resting in a frame", "Shift+Arrow selects in the value, then the box as a whole, then a box more at each press", "Shift+Left from where the next filter is typed takes the last box", "Shift+Arrow crosses an operator between boxes a character at a time", "Home and End go to the value’s edges", "Ctrl+A selects the value, then everything", "with one box too: everything stays selected, label and all", "Backspace on everything selected in a one-box input removes the box"; `SimpleModeTyping.browser.test.tsx` → "is never selected as a whole: Left at its start changes nothing, and it does not move", "is entered and left as text: the arrows go straight between it and the box before", "free text of more than one word is a box, selected as a whole with its ×"

### 16.6 Removing Boxes, Typing Over Them, Cut and Paste

**A removal** deletes the box's text, frame included, with one adjacent run of whitespace: the run after it, or the run before it for the last box. Operators around it are left to the user: removing `b:2` from `a:1 OR b:2` leaves `a:1 OR `. It is one `onChange` and one undo entry.

| Situation | Result |
|---|---|
| Click the × | the box is removed; the caret goes to where the box was |
| Backspace, caret at a value's start | the box is removed; the caret goes to the previous box's value end |
| Backspace, caret at the start of a box without a frame, after another box (`[a: 1] \|free words`) | the caret goes to the previous box's value end; nothing is deleted |
| Backspace, caret in free text right after a box (`[a: 1] \|`) | the browser's: the space goes and the caret is at the value's end |
| Delete, caret at a value's end | the next box is removed; a hidden `)` ahead is never taken |
| Backspace / Delete, a box is selected as a whole | the box is removed |
| Backspace / Delete, a value is selected as text | the browser's: the value is emptied and the frame stays, `[status: ]`. Backspace again, now at the value's start, removes the box |
| Backspace / Delete, a selection across boxes | the whole boxes it covers are removed |
| Typing, a box is selected | the text replaces the value; the frame stays |
| Typing, a selection across boxes | the whole boxes it covers are replaced by the character. It is an edit of the mode's own: the browser's replacement keeps a hidden paren the selection ends in |
| Cut, a selection across boxes | the whole boxes are copied, then removed as Backspace removes them: `a:[1 status:act]ive b:2` puts `a:1 status:active` on the clipboard and leaves `b:2` |
| Paste, a selection across boxes | the whole boxes are replaced by the pasted text (after an async `interceptPaste`, when its text arrives) |
| Cut, copy or paste, the selection in one value | the editor's: the selected text alone. A box selected as a whole is its value selected, so a cut empties the value and leaves the frame |

Backspace, Delete and typing inside a value are the browser's.

- **Tests:** `boxKeys.test.ts` → "boxKeyAction: Backspace and Delete" suite (7): "Backspace at a value start removes the box and goes to the previous box’s value end", "Backspace at the start of free text after a box goes back into the box, deleting nothing", "Backspace and Delete remove a box selected as a whole", "Backspace and Delete on a value selected as text are native: the frame stays", "Delete at a value end removes the next box", "Delete at the end of the last box never takes the hidden paren", "removes whole boxes when a selection spans a frame"; "widening and removal" → "removes the whitespace after a removed box, or before it at the end of the text", "leaves operators around a removal to the user"; "typing over a selection that spans a frame replaces whole boxes"; "text put in over a selection" suite (2); `SimpleMode.browser.test.tsx` → "simple mode: removing boxes" (6): "Backspace at a value’s start removes the box in one change and one undo step", "Backspace on a value selected as text empties it and keeps the frame", "Delete at a value’s end removes the next box and never the hidden paren", "a click on a box’s × removes the box in one change", "typing over a selection that spans boxes replaces whole boxes", "Backspace on a selection that spans boxes removes whole boxes"; "simple mode: cut and paste" (7): "a cut on a selection that spans boxes takes the whole boxes, as Backspace does", "a paste over a selection that spans boxes replaces the whole boxes, as typing does", "what was cut comes back whole when pasted at the end of the text", "a cut of everything empties the input", "inside one value both act on the selection as it is", "a cut on a box selected as a whole takes its value and leaves the frame", "a copy takes the text as it is selected, and changes nothing"

### 16.7 Typing: the Space and the Word Being Typed

**A space typed in a filter's single value wraps the value in parens first**, so the next word stays in the field: `status:act|ive` becomes `status:(act |ive)`, shown as `[status: act ive]`. A box's value is then always "in parens" from the user's side, and typing never leaves a box: Tab, Right, Enter, a click past the box or a value taken from the list does (§16.8, §16.9). The space is the browser's own inside quotes, after a backslash, in a group, a range or a comparison, and in free text.

So `status:active OR`, typed straight through, is `status:(active OR)`: the operator is in the box, with its error until the next word is typed. An operator between two boxes is typed after leaving the box.

**The word being typed** at the end of the text is the open box (§16.2). A space after it makes it a box, and a second word typed after that space is typed inside that box, since a run of bare terms is one box. A `(` typed to start a group stays in view with its contents until its `)` is typed; then the group is a box with both parens hidden.

To add a boost to a group, type the parens inside the value: `[status: (a b)^3]`.

- **Tests:** `boxKeys.test.ts` → "boxKeyAction: typing" suite (4): "a space in a single value wraps the value in parens first", "a space is native inside quotes, after a backslash, in a group, a range, a comparison or free text", "leaves other keys and modified keys alone"; `SimpleModeTyping.browser.test.tsx` → "a space in a single value wraps it in hidden parens", "an operator typed at the end of a wrapped value keeps the closing paren hidden"; "simple mode: free text being typed at the end" (14): "a space makes it a box, and a second word is typed inside that box", "a paren typed to start a group stays in view, and the group is a box once it is closed", "an unclosed group after a box is text too, and gets its × when the caret leaves it", "a field’s group shows its unclosed paren in the value"

### 16.8 Tab, Enter and Focus

**Tab** is the mode's own and needs no `features.valueNavigation`:

- It selects the next box's value region as text; a landing opens that field's full list with nothing highlighted (as §14.3). An empty value is landed on as a caret.
- After the last box the caret goes to the end of the text, a space added when there is none (§16.10). From there, and from an empty input, focus leaves: Tab is never held at the end.
- **Shift+Tab** selects the previous box's value region; from the first box focus leaves backwards.
- With the caret in the word being typed at the end and no suggestion highlighted, `boxes.tabOnText` decides: `'box'` (default) leaves the word as a box and moves the caret on to the end of the text; `'field'` makes the word a field name, `word:`, with the caret in its empty value. `'field'` takes a last word without syntax characters; anything else is handled as `'box'`.
- With the dropdown open, a highlighted suggestion is taken first (§16.9), and `onTab` still overrides Tab entirely.

**Enter** accepts a highlighted suggestion; otherwise it searches. First the caret goes to the end of the text from wherever it is, a space added when there is none: what the caret was in is left as a box. That is one `onChange` when the space is added, then `onSearch` with the same text, normalised (§16.10); no list opens.

**Focus** arriving by Tab selects the first box's value; by Shift+Tab or `api.focus()` the caret goes to the end of the text; by the mouse it goes where clicked, snapped. `features.selectAllOnTabFocus` is not read. Focus never edits the text: with no space at the end, the caret is at the last box's value end.

- **Tests:** `boxKeys.test.ts` → "boxKeyAction: Tab" suite (10): "walks the value regions, then the end of the text, then leaves", "adds the space to type after when the text ends with a box", "lands on an empty value as a caret", "Shift+Tab walks back and leaves from the first box", "leaves at once from an empty input", "on free text being typed at the end, moves on to the end of the text; from an empty end it leaves", "tabOnText: field makes the word being typed a field with an empty value", "tabOnText: field leaves other text as a box", "is never held at the end of the text"; "commitAction: Enter sends the caret to the end of the text" suite (3); `SimpleModeKeys.browser.test.tsx` → "simple mode: Tab and focus" (5): "Tab walks the value regions, then the end of the text, then leaves", "Shift+Tab walks back and leaves from the first box", "focus by Tab selects the first box’s value", "focus by Shift+Tab and by api.focus() puts the caret at the end"; `SimpleModeTyping.browser.test.tsx` → "Enter makes it a box, moves the caret on, and submits", "Enter in a filter’s value submits and sends the caret to the end of the text", "Enter from a filter leaves free text at the end as a box and puts the caret after it", "Tab makes it a box and moves on; from the empty end Tab leaves", "boxes.tabOnText: field makes it a field with the caret in its empty value"

### 16.9 Suggestions

The dropdown works as in the editor: field names and bare values in free text, the field's values after `status:`. Two things differ.

**Nothing is highlighted where the next filter is typed.** With the caret at the end of the text and nothing being typed there (after the last whitespace, or in an empty input), the list opens with no row highlighted, whatever `dropdown.autoSelect` says, a function included. So Tab leaves the input and Enter searches the text as it is. Down highlights a row as always, and the first character typed brings the setting back. The caret in an empty value (`status:|`) is not such a place.

**A value taken from the list is done with.** Accepting a value, a saved search or a history entry sends the caret to the end of the text:

- By Tab, a click on the row, Enter (which then searches) and `api.acceptSuggestion()` alike. A field name is taken where it is, the caret going into its empty value, and so is an operator.
- It is the accept's own edit: one `onChange` and one undo entry, the space to type after added when there is none, whatever `trailingSpaceOnAccept` says. When the value was already typed in full and the text ends with a space, only the caret moves.
- The box left is normalised (§16.10), which can be a second change. The list then opens for the end of the text.
- From inside a group too: taking `active` in `status:(acti OR lead)` leaves the box.
- A date picked from the calendar is a value taken: the caret goes to the end in the pick's own edit.
- An `onAcceptSuggestion` handler that makes the edit itself places the caret itself.
- **Shift+Tab** with a suggestion highlighted takes nothing and walks back (the editor accepts on Shift+Tab). Tab on a hint walks on to the next box.

- **Tests:** `SimpleModeSuggestions.browser.test.tsx` → "simple mode: taking a suggestion" (19): "Tab takes a highlighted value and sends the caret to the end of the text, in one change", "Tab on a value already typed in full goes to the end too, changing nothing", "a value taken inside a group leaves the box as well", "a click on a row does the same", "Enter takes it, goes to the end and submits, in one change", "the box left loses the parens it no longer needs, and the list opens for the next filter", "a field name is taken where it is: the caret stays in its empty value", "a date picked from the calendar goes to the end of the text too, in one change", "the same date picked over itself only moves the caret", "Shift+Tab takes nothing: what was typed stays, and it walks back", "Tab on a hint walks on to the next box"; "the list where the next filter is typed, with autoSelect: 'always'" (6): "has no row highlighted after a value is taken, so Tab leaves and takes nothing", "has none after Tab from the last box, and Enter searches the text as it is", "a row highlighted with Down is still taken by Tab", "typing there highlights as the setting says", "an empty input has none either: Tab goes through it", "the editor keeps its highlight there"; `boxKeys.test.ts` → "typingEnd: where a value taken from the list leaves the caret" (2), "atFreeEnd: the end of the text with nothing being typed there" (3)

### 16.10 The Edits Simple Mode Makes

`onChange`, `onSearch`, `getValue` and `getAST` carry the query text as always. The mode makes five edits of its own, each tied to something the user does, each one `onChange` and one undo entry:

1. **Wrap on space** (§16.7).
2. **Normalise.** Parens that group nothing are stripped again: when the caret leaves a box that was edited while it was in it (an untouched `status:(active)` is left alone), when the search is submitted, and when the mode goes back to `'editor'` (§16.11). So `status:(active )`, left by a space that no second word followed, becomes `status:active`. A query with a syntax error is left as it is. This is the exported `stripRedundantParens` (§16.14).
3. **The space to type after.** The end of the text is where the next filter goes, and a caret right after a box's last character is still in that box. Going to the end of the text (Tab or Right from the last box, a click past it, Enter, a value taken) adds a trailing space when there is none. Focus alone never adds it.
4. **Tab to a field**, with `boxes.tabOnText: 'field'`: Tab on the word being typed appends a colon (§16.8).
5. **Empty boxes go on submit.** A box with nothing in its value is removed when the search is submitted, by Enter or `api.submit()`: a filter never given a value (`status:`, `-status:`) and an emptied group (`status:()`, `()`). It is the same rewrite as the paren strip of 2, the removal is the ×'s (§16.6), and `onSearch` receives the text as it is left, which can be empty. Nothing removes such a box before that. A value with anything in it stays, `status:""` and `status:>` included.

On submit the editor takes the same text `onSearch` received, so `getValue()` equals it.

- **Tests:** `boxNormalise.test.ts` → "normalise" (2), "searchText: what a search goes out with" (6): "removes a filter that was never given a value, with the space after it", "at the end of the text it takes the space before it", "removes an emptied group, with a field or without", "leaves the operators around a removal to the user", "strips the redundant parens in the same rewrite", "keeps a value that has anything in it, and free text"; `SimpleModeTyping.browser.test.tsx` → "simple mode: wrap on space and normalising" (9): "strips the parens again when the caret leaves a box that did not need them", "leaves a box alone that was not edited", "submits the normalised query and the editor takes the same text", "a search removes a filter that was never given a value, and searches what is left", "removes it from the middle and an emptied group too, and from api.submit()", "leaving a box with no value does not remove it", "strips them when the mode goes back to editor"

### 16.11 Switching Modes (`boxes.toSimple`, `boxes.toEditor`)

Changing the `mode` prop on a mounted input re-renders the same text in the other view. Going back to `'editor'` first strips the parens the mode added and no longer needs (edit 2 of §16.10), one `onChange` if anything changed.

Two functions in `boxes`, each string in and string out, let the app rewrite the text at the switch:

| | Called when | Receives |
|---|---|---|
| `toSimple(query)` | `mode` goes from `'editor'` to `'simple'` | the editor's text |
| `toEditor(query)` | `mode` goes from `'simple'` to `'editor'` | the text with its redundant parens already stripped |

- Each is called once per switch. The result replaces the text as one undo entry and one `onChange`; the strip and `toEditor` together are one change. Returning the query as it came changes nothing.
- Neither is called at mount (an input that starts in simple mode shows its value as given), nor on `onChange` or `onSearch`: in each mode those carry that mode's text.
- A focused input gets the caret at the end of the rewritten text; a blurred one is not focused. Through the paren strip alone the caret keeps its place.
- No round trip is required: the component never checks that `toEditor(toSimple(q))` is `q`.

- **Tests:** `boxNormalise.test.ts` → "modeSwitchText" suite (8): "entering simple mode applies toSimple, with the caret at the end", "leaving simple mode applies toEditor", "gives toEditor the text with its redundant parens already stripped", "does not strip parens on the way into simple mode", "without the functions, leaving strips the parens and entering changes nothing", "keeps the caret’s place when toEditor returns what it was given", "is null when the functions return the text as it is", "calls each function once, and only its own direction"; `SimpleMode.browser.test.tsx` → "simple mode: boxes.toSimple and boxes.toEditor" (6): "toSimple rewrites the text when the mode goes to simple, as one change", "toEditor rewrites the text when the mode goes to editor, after the parens are stripped", "neither is called at mount, while typing or on submit", "a focused input gets the caret at the end, and one undo step takes the rewrite back", "a function that returns the text as it came changes nothing", "a round trip through both modes gives the text back"

### 16.12 Touch and On-Screen Keyboards

Phones are supported on a best-effort basis. It was checked on Android (Chrome with Gboard); iOS has not been tested.

- Taps behave as clicks (§16.4), the tap that gives the input focus included. A tap on a × removes the box; when the input had no focus it also gives it focus.
- The bar and the sheet (§10.6) take a chip or a row as the dropdown takes a row (§16.9). "Saved searches" and "History" in the actions menu put their `#` and `!` at the end of the text, not at the caret, where they would split a box.
- **An on-screen keyboard's `keydown` names no key** for a character, or for Backspace over a selection (the key is `Unidentified`). The rules for a typed character, Backspace and Delete are therefore also applied from `beforeinput`, which says what is about to happen and can be stopped: a space wraps the value (§16.7), and a character, a word put in whole (the keyboard's own suggestion) or a Backspace over a selection across boxes takes whole boxes (§16.6). A composition is left alone. A hardware key that a rule took at `keydown` never gets there.
- Backspace with a plain caret and the keyboard's Search key arrive as named keys, so §16.6 and §16.8 apply as they are.
- **A long press on a label** selects the label's word and ends in `pointercancel`; the selection is snapped then, and becomes the value (§16.3).
- There are no arrow keys, no Tab and no Shift on such a keyboard, so a box selected as a whole, Shift+Arrow, the Tab walk and `boxes.tabOnText` are out of reach. A box is left with the Search key or a tap past it, and removed with its × or Backspace.
- **Known limits:** the selection handles cannot leave a value. Dragging one gives the page nothing but `selectionchange`, the snap cuts the selection back to the value at each change, and a selection set by script ends the drag and removes the handles. A selection across boxes cannot be made by touch. Sliding along the space bar moves the caret out of a value forwards but not backwards.

- **Tests:** `SimpleModePointer.browser.test.tsx` → "simple mode: an on-screen keyboard and touch" (10): "a space wraps the value, as from a hardware keyboard", "a character over a selection across boxes replaces whole boxes", "so does a word put in whole, as from the keyboard’s own suggestions", "Backspace over a selection across boxes removes whole boxes", "typing and deleting inside a value are left to the keyboard", "a composition is left alone", "a long press on a label, which selects the label’s word, ends with the value selected", "a long press on a word in a value leaves the selection as the browser made it", "everything selected other than by a press stays selected in a one-box input (the browser’s Select all, the API)", "“Saved searches” in the bar’s menu puts its # at the end of the text, not in the value the caret is in". Checked by hand on an Android emulator (DEVICE-TESTING.md).

### 16.13 Editor Features in Simple Mode

Everything below the text (lexing, parsing, validation, suggestions, undo, the API, the callbacks) is the editor's, untouched. On a keystroke the order is as before: `onKeyDown` first (a `preventDefault` skips everything), then the dropdown while it is open, then the box rules, then the editor's own handling.

| Feature | In simple mode |
|---|---|
| `features.smartSelectAll` | not read: Ctrl+A is the value, then everything (§16.5) |
| `features.valueNavigation` | not read: Tab walks the boxes' value regions (§16.8). A value region is everything editable, modifiers included, where the editor's value stop is the value text alone |
| `features.selectAllOnTabFocus` | not read: focus lands as §16.8 says |
| `features.expandSelection` (Alt+Shift+Arrow) | off |
| `features.formatQuery` (Alt+Shift+F) | off |
| `features.clauseNavigation` (Ctrl+Alt+Arrow) | works; a landing on a clause start is a frame position, so it is snapped to the value's start |
| Selection wrapping with `"`, `(`, `[`, and `features.wildcardWrap` | on a selection inside a value; over a selection across boxes the character replaces the boxes like any typing |
| `features.multiline` | as in the editor: a newline inside a value is text |
| `dropdown.autoSelect` | not read at the end of the text with nothing being typed (§16.9) |
| `trailingSpaceOnAccept: false` | does not stop the space after a value taken, which is the space to type after (§16.10) |
| Triple-click clause selection (§5.3.1) | replaced: the value region (§16.4) |
| `plainModeLength` | plain mode shows the raw text, parens and all |
| `api.getSelection` | the real offsets, hidden parens included |

### 16.14 Utilities

`stripRedundantParens(query)` (exported; pure, string in and string out) removes parens that group nothing. It is what simple mode's normaliser applies, and can be called on its own where the same text is wanted elsewhere.

| Input | Output | |
|---|---|---|
| `status:(active)`, `status:("a phrase")` | `status:active`, `status:"a phrase"` | a group of one term |
| `status:(active )` | `status:active` | whitespace just inside goes with the parens |
| `status:((a b))`, `((a b))` | `status:(a b)`, `(a b)` | doubled parens |
| `status:((a b)^3)` | `status:(a b)^3` | the inner group's boost moves out with it |
| `(a)`, `(x:1)` | `a`, `x:1` | a plain group of one operand |
| `(a b)`, `status:(a b)`, `status:(a OR b)` | unchanged | grouping that means something |
| `status:(-a)`, `status:()`, `()` | unchanged | negation inside a field group; an empty group |
| a query with a syntax error | unchanged | |

`collectBoxes(ast, text)` (exported, with the `Box` and `BoxKind` types) lists the boxes of a query (§16.1). It is there for debugging and demos; `onChange` does not carry it.

- **Tests:** `stripRedundantParens.test.ts` → "stripRedundantParens" suite (10): "unwraps a field group of one term", "takes the whitespace just inside the parens with them", "removes doubled parens, keeping the inner group and its boost", "unwraps a plain group of one operand", "keeps grouping that means something", "keeps an empty group", "keeps a group that carries a boost", "never joins the contents onto a neighbour", "returns a query with a syntax error unchanged", "returns a query without parens, or an empty one, unchanged"; `publicExports.test.ts`
