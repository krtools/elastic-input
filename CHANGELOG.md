# Changelog

## 0.29.0 — 2026-12-22

### Features

- **Simple mode** — `mode="simple"` shows the query as a row of boxes, one per top-level filter, each with a × and its field name as a label. The text is still the query: `value`, `onChange`, `onSearch` and the API are unchanged.
- **Boxes as big characters** — In simple mode the arrow keys select a box as a whole, Backspace removes it, Shift+Arrow takes more boxes, and Tab walks from value to value and then to the end of the text.
- **A value stays in its field** — A space typed in a filter's value wraps it in hidden parens, so `status:active lead` is `status:(active lead)`; the parens are stripped again when they group nothing.
- **`boxes` options** — `tabOnText` chooses what Tab does with a word typed at the end (a free-text box, or a field name), and `toSimple` / `toEditor` rewrite the query when `mode` changes.
- **`stripRedundantParens(query)`** — New export that removes parens that group nothing: `status:(active)` becomes `status:active`.
- **`collectBoxes(ast, text)`** — New export listing a query's boxes, with the `Box`, `BoxKind` and `BoxesConfig` types.
- **Box colours and classes** — `colors.boxLabel`, `boxRemove`, `boxActive` and `boxSelected`, and `ei-box`, `ei-box--active`, `ei-box--selected`, `ei-box--open`, `ei-box__remove`, `ei-box__label`, `ei-box__value`, `ei-box__paren`.

### Demo

- **Simple mode switch** — The options panel has a "Simple mode (boxes)" toggle, the `tabOnText` choice and an example rewrite on switch; `#mode=simple` starts in it.

## 0.28.2 — 2026-12-21

### Behavior Changes

- **With a `navigationDelay`, a caret move hides the list at once** — The list for the old caret used to stay up through the delay, where Enter accepted its highlighted row at the new caret and could replace the wrong text (`status:act`, Home, Enter gave `active `). The list for the new caret still appears after the delay.

### Fixes

- **The list no longer comes back after an accept** — Accepting a suggestion now cancels the value fetch still pending for the text before it, so its results cannot reopen the list after the accept or after Enter's search.
- **A caret move no longer lets a pending list open** — Moving the caret (arrow keys, Home, End, a click) while a value fetch is pending now cancels it where it was left running: with `open: 'input'` or `onNavigation: false` and a `loadingDelay`, during a `navigationDelay`, and when an `open` callback refuses the move. Its values used to open a list at the new caret, where Enter could replace the wrong text.
- **Up and Down are followed as caret moves** — With no list to take them, the component now reads the new caret, so the active filter mark follows and a pending fetch is dropped; they still open no list.

## 0.28.1 — 2026-12-21

### Behavior Changes

- **A custom `parseDate` decides alone** — A value the parser returns no date for is now an error, even in a built-in format such as `2024-01-15`; before, the built-in check ran as a fallback and a parser could only add formats. Date math (`now-7d`) is still valid without asking it. A parser must accept every format the app allows, including the `YYYY-MM-DD` the calendar inserts.
- **Built-in dates must exist** — `YYYY-MM-DD`, `YYYY/MM/DD`, `MM/DD/YYYY` and the date of an ISO 8601 date-time are checked as calendar values, so `23/33/2022`, `2022-13-45` and `2022-02-31` are flagged; they used to pass on their digit count.

### Features

- **Tab between values can stop at the end of the text** — With `valueNavigation: { end: true }`, Tab from the last value puts the caret at the end, adding the space the next term needs when it is missing; the next Tab leaves the input.

### Fixes

- **A `parseDate` that returns `undefined` no longer accepts everything** — Only a real `Date` counts as accepted; `undefined` and an Invalid Date used to pass, making every value on a date field valid.

### Demo

- **End-of-text Tab stop** — The Features group gains a toggle for the new `end` option.

## 0.28.0 — 2026-12-14

### Features

- **Tab between values** — With `features.valueNavigation`, Tab and Shift+Tab select the next and previous value (field values, bare terms, group contents, range bounds), open the field's full list with nothing highlighted, and leave the input at either end; `select: 'whole'` includes quotes, parens and modifiers, `contiguousTerms` treats adjacent bare terms as one value.
- **`FieldValue` nodes record where their value is** — `valueStart` and `valueEnd` give the value text's own offsets (inside quotes, before any `~` or `^` modifier), the way range bounds already do.
- **`getSuggestions` can ignore the partial** — `{ ignorePartial: true }` offers everything for the caret's token while keeping it as the replacement range, for a caller that has the token selected.
- **`dropdown.autoSelect` presets and callback** — Besides the booleans, `'input'` pre-highlights only when typing caused the update, `'never'` leaves it to the arrow keys, and a callback decides per update from the same context `open` gets.
- **`source` on the dropdown open context** — Says what exactly caused an update (typing, a click, the arrow keys, focus, an accept, Ctrl+Space, the API, the bar, loaded fields, a mode change), finer than `trigger`.

### Fixes

- **A parent re-render no longer undoes a keystroke** — The controlled `value` is applied only when the prop itself changes, so a re-render passing an older value cannot reset the editor and leave the caret a character back.
- **A keystroke right after a re-render is no longer dropped** — With an inline `colors` or a `fields` array of new objects, React 16–17 could repaint the editor from older state and erase the character just typed, or restore one just deleted.
- **An operator right before a group's `)` no longer breaks the group** — `(a OR)` reported a stray and a missing paren and pulled what followed into the group; it is now a closed group with "Missing search term after OR", as `a OR` gives at the end of the input.
- **The caret survives a blur in WebKit** — WebKit drops a blurred editor's selection and refocuses at the start; the editor now remembers it, so `getSelection()` and a scripted or keyboard focus behave as in Chromium and Firefox.
- **A blur right after accepting a suggestion keeps the list closed** — The list for the next position was shown a frame after the accept without checking the focus, so it could open on a blurred input.
- **Typing right after accepting a suggestion keeps its own list** — Text typed within a frame of the accept had its list replaced by the one for the text before it.
- **A selection made right after focusing is kept** — The focus recorded only the caret a frame later, so the ⋯ menu's `#` or `!` went beside a selection made in that frame instead of replacing it.
- **`field:*` is valid on date, number and boolean fields** — The lone `*` (the field has any value) was checked against the field's type, so `created:*` was flagged as not a valid date.
- **Value errors underline the value itself** — Custom-validator and type errors on a quoted or boosted value used to be placed by the value's length from the clause end, so `price:"abc"^2` underlined the wrong characters.

### Demo

