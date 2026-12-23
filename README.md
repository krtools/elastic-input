# elastic-input

A syntax-aware smart autocomplete input for building structured queries. Supports field:value pairs, boolean operators, comparison operators, saved searches, history references, date pickers, and real-time validation — all in a single React component.

Built with React functional components and hooks (compatible with React 16.8+), zero runtime dependencies beyond React/ReactDOM, and fully inline-styled (no CSS imports required).

**[Live Demo](https://krtools.github.io/elastic-input/)**

## Features

- **Syntax highlighting** — field names, values, operators, quoted strings, and special tokens are color-coded in real time
- **Context-aware autocomplete** — suggestions adapt based on cursor position (field names, values, operators, saved searches, history)
- **Built-in date picker** — calendar UI with single date and date range selection for date-typed fields
- **Validation with squiggly underlines** — unknown fields, type mismatches, and custom validators shown as red wavy underlines with hover tooltips
- **Deferred error display** — validation errors only appear after the cursor leaves the error range
- **Saved searches (`#`)** — reference saved queries by name with autocomplete
- **History references (`!`)** — recall previous searches with autocomplete
- **Keyboard-driven** — Tab to accept + continue, Enter to accept + submit, Ctrl+Enter to force submit, arrow keys to navigate
- **Simple mode** — the same query shown as a row of boxes, one per filter, each with a × and its field name as a label, for users who would rather not read query syntax
- **Fully configurable** — colors, structural styles, fonts, and layout are all customizable via props
- **Dark mode ready** — ships with `DARK_COLORS` and `DARK_STYLES` presets

## Installation

```bash
npm install elastic-input
```

## Quick Start

```tsx
import { ElasticInput } from 'elastic-input';
import type { FieldConfig } from 'elastic-input';

const fields: FieldConfig[] = [
  {
    name: 'status',
    label: 'Status',
    type: 'string',
    description: 'Account status',
    placeholder: 'Search statuses...',
  },
  {
    name: 'created',
    label: 'Created Date',
    type: 'date',
    description: 'When the record was created',
  },
  {
    name: 'price',
    label: 'Price',
    type: 'number',
    description: 'Item price',
  },
  {
    name: 'is_active',
    label: 'Active',
    type: 'boolean',
  },
];

function App() {
  return (
    <ElasticInput
      fields={fields}
      placeholder="Search... e.g. status:active AND price:>100"
      onSearch={(query, ast) => {
        console.log('Search:', query);
        console.log('AST:', ast);
      }}
      onChange={(query, ast) => {
        console.log('Changed:', query);
      }}
    />
  );
}
```

## Query Syntax

| Syntax | Example | Description |
|--------|---------|-------------|
| `field:value` | `status:active` | Field equals value |
| `field:"quoted value"` | `name:"John Doe"` | Quoted value with spaces |
| `field:>value` | `price:>100` | Greater than (also `>=`, `<`, `<=`) |
| `AND` / `OR` / `NOT` | `a AND b OR NOT c` | Boolean operators (case-insensitive) |
| `(...)` | `(a OR b) AND c` | Grouping with parentheses |
| `-field:value` | `-status:inactive` | Negation (shorthand for NOT) |
| `#name` | `#vip-active` | Saved search reference |
| `!partial` | `!recent` | History search reference |
| `value*` | `stat*` | Wildcard matching |
| `"phrase"` | `"error occurred"` | Bare phrase (full-text) |

Implicit AND is supported — `status:active level:ERROR` is equivalent to `status:active AND level:ERROR`.

## Props

### Required

| Prop | Type | Description |
|------|------|-------------|
| `fields` † | `FieldConfig[] \| () => Promise<FieldConfig[]>` | Field definitions for autocomplete and validation |

### Optional

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `onSearch` | `(query, ast) => void` | — | Called on search submission |
| `onChange` | `(query, ast) => void` | — | Called on every input change |
| `onValidationChange` | `(errors) => void` | — | Called when validation errors change |
| `value` | `string` | — | Controlled input value |
| `defaultValue` | `string` | — | Initial uncontrolled value |
| `savedSearches` | `SavedSearch[] \| (partial) => Promise<SavedSearch[]>` | — | Saved search definitions (sync array or async callback with partial) |
| `searchHistory` | `HistoryEntry[] \| (partial) => Promise<HistoryEntry[]>` | — | Search history entries (sync array or async callback with partial) |
| `fetchSuggestions` | `(field, partial) => Promise<SuggestionItem[]>` | — | Async suggestion provider for field values (called for all non-boolean fields) |
| `colors` † | `ColorConfig` | `DEFAULT_COLORS` | Syntax highlighting and UI colors |
| `styles` | `StyleConfig` | `DEFAULT_STYLES` | Structural/layout style overrides |
| `placeholder` | `string` | `"Search..."` | Placeholder text |
| `className` | `string` | — | CSS class for the outer container |
| `classNames` | `ClassNamesConfig` | — | Custom CSS classes for sub-elements (editor, dropdown, tokens, etc.) |
| `style` | `CSSProperties` | — | Inline styles for the outer container |
| `inputRef` | `(api) => void` | — | Receive an imperative API handle |
| `dropdown` † | `DropdownConfig` | `{}` | Dropdown behavior and rendering (open, autoSelect, triggers, renderers) — † applies to function values inside it, e.g. `open` |
| `features` | `FeaturesConfig` | `{}` | Feature toggles (multiline, smartSelectAll, expandSelection, wildcardWrap, savedSearches, historySearch, clauseNavigation, valueNavigation, selectAllOnTabFocus, datePickerWheelNavigation) |
| `onKeyDown` | `(e) => void` | — | Called before internal keyboard handling |
| `onFocus` | `() => void` | — | Called when focus enters the component from outside (moves between editor and slots don't re-fire) |
| `onBlur` | `() => void` | — | Called when focus leaves the component entirely |
| `prefix` | `ReactNode \| (status: InputStatus) => ReactNode` | — | Content inside the input box, before the editor (e.g. an icon) |
| `suffix` | `ReactNode \| (status: InputStatus) => ReactNode` | — | Content inside the input box, after the editor (e.g. a search button) |
| `onTab` | `(context) => TabActionResult` | — | Override Tab key behavior (accept/blur/submit) |
| `onAcceptSuggestion` | `(context) => boolean \| void` | — | Called before a suggestion is inserted; return `false` to make the edit yourself |
| `validateValue` | `(ctx) => ValidateReturn` | — | Custom validation for all value types |
| `parseDate` | `(value: string) => Date \| null \| undefined` | — | Custom date parser. When given it decides alone which date values are valid (date math like `now-7d` aside), so it must accept every format you allow, including the `YYYY-MM-DD` the calendar inserts |
| `plainModeLength` | `number` | — | Character count at which highlighting, autocomplete, and validation are disabled for performance (`0` = always plain) |
| `interceptPaste` | `(text, event) => string \| null \| Promise<…>` | — | Transform or cancel pasted text before insertion; supports async |
| `mode` | `'editor' \| 'simple'` | `'editor'` | `'simple'` shows the query as boxes — see [Simple Mode](#simple-mode) |
| `boxes` | `BoxesConfig` | — | Simple mode's settings (`tabOnText`, `toSimple`, `toEditor`) |

† Needs a stable identity across renders — see [Prop Stability](#prop-stability).

## Standalone Calendar

The date grid inside the date picker is exported as `Calendar` — a pure, fully-controlled component that speaks Date objects. No mode toggle, no presets, no query syntax, no chrome: bring your own popover and footer content.

```tsx
import { Calendar } from 'elastic-input';

function DueDateField({ value, onChange }: { value: Date | null; onChange: (d: Date) => void }) {
  return (
    <Calendar mode="single" start={value} onChange={onChange}>
      <button onClick={() => onChange(new Date())}>Today</button>
    </Calendar>
  );
}
```

In range mode, `onChange(start, end)` fires only when the second click completes the range (sorted ascending) — the in-progress selection renders but isn't reported. `children` render below the grid.

Pass `wheelNavigation` to step the view with the mouse wheel (month/year/decade per tick by view level; page scroll suppressed over the calendar).

## Prop Stability

Almost every prop can be written inline: event handlers, `styles`, `classNames`, `features`, and renderers are all wired through refs or destructured to primitives internally, so a new identity per render costs nothing.

**Four props are compared by identity** and do real work when it changes. Give these a stable reference (module constant, `useMemo`, or `useCallback`):

| Prop | What happens on every render if the identity is unstable |
|------|----------------------------------------------------------|
| `fields` (array) | If the **elements** are also new objects, the autocomplete engine and validator are rebuilt, and the whole query is re-lexed, re-parsed, re-validated, and re-highlighted. A new array of the *same* element references (`[...FIELDS]`, `FIELDS.filter(...)`) is absorbed by a built-in shallow compare and costs nothing. |
| `fields` (async loader) | The loader is called again — a fetch loop. (If it resolves to the same element references, the result is absorbed and nothing rebuilds — but the redundant fetches remain.) |
| `colors` | The editor's highlighted HTML is rebuilt on every keystroke |
| `dropdown.open` (callback form) | The callback is re-invoked with `trigger: 'modeChange'`; returning `false` force-closes the dropdown you just opened |
| `validateValue` | The current query is re-validated (lexed, parsed, validated) on every render. Results are published only when they differ, so nothing loops, but the work is wasted. |

```tsx
// ❌ BAD: new identities on every render
function Search() {
  return (
    <ElasticInput
      fields={[{ name: 'status', type: 'string' }]}   // engine + validator rebuilt per render
      colors={{ ...DEFAULT_COLORS, error: '#f00' }}    // editor re-highlighted per keystroke
      dropdown={{ open: ctx => ctx.suggestions.length > 0 }}  // re-evaluated per render
    />
  );
}
```

```tsx
// ✅ GOOD: stable identities — hoist to module scope or memoize
const FIELDS: FieldConfig[] = [{ name: 'status', type: 'string' }];
const COLORS = { ...DEFAULT_COLORS, error: '#f00' };
const openWhenSuggestions = (ctx: DropdownOpenContext) => ctx.suggestions.length > 0;

function Search() {
  return (
    <ElasticInput
      fields={FIELDS}
      colors={COLORS}
      dropdown={{ open: openWhenSuggestions, maxSuggestions: 15 }}  // wrapper object itself is fine inline
      onChange={(q) => setQuery(q)}                                 // handlers are fine inline
      styles={{ inputBorderRadius: '10px' }}                        // fine inline
    />
  );
}
```

Values derived from state or props belong in `useMemo`/`useCallback` instead of module scope:

```tsx
const fields = React.useMemo(() => buildFields(schema), [schema]);
const colors = React.useMemo(
  () => (dark ? DARK_COLORS : DEFAULT_COLORS),
  [dark],
);
```

The `dropdown` and `features` wrapper objects themselves are safe to inline — only function values inside `dropdown` need stable identity. If your app compiles with React Compiler, it memoizes these automatically and no manual hoisting is needed.

## Field Configuration

```typescript
interface FieldConfig {
  name: string;           // Field identifier used in queries
  label?: string;         // Display label (used in autocomplete)
  type: FieldType;        // 'string' | 'number' | 'date' | 'boolean' | 'ip'
  aliases?: string[];     // Alternative names that resolve to this field
  operators?: string[];   // Allowed operators (future use)
  description?: string;   // Shown in autocomplete dropdown
  placeholder?: string | false; // Hint shown while typing a value (false to suppress)
  suggestions?: boolean;        // Whether fetchSuggestions is called (default true)
  hide?: boolean;               // Exclude from autocomplete dropdown but still validate without "Unknown field"
}
```

### Field Types

| Type | Autocomplete | Validation | Comparison Ops |
|------|-------------|------------|----------------|
| `boolean` | Shows `true` / `false` | Must be `true` or `false` | No |
| `number` | Shows hint "Enter a number" | Must be numeric | Yes (`>`, `>=`, `<`, `<=`) |
| `date` | Opens date picker with calendar | ISO dates, relative dates (`now-7d`) | Yes |
| `ip` | Shows hint "Enter an IP address" | Valid IPv4, supports wildcards (`192.168.*`) | No |
| `string` | No default hint (use `placeholder` for custom) | No validation (anything accepted) | No |

### Custom Field Matching

Field-name suggestions match by prefix, then substring, on the name, label, and aliases. To change that, pass `dropdown.filterFields`: it receives the visible fields and the typed partial (`''` at an empty position) and returns the fields to offer, in order. The built-in matching is exported as `defaultFilterFields`, so a fallback is a few lines:

```tsx
import { defaultFilterFields } from 'elastic-input';

// `fn` → firstName: the typed characters appear in order, not necessarily adjacent
const isSubsequence = (needle: string, hay: string) => {
  let i = 0;
  for (const ch of hay.toLowerCase()) if (ch === needle[i]) i++;
  return i === needle.length;
};

<ElasticInput
  fields={fields}
  dropdown={{
    filterFields: (fields, partial) => {
      const base = defaultFilterFields(fields, partial);
      return [...base, ...fields.filter(f => !base.includes(f) && isSubsequence(partial.toLowerCase(), f.name))];
    },
  }}
/>
```

It applies to field names only; value, operator, saved-search and history suggestions are unaffected. `maxSuggestions` is applied after it, and an inline function is fine.

## Imperative API

Access via `inputRef`:

```tsx
let api;

<ElasticInput
  fields={fields}
  inputRef={(ref) => { api = ref; }}
/>

// Later:
api.getValue();              // Returns current query string
api.setValue('status:active');// Sets query programmatically (undoable with Ctrl+Z)
api.focus();                 // Focuses the input
api.blur();                  // Blurs the input
api.isFocused();             // True while focus is in the editor, slot content, or dropdown
api.isFocused('editor');     // True only while the text editor itself has focus
api.getAST();                // Returns the parsed AST
api.getValidationErrors();   // Returns current validation errors
api.setValidationErrors(errors, query); // Shows errors from outside, e.g. your backend (see Validation)
api.getSelection();          // { start, end } character offsets, or null if the selection is elsewhere
api.setSelection(0, 6);      // Selects a range and focuses the input
api.submit();                // Submits like Enter: accepts a highlighted suggestion, then fires onSearch
api.openDropdown();          // Shows suggestions at the caret (same as Ctrl+Space)
api.closeDropdown();         // Closes the dropdown or date picker
api.acceptSuggestion();      // Accepts the highlighted suggestion without submitting; false if there is none
api.set({ value, selection });// Value and caret/selection as one edit (one undo step, one onChange)
```

These compose with `onSearch` and `onKeyDown` to change what Enter does:

```tsx
// Enter accepts and submits as usual, but the dropdown comes back afterwards
<ElasticInput onSearch={(query) => { runSearch(query); api.openDropdown(); }} />

// Enter only accepts a highlighted suggestion; it submits when nothing is highlighted
<ElasticInput
  onKeyDown={(e) => {
    if (e.key === 'Enter' && api.acceptSuggestion()) e.preventDefault();
  }}
/>
```

`openDropdown()` does nothing while the input is unfocused or when `dropdown.open` is `'never'`. A `dropdown.open` callback sees it as `trigger: 'ctrlSpace'`.

`set()` takes `{ value?, selection? }`, where `selection` is a caret offset or `{ start, end }`; whatever you omit stays as it is. It closes the dropdown and never steals focus.

### Customizing what a suggestion inserts

`onAcceptSuggestion` fires just before a suggestion is inserted — by Tab, Enter, a click, or the API. Return `false` and make the edit yourself with `api.set()`:

```tsx
// Accepting the `tags` field gives `tags:(|)` with the caret between the parens
<ElasticInput
  onAcceptSuggestion={({ suggestion, cursorContext, query }) => {
    if (cursorContext.type !== 'FIELD_NAME' || suggestion.text !== 'tags:') return;
    const head = query.slice(0, suggestion.replaceStart) + 'tags:(';
    api.set({ value: head + ')' + query.slice(suggestion.replaceEnd), selection: head.length });
    return false;
  }}
/>
```

`suggestion.replaceStart`/`replaceEnd` are the range of `query` the default insert would have replaced. The context also carries `event`, the key press or click that triggered the accept (`undefined` when it came from the API). The rest of the accept still runs: Enter on a value still submits, and suggestions are re-checked at the new caret.

## Prefix / Suffix Slots

`prefix` and `suffix` render content *inside* the input's bordered box, before/after the text. Layout reserves their space automatically — no padding overrides needed. Pass a render prop to react to live input state:

```tsx
let api;

<ElasticInput
  fields={fields}
  inputRef={(ref) => { api = ref; }}
  onSearch={(query, ast) => runSearch(query, ast)}
  suffix={({ value, isValid }) => (
    <button
      aria-label="Search"
      disabled={!value.trim() || !isValid}
      onClick={() => api.submit()}
    >
      🔍
    </button>
  )}
/>
```

The status object is `{ value, ast, errors, isValid, isLoading, isOpen, isFocused }`. Clicking slot content keeps the editor's focus, caret, and open dropdown intact, and `api.submit()` submits exactly what pressing Enter would — including accepting a highlighted suggestion first. Slot wrappers get `ei-prefix` / `ei-suffix` classes (plus `classNames.prefix` / `classNames.suffix`) for styling.

## Validation

Validation runs automatically on every input change. Errors appear as red wavy underlines beneath the invalid text. Hover over a squiggly to see the error message.

### Deferred Display

Errors are only shown visually after the cursor moves away from the error range, so the user isn't distracted while still typing.

### External Error Access

Use `onValidationChange` to receive errors outside the component:

```tsx
<ElasticInput
  fields={fields}
  onValidationChange={(errors) => {
    // errors: Array<{ message: string, start: number, end: number, field?: string }>
    if (errors.length > 0) {
      console.log('Validation errors:', errors);
    }
  }}
/>
```

Or use the imperative API:

```tsx
const errors = api.getValidationErrors();
```

### Errors From Your Backend

When a submitted query comes back with errors of its own, show them with `api.setValidationErrors`:

```tsx
<ElasticInput
  fields={fields}
  inputRef={(ref) => { api = ref; }}
  onSearch={async (query) => {
    const res = await runSearch(query);
    api.setValidationErrors(
      res.errors.map((e) => ({ message: e.message, start: e.from, end: e.to })),
      query, // optional: ignore the call if the input no longer holds this text
    );
  }}
/>
```

They are underlined immediately, reported with `type: 'EXTERNAL'` alongside the built-in errors, and dropped as soon as the text changes. Each call replaces the previous external errors; `[]` clears them. Use `severity: 'warning'` for anything that shouldn't mark the query invalid.

### Custom Validators

```typescript
const fields: FieldConfig[] = [
  {
    name: 'rating',
    type: 'number',
    validate: (value) => {
      const n = Number(value);
      return (n >= 1 && n <= 5) ? null : 'Rating must be between 1 and 5';
    },
  },
  {
    name: 'phone',
    type: 'string',
    validate: (value) =>
      /^[\d\-\+\(\)\s]+$/.test(value) ? null : 'Invalid phone format',
  },
];
```

## Saved Searches

Reference saved queries with `#`:

```tsx
const savedSearches = [
  { id: '1', name: 'vip-active', query: 'status:active AND is_vip:true', description: 'All active VIPs' },
  { id: '2', name: 'high-value', query: 'deal_value:>10000', description: 'Deals over $10k' },
];

<ElasticInput
  fields={fields}
  savedSearches={savedSearches}
/>
```

Type `#` in the input to see saved search suggestions. Selecting one replaces the `#token` with the saved query text.

Supports async loading with per-keystroke filtering:

```tsx
<ElasticInput
  fields={fields}
  savedSearches={async (partial) => {
    const res = await fetch(`/api/saved-searches?q=${partial}`);
    return res.json();
  }}
/>
```

## Search History

Reference previous searches with `!`:

```tsx
const history = [
  { query: 'status:active AND deal_value:>5000', label: 'Active high-value deals' },
  { query: 'level:ERROR AND service:api-gateway', label: 'API errors' },
];

<ElasticInput
  fields={fields}
  searchHistory={history}
/>
```

Type `!` to see history suggestions. Selecting one inserts the query (wrapped in parentheses if it contains boolean operators).

Supports async loading with per-keystroke filtering:

```tsx
<ElasticInput
  fields={fields}
  searchHistory={async (partial) => {
    const res = await fetch(`/api/history?q=${partial}`);
    return res.json();
  }}
/>
```

## Async Suggestions

Provide dynamic suggestions for field values. Called for all non-boolean field value contexts when provided:

```tsx
<ElasticInput
  fields={fields}
  fetchSuggestions={async (fieldName, partial) => {
    const res = await fetch(`/api/suggest?field=${fieldName}&q=${partial}`);
    const data = await res.json();
    return data.map(item => ({
      text: item.value,
      label: item.display,
      description: item.desc,
      type: fieldName,
    }));
  }}
  dropdown={{ suggestDebounceMs: 300 }}
/>
```

## Simple Mode

Query syntax is not for everyone. With `mode="simple"` the same query is shown as a row of boxes: one per top-level filter, each with a × that removes it and its field name as a label. Offer it as a toggle and re-render with the prop.

```tsx
const [simple, setSimple] = useState(true);

<ElasticInput
  fields={fields}
  mode={simple ? 'simple' : 'editor'}
  onSearch={(query) => runSearch(query)}
/>
```

**The text is still the query.** `status:active name:(jon smith) free words` shows as `[× status: active] [× name: jon smith] [× free words]`, and `value`, `onChange`, `onSearch` and the API give and take that same string. There is no list of entries to keep in sync, and switching `mode` on a mounted input shows the same text in the other view.

What it does for the user:

- A value is typed as if it were always in parens: a space keeps you in the field (`status:active lead` is `status:(active lead)` in the text). Tab, Enter, the right arrow, a click past the box or a value taken from the list moves on to the next filter.
- The arrow keys treat boxes as big characters: Left from a value's start selects the box, Backspace removes it, Shift+Arrow takes more boxes. A field name is not editable; remove the box and add another.
- Tab walks from value to value and then to the end of the text, where the next filter is typed, and leaves the input from there.
- A filter that was never given a value (`status:`) is removed when the search is submitted.

`boxes` holds the mode's own settings:

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `tabOnText` | `'box' \| 'field'` | `'box'` | What Tab does with a word being typed at the end when no suggestion is highlighted: leave it as a free-text box, or make it a field name (`word:`) with the caret in its empty value |
| `toSimple` | `(query: string) => string` | — | Rewrites the text when `mode` goes from `'editor'` to `'simple'` |
| `toEditor` | `(query: string) => string` | — | Rewrites the text when `mode` goes from `'simple'` to `'editor'`, after the parens simple mode added and no longer needs are stripped |

`toSimple` and `toEditor` are called once per switch on a mounted input, never at mount and never on `onChange` or `onSearch`; the result is one undo entry and one `onChange`.

Look: a box has no border. The × and label take `colors.boxLabel`, `boxRemove` and `boxActive` (the box the caret is in, and the × under the pointer); a box selected as a whole shows a pill in `colors.boxSelected`. For a stylesheet there are `ei-box`, `ei-box--active`, `ei-box--selected`, `ei-box--open`, `ei-box__remove`, `ei-box__label`, `ei-box__value` and `ei-box__paren`; the × and label carry an inline `color`, so a rule on them needs `!important`.

Not available in simple mode: `features.expandSelection` and `features.formatQuery`. `smartSelectAll`, `valueNavigation` and `selectAllOnTabFocus` are not read, as the mode has its own Ctrl+A, Tab and focus behaviour. Phones are supported on a best-effort basis (tested on Android): there is no way to select several boxes by touch.

`BEHAVIORS.md` §16 has every rule.

## Keyboard Shortcuts

| Key | Context | Behavior |
|-----|---------|----------|
| Tab | Dropdown open | Accept suggestion; append space if completing a value/search/history at end of input |
| Tab / Shift+Tab | `features.valueNavigation` | Select the next / previous value and show its field's choices; leave the input at either end (with `end: true`, Tab stops at the end of the text first) |
| Enter | Dropdown open (field value) | Accept value and submit search |
| Enter | Dropdown open (other) | Accept suggestion without submitting |
| Enter | No dropdown | Submit search |
| Ctrl+Enter | Any | Force submit, bypassing autocomplete |
| Escape | Dropdown/picker open | Close without accepting |
| Arrow Up/Down | Dropdown open | Navigate suggestions |
| Arrow Left/Right | Any | Move cursor; suggestions update for new position |

## Mobile

The input works on phones and tablets without configuration: the on-screen keyboard is told not to capitalize or autocorrect and its return key reads Search; on touch devices the editor font defaults to 16px (so iOS does not zoom into it) unless you set `styles.fontSize`; validation messages open with a tap on the underlined text, since there is no hover; and the dropdown and date picker position themselves against the visible viewport, so the keyboard does not cover them.

Below 640px (and on a phone in landscape, under 500px tall) the suggestions switch from the floating dropdown to a **bar** under the text — a button reading "16 suggestions" plus the top matches as tappable chips — and the button opens a near-full-screen **sheet** with the full list (or the date picker) in finger-sized rows. Force either look with `dropdown.presentation: 'floating' | 'sheet'` (default `'auto'`). The bar floats flush under the input by default, covering whatever sits there while focused; `dropdown.barPlacement: 'inline'` puts it inside the box as a second row instead, which grows the box but pushes content down rather than covering it; style them via `classNames.bar` / `classNames.sheet`. The demo is responsive too — `npm run dev:host` serves it to a phone on your network.

The bar's ⋯ button opens a short menu — a Cut / Copy / Select all row, Saved searches and History when those are enabled, Clear, and anything you add with `barActions`; each entry gets the current query and the imperative API:

```tsx
<ElasticInput
  fields={fields}
  barActions={[
    { id: 'format', label: 'Format', onSelect: ({ query, api }) => api.setValue(formatQuery(query)) },
  ]}
/>
```

## Theming

### Colors

```tsx
import { ElasticInput, DARK_COLORS } from 'elastic-input';
import type { ColorConfig } from 'elastic-input';

// Use the built-in dark preset
<ElasticInput fields={fields} colors={DARK_COLORS} />

// Or customize individual colors
const myColors: ColorConfig = {
  fieldName: '#0550ae',
  fieldValue: '#1a7f37',
  operator: '#cf222e',
  booleanOp: '#8250df',
  quoted: '#0a3069',
  paren: '#656d76',
  savedSearch: '#bf8700',
  historyRef: '#6639ba',
  wildcard: '#953800',
  error: '#cf222e',
  background: '#ffffff',
  text: '#1f2328',
  placeholder: '#656d76',
  cursor: '#1f2328',
  dropdownSelected: '#0969da',
  dropdownHover: '#f6f8fa',
  // Per-field-type value colors (overrides fieldValue for typed fields)
  valueTypes: {
    string: '#0550ae',
    number: '#0a3069',
    date: '#8250df',
    boolean: '#cf222e',
    ip: '#116329',
  },
};
```

### Structural Styles

```tsx
import { ElasticInput, DARK_STYLES } from 'elastic-input';
import type { StyleConfig } from 'elastic-input';

const myStyles: StyleConfig = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '16px',
  inputPadding: '12px 16px',
  inputBorderRadius: '12px',
  inputFocusBorderColor: '#7c3aed',
  inputFocusShadow: '0 0 0 3px rgba(124, 58, 237, 0.3)',
  dropdownBorderRadius: '12px',
  dropdownShadow: '0 12px 32px rgba(0, 0, 0, 0.2)',
};

<ElasticInput fields={fields} styles={myStyles} />
```

### Active Clause

Users lose track of which filter a value belongs to: in `name:john smith` the `smith` is a separate term, while in `name:(john smith)` it is part of the name filter. The innermost filter the caret is in — a `field:value`, a `field:(…)` group, a range or a bare term, never an enclosing `(…)` group — carries `ei-clause--active` on all of its spans (whitespace included, so a background reads as one block), and `classNames.activeClause` adds your own class. Nothing is styled by default; give it a rule in your stylesheet. Token spans carry inline `color` and `font-weight`, so a rule for those two needs `!important`; background, outline and text-decoration apply directly.

```css
.ei-clause--active { background: rgba(9, 105, 218, 0.08); }
```

### Full Dark Mode

```tsx
import { DARK_COLORS, DARK_STYLES } from 'elastic-input';

<ElasticInput
  fields={fields}
  colors={DARK_COLORS}
  styles={DARK_STYLES}
/>
```

## AST Output

The `onSearch` and `onChange` callbacks receive a parsed AST alongside the raw query string. AST node types:

| Node Type | Description | Example |
|-----------|-------------|---------|
| `FieldValue` | Field:value pair | `status:active` |
| `BooleanExpr` | AND/OR expression | `a AND b` |
| `Not` | Negation | `NOT x`, `-x` |
| `Group` | Parenthesized group | `(a OR b)` |
| `BareTerm` | Unstructured text | `hello`, `"phrase"` |
| `SavedSearch` | Saved search ref | `#my-search` |
| `HistoryRef` | History ref | `!recent` |
| `Error` | Parse error | malformed input |

All nodes include `start` and `end` character offsets for mapping back to the source text.

## Advanced: Using the Parser Directly

The lexer, parser, and validator are exported for standalone use:

```typescript
import { Lexer, Parser, Validator } from 'elastic-input';
import type { FieldConfig } from 'elastic-input';

const query = 'status:active AND price:>100';

// Tokenize
const lexer = new Lexer(query);
const tokens = lexer.tokenize();

// Parse to AST
const parser = new Parser(tokens);
const ast = parser.parse();

// Validate
const fields: FieldConfig[] = [
  { name: 'status', type: 'string' },
  { name: 'price', type: 'number' },
];
const validator = new Validator(fields);
const errors = validator.validate(ast);
```

## Standalone Syntax Highlighting

The syntax highlighter is a pure function — no React or DOM required. Use it to render highlighted queries anywhere (read-only displays, logs, documentation):

```typescript
import { Lexer, buildHighlightedHTML, DEFAULT_COLORS } from 'elastic-input';

const tokens = new Lexer('status:active AND price:>100').tokenize();
const html = buildHighlightedHTML(tokens, DEFAULT_COLORS);
// Returns an HTML string with inline styles — set innerHTML on any element
```

Pass `HighlightOptions` for matched-paren highlighting:

```typescript
buildHighlightedHTML(tokens, DEFAULT_COLORS, { cursorOffset: 5 });
```

## Standalone Utilities

Pure functions (no React or DOM), useful outside the input:

```typescript
import { normalizeTypographicChars, validateDate, findMatchingParen, atTermBoundary, isOnOperatorToken, Lexer } from 'elastic-input';

// Smart quotes, dashes, NBSP, fullwidth chars → ASCII (applied to every paste)
normalizeTypographicChars('status:“active” — now');   // 'status:"active" - now'

// The date check the Validator uses: ranges, date math, then your parseDate or the built-in formats
validateDate('now-1d/d');                       // null (valid)
validateDate('[2024-01-01 TO now]');            // null
validateDate('yesterday');                      // '"yesterday" is not a valid date. …'
validateDate('yesterday', myParseDate);         // null if myParseDate accepts it
validateDate('2024-02-31');                     // an error: no such day
validateDate('2024-01-15', myParseDate);        // an error unless myParseDate accepts it: a parser decides alone

// Paren pairing at a caret offset (IDE rules: char before the caret wins)
findMatchingParen(new Lexer('(a OR b)').tokenize(), 1);  // { openStart: 0, closeStart: 7 }

// The `dropdown.open: 'input'` momentum rule: is nothing being typed at the caret?
atTermBoundary('(a)', 3);                       // true  — caret touches a closing delimiter
atTermBoundary('sta', 3);                       // false — mid-word

// The `dropdown.open: 'always'` suppression: caret on AND/OR/NOT or a ~N/^N suffix?
isOnOperatorToken(new Lexer('a AND b').tokenize(), 3);  // true
```

Two more come with [simple mode](#simple-mode):

```typescript
import { stripRedundantParens, collectBoxes, Lexer, Parser } from 'elastic-input';

// Parens that group nothing are removed; what simple mode applies when a box is left
stripRedundantParens('status:(active ) (x:1)');   // 'status:active x:1'
stripRedundantParens('status:(a OR b)');          // unchanged: the grouping means something

// The boxes of a query, for debugging: each with its range, its value region and its hidden parens
const text = 'status:(a b) free words';
collectBoxes(new Parser(new Lexer(text).tokenize()).parse(), text);
// [{ kind: 'group', field: 'status', start: 0, end: 12, value: { start: 8, end: 11 }, hidden: [...] },
//  { kind: 'terms', start: 13, end: 23, value: { start: 13, end: 23 }, hidden: [], tail: 18 }]
```

A `dropdown.open` callback can also return a preset name (`'always'`, `'input'`, `'manual'`, `'never'`) to apply the built-in behavior for that evaluation — handle your own cases and fall back to a preset for the rest:

```tsx
// Never for field values; otherwise exactly like 'always'
<ElasticInput dropdown={{ open: ctx => (ctx.context.type === 'FIELD_VALUE' ? false : 'always') }} />
```

## Query Formatting

Pretty-print messy or minified queries with `formatQuery` — a pure function (no React or DOM required):

```typescript
import { formatQuery } from 'elastic-input';

formatQuery('(status:active OR status:lead) AND deal_value:>5000 AND NOT tags:churned');
// (status:active OR status:lead)
// AND deal_value:>5000
// AND NOT tags:churned

formatQuery('(  (status:active AND deal_value:>10000) OR (status:lead AND tags:enterprise)  ) AND created:[2024-01-01 TO 2024-12-31]');
// (
//   status:active AND deal_value:>10000
//   OR status:lead AND tags:enterprise
// )
// AND created:[2024-01-01 TO 2024-12-31]
```

Accepts a raw query string or a pre-parsed `ASTNode`. Options control line-break threshold and indentation:

```typescript
import type { FormatQueryOptions } from 'elastic-input';

formatQuery(query, { maxLineLength: 80, indent: '\t' });
```

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `maxLineLength` | `number` | `60` | Lines shorter than this stay inline |
| `indent` | `string` | `'  '` (2 spaces) | Indent string per nesting level |
| `whitespaceOperator` | `string` | — | Replace implicit AND (whitespace) with this operator (e.g. `'AND'`, `'&&'`) |

## Requirements

### Runtime (Browser)

| Browser | Minimum Version |
|---------|----------------|
| Chrome  | 85+            |
| Firefox | 103+           |
| Safari  | 16.4+          |
| Edge    | 85+ (Chromium) |

The compiled output targets **ES2018**. Uses modern Range/Selection APIs for text insertion (no deprecated `document.execCommand`).

### Build / Development

| Dependency | Minimum Version |
|------------|----------------|
| Node.js    | 18.0.0+        |
| React      | 16.8.0+ (hooks) |
| React DOM  | 16.8.0+        |

These constraints are also declared in `package.json` via `engines` and `browserslist`.

No runtime dependencies beyond React/ReactDOM.

## Development

```bash
yarn install
yarn dev          # Start demo dev server
yarn dev:host     # Same, reachable from a phone on your network (opens on 0.0.0.0)
yarn test         # Run tests
yarn test:watch   # Run tests in watch mode
yarn build        # Build library (ES + CJS)
yarn build:demo   # Build demo page
```

## License

MIT
