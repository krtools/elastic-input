import * as React from 'react';
import { ASTNode } from './parser/ast';
import { CursorContext } from './parser/Parser';
import { Token } from './lexer/tokens';
import { Suggestion } from './autocomplete/suggestionTypes';
import { ValidationError } from './validation/Validator';
import type { ParseDateFn } from './validation/dateValidator';
import { FormatQueryOptions } from './utils/formatQuery';

/** Supported field types for search fields. Determines validation rules and autocomplete behavior. */
export type FieldType = 'string' | 'number' | 'date' | 'boolean' | 'ip';

/** Structured result from a custom validation callback, allowing explicit severity control. */
export interface ValidationResult {
  /** Human-readable message. */
  message: string;
  /** `'error'` (default) renders red squiggles; `'warning'` renders amber squiggles. */
  severity: 'error' | 'warning';
}

/** Return type for the `validateValue` callback. A plain string is treated as an error. */
export type ValidateReturn = string | ValidationResult | null;

/**
 * Context passed to the top-level `validateValue` callback describing the value being validated.
 */
export interface ValidateValueContext {
  /** The raw value string being validated. */
  value: string;
  /** Where this value appears in the query. */
  position: 'field_value' | 'range_start' | 'range_end' | 'bare_term' | 'field_group_term';
  /** Field name, if this value is associated with a field (absent for bare terms). */
  fieldName?: string;
  /** Resolved FieldConfig, if this value is associated with a known field. */
  fieldConfig?: FieldConfig;
  /** Whether the value is double-quoted (phrase). */
  quoted: boolean;
  /** Comparison operator if present (e.g. `>`, `>=`, `<`, `<=`). Only for field_value position. */
  operator?: string;
  /** For range bounds: whether the bound is inclusive (`[`/`]`) or exclusive (`{`/`}`). */
  inclusive?: boolean;
}

/**
 * Live component state passed to `prefix`/`suffix` render props.
 * Recomputed on every input, validation, focus, and dropdown change.
 */
export interface InputStatus {
  /** The current raw query string. */
  value: string;
  /** The current parsed AST, or `null` if the input is empty. */
  ast: ASTNode | null;
  /** Current validation errors, including syntax errors and warnings. */
  errors: ValidationError[];
  /** True when there are no error-severity validation errors. Warnings do not
   *  block validity, and an omitted `severity` counts as an error. */
  isValid: boolean;
  /** True while the async-suggestion "Searching..." spinner is showing. */
  isLoading: boolean;
  /** True while the autocomplete dropdown or date picker is visible. */
  isOpen: boolean;
  /** True while focus is inside the component (the editor or slot content). */
  isFocused: boolean;
}

/**
 * Content for the `prefix`/`suffix` slots: a static React node, or a render
 * prop that receives the live {@link InputStatus}.
 */
export type SlotContent = React.ReactNode | ((status: InputStatus) => React.ReactNode);

/** Configuration for a searchable field. Defines the field's name, type, and validation behavior. */
export interface FieldConfig {
  /** Field name used in queries (e.g. `status` in `status:active`). */
  name: string;
  /** Alternative names that resolve to this field. Typing an alias (e.g. `contact_name:value`) behaves identically to using `name`. */
  aliases?: string[];
  /** Human-readable label shown in autocomplete suggestions. Falls back to `name` if omitted. */
  label?: string;
  /** Data type that determines validation and autocomplete behavior. */
  type: FieldType;
  /** Allowed comparison operators. Defaults to `>`, `>=`, `<`, `<=` for number/date fields. */
  operators?: string[];
  /** Description shown alongside the field in autocomplete suggestions. */
  description?: string;
  /** Custom placeholder hint shown in the dropdown while typing a value for this field (e.g. "Search by company name..."). Overrides the default type-based hint. Set to `false` to suppress the hint entirely. */
  placeholder?: string | false;
  /** Whether `fetchSuggestions` should be called for this field. Defaults to `true`. Set to `false` to skip the async fetch entirely (no "Searching..." spinner, no dropdown). */
  suggestions?: boolean;
  /** When `true`, the field is excluded from autocomplete suggestions but still validates without an "Unknown field" error. Useful for fields that exist in the schema but should not be advertised to users. */
  hide?: boolean;
  /**
   * Sheet presentation (phones): after this field is picked from the sheet, keep
   * the sheet open to pick its value — the date picker, or the value list. For
   * fields a user chooses from a small set, and dates. By default the sheet
   * closes on every pick. @default false
   */
  followUp?: boolean;
}

/** A saved/named search that users can reference with `#name` syntax. */
export interface SavedSearch {
  /** The saved search reference including the `#` prefix (e.g. `#vip-active`). Inserted as-is on acceptance. */
  query: string;
  /** Optional display label in the autocomplete dropdown. Falls back to `query`. */
  label?: string;
  /** Optional description shown below the label (e.g. date, category). Rendered as-is. */
  description?: React.ReactNode;
}

/** A previous search query that users can reference with `!` syntax. */
export interface HistoryEntry {
  /** The query string from the history entry. */
  query: string;
  /** Optional label for display in the autocomplete dropdown. Falls back to `query`. */
  label?: string;
  /** Optional description shown below the label (e.g. date, category). Rendered as-is. */
  description?: React.ReactNode;
}