- **A lone `*` is not a leading wildcard** — The demo's validator no longer warns about `field:*`.
- **Tab between values and auto-select presets** — The Features group gains a Tab-between-values select (off, values, whole values, contiguous terms as one), and the auto-select toggle becomes a select of the presets.

## 0.27.0 — 2026-11-03

### Features

- **Dragging after a double- or triple-click extends the selection** — The selection grows by whole words or clauses as the pointer moves, and a scrolling editor scrolls when the pointer is held past its edge, as the browser's own double-click drag does; the intercepted gesture used to end at the click.

### Fixes

- **Double-click word selection no longer depends on `caretRangeFromPoint`** — The pointer lookup uses the standard `caretPositionFromPoint` where it exists, so Firefox, which has only that method, selects the word instead of throwing.
- **Squiggles follow a scrolling editor** — In an editor with `inputMaxHeight`, the underlines move with the text as it scrolls and are clipped to the box; they used to stay put and be drawn beyond its edges.

### Demo

- **Max height option** — The Features group gains a max-height select (also `#maxHeight=80px|160px`), so a scrolling editor and a drag past its edge can be tried.

## 0.26.3 — 2026-11-02

### Fixes

- **Enter and Tab on a hint no longer split the value** — With a field's informational hint showing, Enter submits the query exactly as typed and Tab exits at the end of the value token, so a caret inside the value (`age:*|abc`) no longer gets a space inserted there.
- **Copy and cut put only the query text on the clipboard** — The browser's HTML flavour, which carried the syntax colours and the active clause's styles into Outlook or Word, is no longer written.

## 0.26.2 — 2026-10-30

### Fixes

- **Highlight and scroll move together** — The dropdown and the sheet scroll the highlighted row into view in the same commit that moves the highlight, so no frame between two key presses shows the highlight off screen.

### Performance

- **Suggestion rows re-render only when their highlight changes** — Each row is memoized, so moving the highlight re-renders two rows instead of the whole list (custom `renderType`, `renderHistoryItem` and `renderSavedSearchItem` callbacks need a stable identity to benefit).

## 0.26.1 — 2026-10-27

### Fixes

- **Active clause marks the filter, not the outer group** — Inside nested parentheses the mark lands on the innermost `field:value` or `field:(…)` group the caret is in; a caret on a group's parenthesis or on `NOT` marks nothing.

## 0.26.0 — 2026-10-26

### Features

- **Active clause highlighting** — The spans of the clause the caret is in carry `ei-clause--active` (plus `classNames.activeClause`) for a stylesheet to style, so a user can see which filter a value belongs to.

## 0.25.0 — 2026-10-22

### Features

- **`onAcceptSuggestion` fires for date picks** — A day, a range, a preset or Clear from the date picker arrives as a synthetic `type: 'date'` suggestion; returning `false` skips the insert as for any other suggestion.

## 0.24.1 — 2026-10-21

### Fixes

- **Suggestions requested during an async fields load now open** — `api.openDropdown()`, Ctrl+Space and typing wait for the loader through the same path as async values, for the first load and for a re-run after the `fields` identity changes: a "Loading fields..." spinner after `loadingDelay`, then the list; a rejected loader shows an error row.

## 0.24.0 — 2026-10-21

### Features

- **`styles.inputMaxHeight`** — Caps the editor's height; the text scrolls inside it.
- **`dropdown.barPlacement`** — `'inline'` keeps the bar inside the input box as a second row, for layouts where covering the content below is worse than growing.

### Fixes

- **The bar floats under the input** — Positioned like the dropdown (flipped above when there is no room below) and drawn as part of the box, so the input no longer grows a row while focused or widens shrink-to-fit parents such as table cells.
- **Prefix and suffix stay beside a long query** — The editor's flex basis is 0, so wrapped text no longer pushes a slot onto its own line.

### Demo

- **Options panel** — Label/control grids with real section headings, and a Bar placement option (`#barPlacement=inline` preset).

## 0.23.0 — 2026-10-19

The mobile release: a phone presentation for the suggestions, finger-sized targets throughout, and keyboard-aware positioning.

### Sheet presentation

- **`dropdown.presentation: 'sheet'`** — For phones: a bar under the text while focused (a "N suggestions" button plus the matches as swipeable chips) and a near-full-screen sheet with the full list or the date picker; a pick closes the sheet unless the field sets `FieldConfig.followUp`, which keeps it open to pick the value. `'auto'` (the default) uses it below 640px wide, or under 500px tall on a touch device (landscape phones).
- **Bar actions menu** — A ⋯ button on the bar opens a Cut / Copy / Select all row, Saved searches, History and Clear, plus entries from the new `barActions` prop.
- **The bar owns its touch gestures** — Pan and tap come from pointer events, so a press on a chip never starts Android's caret drag, and a held control shows a pressed state.
- **Sheet conventions** — A labelled modal dialog with a drag handle, a short slide-up (none under `prefers-reduced-motion`) and swipe-down to dismiss.

### Touch sizing and keyboards

- **Mobile keyboards no longer rewrite queries** — The editor sets `autocapitalize="off"`, `autocorrect="off"` and `enterkeyhint="search"`.
- **16px editor font on touch devices** — Default when `(pointer: coarse)` matches and no `styles.fontSize` is set, so iOS stops zooming into the input on focus.
- **Error tooltips open with a tap** — A touch tap on underlined text pins the message; the next tap or an edit dismisses it.
- **Dropdown and date picker avoid the on-screen keyboard** — Positioning uses the visual viewport instead of `window.innerHeight`, follows it when the keyboard opens, and caps the height to the space on the chosen side so the list scrolls instead of leaving the screen.
- **44px dropdown rows on touch devices** — The floating dropdown's rows get a 44px minimum height when `(pointer: coarse)` matches.
- **Finger-sized date picker on touch devices** — 42px day cells, 44px arrows and preset rows when `(pointer: coarse)` matches.

### Demo

- **Responsive layout** — Phone-width layout (input on its own row, scrollable tabs, options panel as a full-screen drawer) and an `npm run dev:host` script for opening the demo from a phone.
- **Device-check presets** — `#placement=middle|bottom` moves the input down the page and `#presentation=sheet|floating` presets the option, for keyboard and orientation checks.

## 0.22.0 — 2026-10-13

### Features

- **`dropdown.open` callbacks can return a preset** — Return `'always'`, `'input'`, `'manual'` or `'never'` to apply that built-in behavior for the evaluation, so the callback only handles its own cases.
- **`atTermBoundary` and `isOnOperatorToken` exported; `tokens` added to `DropdownOpenContext`** — The `'input'` momentum rule and the `'always'` operator suppression, usable from a callback.

