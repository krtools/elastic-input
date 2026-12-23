# ElasticInput — Glossary

Common terminology for discussing the ElasticInput component. Use these terms for unambiguous communication.

---

## Input & Text

| Term | Meaning | Example |
|------|---------|---------|
| **query** | The entire raw text in the input field | `status:active AND name:"John"` |
| **token** | A single lexer output with type and offsets | `FIELD_NAME("status", 0, 6)` |
| **partial** | The text the user is currently typing at the cursor position — the incomplete fragment within one token, not the whole query | In `status:act|ive`, partial is `act`; in `status:|`, partial is `""` (empty) |

## Query Structure

| Term | Meaning | Example |
|------|---------|---------|
| **field** | The left-hand side of a `field:value` pair | `status` in `status:active` |
| **value** | The right-hand side of a `field:value` pair | `active` in `status:active` |
| **bare term** | A word not attached to any field | `hello` in `hello AND status:active` |
| **field group** | A field followed by a parenthesized expression | `status:(active OR inactive)` |
| **range** | A bracketed min/max expression | `[10 TO 100]`, `{now-7d TO now}` |
| **bound** | One side of a range expression | `10` is the lower bound, `100` is the upper bound |
| **modifier** | A suffix on a value: fuzzy (`~N`), proximity (`~N` on quoted), boost (`^N`) | `john~2`, `"quick fox"~5`, `title^3` |
| **prefix op** | A `-` or `+` before a term | `-status:active` |

## AST Nodes

| Term | Meaning |
|------|---------|
| **FieldValue** | A `field:value` pair |
| **FieldGroup** | A `field:(expression)` construct |
| **BareTerm** | An unfielded word or phrase |
| **BooleanExpr** | An AND/OR combining two nodes |
| **Not** | A negation (from `NOT` keyword or `-` prefix) |
| **Group** | A parenthesized sub-expression |
| **Range** | A `[min TO max]` or `{min TO max}` expression |
| **Regex** | A `/pattern/` expression |

## UI Components

| Term | Meaning |
|------|---------|
| **dropdown** | The autocomplete suggestion list that appears below the input |
| **bar** | Sheet presentation: the row under the input box while focused — floating flush against it, or a second row inside it with `barPlacement: 'inline'` — with a status/count button and the suggestions as chips (`.ei-bar`) |
| **sheet** | Sheet presentation: the bottom sheet the bar's button opens, holding the full suggestion list or the date picker (`.ei-sheet`) |
| **actions menu** | Sheet presentation: the short list the bar's ⋯ button opens in the sheet — Saved searches, History, Clear and the consumer's `barActions` (`.ei-action`) |
| **suggestion** | A single item in the dropdown |
| **hint** | A dropdown item that is information, not a pick: a type placeholder such as "Enter a number" or a `renderFieldHint` hint (Enter submits the query as typed, Tab exits the value), or the `#saved-search` / `!history` trigger (accepting it inserts the character) |
| **selected index** | Which dropdown item is highlighted for keyboard accept (Enter/Tab). `-1` means nothing selected. |
| **date picker** | The calendar popup for date-type fields: mode toggle + calendar + presets (internal `DateRangePicker`) |
| **calendar** | The pure, fully-controlled date grid (exported `Calendar`): Dates in/out, no toggle/presets/serialization |
| **squiggly** | The wavy underline indicating a validation error or warning |
| **external error** | A validation error supplied by the consumer through `api.setValidationErrors` (`type: 'EXTERNAL'`), e.g. from a backend; shown immediately and dropped at the next text change |
| **cursor context** | What the cursor is "in" — determines dropdown behavior: `FIELD_NAME`, `FIELD_VALUE`, `OPERATOR`, `RANGE`, `SAVED_SEARCH`, `HISTORY_REF`, or `EMPTY` |
| **caret** / **cursor** | The text insertion point in the input |
| **surround** | Auto-wrapping a text selection with matching delimiters when the user types `(`, `[`, or `"` — e.g. selecting `foo` and pressing `(` produces `(foo)` |
| **slot** | The `prefix`/`suffix` regions inside the input box, before/after the editor. Rendered as flex siblings of the editor — layout reserves their space automatically |
| **status** | The live `InputStatus` object passed to slot render props: `value`, `ast`, `errors`, `isValid`, `isLoading`, `isOpen`, `isFocused` |
| **editor wrap** | The `position: relative` div around the editor that hosts the placeholder and squigglies; its coordinate space matches the editor's border box |
| **internal focus move** | Focus moving between parts of the component (editor ↔ slot content ↔ portals). Not a blur: the dropdown stays open and `onFocus`/`onBlur` don't fire |
| **inert suggestion** | A non-acceptable dropdown item: the "Searching..." spinner, a fetch error, or a no-results message. Renders in the list and can be highlighted, but Enter/Tab/click never accept it (its `text` is empty — accepting would wipe the typed partial). See `isInertSuggestion` / `isAcceptableSuggestion` |