/** An item returned by the async `fetchSuggestions` callback for field value autocomplete. */
export interface SuggestionItem {
  /** The value to insert when this suggestion is accepted. */
  text: string;
  /** Display label in the dropdown. Falls back to `text` if omitted. */
  label?: string;
  /** Additional description shown alongside the suggestion. */
  description?: string;
  /** Category label (e.g. "string", "recent") shown as a badge in the dropdown. */
  type?: string;
}

/**
 * Color overrides for syntax highlighting and UI elements.
 * All values are CSS color strings (hex, rgb, etc.). Omitted keys fall back to `DEFAULT_COLORS`.
 */
export interface ColorConfig {
  /** Field name in `field:value` pairs (e.g. `status` in `status:active`). */
  fieldName?: string;
  /** Field value in `field:value` pairs (e.g. `active` in `status:active`). */
  fieldValue?: string;
  /** Comparison operators (`>`, `>=`, `<`, `<=`). */
  operator?: string;
  /** Boolean operators (`AND`, `OR`, `NOT`). */
  booleanOp?: string;
  /** Double-quoted phrase values (`"hello world"`). Single quotes are not quote delimiters. */
  quoted?: string;
  /** Parentheses (`(`, `)`). */
  paren?: string;
  /** Saved search references (`#name`). */
  savedSearch?: string;
  /** History references (`!query`). */
  historyRef?: string;
  /** Wildcard characters (`*`, `?`). */
  wildcard?: string;
  /** Validation error underlines and tooltips. */
  error?: string;
  /** Background color for input, dropdown, and tooltips. */
  background?: string;
  /** Default text color. */
  text?: string;
  /** Placeholder text color. */
  placeholder?: string;
  /** Cursor (caret) color. */
  cursor?: string;
  /** Background of the selected dropdown item. */
  dropdownSelected?: string;
  /** Background of hovered dropdown items. */
  dropdownHover?: string;
  /** Regex delimiter slashes (`/`). */
  regexDelimiter?: string;
  /** Regex character classes (`[abc]`, `[^0-9]`). */
  regexCharClass?: string;
  /** Regex group parentheses and non-capturing groups (`(?:`, `(?=`). */
  regexGroup?: string;
  /** Regex escape sequences (`\d`, `\w`, `\.`). */
  regexEscape?: string;
  /** Regex quantifiers (`+`, `*`, `?`, `{n,m}`). */
  regexQuantifier?: string;
  /** Regex anchors (`^`, `$`). */
  regexAnchor?: string;
  /** Regex alternation operator (`|`). */
  regexAlternation?: string;
  /** Regex literal text. */
  regexText?: string;
  /** Background highlight for matched parenthesis pairs. */
  matchedParenBg?: string;
  /** Warning-severity squiggly underlines (e.g. ambiguous precedence). */
  warning?: string;
  /** Simple mode: a box's field label and prefix. */
  boxLabel?: string;
  /** Simple mode: a box's × button, a disc with the cross cut out of it. */
  boxRemove?: string;
  /** Simple mode: the label and × of the box the caret is in. */
  boxActive?: string;
  /** Simple mode: background of a selected box. */
  boxSelected?: string;
  /** Per-field-type value colors. Overrides `fieldValue` for values belonging to a typed field. */
  valueTypes?: {
    string?: string;
    number?: string;
    date?: string;
    boolean?: string;
    ip?: string;
  };
}

/**
 * Structural and layout style overrides for the input and dropdown.
 * All string values are CSS values. Omitted keys fall back to `DEFAULT_STYLES`.
 */
export interface StyleConfig {
  /** Shared font family across input, dropdown, and placeholders. */
  fontFamily?: string;
  /** Base font size for the input. */
  fontSize?: string;
  /** Line height for the input text and placeholder. @default '1.5' */
  lineHeight?: string;
  /** Minimum height of the input element. */
  inputMinHeight?: string;
  /**
   * Maximum height of the editor before its text scrolls (a `max-height` on
   * the container cannot do this: a flex row does not shrink its items).
   * @default 'none'
   */
  inputMaxHeight?: string;
  /** Padding inside the input element. */
  inputPadding?: string;
  /** Border width of the input element. */
  inputBorderWidth?: string;
  /** Border color of the input element (unfocused). */
  inputBorderColor?: string;
  /** Border radius of the input element. */
  inputBorderRadius?: string;
  /** Border color when the input is focused. */
  inputFocusBorderColor?: string;
  /** Box shadow when the input is focused (e.g. focus ring). */
  inputFocusShadow?: string;
  /** Border color of the autocomplete dropdown. */
  dropdownBorderColor?: string;
  /** Border radius of the autocomplete dropdown. */
  dropdownBorderRadius?: string;
  /** Box shadow of the autocomplete dropdown. */
  dropdownShadow?: string;
  /** Maximum height of the dropdown before scrolling. */
  dropdownMaxHeight?: string;
  /** Minimum width of the dropdown. */
  dropdownMinWidth?: string;
  /** Maximum width of the dropdown. */
  dropdownMaxWidth?: string;
  /** CSS z-index for the dropdown and date picker portals. */
  dropdownZIndex?: number;
  /** Padding for each dropdown item. */
  dropdownItemPadding?: string;
  /** Font size for dropdown item text. */
  dropdownItemFontSize?: string;
  /** Gap between content elements inside a dropdown item (label, type badge, description). @default '8px' */
  dropdownItemContentGap?: string;
  /** Background color for type badges (unselected). */
  typeBadgeBg?: string;
  /** Background color for type badges (selected row). */
  typeBadgeSelectedBg?: string;
  /** Text color for type badges (unselected). */
  typeBadgeColor?: string;
  /** Text color for type badges (selected row). */
  typeBadgeSelectedColor?: string;
}