## 0.21.0 — 2026-10-12

### Features

- **`dropdown.filterFields`** — Replaces the built-in field-name matching with your own `(fields, partial) => FieldConfig[]`; the default is exported as `defaultFilterFields` for composing a fallback.

### Fixes

- **`dropdown.open: 'input'` treats a closing paren or bracket as a boundary** — At `(a)|` the dropdown offered every field, glued to the paren, while `(a) |` showed nothing. Both are now closed until the next word is typed.
- **No field suggestions after a bare wildcard word** — `asdfasdf*|` read as an empty position and listed every field. It is now a field-name partial like `asdfasdf|`, so nothing is offered; with a default field it is that field's value context.
- **`validateValue`, `parseDate`, `defaultField`, and `plainModeLength` take effect immediately** — Changing them re-validates (or re-processes, for the plain-mode threshold) the current text instead of waiting for the next edit.
- **`features.multiline: false` now keeps the input single-line** — It only blocked Shift+Enter; newlines that were already there, pasted, or set programmatically stayed. They now become spaces, including when the flag is turned off at runtime.

## 0.20.1 — 2026-10-06

### Fixes

- **`selectAllOnTabFocus` no longer selects everything when the window regains focus** — Alt-tabbing back to the browser now restores the caret, like a native input. Keyboard focus is detected from a Tab keydown, so `api.focus()` no longer selects either.

## 0.20.0 — 2026-10-05

### Features

- **`api.setValidationErrors(errors, forQuery?)`** — Shows errors from outside the component (e.g. a backend) alongside the built-in ones, as `type: 'EXTERNAL'`, until the text changes.
- **`api.getSelection()`** — Returns the caret or selected range as `{ start, end }` offsets, or `null` when the selection is not in the editor.

## 0.19.0 — 2026-10-02

### Features

- **`api.isFocused()`** — Returns whether focus is inside the component (editor, slot content, or dropdown); `isFocused('editor')` checks the text editor only.

## 0.18.0 — 2026-10-01

### Features

- **`api.openDropdown()`, `api.closeDropdown()`, `api.acceptSuggestion()`** — Imperative dropdown control: open at the caret (same as Ctrl+Space), close, and accept the highlighted suggestion without submitting.
- **`api.set({ value, selection })`** — Sets the value and caret/selection as a single edit (one undo step, one `onChange`).
- **`onAcceptSuggestion`** — Called before a suggestion is inserted; return `false` to skip the default insert and make the edit yourself with `api.set()`.

### Fixes

- **`api.submit()` with a "no results" item highlighted** — Did nothing; it now submits the query as typed.
- **Plain mode: values that weren't typed** — A value present on mount or set programmatically left the editor blank or showing the old text.
- **Plain mode: dropdown** — Opened with every field on focus, caret movement or Ctrl+Space. It now stays closed.
- **Plain mode: undo/redo, selection wrapping, format, accepts** — No longer re-highlight or re-parse text over the threshold.

## 0.17.2 — 2026-10-01

### Fixes

- **`renderNoResults` fires only when something was actually searched** — The message appeared in places with no suggestion source at all: the value of a field with `suggestions: false`, any field value when no `fetchSuggestions` is provided, and inside a range. It is now shown only after an async fetch returns nothing or one of the built-in lists (field names, boolean values, saved searches, history) has no match.

## 0.17.1 — 2026-09-30

### Fixes

- **`api.setValue` and controlled `value` changes are undoable** — Programmatic replacements bypassed the undo stack, so after e.g. an `onSearch` handler translated the query and set it back, Ctrl+Z jumped past the translated value to the state before the last typed keystrokes. They now push their own undo entry; setting the current value again adds nothing.

## 0.17.0 — 2026-09-30

### Features

- **`dropdown.homeEndKeys: 'once'`** — Home/End still jump to the first/last dropdown item, but when the highlight is already there the key passes through to the text caret, so End pressed twice reaches the end of the input. `true` and `false` are unchanged.

### Fixes

- **Accepting a suggestion after `field: ` no longer eats the colon** — With the caret past a colon or comparison operator and no value yet, suggestions replaced the operator (`is_vip: ` → `is_viptrue `) and the date picker inserted before a `>` (`created:>` → `created:2026-09-15>`). Both now insert at the caret and leave the rest of the query, including the gap, as typed.
- **Autocomplete at `field:| value`** — With the caret right after the colon and a space before the next value, the dropdown filtered by that value and usually showed nothing. It now starts from an empty partial and inserts at the caret. Applies to all field types, so a date field opens the picker empty there.
- **Field-group autocomplete stops at the closing paren** — With the caret right after `)` in `field:(a OR b)`, the dropdown still offered that field's values as if the caret were inside the group. It now offers operators/fields, the same as after a plain group or a trailing space. Ranges are unchanged: the caret after `]` still opens the date picker.

## 0.16.1 — 2026-09-23

### Fixes

- **Validation tooltip stays inside the viewport** — The clamp measured the tooltip with its previous shift still applied and wrote the residual as the new shift, so near the right edge the settled tooltip overflowed and jumped between positions on successive moves. `left` is now clamped from the layout width in a layout effect, and hover state is batched into one render per move.
- **Enter with the date picker open now submits** — It previously matched no key handler and fell through to the browser, which inserted a newline (e.g. with the caret at the end of a typed date range, where the picker is still open). It now closes the picker and submits, like Enter with the dropdown open and nothing selected.

## 0.16.0 — 2026-09-22

### Features