## Pipeline Stages

| Term | Meaning |
|------|---------|
| **lexer** | Converts raw text into tokens |
| **parser** | Converts tokens into an AST |
| **validator** | Checks the AST for semantic errors (unknown fields, type mismatches) |
| **highlighter** | Converts tokens into colored HTML spans |
| **clause** | An operand of a boolean expression at its own level — a field:value, a `(…)` group, a `NOT …`, a field group, a range, a bare term — as clause navigation, triple-click and expand-selection see it (`getClauseRangeAtOffset`) |
| **word** | A run of characters that are neither whitespace nor query syntax, as double-click selection sees it (`getWordRangeAt`): "status:active" is two words |
| **value stop** | One of the query's values as Tab navigation sees it (`collectValueStops`, §14): a field's value, a bare term (or a run of them), the contents of `field:(…)`, a range bound, a `#`/`!` reference, a regex pattern — never a clause or a field name. Carries `inner` (the value text) and `outer` (with its quotes, parens, brackets and modifiers) |
| **end stop** | The end of the text as a Tab stop (`valueNavigation.end`, §14.5): the caret after the last whitespace, where the next term is typed. Tab adds the space when it is missing |
| **range drag** |
 The drag that extends a double- or triple-click selection by words or clauses (`startRangeDrag`): the clicked unit stays selected and the selection grows to the unit under the pointer |
| **active clause** (filter clause) | The innermost *filter* the caret is in — a field:value, a `field:(…)` group with its bare terms, a range, a top-level bare term — never the enclosing `(…)` group; its spans carry `ei-clause--active` (and `classNames.activeClause`) for a stylesheet to style (§9.5.7) |
| **autocomplete engine** | Generates suggestions based on cursor context |

## Simple Mode

Terms for `mode: 'simple'`, where the query shows as boxes (BEHAVIORS §16). Three different things are called a mode: this `mode` prop (`'editor'` or `'simple'`), `dropdown.mode`, and plain mode (`plainModeLength`).

| Term | Meaning |
|------|---------|
| **editor mode** | `mode: 'editor'`, the default: the query as text, as everywhere else in this glossary |
| **simple mode** | `mode: 'simple'`: the same text shown as a row of boxes. The text is still the query; boxes are a view |
| **box** | A top-level operand of the query as simple mode shows it: a filter, a group, a run of bare terms, a `#`/`!` reference. Explicit operators and the whitespace between operands are in no box (`collectBoxes`) |
| **frame** | Everything in a box that is not its value: the ×, a negation prefix, the field name with its colon (the **label**), and a group's hidden parens. The caret never rests in it and it is never deleted in part |
| **value region** | The editable part of a box: the value with its quotes, modifiers and comparison operator; for a group, what is inside the parens |
| **hidden parens** | The parens of a group box: in the text, rendered at no width (`ei-box__paren`). A group with a boost keeps its parens in view |
| **active box** | The box the caret is in (`ei-box--active`) |
| **selected box** / **pill** | A box selected as a whole, by an arrow key or Shift+Arrow, as opposed to its value selected as text: it shows a tinted pill (`ei-box--selected`), and Backspace removes the box where it would only empty a selected value |
| **open box** | The word being typed at the end of the text (one bare term, or a group whose `(` is not closed yet) while the caret is in it: text, not a box yet, drawn without a × (`ei-box--open`) |
| **the end of the text** / **free end** | The caret after the last whitespace with nothing being typed there: where the next filter is typed. Going there adds the **space to type after** when the text does not end with one |
| **snap** | Moving a caret out of a frame to the nearer edge of the value region, and cutting a selection that touches one box back to its value |
| **removal** | Deleting a box whole, frame included, with one adjacent run of whitespace; operators around it are left to the user |
| **wrap on space** | A space typed in a filter's single value first wraps the value in parens, so the next word stays in the field: `status:active` → `status:(active lead)` |
| **normalise** | Stripping the parens a box no longer needs (`stripRedundantParens`): when the caret leaves an edited box, on submit, and when the mode goes back to editor |