/**
 * Configuration for the autocomplete dropdown: when it appears, what it shows, and
 * how suggestion items are rendered. All properties are optional with sensible defaults.
 */
/** Context passed to a `dropdown.open` callback. */
/**
 * What exactly caused a dropdown update, finer than `trigger`: `typing` (keys, paste),
 * `ctrlSpace`, `api` (`api.openDropdown()`), `bar` (the bar's button or menu), `click`,
 * `arrowKeys` (caret movement), `focus`, `accept` (a suggestion or date was taken),
 * `valueNavigation` (Tab between values, §14), `fieldsLoaded` (async fields arrived),
 * `modeChange` (`dropdown.open` changed).
 */
export type DropdownSource =
  | 'typing' | 'ctrlSpace' | 'api' | 'bar' | 'click' | 'arrowKeys' | 'focus'
  | 'accept' | 'valueNavigation' | 'fieldsLoaded' | 'modeChange';

export interface DropdownOpenContext {
  /** What caused this evaluation. `'ctrlSpace'` also covers `api.openDropdown()` and the bar. */
  trigger:'input' | 'navigation' | 'ctrlSpace' | 'modeChange';
  /** What exactly caused it; see `DropdownSource`. */
  source: DropdownSource;
  /** Current cursor context from the parser. */
  context: CursorContext;
  /** The query's tokens, as the engine saw them (for token-based helpers such as `isOnOperatorToken`). */
  tokens: Token[];
  /** Suggestions the engine has computed (may be empty). */
  suggestions: Suggestion[];
  /** Whether the dropdown is currently visible. */
  isOpen: boolean;
  /** Current query string. */
  value: string;
  /** Start offset of the text selection (same as `selectionEnd` when caret with no selection). */
  selectionStart: number;
  /** End offset of the text selection (same as `selectionStart` when caret with no selection). */
  selectionEnd: number;
}

/** The built-in `dropdown.open` behaviors. */
export type DropdownOpenPreset = 'always' | 'never' | 'manual' | 'input';

/**
 * Value for `dropdown.open`. A preset for common behaviors, or a callback
 * for custom logic.
 *
 * Callback return values:
 * - `true` — force the dropdown open (the engine still decides *what* to show)
 * - `false` — force the dropdown closed
 * - `null` — no opinion; let the engine decide
 * - a preset name — apply that preset's behavior to this evaluation, so the
 *   callback only has to handle its own cases (and inherits future preset fixes)
 */
export type DropdownOpenProp =
  | DropdownOpenPreset
  | ((ctx: DropdownOpenContext) => boolean | null | DropdownOpenPreset);

/**
 * When the first suggestion is pre-highlighted, so Enter and Tab take it:
 * - `'partial'` (alias `false`, the default) — once a partial has been typed
 * - `'always'` (alias `true`) — whenever the list opens or refreshes, empty partial included
 * - `'input'` — only when typing opened or refreshed the list, whatever the partial;
 *   never on a click, caret move, focus or Ctrl+Space
 * - `'never'` — only the arrow keys highlight
 * A callback decides per update from the same context `open` gets. A value-navigation
 * landing (§14) never pre-highlights, whatever this says.
 */
export type AutoSelectPreset = 'partial' | 'always' | 'input' | 'never';
export type AutoSelectProp = boolean | AutoSelectPreset | ((ctx: DropdownOpenContext) => boolean);