- **Exported standalone utilities** — `normalizeTypographicChars` (the paste normalizer: smart quotes/dashes/NBSP/fullwidth → ASCII), `validateDate` (the Validator's date check, with the `parseDate` hook), and `findMatchingParen`. Pinned by `publicExports.test.ts`.
- **Calendar wheel navigation** — `wheelNavigation` prop: mouse wheel over the calendar steps the view (month in days view, year in months view, decade in years view; down = forward). Page scroll is suppressed over the calendar. Off by default; `features.datePickerWheelNavigation` enables it in ElasticInput's date picker.

### Fixes

- **`isValidDateString` accepts rounding syntax** — `now/d` and `now-1d/d` (which the built-in presets emit) now pass the fallback date-shape check, matching what the Validator already accepted one layer up.

## 0.15.1 — 2026-09-10

### Fixes

- **Calendar buttons no longer submit enclosing forms or act as tab stops** — Every button in `Calendar` and the date picker (day/month/year cells, navigation, mode toggle, presets) is now `type="button"` with `tabIndex={-1}`.
- **Day-cell state classes** — Day buttons carry `ei-datepicker-day--today`, `--selected`, `--in-range`, and `--other-month` modifiers for external styling.

## 0.15.0 — 2026-09-10

### Features

- **Standalone `Calendar` component** — The date grid inside the date picker is now exported as a pure, fully-controlled component: Dates in/out via `mode`/`start`/`end`/`onChange`, `children` as a footer slot. The single/range toggle, query-syntax presets, and string serialization stay in ElasticInput's internal wrapper.

### Fixes

- **Per-type value colors now track async/changed fields** — Highlight and validation callbacks closed over the field-type map (and lexer options, default field, class names) captured at mount, so `colors.valueTypes` never applied to input typed after async `fields` resolved or after the fields set changed. Dependency arrays now list what the callbacks read; regression test in `AsyncFieldsHighlight.browser.test.tsx`.

### Tooling

- **ESLint 9 flat config** — typescript-eslint `recommendedTypeChecked` + react + react-hooks (v7 compiler rules) over `src/` and `demo/`; `npm run lint` added to the check suite and `prepack`. Intentional patterns (stateRef, portal-container gates, latest-value refs) carry inline disables with reasons.

## 0.14.0 — 2026-09-09

### Features

- **`features.selectAllOnTabFocus`** — Keyboard focus (Tab/Shift+Tab) selects the whole pre-existing query so typing replaces it, matching native inputs. Mouse/touch focus places the caret normally; off by default.

## 0.13.0 — 2026-09-08

### Behavior Changes

- **Tab no longer kicks focus out of the input while completions are loading** — Tab mid-partial is blocked while async `fields` or a suggestion fetch is still loading; once the data lands, the dropdown opens with the match auto-selected so the next Tab accepts it. Empty/whitespace positions and Shift+Tab always move focus, and a rejected fields loader clears the block.

### Fixes

- **Stale suggestions from a finished completion task are no longer acceptable** — Held results now clear when the completion task changes (e.g. field name → value), so Enter/Tab can't accept a leftover suggestion whose stale replace range would eat typed input. Same-field type-ahead is unchanged.
- **Pending dropdown-show frames can no longer resurrect a closed dropdown** — A position frame armed by an earlier keystroke could re-open dropdown state after a synchronous close, leaving an invisible state that swallowed Enter. Close paths now cancel the pending frame.
- **Arrow-selecting the spinner (or error/no-results item) no longer wipes the typed partial** — Inert items can no longer be accepted; the check is centralized in the new exported helpers `isInertSuggestion` / `isAcceptableSuggestion` / `hasPendingSuggestion`.
- **No more ghost dropdown after Enter-submitting during a fetch** — Submitting now cancels the pending fetch, debounce, and spinner timers, so superseded results can't pop the dropdown open over the search results.
- **Resilience against unstable `fields` identity** — Identity-only churn on the `fields` array (same elements, new array) no longer rebuilds the engine/validator or reprocesses the query every render, and internal engine/validator refs are lazily initialized. Inline literals that recreate the element objects still rebuild — see the README's *Prop Stability* section.
- **Prop identity stability documented** — New README *Prop Stability* section covering the three identity-sensitive props (`fields`, `colors`, function values inside `dropdown`) and what each costs per render when unstable; everything else is safe to write inline.

## 0.12.2 — 2026-09-08

No functional changes — version bump only.

## 0.12.1 — 2026-09-08

### Fixes

- **Reverse typing after a focus-state desync** — A blur processed while DOM focus never actually left the editor (e.g. window blur) left `isFocused` stale-false, so re-highlight rewrites skipped caret restore and every keystroke prepended at position 0 (`source` typed as `ecruos`). Caret save/restore is now gated on `document.activeElement` instead of the state flag.

### Demo

- **Stable `colors` identity** — The demo now memoizes its `ColorConfig`; a fresh object per render forced a full editor re-highlight on every keystroke and sustained the reverse-typing bug.

## 0.12.0 — 2026-08-04

### Features

- **`prefix` / `suffix` slots** — New props render content *inside* the input's bordered box, before/after the editor, as plain flex siblings — text, placeholder, and squiggles automatically keep clear with no padding math. Accepts a static node or a render prop receiving live `InputStatus` (`{ value, ast, errors, isValid, isLoading, isOpen, isFocused }`). Slot content is centered on the first text row and pinned to the top on multiline growth. Clicking slot buttons keeps the editor's focus, caret, and open dropdown intact. New classes `ei-prefix` / `ei-suffix` / `ei-editor-wrap` and matching `classNames` keys.
- **`api.submit()`** — New imperative method that submits through the same path as pressing Enter: a highlighted real suggestion is accepted first, then `onSearch` fires with the resulting query. External search buttons can no longer submit a different string than the Enter key would.
- **`isQueryValid(errors)`** — Exported helper for the canonical validity check (warnings don't block; omitted `severity` counts as `'error'`).

### Behavior Changes

- **Input chrome moved from the editor to the container** — The border, radius, background, min-height, and focus ring now live on `.ei-container` (a flex row); `.ei-editor` is transparent and borderless, keeping only its text padding. The `input*` style keys keep their names and visual meaning. Both elements set `box-sizing: border-box` explicitly, so rendered size no longer depends on the consumer's global CSS reset. Consumers targeting `.ei-editor` in external CSS for border/background should target `.ei-container` instead.
- **Placeholder aligns exactly with typed text** — The placeholder now lives in the editor wrap and mirrors `inputPadding` verbatim (previously it was offset by the border width and mis-parsed padding values containing spaces, e.g. `calc()`).
- **Internal focus moves are no longer blurs** — Focus moving between the editor, slot content, and the dropdown/date-picker portals keeps the dropdown open and async work running; `onFocus`/`onBlur` fire only when focus enters/leaves the component as a whole.

### Demo

- Added an "Embedded search button" toggle (Features group) demonstrating the `suffix` render prop: a magnifier button that disables on invalid/empty queries, shows a spinner while suggestions load, and submits via `api.submit()`.

## 0.11.1 — 2026-07-22

### Fixes

- **Flipped (drop-up) dropdown anchored by its bottom edge** — The drop-up position was previously computed from an estimated dropdown height (suggestion count × 32px), so custom styles with shorter rows left the dropdown floating above the input by the estimation error. The dropdown and date-picker portals now anchor their bottom edge 4px above the caret via `translateY(-100%)`, so the gap is correct regardless of rendered height; the height estimate only influences the flip decision.
- **Flip decision re-checked after render with actual height** — The flip decision itself also relied on the row-count estimate, which undercounts tall custom `renderFieldHint` panels, so a tall panel near the viewport bottom could stay below the caret and overflow off-screen. After render, a layout effect now measures the actual dropdown (or date picker) height and corrects the direction: it flips up if the content overflows below and fits above, and flips back down in the mirror case. The direction only changes when the other side fits, so the correction can't oscillate.

### Demo

- Demo production build (`npm run build:demo`) now emits source maps.

## 0.11.0 — 2026-04-28

### Features

- **`FieldConfig.hide`** — New optional `hide?: boolean` property. Hidden fields are excluded from the autocomplete dropdown (and so are their aliases) but still validate normally — typing `hidden_field:value` produces no `UNKNOWN_FIELD` error and value/type validation still applies. Useful for fields that exist in the schema (legacy/internal/power-user) but should not be advertised to users.

## 0.10.0 — 2026-04-20

### Features

- **Unified loading spinner for slow subsequent fetches** — Previously, once an async fetch cycle was active, subsequent keystrokes kept the last-rendered suggestions visible indefinitely, which made slow backends look frozen. Now every async context update (first entry and subsequent) goes through the same `"Searching…"` spinner path, subject to `dropdown.loadingDelay`. The delay timer restarts on each keystroke, so rapid typing still never flashes the spinner — it only appears when the user pauses and the fetch exceeds the configured delay.

### Behavior Changes

- **Always-mode dropdown suppressed on boolean/suffix operators** — When `dropdown.open` is `'always'`, the dropdown is now hidden whenever the caret is on or inside `AND` / `OR` / `NOT` (including `&&` / `||`) or a fuzzy/boost suffix (`~N` / `^N`). Inserting an autocomplete in the middle of those tokens was never useful. Prefix operators (`+` / `-` / `!`) are intentionally **not** suppressed — typing `-` and getting field autocomplete is a legitimate flow.

### Demo

- Added a "Loading spinner delay" select to the sidebar (options: 0, 100, 150, 300, 500, 1500 ms; default 150 ms) so the new spinner behavior is adjustable at runtime.

## 0.9.0 — 2026-04-20

### Features

- **Triple-click clause selection** — Triple-clicking in the editor selects the whole clause at that offset, including prefix modifiers (`NOT`, `-`, `+`, `!`) and suffix modifiers (`^boost`, `~fuzzy`), plus one adjacent boolean connector so deleting the selection leaves a syntactically valid query. Prefers the trailing connector; falls back to leading when the clause is the last operand. In plain mode (no AST), falls through to browser-default triple-click behavior.

## 0.8.2 — 2026-04-11

### Bug Fixes

- **Dropdown width crunching near viewport edge** — Absolutely positioned dropdowns were shrink-to-fit constrained by the space between `left` and the viewport edge, causing wide content (e.g. `renderFieldHint` grids) to be squeezed. Fixed by setting `width: max-content` so the dropdown sizes to its content first (capped by `maxWidth`), then the post-render nudge shifts it left if needed.

### Demo

- Added `segment` field (CRM tab) with a 3-column grid hint for testing wide dropdown positioning.

## 0.8.1 — 2026-04-11

### Features

- **Validation error precedence** — When multiple errors overlap the same range, higher-precedence errors now suppress lower-precedence ones. Order: `SYNTAX_ERROR` > `INVALID_VALUE` > `UNKNOWN_FIELD` > `AMBIGUOUS_PRECEDENCE` > `CUSTOM`. Exported as `deduplicateErrors()`.
- **Empty-value check before unknown-field** — `blah:` now reports "Missing value" (`SYNTAX_ERROR`) instead of "Unknown field" (`UNKNOWN_FIELD`), since a syntax issue is more actionable than a possible config issue.

### Bug Fixes

- **Dropdown overflow near viewport edge** — Dropdowns with wide custom content (e.g. `renderFieldHint` grids) no longer extend past the right edge of the viewport. A post-render measurement nudges the dropdown left when it overflows.
- **`dropdown.open` callback `selectionEnd` always equaling `selectionStart`** — The selection end was never passed through the navigation path, so the callback always saw a collapsed caret. Now correctly reports the full selection range.
- **Date picker other-month day opacity** — Adjacent month days in the calendar were too faded at 0.3 opacity; increased to 0.45.

## 0.8.0 — 2026-04-10

### Features

- **Ctrl+Alt+Arrow clause navigation** — Navigate between logical clauses (field:value, groups, NOT expressions) with Ctrl+Alt+Left/Right. Selects each clause as the cursor moves. Enable via `features.clauseNavigation`. Groups with multiple clauses support enter/exit traversal; NOT and field groups support enter-only.
- **Error type categories on `ValidationError`** — Each validation error now includes a `type` field: `SYNTAX_ERROR`, `UNKNOWN_FIELD`, `INVALID_VALUE`, `AMBIGUOUS_PRECEDENCE`, or `CUSTOM`. Exported as `ValidationErrorType`.
- **`value`, `selectionStart`, `selectionEnd` on `DropdownOpenContext`** — The `dropdown.open` callback now receives the current input value and text selection range, enabling richer programmatic dropdown control.
- **Triggering event in `onSearch`** — `onSearch` callback now receives an optional third argument: the `KeyboardEvent` (Enter) or `MouseEvent` (button click) that triggered the search.
- **Date picker: year-level navigation (`«`/`»`)** — Jump by year in days view, decade in months view, or century in years view.
- **Date picker: adjacent month days** — Calendar grid shows previous/next month days in gray to fill the grid. Clicking them selects the date without navigating to that month.
- **Date picker: single-date presets** — Date presets now support `type?: 'single' | 'range'` to control which picker mode they appear in. Untyped presets appear in both.
- **Dismiss dropdown on editor scroll** — Scrolling the editor (wheel, scrollbar drag, touch swipe) closes the dropdown.

### Bug Fixes

- **Parser syntax errors missing `type` field** — Errors from the parser (unclosed parens, unexpected tokens) were reported without the `type` field. All parser errors now include `type: 'SYNTAX_ERROR'`.
- **Placeholder text bleeding outside narrow input** — Long placeholder text now clips with ellipsis instead of overflowing the input bounds.
- **Date picker nav button spacing** — `«`/`‹` and `›`/`»` buttons are now grouped with consistent spacing regardless of the center label width. Buttons also have a hover background.
- **Empty date preset trailing space** — Date presets with empty value (e.g. "Clear") no longer inject a trailing space.
- **`formatQuery` whitespace-only trim** — `formatQuery` now returns empty string for whitespace-only input instead of preserving it.

### Demo

- Added date presets (Today, Yesterday, Last 7/30/90 days, This year, Clear)
- Enabled Alt+Shift+F format query shortcut
- Added clause navigation toggle
- Exposed `inputApiRef` on `window.elasticInput` for console inspection

## 0.7.0 — 2026-04-09

### Breaking Changes

- **`formatQuery` preserves source operator form by default** — `&&`, `||`, `-`, and other operator variants are no longer normalized to `AND`/`OR`/`NOT`. The output matches what the user wrote. To force a specific style, use the new `andOperator`, `orOperator`, and `notOperator` options (e.g. `{ andOperator: 'AND', orOperator: 'OR', notOperator: 'NOT' }` restores the old behavior).

### Features

- **`features.formatQuery` accepts `FormatQueryOptions`** — Pass an options object instead of `true` to customize Alt+Shift+F formatting (e.g. `features: { formatQuery: { andOperator: '&&' } }`).
- **`andOperator` / `orOperator` / `notOperator` in `FormatQueryOptions`** — Force all boolean operators to a specific output form. When unset, the original source form is preserved. Prefix-style operators (`-`, `!`) attach directly; keyword-style operators (`NOT`, `AND`) get a space separator.
- **`sourceOperator` on AST nodes** — `BooleanExprNode` and `NotNode` now include a `sourceOperator` field capturing the original token text (`'&&'`, `'AND'`, `'||'`, `'OR'`, `'NOT'`, `'-'`, etc.).

### Bug Fixes

- **Alt+Shift keyboard shortcuts on macOS** — Alt+Shift+F (format query) and Alt+Shift+Arrow (expand selection) now use `e.code` (physical key) instead of `e.key`, fixing macOS where Alt (Option) produces special characters.

## 0.6.4 — 2026-04-09

### Bug Fixes

- **Backspace no longer clears entire input when content is only newlines** — Pressing Backspace after inserting multiple newlines via Shift+Enter cleared the entire input instead of removing one newline. `getPlainText` returned `''` for `<br>`-only DOM because `textContent` is empty (browsers leave an artifact `<br>` in empty contentEditable divs, and real newline `<br>` elements are indistinguishable). Backspace/Delete in newline-only content is now intercepted in the keydown handler and computed directly, matching the Shift+Enter pattern.
- **Dropdown description no longer truncated when `alignToInput=true`** — The description element in dropdown items had a hardcoded `maxWidth: 200px` that prevented it from using available space when the dropdown was wider (e.g. aligned to a wide input container). Replaced with `flexShrink`/`minWidth` so the flex layout determines the constraint naturally.

## 0.6.3 — 2026-04-08

### Bug Fixes

- **Wildcard values no longer eat the colon on suggestion accept** — Typing `code:?N` and accepting a suggestion produced `code"?N"` instead of `code:"?N"`. The cursor context now correctly recognizes WILDCARD tokens as field values after a colon.

## 0.6.2 — 2026-04-08

### Bug Fixes

- **Dropdown follows caret on Shift+Enter** — The dropdown now repositions to the new line after pressing Shift+Enter, including when the input was previously empty. Fixed three underlying issues: `getPlainText` treating `<br>`-only DOM as empty, `getCaretRect` reporting the wrong line after `<br>`, and trailing `<br>` not creating a visible empty line in contentEditable (fixed via sentinel `<br>`).

## 0.6.1 — 2026-04-08

### Enhancements

- **`renderFieldHint` works for any field** — Previously only customized hint suggestions that already existed (number/ip defaults or custom placeholder). Now fires for any field in value position — if no hint exists, one is injected at the top of the suggestion list.

## 0.6.0 — 2026-04-08

### Features

- **`collapseOnBlur` prop** — When `true`, the input collapses to a single line when unfocused and expands on focus. Useful for compact layouts where the full query is only needed during editing. Multiline `<br>` elements are replaced with spaces on blur and restored on focus.
- **Flex-friendly layout** — The container now uses `display: flex; flex-direction: column` instead of `inline-block`, and the editor has `flex: 1`. This lets the input work as a flex child where the parent determines height (editor scrolls when content overflows). Unconstrained layouts (default search bar, spreadsheet cells) are unaffected.
- **Caret scroll tracking** — The editor auto-scrolls to keep the caret visible after every input event (typing, Shift+Enter newlines). Prevents the caret from moving below the visible area in height-constrained scrollable inputs.

## 0.5.0 — 2026-04-08

### Breaking Changes

- **`SavedSearch` simplified** — Removed `id` and `name` fields. The `query` field now includes the `#` prefix (e.g. `#vip-active`) and is inserted as-is on acceptance. Added optional `label` (falls back to `query`) and changed `description` to `React.ReactNode`. The shape now matches `HistoryEntry`: `{ query, label?, description? }`.

### Improvements

- **Unified dropdown layout for history and saved searches** — Both types now use the same two-row layout when `description` is present (label on row 1, description + type badge on row 2) and collapse to a single-row layout when no description is provided. Line-clamp, word-break, and title tooltip behavior is shared.

## 0.4.3 — 2026-04-08

### Features

- **`styles.dropdownItemContentGap`** — Configurable gap between content elements inside dropdown items (label, type badge, description). Defaults to `'8px'`.
- **`SavedSearch.date`** — Optional date string on saved searches. When present, the item renders in a two-row layout (like history) with the date displayed alongside the description.

### Internal

- **Refactor dropdown item rendering** — Extracted shared `itemProps()`, `typeBadge()`, and merged history/saved-search two-row layout into a single code path. Net -58 lines.

## 0.4.2 — 2026-04-08

### Bug Fixes

- **`renderType` not applying to history suggestions** — History items had their own early-return render path that hardcoded the type badge as `"history"`, bypassing the `renderType` prop. Now respects `renderType`: `false` hides it, a function receives `'history'`, default shows `"history"`.

### CI

- **Cache Playwright browsers** — Playwright browser binaries are now cached between CI runs, reducing install time from ~13 minutes to seconds on cache hit.

## 0.4.1 — 2026-04-08

### Bug Fixes

- **Value suggestions not shown after field acceptance in `open="input"` mode** — Accepting a field name (e.g. `status:`) with Enter or Tab set the dropdown trigger to `'navigation'`, which caused the `open="input"` gate to block value suggestions from appearing. The trigger is now only set to `'navigation'` for complete terms (values, saved searches, history), not field names.

- **State update on unmounted component** — Pending `requestAnimationFrame` callbacks (dropdown positioning, post-accept suggestion updates, focus handler) were not cancelled on unmount, causing React warnings. All rAF IDs are now tracked and cancelled in the cleanup effect.

### Build

- **Browser tests in prepack** — `npm run test:browser` (Playwright) now runs as part of `prepack`, ensuring browser integration tests pass before publish.

## 0.4.0 — 2026-04-08

### Features

- **`defaultField` prop** — Sets an implicit field for bare (unfielded) terms, mirroring Elasticsearch's `default_field` parameter. When set, bare terms autocomplete as values of that field (showing date picker, boolean list, or value suggestions as appropriate) instead of field-name suggestions. Explicit `field:value` syntax still overrides. Pass a string for the common case, or `{ name, showFieldSuggestions }` to also show field names below value suggestions for discovery. Includes type-specific validation for bare terms (date format, number, boolean, IP) and passes field context to `validateValue`.
- **`trailingSpaceOnAccept` prop** — Controls whether accepting a suggestion or date inserts a trailing space after the value. Defaults to `true`. Set to `false` for spreadsheet/cell-style inputs where compact values are preferred.
- **No default placeholder** — The component no longer renders a default "Search..." placeholder. A placeholder only appears when the `placeholder` prop is explicitly provided.

### Demo

- Added **Spreadsheet** demo tab showing `defaultField` in a 3×3 table grid where each column targets a different field (Status, Deal Value, Created).

## 0.3.13 — 2026-04-07

### Bug Fixes

- **Controlled value prop not clearing editor DOM** — When a parent component cleared the `value` prop (e.g. `setValue('')`), the placeholder appeared but the old text remained in the editor. The paren-match effect was reading stale tokens from `stateRef` after `processInput` had already cleared the editor, then rebuilding the old highlighted HTML. `processInput` now syncs `stateRef.current.tokens` synchronously so effects in the same flush see the correct value.

### Demo

- Added **props.value** control to the demo sidebar — a text input and Clear button for testing controlled value reactivity.

## 0.3.12 — 2026-04-07

### Bug Fixes

- **Parentheses in input prevent blur** — Typing text with parentheses (e.g. `(a)`) and then clicking outside the input would trap focus. The paren-matching highlight effect and `applyHighlight` were restoring the caret position via `Selection.addRange()` after the editor was blurred, which re-focused the contentEditable. Caret restoration is now skipped when the editor is not focused.

## 0.3.11 — 2026-04-06

### Features

- **Double-click selects word without trailing whitespace** — Double-clicking a word in the editor now selects only the word, not the word plus trailing space (browser default). This makes double-click + Delete/Backspace preserve adjacent spacing. Triple-click (select all) is unaffected.

## 0.3.10 — 2026-04-06

### Bug Fixes

- **Blur cancels in-flight async suggestions** — Blurring the input now aborts pending async fetches (field values, saved searches, history) and clears debounce/loading timers. Previously, async results arriving after blur would re-open the dropdown with incorrect positioning.

### Testing

- **Vitest Browser Mode** — Added real-browser integration tests using Playwright. Covers field acceptance (Tab/Enter), async suggestion chaining, transient blur scenarios, and the blur-cancels-async fix. Run with `npm run test:browser` (headless) or `--browser.headless=false` for headed mode.

## 0.3.9 — 2026-04-02

### Build

- **Upgrade Vite to v8** — Aligns vite and vitest on a single `vite@8.0.3`, replacing the dual vite@5/vite@8 resolution that caused cross-platform lock file issues. Also upgrades `vite-plugin-dts` to v4.
- **Switch demo deployment to GitHub Actions** — Replaces `gh-pages` branch deployment with an `actions/deploy-pages` workflow.
- **Remove `@changesets/cli`** — Unused dependency and `.changeset/` directory removed.
- **Include README.md in npm package** — The `files` array was missing README.md, so it was excluded from the published tarball.

## 0.3.8 — 2026-04-02

### Bug Fixes

- **Validation tooltip clipped by overflow containers** — The error/warning tooltip now renders via a portal to `document.body` with `position: fixed`, preventing clipping by ancestor elements with `overflow: scroll/hidden/auto`.

## 0.3.7 — 2026-04-02

### Features

- **`dropdown.renderType` option** — Controls the type badge in dropdown items. `false` hides it entirely, `true` (default) shows the raw type string, or pass a `(type, suggestion) => ReactNode` callback for per-item customization.
- **`styles.lineHeight` option** — Configurable line height for the editor text and placeholder. Defaults to `'1.5'`.

## 0.3.6 — 2026-03-26

### Features

- **`dropdown.renderNoResults` callback** — Called when the autocomplete engine returns zero suggestions for a non-empty partial. Return a `ReactNode` to display a custom empty-state message in the dropdown, or `null` to fall back to the default hint. Receives `{ cursorContext, partial }`.
- **Alt+Shift+F format query (`features.formatQuery`)** — Opt-in keyboard shortcut that pretty-prints the current query in-place using `formatQuery`. Gated behind `features.formatQuery: true`.
- **`whitespaceOperator` option for `formatQuery`** — Controls how implicit AND (bare whitespace between terms) is rendered. By default implicit AND is preserved as whitespace; set `whitespaceOperator: 'AND'` or `'&&'` to make it explicit.
- **Implicit AND preservation in `formatQuery`** — `formatQuery` now distinguishes implicit AND (term juxtaposition) from explicit `AND` keywords and preserves whitespace by default, preventing unwanted operator injection.

## 0.3.5 — 2026-03-26

### Features

- **`dropdown.homeEndKeys` option** — Home/End navigate to the first/last dropdown item when enabled and an item is already selected. Keys pass through for normal cursor movement when no item is selected.
- **Dynamic PageUp/PageDown page size** — Page size is now calculated from the dropdown's visible height and item height instead of a fixed jump of 10.
- **`FormatQueryOptions`** — `formatQuery` now accepts an optional second argument with `maxLineLength` (default 60) and `indent` (default 2 spaces) options.

## 0.3.4 — 2026-03-26

### Features

- **`interceptPaste` prop** — Intercept paste events before text is inserted. The callback receives the plain-text clipboard content and can return a transformed string, `null` to cancel, or a Promise for async workflows (e.g. prompting the user). The component stays fully interactive while a promise is pending.
- **`dropdown.autoSelect` option** — When `true`, the first dropdown suggestion is pre-selected even with an empty partial (e.g. right after typing a colon). Off by default.
- **`formatQuery` utility** — Pretty-prints queries with line breaks at boolean operators, indented nested groups, and inline short expressions. Exported from the package.
- **`valueTypes` color config** — Per-field-type value colors (`string`, `number`, `date`, `boolean`, `ip`) on `ColorConfig`. Overrides the default `fieldValue` color based on the field's declared type.
- **`plainModeLength` prop** — Character count threshold that degrades the input to plain text mode (no highlighting, autocomplete, or validation). Set to `0` for always-plain.
- **PageUp/PageDown dropdown navigation** — Jumps by one visible page; PageDown clamps to last, PageUp clamps to first.
- **Arrow key wrap-around** — ArrowDown on the last dropdown item wraps to the first; ArrowUp on the first wraps to the last.

### Bug Fixes

- **Focus/blur cursor context** — Alt-tabbing away and back, then pressing Ctrl+Space, now correctly restores the cursor context instead of showing field-name suggestions.
- **JSDoc placement** — Moved the `ElasticInputProps` JSDoc comment to sit directly above the interface declaration.

## 0.3.3 — 2026-03-25

### Bug Fixes

- **Enter key blocked during async loading** — Pressing Enter while the "Searching..." spinner or an error item was displayed did nothing. Enter now closes the dropdown and submits the search, same as when no item is selected.
- **History description color on selection** — History item descriptions stayed gray when the row was highlighted. They now inherit the parent color and use standard 0.7 opacity, matching all other dropdown descriptions.

## 0.3.2 — 2026-03-25

### Features

- **`dropdown.loadingDelay`** — Configurable delay (ms) before showing the "Searching..." spinner on async fetches. Fast-responding endpoints skip the loading indicator entirely. Default `0` (immediate, preserving existing behavior).
- **`HistoryEntry.description`** — Replaced `HistoryEntry.timestamp` (number) with `description` (ReactNode). The consumer now controls what appears in the history item's secondary text. Styled consistently with other dropdown descriptions (inherited color, 0.7 opacity).
- **Auto-enable `savedSearches` / `historySearch`** — When `savedSearches` or `searchHistory` callback props are provided, their respective feature flags now default to `true` (no need to set `features.savedSearches` / `features.historySearch` explicitly).

### Breaking Changes

- `HistoryEntry.timestamp` removed — use `HistoryEntry.description` instead (accepts `ReactNode`).

## 0.3.1 — 2026-03-25

### Features

- **`suggestions` field config option** — Set `suggestions: false` on a `FieldConfig` to skip the `fetchSuggestions` async cycle entirely for that field. No "Searching..." spinner, no debounce timer, no dropdown. Defaults to `true`.

### Bug Fixes

- **Dropdown vanishing when dragging scrollbar** — The scroll/resize reposition handler used uncapped content height for the flip logic (same class of bug as the 0.3.0 fetchSuggestions fix, but in a different code path). With many suggestions the dropdown was repositioned off-screen during scrollbar drag.

## 0.3.0 — 2026-03-25

### Features

- **`dropdown.open` callback** — Rename `dropdown.mode` to `dropdown.open` (string values still work; `mode` accepted as deprecated fallback). `dropdown.open` also accepts a callback `(ctx: DropdownOpenContext) => boolean | null` for programmatic control: `true` forces open, `false` forces closed, `null` defers to the engine.
- **CSS classes (`classNames` prop)** — All key DOM elements now have static `ei-*` class names (e.g. `ei-container`, `ei-editor`, `ei-token`, `ei-dropdown`). A new `classNames` prop (`ClassNamesConfig`) lets consumers inject custom classes for Tailwind or external CSS styling.
- **Custom date parser (`parseDate` prop)** — `parseDate?: (value: string) => Date | null` lets consumers provide a custom date parser that supplements the built-in parser. Used in both validation (accepted before built-in checks) and date picker initialization.

### Bug Fixes

- **Dropdown invisible with large async result sets** — When `fetchSuggestions` returned many results (e.g. 500), the dropdown was positioned off-screen because the flip logic used the raw content height (16000px) instead of the CSS-capped rendered height (300px). Async results are now also truncated to `maxSuggestions`.

### Build

- Library dist is now shipped as unminified ESM — consumer bundlers handle minification.

### Deprecations

- `dropdown.mode` → use `dropdown.open` instead (string values are identical; `mode` still works).

## 0.2.0 — 2026-03-25

### Minor Changes

- Move field value, saved search, and history filtering to callbacks

  **Breaking changes:**

  - Removed `FieldConfig.suggestions`, `FieldConfig.asyncSearch`, and `FieldConfig.asyncSearchLabel` — all field value suggestions now come exclusively through the `fetchSuggestions` callback
  - `savedSearches` callback signature changed from `() => Promise<SavedSearch[]>` to `(partial: string) => Promise<SavedSearch[]>` — called per-keystroke (debounced) instead of once on mount
  - `searchHistory` callback signature changed from `() => Promise<HistoryEntry[]>` to `(partial: string) => Promise<HistoryEntry[]>` — called per-keystroke (debounced) instead of once on mount
  - `AutocompleteEngine` no longer filters saved search or history results (passes through as-is); filtering is the caller's responsibility

  **Migration:**

  - Move static `suggestions` arrays into your `fetchSuggestions` callback
  - Remove `asyncSearch` and `asyncSearchLabel` from field configs — `fetchSuggestions` is now called for all non-boolean field value contexts
  - Update `savedSearches`/`searchHistory` callbacks to accept a `partial` parameter and filter server-side

  Boolean `true`/`false` suggestions and freeform placeholder hints are still generated by the engine.

## 0.1.0 — 2026-03-24

Initial release.

### Features

- Syntax-aware input for Elasticsearch `query_string` syntax
- Inline syntax highlighting with customizable colors (light/dark presets)
- Autocomplete for field names, enum values, boolean operators, date ranges
- Async field loading and async suggestion fetching (`fetchSuggestions`)
- Custom validation via `validateValue` callback with error/warning severity
- Validation squiggles with character-offset precision
- Date range picker for date-typed fields (Ctrl+Space)
- Saved search (`#name`) and history (`!query`) features (opt-in via `features.savedSearches` / `features.historySearch`)
- `contentEditable`-based with full keyboard navigation
- Multiline support (Shift+Enter)
- Smart select-all (Ctrl+A), expand selection (Alt+Shift+Arrow), wildcard wrap (`*`)
- Dropdown modes: `always`, `never`, `manual`, `input`
- All styling inline — no CSS files required
- Standalone `Lexer`, `Parser`, `Validator`, `AutocompleteEngine` classes for headless use
- `buildHighlightedHTML` for server-side / non-React syntax highlighting
- `extractValues` utility for pulling structured values from parsed ASTs