export interface DropdownConfig {
  /** Controls when the dropdown appears. Accepts a preset string or a callback.
   *  @default 'always' */
  open?: DropdownOpenProp;
  /**
   * Replaces the built-in field-name matching. Receives the visible fields
   * (`hide: true` excluded) and the typed partial — `''` at an empty position,
   * where the default returns every field — and returns the fields to offer,
   * in order; `maxSuggestions` is applied afterwards. Only field-name
   * suggestions use it; values, operators, saved searches and history do not.
   * Compose with the exported `defaultFilterFields` to add a fallback.
   */
  filterFields?: (fields: FieldConfig[], partial: string) => FieldConfig[];
  /** @deprecated Use `open` instead. */
  mode?: 'always' | 'never' | 'manual' | 'input';
  /** When true, the dropdown spans the full input width instead of following the caret. @default false */
  alignToInput?: boolean;
  /**
   * How suggestions are shown. `'floating'`: the caret-anchored dropdown.
   * `'sheet'`: a bar under the text with the suggestions as tappable chips and
   * a button that opens a bottom sheet with the full list (and the date
   * picker) — made for phones. `'auto'` uses `'sheet'` below 640px wide, or on a coarse
   * pointer below 500px tall (a phone in landscape).
   * @default 'auto'
   */
  presentation?: 'floating' | 'sheet' | 'auto';
  /**
   * Where the sheet presentation's bar goes. `'floating'`: flush under (or
   * above) the input box and drawn as part of it; the box keeps its size, so
   * nothing below it moves, but it is covered while the bar shows.
   * `'inline'`: a second row inside the box, which grows by that row while
   * focused and pushes what is below instead of covering it.
   * @default 'floating'
   */
  barPlacement?: 'floating' | 'inline';
  /** Maximum number of suggestions shown. @default 10 */
  maxSuggestions?: number;
  /** Debounce delay in ms for async `fetchSuggestions` calls. @default 200 */
  suggestDebounceMs?: number;
  /** Show the `#saved-search` hint in the dropdown. @default true */
  showSavedSearchHint?: boolean;
  /** Show the `!history` hint in the dropdown. @default true */
  showHistoryHint?: boolean;
  /** Show boolean operator suggestions (AND, OR, NOT). @default true */
  showOperators?: boolean;
  /** Show dropdown on navigation events (click, arrow keys, focus). When false,
   *  the dropdown only appears in response to typing. @default true */
  onNavigation?: boolean;
  /** Delay in ms before the dropdown appears on navigation events. Typing is always
   *  immediate. If the user types before the delay elapses, the timer is cancelled.
   *  Ignored when `onNavigation` is false. @default 0 */
  navigationDelay?: number;
  /** Delay in ms before showing the "Searching..." spinner on first entry into an
   *  async field. If the fetch resolves before the delay, the spinner never appears.
   *  Subsequent keystrokes preserve previous results regardless of this setting. @default 0 */
  loadingDelay?: number;
  /** Custom renderer for field value hints. Return a React element for rich content,
   *  or null/undefined for the default hint. */
  renderFieldHint?: (field: FieldConfig, partial: string) => React.ReactNode | null | undefined;
  /** Custom renderer for history suggestion items. Return a React element to replace
   *  the default layout, or null/undefined for the default. Give it a stable identity (define it outside render or in `useCallback`):
   *  rows are memoized on their props, and a new callback every render re-renders all of them
   *  on each selection change. */
  renderHistoryItem?: (entry: HistoryEntry, isSelected: boolean) => React.ReactNode | null | undefined;
  /** Custom renderer for saved search suggestion items. Return a React element to replace
   *  the default layout, or null/undefined for the default. Give it a stable identity (define it outside render or in `useCallback`):
   *  rows are memoized on their props, and a new callback every render re-renders all of them
   *  on each selection change. */
  renderSavedSearchItem?: (search: SavedSearch, isSelected: boolean) => React.ReactNode | null | undefined;
  /** Custom renderer for a header above the suggestion list. Return a React element,
   *  or null/undefined for no header. */
  renderHeader?: (context: CursorContext) => React.ReactNode | null | undefined;
  /** When the first suggestion is pre-highlighted: a preset or a callback, see
   *  `AutoSelectProp`. `true` is `'always'`, `false` is `'partial'`. @default 'partial' */
  autoSelect?: AutoSelectProp;
  /** Home/End navigate to the first/last dropdown item while the dropdown is open and
   *  an item is selected; with no item selected the keys move the text caret.
   *  - `true` — always jump within the dropdown
   *  - `'once'` — jump within the dropdown, but if the highlight is already on the
   *    first (Home) or last (End) item, let the key through to the text caret
   *  @default false */
  homeEndKeys?: boolean | 'once';
  /** Called when a suggestion source was searched and came back empty: an async fetch
   *  that returned nothing, or one of the built-in lists (field names, boolean values,
   *  saved searches, history). Return a React element to display in the dropdown
   *  (e.g. "No results for …"), or null/undefined to hide the dropdown.
   *  Not called where nothing was searched — during async loading, for a field with
   *  `suggestions: false`, for field values when no `fetchSuggestions` is provided,
   *  or inside a range. */
  renderNoResults?: (context: { cursorContext: CursorContext; partial: string }) => React.ReactNode | null | undefined;
  /** Controls the type badge shown in dropdown items.
   *  - `false` — hide the badge entirely
   *  - `true` (default) — show the raw `suggestion.type` string
   *  - callback `(type, suggestion) => ReactNode` — custom render per item; return null to hide
   *
   *  A callback should have a stable identity (defined outside render or in `useCallback`):
   *  rows are memoized on their props, and a new one every render re-renders all of them on
   *  each selection change.
   */
  renderType?: boolean | ((type: string, suggestion: SuggestionItem) => React.ReactNode | null | undefined);
}

/**
 * Feature toggles for optional editing behaviors. All default to false except `multiline`.
 */
/** Options for `features.valueNavigation` (§14). */
export interface ValueNavigationOptions {
  /** `'value'` (default) lands on the value text alone — inside quotes, parens or brackets, before
   *  `~`/`^` modifiers; `'whole'` on everything that applies to it, a range as one stop. */
  select?: 'value' | 'whole';
  /** Adjacent bare terms (`standalone value`) count as one value. @default false */
  contiguousTerms?: boolean;
  /** The end of the text is a stop: Tab from the last value puts the caret there, adding the
   *  space that separates the next term when it is missing, and the next Tab leaves the input.
   *  Off, Tab from the last value leaves the input. @default false */
  end?: boolean;
}

export interface FeaturesConfig {
  /** Shift+Enter inserts line breaks. `false` keeps the input single-line: newlines — typed,
   *  pasted, set programmatically, or present when the flag is turned off — become spaces. @default true */
  multiline?: boolean;
  /** First Ctrl+A selects current token, second selects all. @default false */
  smartSelectAll?: boolean;
  /** Alt+Shift+Arrow expands/shrinks selection through the AST. @default false */
  expandSelection?: boolean;
  /** Pressing `*` with a single value token selected wraps it in wildcards. @default false */
  wildcardWrap?: boolean;
  /** Enable Alt+Shift+F to pretty-print the query in-place using `formatQuery`.
   *  Pass `true` to enable with defaults, or a `FormatQueryOptions` object to
   *  customize `maxLineLength`, `indent`, and `whitespaceOperator`. @default false */
  formatQuery?: boolean | FormatQueryOptions;
  /** Enable `#name` saved-search syntax and autocomplete. When false, `#` is a regular character. @default false */
  savedSearches?: boolean;
  /** Enable `!query` history-search syntax and autocomplete. When false, `!` is a regular character. @default false */
  historySearch?: boolean;
  /** Enable Ctrl+Alt+Left/Right to navigate between clauses (field:value, groups, NOT expressions).
   *  The selection jumps to the next/previous clause, entering multi-clause groups and NOT wrappers. @default false */
  clauseNavigation?: boolean;
  /** Tab/Shift+Tab select the next/previous value — field values, bare terms, the contents of
   *  `field:(…)`, range bounds — and leave the input at either end. A landing opens the field's
   *  full list with nothing highlighted; a highlighted suggestion is accepted before any move, and
   *  `onTab` takes over entirely when given. `true` or a `ValueNavigationOptions`. @default false */
  valueNavigation?: boolean | ValueNavigationOptions;
  /** Select the entire query when the input gains focus via keyboard (Tab/Shift+Tab),
   *  matching native input behavior. Mouse/touch focus, `api.focus()`, and the window
   *  regaining focus place or restore the caret normally. @default false */
  selectAllOnTabFocus?: boolean;
  /** Mouse wheel over the date picker steps its view (month/year/decade per tick by view level);
   *  page scroll is suppressed over the picker. @default false */
  datePickerWheelNavigation?: boolean;
}

/**
 * Imperative API handle for the ElasticInput component.
 * Obtained via the `inputRef` callback prop.
 */
/** An entry in the bar's ⋯ menu (sheet presentation). */
export interface BarAction {
  /** Stable identity (React key). */
  id: string;
  label: string;
  /** Muted text at the right of the row, e.g. a shortcut. */
  hint?: string;
  /** Listed but not tappable. */
  disabled?: boolean;
  /** Called on tap, after the menu has closed. */
  onSelect: (ctx: BarActionContext) => void;
}

export interface BarActionContext {
  /** The query at the time of the tap. */
  query: string;
  /** The imperative API, for edits and follow-ups (`setValue`, `set`, `openDropdown`, `submit`, …). */
  api: ElasticInputAPI;
}

export interface ElasticInputAPI {
  /** Returns the current raw query string. */
  getValue: () => string;
  /** Programmatically sets the input value. Triggers re-lex, re-parse, and re-validate. */
  setValue: (value: string) => void;
  /** Focuses the input element. */
  focus: () => void;
  /** Blurs the input element. */
  blur: () => void;
  /**
   * Whether focus is inside the component — the editor, slot content, or the
   * dropdown/date picker (same meaning as `InputStatus.isFocused`). Pass
   * `'editor'` to ask whether the text editor itself has focus.
   */
  isFocused: (scope?: 'component' | 'editor') => boolean;
  /** Returns the current parsed AST, or `null` if the input is empty. */
  getAST: () => ASTNode | null;
  /** Returns the current validation errors (including syntax errors and external ones). */
  getValidationErrors: () => ValidationError[];
  /**
   * Adds errors from outside the component (e.g. a backend's response to a
   * submitted query) on top of the built-in ones. They are underlined
   * immediately, reported with `type: 'EXTERNAL'`, and dropped at the next
   * change to the text. Each call replaces the previous external errors;
   * `[]` clears them. Offsets refer to the text in the input.
   *
   * Pass `forQuery` to ignore the call when the input no longer holds that
   * exact text — a guard for responses that arrive after the user typed on.
   */
  setValidationErrors: (errors: ValidationError[], forQuery?: string) => void;
  /**
   * Returns the caret or selected range as character offsets (`start === end`
   * for a caret), or `null` when the page's selection is not in the editor.
   */
  getSelection: () => { start: number; end: number } | null;
  /** Selects a character range in the input. Focuses the input if not already focused. */
  setSelection: (start: number, end: number) => void;
  /**
   * Submits the current query through the same path as pressing Enter: if a
   * real suggestion is highlighted in the dropdown it is accepted first, then
   * `onSearch` fires with the resulting query. With no highlighted suggestion,
   * the dropdown closes and `onSearch` fires with the query as-is.
   */
  submit: () => void;
  /**
   * Shows suggestions for the current caret position — the same action as
   * Ctrl+Space, so it also opens in `'manual'` and `'input'` modes and a
   * `dropdown.open` callback sees `trigger: 'ctrlSpace'`. No-op when the
   * input is not focused or `dropdown.open` is `'never'`.
   */
  openDropdown: () => void;
  /** Closes the dropdown or date picker and cancels any pending suggestion fetch. */
  closeDropdown: () => void;
  /**
   * Accepts the highlighted suggestion without submitting — the same action
   * as the default Tab. Returns `false` (and does nothing) when no acceptable
   * suggestion is highlighted. `getValue()`, `getAST()` and
   * `getValidationErrors()` reflect the accepted text immediately.
   */
  acceptSuggestion: () => boolean;
  /**
   * Updates the value and/or selection as one edit: one undo entry, one
   * `onChange`. Omitted properties are left unchanged. Closes the dropdown
   * (call `openDropdown()` to bring it back). Never steals focus — the
   * selection is applied only while the input is focused.
   */
  set: (update: InputUpdate) => void;
}

/** Argument to `ElasticInputAPI.set`. */
export interface InputUpdate {
  /** The whole new query string. */
  value?: string;
  /** Caret offset, or a selected range, in the resulting value. Clamped to its length. */
  selection?: number | { start: number; end: number };
}

/** Context passed to the `onAcceptSuggestion` callback. */
export interface AcceptSuggestionContext {
  /**
   * The suggestion about to be inserted. `replaceStart`/`replaceEnd` are the
   * range of `query` the default insert would replace with `text`.
   */
  suggestion: Suggestion;
  /** Cursor context the suggestion was offered for (`FIELD_NAME`, `FIELD_VALUE`, …). */
  cursorContext: CursorContext;
  /** The query before the insert. */
  query: string;
  /**
   * The key press or click that triggered the accept. `undefined` when it
   * came from the API (`api.submit()`, `api.acceptSuggestion()`) or the date
   * picker.
   */
  event?: React.KeyboardEvent | React.MouseEvent;
}

/** Context passed to the `onTab` callback. */
export interface TabContext {
  /** The currently selected suggestion, or `null` if nothing is highlighted. */
  suggestion: Suggestion | null;
  /** Current cursor context (what the user is typing). */
  cursorContext: CursorContext;
  /** The current raw query string. */
  query: string;
}

/** Return type for the `onTab` callback. Each action defaults to `false` when omitted. */
export interface TabActionResult {
  /** Accept the currently selected suggestion (if any). */
  accept?: boolean;
  /** Move focus out of the input. */
  blur?: boolean;
  /** Trigger `onSearch` with the current (post-accept) query. */
  submit?: boolean;
}

/**
 * Custom CSS class names for key DOM elements.
 * Applied alongside the static `ei-*` classes (not replacing them).
 */
export interface ClassNamesConfig {
  /** Outer container div. */
  container?: string;
  /** The wrapper div around the editor that hosts the placeholder and squiggles. */
  editorWrap?: string;
  /** The contentEditable editor div. */
  editor?: string;
  /** The `prefix` slot wrapper div. */
  prefix?: string;
  /** The `suffix` slot wrapper div. */
  suffix?: string;
  /** The placeholder text div. */
  placeholder?: string;
  /** The autocomplete dropdown container. */
  dropdown?: string;
  /** The dropdown header div. */
  dropdownHeader?: string;
  /** Each dropdown suggestion item div. */
  dropdownItem?: string;
  /** The bar under the text in the sheet presentation (`.ei-bar`). */
  bar?: string;
  /** The bottom sheet in the sheet presentation (`.ei-sheet`). */
  sheet?: string;
  /** Each syntax-highlighted token span (in the HTML output). */
  token?: string;
  /**
   * Added to every span of the clause the caret is in — the `field:value`,
   * `field:(…)` group, range or bare term being edited — next to
   * `ei-clause--active`. Nothing is styled by default: give either class a
   * rule in your stylesheet to show which filter a value belongs to (token
   * spans carry inline `color` and `font-weight`, so those need `!important`).
   */
  activeClause?: string;
  /** Validation squiggly underline divs. */
  squiggly?: string;
  /** Error/warning tooltip div. */
  tooltip?: string;
  /** The date picker container. */
  datePicker?: string;
}

/** Configuration for the `defaultField` prop when options beyond the field name are needed. */
export interface DefaultFieldConfig {
  /** The field name to use for bare terms. Must match a `FieldConfig.name` in the `fields` array. */
  name: string;
  /** When true, field-name suggestions appear below value suggestions for bare terms,
   *  allowing the user to discover field overrides. @default false */
  showFieldSuggestions?: boolean;
}

/** Field definitions — either a static array or an async loader function. */
export type FieldsSource = FieldConfig[] | (() => Promise<FieldConfig[]>);

/** Settings for simple mode (`mode: 'simple'`), where the query shows as boxes. */
export interface BoxesConfig {
  /**
   * What Tab does with free text being typed at the end of the query when no suggestion
   * is highlighted. `'box'` leaves it as a free-text box and moves the caret on to the end
   * of the text. `'field'` makes the word a field name, `word:`, with the caret in its
   * empty value. From an empty end of the text Tab leaves the input either way.
   * @default 'box'
   */
  tabOnText?: 'box' | 'field';
  /**
   * Rewrites the query when `mode` goes from `'editor'` to `'simple'`: the editor's text
   * in, the text the boxes show out. Called once per switch on a mounted input, never at
   * mount (an input that starts in simple mode shows its value as given) and never on
   * `onChange` or `onSearch`. The result replaces the text as one undo entry and one
   * `onChange`; a focused input gets the caret at its end. Returning the query as it came
   * changes nothing.
   * @default No rewrite: the boxes show the editor's text.
   */
  toSimple?: (query: string) => string;
  /**
   * Rewrites the query when `mode` goes from `'simple'` to `'editor'`; the counterpart of
   * `toSimple`, called on the same terms. The parens simple mode added and no longer needs
   * are removed first, whether or not this is set, so `status:(active )` arrives as
   * `status:active`. That step is the exported `stripRedundantParens(query)`, a function to
   * call on its own where the same text is wanted elsewhere.
   * @default No further rewrite: the editor shows the text as `stripRedundantParens` leaves it.
   */
  toEditor?: (query: string) => string;
}

/**
 * Props for the ElasticInput component.
 *
 * @example
 * ```tsx
 * <ElasticInput
 *   fields={[
 *     { name: 'status', type: 'string', suggestions: ['active', 'inactive'] },
 *     { name: 'price', type: 'number' },
 *   ]}
 *   onSearch={(query, ast) => console.log('Search:', query)}
 *   placeholder="Search..."
 * />
 * ```
 */
export interface ElasticInputProps {
  /** Field definitions that determine autocomplete, validation, and syntax highlighting. Accepts a static array or an async loader function. */
  fields: FieldsSource;
  /** Called when the user submits a search (Enter on a value, or Ctrl+Enter).
   *  The optional `event` parameter is the keyboard or mouse event that triggered
   *  the search, when one is available (e.g. absent for programmatic triggers). */
  onSearch?: (query: string, ast: ASTNode | null, event?: React.KeyboardEvent | React.MouseEvent) => void;
  /** Called on every input change with the current query and AST. */
  onChange?: (query: string, ast: ASTNode | null) => void;
  /** Called when validation errors change. Useful for external error display. */
  onValidationChange?: (errors: ValidationError[]) => void;
  /** Controlled value. When provided, the component reflects this value. */
  value?: string;
  /** Initial value for uncontrolled usage. Ignored if `value` is provided. */
  defaultValue?: string;
  /** Saved searches available via `#name` syntax. Array is passed through as-is; callback is called per-keystroke (debounced) with the partial. */
  savedSearches?: SavedSearch[] | ((partial: string) => Promise<SavedSearch[]>);
  /** Search history available via `!` syntax. Array is passed through as-is; callback is called per-keystroke (debounced) with the partial. */
  searchHistory?: HistoryEntry[] | ((partial: string) => Promise<HistoryEntry[]>);
  /** Extra entries for the bar's ⋯ menu (sheet presentation), listed after the built-in Saved searches, History and Clear. */
  barActions?: BarAction[];
  /** Async callback for fetching field value suggestions. Called with field name and partial text. */
  fetchSuggestions?: (fieldName: string, partial: string) => Promise<SuggestionItem[]>;
  /** Color overrides for syntax highlighting and UI elements. Merged with `DEFAULT_COLORS`. */
  colors?: ColorConfig;
  /** Style overrides for input and dropdown layout. Merged with `DEFAULT_STYLES`. */
  styles?: StyleConfig;
  /** Placeholder text shown when the input is empty and unfocused. */
  placeholder?: string;
  /** CSS class name applied to the outer container `<div>`. */
  className?: string;
  /** Custom CSS classes for key DOM elements (container, editor, dropdown, etc.). */
  classNames?: ClassNamesConfig;
  /** Inline styles applied to the outer container `<div>`. */
  style?: React.CSSProperties;
  /** Dropdown behavior, rendering, and appearance configuration. */
  dropdown?: DropdownConfig;
  /** Feature toggles for optional editing behaviors. */
  features?: FeaturesConfig;
  /** Callback that receives the imperative API handle for programmatic control. */
  inputRef?: (api: ElasticInputAPI) => void;
  /** Custom presets for the date picker. When provided, completely replaces the built-in presets (Today, Last 7 days, etc.). Pass `[]` to hide presets entirely.
   *  Each preset can specify a `type` to control which mode it appears in:
   *  - `'single'` — only in single date mode
   *  - `'range'` — only in range mode
   *  - omitted — shown in both modes */
  datePresets?: { label: string; value: string; type?: 'single' | 'range' }[];
  /** Called on keydown events before internal handling. If `e.preventDefault()` is called, internal keyboard handling is skipped. */
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  /** Called when focus enters the component from outside. Focus moves between
   *  the editor and slot content (`prefix`/`suffix`) do not re-fire this. */
  onFocus?: () => void;
  /** Called when focus leaves the component entirely. Focus moves between the
   *  editor and slot content (`prefix`/`suffix`) do not fire this. */
  onBlur?: () => void;
  /**
   * Content rendered inside the input box, before the editor (e.g. a filter
   * icon). A static node, or a render prop receiving the live {@link InputStatus}.
   * Slot content sits in the normal flex flow — text and placeholder
   * automatically keep clear of it, with no padding math required.
   *
   * Interactive slot content (buttons) keeps the editor's focus, caret, and
   * open dropdown intact when clicked — no `onMouseDown` workarounds needed.
   */
  prefix?: SlotContent;
  /**
   * Content rendered inside the input box, after the editor (e.g. a search
   * button). See {@link ElasticInputProps.prefix} for behavior details.
   *
   * @example
   * ```tsx
   * suffix={({ value, isValid }) => (
   *   <button disabled={!value.trim() || !isValid} onClick={() => api.submit()}>🔍</button>
   * )}
   * ```
   */
  suffix?: SlotContent;
  /**
   * Override Tab key behavior. Called when Tab is pressed, with the current suggestion (if any),
   * cursor context, and query string. Return an object specifying which actions to perform.
   * Each action defaults to `false` when omitted.
   *
   * - `accept`: Accept the currently selected suggestion (if any).
   * - `blur`: Move focus out of the input.
   * - `submit`: Trigger `onSearch` with the current query.
   *
   * If this prop is not provided, default behavior applies (accept suggestion if selected,
   * otherwise browser-default tab-out).
   *
   * @example
   * ```tsx
   * onTab={({ suggestion }) => ({
   *   accept: !!suggestion,
   *   blur: true,
   * })}
   * ```
   */
  onTab?: (context: TabContext) => TabActionResult;
  /**
   * Called just before a suggestion is inserted, however it was accepted
   * (Tab, Enter, click, `api.submit()`, `api.acceptSuggestion()`). Return
   * `false` to skip the default insert and make the edit yourself with
   * `api.set()`; the rest of the accept (Enter's submit, `onTab` actions)
   * still runs. Date picker picks — a day, a range, a preset, Clear — arrive
   * as a synthetic suggestion: `type: 'date'`, `text` is what the picker
   * would insert (`''` for Clear), `replaceStart`/`replaceEnd` the value or
   * range it replaces, and no `event`.
   *
   * @example
   * ```tsx
   * onAcceptSuggestion={({ suggestion, cursorContext, query }) => {
   *   if (cursorContext.type !== 'FIELD_NAME' || suggestion.text !== 'tags:') return;
   *   const head = query.slice(0, suggestion.replaceStart) + 'tags:(';
   *   api.set({ value: head + ')' + query.slice(suggestion.replaceEnd), selection: head.length });
   *   return false;
   * }}
   * ```
   */
  onAcceptSuggestion?: (context: AcceptSuggestionContext) => boolean | void;
  /**
   * Top-level custom validation callback. Called for every value in the query (field values,
   * range bounds, bare terms, field group terms). Return an error string (treated as error
   * severity), a `{ message, severity }` object, or `null` if valid.
   */
  validateValue?: (context: ValidateValueContext) => ValidateReturn;
  /**
   * Custom date parser for date-typed fields. Return a `Date` if the string is a valid date,
   * `null` or `undefined` if not. When provided it decides alone which values are valid: the
   * built-in formats (YYYY-MM-DD, YYYY/MM/DD, MM/DD/YYYY, ISO 8601) are no longer tried, so it
   * must accept every format the app allows, including the `YYYY-MM-DD` the calendar inserts.
   * Date math (`now`, `now-7d`, `now-1d/d`) stays valid either way. Also used to open the date
   * picker on the value's date.
   */
  parseDate?: ParseDateFn;
  /** When the input text reaches this character count, syntax highlighting, autocomplete,
   *  and validation are disabled and the input becomes a plain text box. `0` = always plain. */
  plainModeLength?: number;
  /**
   * `'simple'` renders the query as a flat list of boxes, one per top-level filter, each
   * with a × and its field name as a label. The text is still the query. Default `'editor'`.
   */
  mode?: 'editor' | 'simple';
  /** Simple mode's own settings. Not read in editor mode. */
  boxes?: BoxesConfig;
  /**
   * Intercept paste events before text is inserted. Receives the plain-text clipboard
   * content and the original ClipboardEvent. Return:
   * - A `string` to insert that text instead of the original
   * - `null` to cancel the paste entirely
   * - A `Promise` resolving to either — the component remains fully interactive while
   *   the promise is pending (no text is inserted until it resolves)
   *
   * @example
   * ```tsx
   * interceptPaste={async (text) => {
   *   if (text.includes('\n')) {
   *     const choice = await showDialog('Join lines with AND?');
   *     return choice ? text.split('\n').join(' AND ') : text;
   *   }
   *   return text; // pass through unchanged
   * }}
   * ```
   */
  interceptPaste?: (text: string, event: React.ClipboardEvent) => string | null | Promise<string | null>;
  /**
   * Field name (or config) to use as the implicit field for bare (unfielded) terms.
   * When set, bare terms autocomplete as values of this field (instead of field names),
   * `fetchSuggestions` is called for bare terms, and type-specific validation applies.
   * Explicit `field:value` syntax still overrides this. Mirrors Elasticsearch's `default_field`.
   *
   * Pass a string for the common case, or a `DefaultFieldConfig` object for options.
   */
  defaultField?: string | DefaultFieldConfig;
  /** Whether accepting a suggestion appends a trailing space after the inserted text.
   *  Useful for search inputs where the user continues typing; disable for cell/spreadsheet
   *  inputs where each cell holds a single value. @default true */
  trailingSpaceOnAccept?: boolean;
  /** When true, the input collapses to a single line when unfocused and expands on focus.
   *  Useful for compact layouts where the full query is only needed during editing. @default false */
  collapseOnBlur?: boolean;
}
