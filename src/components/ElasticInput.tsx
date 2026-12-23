import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { Lexer } from '../lexer/Lexer';
import { Token, TokenType } from '../lexer/tokens';
import { Parser, CursorContext } from '../parser/Parser';
import { ASTNode, ErrorNode } from '../parser/ast';
import { getClauseSpanBetween, getActiveClauseRangeAtOffset } from '../parser/findClauseAtOffset';
import { AutocompleteEngine, SuggestOptions } from '../autocomplete/AutocompleteEngine';
import { Suggestion, isInertSuggestion, isAcceptableSuggestion, hasPendingSuggestion, completionTaskKey, hasSyncSuggestionSource } from '../autocomplete/suggestionTypes';
import { Validator, ValidationError, deduplicateErrors, isQueryValid, normalizeExternalErrors, errorsEqual } from '../validation/Validator';
import { ElasticInputProps, ElasticInputAPI, ColorConfig, StyleConfig, FieldConfig, FieldType, DropdownOpenProp, DropdownOpenPreset, DropdownOpenContext, DropdownSource, InputStatus, InputUpdate, SlotContent, BarAction } from '../types';
import { cx } from '../utils/cx';
import { arrayShallowEqual } from '../utils/arrayShallowEqual';
import { buildHighlightedHTML, clearCaretMarks } from './HighlightedContent';
import { findMatchingParen } from '../highlighting/parenMatch';
import { AutocompleteDropdown } from './AutocompleteDropdown';
import { SuggestionBar } from './SuggestionBar';
import { SuggestionSheet } from './SuggestionSheet';
import { SuggestionList } from './SuggestionItems';
import { ActionList, ActionEntry } from './ActionList';
import { useMatchMedia } from '../utils/useMatchMedia';
import { DateRangePicker } from './DateRangePicker';
import { ValidationSquiggles } from './ValidationSquiggles';
import { isRealDate, parseDate } from '../utils/dateUtils';
import type { ParseDateFn } from '../validation/dateValidator';
import { getCaretCharOffset, setCaretCharOffset, getSelectionCharRange, setSelectionCharRange, offsetAtPoint } from '../utils/cursorUtils';
import { getWordSpanBetween } from '../utils/wordRange';
import { startRangeDrag } from '../utils/rangeDrag';
import { wantsHighlight } from '../utils/autoSelect';
import { collectValueStops, findEndStop, findValueStop } from '../utils/valueNavigation';
import { buildBoxCss, syncBoxMarks } from '../boxes/boxHtml';
import { boxAtOffset } from '../boxes/snap';
import { atFreeEnd } from '../boxes/boxKeys';
import { useSimpleMode } from '../boxes/useSimpleMode';
import { collectBoxes, openBox } from '../boxes/collectBoxes';
import { getCaretRect, getDropdownPosition, capDropdownHeight, adjustFlippedPosition, insertTextAtCursor, insertLineBreakAtCursor, scrollEditorToCaret, DropdownPosition } from '../utils/domUtils';
import { getPlainText, rendersAs, WRAP_PAIRS, wrapSelection, normalizeTypographicChars, getTokenIndexRange, toSingleLine, atTermBoundary, isOnOperatorToken } from '../utils/textUtils';
import { getSmartSelectRange } from '../utils/smartSelect';
import { getExpansionRanges, SelectionRange } from '../utils/expandSelection';
import { formatQuery } from '../utils/formatQuery';
import { collectClauseStops, findNextClauseStop } from '../utils/clauseNavigation';
import { exitSpace } from '../utils/trailingSpace';
import {
  mergeColors,
  mergeStyles,
  getInputContainerStyle,
  getEditorWrapStyle,
  getEditableStyle,
  getSlotStyle,
  getPlaceholderStyle,
  getDropdownStyle,
  resolveTouchStyles,
} from '../styles/inlineStyles';
import { DEFAULT_DEBOUNCE_MS, DEFAULT_MAX_SUGGESTIONS } from '../constants';
import { UndoStack } from '../utils/undoStack';
import { resolveHomeEndKey } from '../utils/homeEndKeys';
import { getVisibleViewport, SHEET_MEDIA_QUERY } from '../utils/viewport';
import { useBodyPortal } from '../utils/useBodyPortal';
import { useReposition } from '../utils/useReposition';
import { useSelectionMemory } from '../utils/useSelectionMemory';

// ---------------------------------------------------------------------------
// DatePickerPortal — small portal wrapper for the date picker
// ---------------------------------------------------------------------------

export interface DatePickerInit {
  mode: 'single' | 'range';
  start: Date | null;
  end: Date | null;
}

/**
 * Compute the date picker initialization state from an autocomplete result.
 * Returns { mode: 'range', start, end } when cursor is inside a range
 * expression on a date field, or null for single-date (FIELD_VALUE) contexts.
 */
export function computeDatePickerInit(
  context: { type: string; partial?: string; token?: { value: string } },
  parseDateFn?: ParseDateFn,
): DatePickerInit | null {
  const parse = (v: string) => {
    const custom = parseDateFn?.(v);
    return isRealDate(custom) ? custom : parseDate(v);
  };
  if (context.type === 'RANGE' && context.token) {
    const raw = context.token.value;
    const hasClosed = raw.endsWith(']') || raw.endsWith('}');
    const inner = hasClosed ? raw.slice(1, -1) : raw.slice(1);
    const toMatch = inner.match(/^(.*?)\s+[Tt][Oo]\s+(.*)$/);
    if (toMatch) {
      const lower = parse(toMatch[1].trim());
      const upper = parse(toMatch[2].trim());
      return { mode: 'range', start: lower, end: upper };
    }
  }
  if (context.type === 'FIELD_VALUE' && context.partial) {
    const date = parse(context.partial);
    if (date) {
      return { mode: 'single', start: date, end: null };
    }
  }
  return null;
}

/**
 * Determine whether the date picker needs to be unmounted and remounted.
 * This is necessary when initial state changes because DateRangePicker
 * uses useState which only reads the initial value on first mount.
 * Returns true when mode or selected dates differ.
 */
export function shouldRemountDatePicker(
  prevInit: DatePickerInit | null,
  newInit: DatePickerInit | null,
): boolean {
  const prevMode = prevInit?.mode ?? 'single';
  const newMode = newInit?.mode ?? 'single';
  if (prevMode !== newMode) return true;
  const prevStart = prevInit?.start?.getTime() ?? 0;
  const newStart = newInit?.start?.getTime() ?? 0;
  if (prevStart !== newStart) return true;
  const prevEnd = prevInit?.end?.getTime() ?? 0;
  const newEnd = newInit?.end?.getTime() ?? 0;
  return prevEnd !== newEnd;
}

/** Errors set through `api.setValidationErrors`, and the exact text they describe. */
interface ExternalErrors {
  value: string;
  errors: ValidationError[];
}

/**
 * Appends the external errors to the freshly computed built-in ones while the
 * text is still the one they were set for; at the first edit their offsets no
 * longer apply and they are dropped for good.
 */
/**
 * Something the engine has to wait for before it can complete: a value
 * fetch, saved searches, history, or the fields loader itself. One shape, so
 * all of them share the spinner, task, abort and no-results handling.
 */
interface AsyncSource {
  /** Spinner row text while waiting. */
  label: string;
  /** Keystroke fetches debounce; waiting for the field list does not. */
  debounce: boolean;
  fetch: () => Promise<Suggestion[]>;
}

function mergeExternalErrors(
  ref: React.MutableRefObject<ExternalErrors | null>,
  text: string,
  builtIn: ValidationError[],
): ValidationError[] {
  const external = ref.current;
  if (!external) return builtIn;
  if (external.value !== text) {
    ref.current = null;
    return builtIn;
  }
  return [...builtIn, ...external.errors];
}

interface DatePickerPortalProps {
  position: DropdownPosition;
  colors: Required<ColorConfig>;
  onSelect: (dateStr: string) => void;
  styles: Required<StyleConfig>;
  datePickerInit?: DatePickerInit | null;
  fixedWidth?: number;
  datePresets?: { label: string; value: string; type?: 'single' | 'range' }[];
  datePickerClassName?: string;
  wheelNavigation?: boolean;
  touch?: boolean;
  /** Ref callback exposing the portal element for post-render flip re-checks. */
  elRef?: (el: HTMLDivElement | null) => void;
}

function DatePickerPortal({ position, colors, onSelect, styles, datePickerInit, fixedWidth, datePresets, datePickerClassName, wheelNavigation, touch, elRef }: DatePickerPortalProps) {
  const portal = useBodyPortal();
  if (!portal) return null;

  const style: React.CSSProperties = {
    position: 'absolute',
    zIndex: styles.dropdownZIndex,
    ...getDropdownStyle(colors, styles),
    top: `${position.top}px`,
    left: `${position.left}px`,
    // Flipped: `top` anchors the bottom edge (see DropdownPosition in domUtils)
    ...(position.flipped ? { transform: 'translateY(-100%)' } : {}),
    // The calendar has a fixed size; when the visible area is shorter it scrolls
    maxHeight: position.maxHeight != null ? `${position.maxHeight}px` : 'none',
    overflowY: position.maxHeight != null ? 'auto' : 'visible',
    ...(fixedWidth != null ? { width: `${fixedWidth}px`, minWidth: 'unset', maxWidth: 'unset' } : {}),
  };

  return ReactDOM.createPortal(
    <div className="ei-datepicker-portal" style={style} ref={el => elRef?.(el)} onMouseDown={(e: React.MouseEvent) => e.preventDefault()}>
      <DateRangePicker
        onSelect={onSelect}
        colors={colors}
        styles={styles}
        touch={touch}
        initialMode={datePickerInit?.mode}
        initialStart={datePickerInit?.start}
        initialEnd={datePickerInit?.end}
        presets={datePresets}
        className={datePickerClassName}
        wheelNavigation={wheelNavigation}
      />
    </div>,
    portal
  );
}

/**
 * useRef with lazy initialization. `useRef(new X())` evaluates its argument on
 * every render, constructing a throwaway instance each time; this runs `init`
 * exactly once, on the first render.
 *
 * Exported for tests only — not part of the public package API.
 */
export function useLazyRef<T>(init: () => T): React.MutableRefObject<T> {
  const ref = React.useRef<T | null>(null);
  if (ref.current === null) {
    ref.current = init();
  }
  return ref as React.MutableRefObject<T>;
}

// ---------------------------------------------------------------------------
// ElasticInput — main component
// ---------------------------------------------------------------------------

/**
 * A rich search input component with Elasticsearch query_string syntax support.
 *
 * Features syntax highlighting, autocomplete, field validation, date picking,
 * saved search/history references, and real-time error squiggles.
 *
 * Pasted text is automatically normalized (smart quotes → ASCII, em dashes → hyphens, etc.).
 * Selected text can be wrapped with brackets/quotes by typing the opening character (VS Code style).
 *
 * @see {@link ElasticInputProps} for available props
 * @see {@link ElasticInputAPI} for the imperative API (via `inputRef`)
 */
/** What a caret move can change in the rendered HTML: the paren match and the active clause. */
function highlightKey(match: { openStart: number; closeStart: number } | null, clause: { start: number; end: number } | null): string {
  return `${match ? `${match.openStart},${match.closeStart}` : ''}|${clause ? `${clause.start},${clause.end}` : ''}`;
}
const EMPTY_HIGHLIGHT_KEY = highlightKey(null, null);

export function ElasticInput(props: ElasticInputProps) {
  const {
    fields: fieldsProp, onSearch: onSearchProp, onChange, onValidationChange, value, defaultValue,
    savedSearches, searchHistory, barActions: barActionsProp, fetchSuggestions: fetchSuggestionsProp,
    colors, styles: stylesPropRaw, placeholder, className, classNames, style,
    dropdown: dropdownConfig, features: featuresConfig,
    inputRef, datePresets: datePresetsProp,
    onKeyDown: onKeyDownProp, onFocus: onFocusProp, onBlur: onBlurProp, onTab: onTabProp, onAcceptSuggestion,
    validateValue,
    parseDate: parseDateProp,
    plainModeLength,
    mode,
    boxes: boxesConfig,
    interceptPaste,
    defaultField: defaultFieldProp,
    trailingSpaceOnAccept = true,
    collapseOnBlur = false,
    prefix,
    suffix,
  } = props;

  // Normalize defaultField prop. Memoized on its primitive members so a fresh
  // inline object per render keeps a stable identity here — the setDefaultField
  // effect below depends on it.
  const defaultFieldPropName = typeof defaultFieldProp === 'string' ? defaultFieldProp : defaultFieldProp?.name;
  const defaultFieldShowSuggestions = typeof defaultFieldProp === 'object' && defaultFieldProp != null
    ? defaultFieldProp.showFieldSuggestions ?? false
    : false;
  const defaultFieldConfig = React.useMemo(
    () => defaultFieldPropName === undefined
      ? undefined
      : { name: defaultFieldPropName, showFieldSuggestions: defaultFieldShowSuggestions },
    [defaultFieldPropName, defaultFieldShowSuggestions]
  );
  const defaultFieldName = defaultFieldConfig?.name;

  // Dropdown config
  const dropdownOpen: DropdownOpenProp = dropdownConfig?.open ?? dropdownConfig?.mode ?? 'always';
  const dropdownOpenIsCallback = typeof dropdownOpen === 'function';
  const dropdownMode = dropdownOpenIsCallback ? null : dropdownOpen;
  const dropdownAlignToInput = dropdownConfig?.alignToInput ?? false;
  const barInline = (dropdownConfig?.barPlacement ?? 'floating') === 'inline';
  const maxSuggestions = dropdownConfig?.maxSuggestions;
  const effectiveMaxSuggestions = maxSuggestions || DEFAULT_MAX_SUGGESTIONS;
  const suggestDebounceMs = dropdownConfig?.suggestDebounceMs;
  // Parse dropdown max height for positioning calculations — the CSS maxHeight
  // caps the rendered size, but we also need to cap the height passed to the
  // flip logic in getDropdownPosition to avoid positioning off-screen.
  // Touch devices get a 16px editor font unless styles.fontSize says otherwise
  const coarsePointer = useMatchMedia('(pointer: coarse)');
  const stylesProp = React.useMemo(() => resolveTouchStyles(stylesPropRaw, coarsePointer), [stylesPropRaw, coarsePointer]);
  const dropdownMaxHeightPx = parseInt(stylesProp?.dropdownMaxHeight || '300', 10) || 300;

  const enableSavedSearches = featuresConfig?.savedSearches ?? !!savedSearches;
  const enableHistorySearch = featuresConfig?.historySearch ?? !!searchHistory;
  const showSavedSearchHint = dropdownConfig?.showSavedSearchHint ?? enableSavedSearches;
  const showHistoryHint = dropdownConfig?.showHistoryHint ?? enableHistorySearch;
  const showOperators = dropdownConfig?.showOperators !== false;
  const triggerOnNavigation = (dropdownOpenIsCallback || dropdownMode !== 'input') && dropdownConfig?.onNavigation !== false;
  const navigationDelay = dropdownConfig?.navigationDelay ?? 0;
  const loadingDelay = dropdownConfig?.loadingDelay ?? 0;
  const renderFieldHint = dropdownConfig?.renderFieldHint;
  const renderHistoryItem = dropdownConfig?.renderHistoryItem;
  const renderSavedSearchItem = dropdownConfig?.renderSavedSearchItem;
  const renderDropdownHeader = dropdownConfig?.renderHeader;
  const renderNoResults = dropdownConfig?.renderNoResults;
  const filterFields = dropdownConfig?.filterFields;
  const renderType = dropdownConfig?.renderType;
  // Sheet presentation: bar + bottom sheet instead of the floating dropdown
  const presentation = dropdownConfig?.presentation ?? 'auto';
  const narrowViewport = useMatchMedia(SHEET_MEDIA_QUERY);
  const sheetMode = presentation === 'sheet' || (presentation === 'auto' && narrowViewport);
  const autoSelect = dropdownConfig?.autoSelect ?? false;
  const homeEndKeys = dropdownConfig?.homeEndKeys ?? false;

  // Features config
  const multiline = featuresConfig?.multiline !== false; // default true
  // Single-line mode: a newline never survives in the value — each becomes a
  // space (same length, so offsets stay valid; the lexer reads both as whitespace)
  const lineNormalize = React.useCallback((text: string) => multiline ? text : toSingleLine(text), [multiline]);
  // Simple mode replaces or switches off the selection features (BEHAVIORS §16.13)
  const simple = mode === 'simple';
  const smartSelectAll = !simple && (featuresConfig?.smartSelectAll ?? false);
  const expandSelection = !simple && (featuresConfig?.expandSelection ?? false);
  const wildcardWrap = featuresConfig?.wildcardWrap ?? false;
  const clauseNavigation = featuresConfig?.clauseNavigation ?? false;
  const valueNavigation = simple ? false : featuresConfig?.valueNavigation ?? false;
  const valueNavSelect = typeof valueNavigation === 'object' ? valueNavigation.select ?? 'value' : 'value';
  const valueNavContiguous = typeof valueNavigation === 'object' ? (valueNavigation.contiguousTerms ?? false) : false;
  const valueNavEnd = typeof valueNavigation === 'object' ? (valueNavigation.end ?? false) : false;
  const selectAllOnTabFocus = !simple && (featuresConfig?.selectAllOnTabFocus ?? false);
  const datePickerWheelNavigation = featuresConfig?.datePickerWheelNavigation ?? false;
  const formatQueryConfig = featuresConfig?.formatQuery;
  const enableFormatQuery = !simple && !!formatQueryConfig;
  const formatQueryOptions = typeof formatQueryConfig === 'object' ? formatQueryConfig : undefined;
  const lexerOptions = React.useMemo(() => ({
    savedSearches: enableSavedSearches,
    historySearch: enableHistorySearch,
  }), [enableSavedSearches, enableHistorySearch]);

  // Resolve async fields into state — start with [] while loading
  const initialFields = Array.isArray(fieldsProp) ? fieldsProp : [];
  const [resolvedFields, setResolvedFields] = React.useState<FieldConfig[]>(initialFields);
  // True while the async fields loader is in flight. Distinguishes "fields not
  // loaded yet" from "consumer passed an empty fields array" — Tab is blocked
  // mid-partial only in the former case.
  const [fieldsLoading, setFieldsLoading] = React.useState(!Array.isArray(fieldsProp));
  // Set when an async load actually delivered new fields; consumed by the
  // rebuild effect, which then releases fieldsReady.
  const fieldsJustLoadedRef = React.useRef(false);
  // Settles once the engine has the fields an async loader delivered (after
  // the rebuild effect) or with the loader's error — what a suggestion
  // request made during the load waits for.
  const fieldsReadyRef = React.useRef<Promise<void>>(Promise.resolve());
  const fieldsReadySettleRef = React.useRef<{ resolve: () => void; reject: (e: unknown) => void } | null>(null);
  // Whether fields have ever been in (a later load is a re-run)
  const fieldsLoadedOnceRef = React.useRef(Array.isArray(fieldsProp));
  // True while a re-run of the loader is in flight (fields were in already)
  const fieldsReloadRef = React.useRef(false);

  // Identity-only churn on the array form (a new array every render built from
  // the same element references, e.g. `[...FIELDS]`) is absorbed here: keeping
  // the previous state's identity when the contents are shallow-equal means the
  // engine/validator rebuild effect (keyed on resolvedFields) doesn't fire.
  React.useEffect(() => {
    if (Array.isArray(fieldsProp)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronizing prop → state; the shallow-equal guard below keeps identity stable, which is the point of this effect
      setFieldsLoading(false);
      setResolvedFields(prev => arrayShallowEqual(prev, fieldsProp) ? prev : fieldsProp);
      return;
    }
    let cancelled = false;
    fieldsReloadRef.current = fieldsLoadedOnceRef.current;
    setFieldsLoading(true);
    fieldsReadyRef.current = new Promise<void>((resolve, reject) => { fieldsReadySettleRef.current = { resolve, reject }; });
    fieldsReadyRef.current.catch(() => { /* reported where it is awaited */ });
    fieldsProp().then(result => {
      if (cancelled) return;
      fieldsLoadedOnceRef.current = true;
      setFieldsLoading(false);
      setResolvedFields(prev => {
        if (arrayShallowEqual(prev, result)) {
          fieldsReadySettleRef.current?.resolve(); // no rebuild coming
          return prev;
        }
        fieldsJustLoadedRef.current = true;
        return result;
      });
    }).catch(e => {
      // A rejected loader must still clear the flag — otherwise the
      // mid-partial Tab block would hold focus forever (keyboard trap).
      if (cancelled) return;
      setFieldsLoading(false);
      fieldsReadySettleRef.current?.reject(e);
    });
    return () => { cancelled = true; };
  }, [fieldsProp]);

  // Build a field name → type lookup for per-type value coloring
  const fieldTypeMap = React.useMemo(() => {
    const map = new Map<string, FieldType>();
    for (const f of resolvedFields) {
      map.set(f.name.toLowerCase(), f.type);
      if (f.aliases) {
        for (const a of f.aliases) map.set(a.toLowerCase(), f.type);
      }
    }
    return map;
  }, [resolvedFields]);

  // --- Refs ---
  // Track editor element in both a ref (for sync access in handlers) and state
  // (so that ValidationSquiggles re-renders once the DOM node is available).
  const editorRef = React.useRef<HTMLDivElement | null>(null);
  const [editorEl, setEditorEl] = React.useState<HTMLDivElement | null>(null);
  const editorRefCallback = React.useCallback((el: HTMLDivElement | null) => {
    editorRef.current = el;
    // Mobile keyboards: label the return key like the Enter behavior (React 16
    // has no enterKeyHint prop)
    el?.setAttribute('enterkeyhint', 'search');
    setEditorEl(el);
  }, []);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  // Wrapper around the editor hosting the placeholder and squiggles — the
  // squiggle coordinate space (see getEditorWrapStyle).
  const editorWrapRef = React.useRef<HTMLDivElement | null>(null);
  const dropdownListRef = React.useRef<HTMLDivElement | null>(null);
  // Ref mirror of the datePickerEl state, for synchronous access in the blur guard
  const datePickerElRef = React.useRef<HTMLDivElement | null>(null);
  const currentValueRef = React.useRef(value || defaultValue || '');
  // The selection a blur would lose in WebKit, for getSelection() and the next focus
  const selectionMemory = useSelectionMemory(editorRef, currentValueRef);
  const externalErrorsRef = React.useRef<ExternalErrors | null>(null);
  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const isComposingRef = React.useRef(false);
  const keyConsumedByDropdownRef = React.useRef(false);
  const undoStackRef = React.useRef(new UndoStack());
  const typingGroupTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);


  const rafIdsRef = React.useRef<Set<number>>(new Set());
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const highlightTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const navDelayTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadingDelayTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const asyncActiveRef = React.useRef(false); // true while an async fetch cycle is in progress
  // Completion task (context type + field) that produced the currently
  // displayed suggestions; null when nothing is displayed. Used to discard
  // held results when the task changes during the spinner-delay window.
  const displayedTaskRef = React.useRef<string | null>(null);
  // Last pointerdown time — focus without a recent one means keyboard focus
  // (:focus-visible can't distinguish modality for editable elements).
  const lastPointerDownRef = React.useRef(0);
  const lastTabKeyRef = React.useRef(0);
  const lastTabShiftRef = React.useRef(false);
  const datePickerInitRef = React.useRef<DatePickerInit | null>(null);
  const datePickerReplaceRef = React.useRef<{ start: number; end: number } | null>(null);
  // For 'manual' dropdown mode: tracks the context type for which the dropdown
  // was activated via Ctrl+Space. Reset when context changes.
  const manualActivationContextRef = React.useRef<string | null>(null);
  // Tracks what caused the current dropdown evaluation (for callback context)
  const dropdownTriggerRef = React.useRef<DropdownOpenContext['trigger']>('input');
  const dropdownSourceRef = React.useRef<DropdownSource>('typing');
  const setDropdownTrigger = (trigger: DropdownOpenContext['trigger'], source: DropdownSource) => {
    dropdownTriggerRef.current = trigger;
    dropdownSourceRef.current = source;
  };
  // Expand/shrink selection state: the cached hierarchy and current level index
  const expandSelRef = React.useRef<{ ranges: SelectionRange[]; level: number } | null>(null);
  // Clause navigation state: current stop index (-1 = not active)
  const clauseStopIndexRef = React.useRef(-1);
  // Stable ref to the latest updateSuggestionsFromTokens so processInput (defined
  // earlier) always calls the current version without a stale closure.
  const updateSuggestionsRef = React.useRef<(toks: Token[], offset: number) => void>(() => {});

  // Mutable refs for engine/validator so they stay current without re-renders.
  // Lazy-initialized: constructed once on first render, replaced only by the
  // rebuild effect when resolved fields (or engine options) actually change.
  const engineRef = useLazyRef(() => {
    const engine = new AutocompleteEngine(
      initialFields, [], [],
      maxSuggestions || DEFAULT_MAX_SUGGESTIONS,
      { showSavedSearchHint, showHistoryHint, hasSavedSearchProvider: typeof savedSearches === 'function', hasHistoryProvider: typeof searchHistory === 'function' },
    );
    engine.setDefaultField(defaultFieldConfig);
    engine.setFilterFields(filterFields);
    return engine;
  });
  const validatorRef = useLazyRef(() => new Validator(initialFields));
  const validateValueRef = React.useRef(validateValue);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref pattern: keeps per-call callbacks current without re-keying effects on their identity
  validateValueRef.current = validateValue;

  // Keep the engine's default field current when the prop changes (in an
  // effect — the render body must not mutate the retained engine). The rebuild
  // effect applies it separately when constructing a replacement engine.
  React.useEffect(() => {
    engineRef.current.setDefaultField(defaultFieldConfig);
  }, [defaultFieldConfig, engineRef]);

  // Same for the field matcher: read per call, so an inline function is fine
  React.useEffect(() => {
    engineRef.current.setFilterFields(filterFields);
  }, [filterFields, engineRef]);

  // --- State ---
  const [tokens, setTokens] = React.useState<Token[]>([]);
  const [ast, setAst] = React.useState<ASTNode | null>(null);
  const [suggestions, setSuggestions] = React.useState<Suggestion[]>([]);
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = React.useState(-1);
  const [showDropdown, setShowDropdown] = React.useState(false);
  const [showDatePicker, setShowDatePicker] = React.useState(false);
  const [dropdownPosition, setDropdownPosition] = React.useState<DropdownPosition | null>(null);
  // Date picker portal element, tracked as state (not a ref) so the flip
  // re-check effect re-runs when the portal finishes mounting.
  const [datePickerEl, setDatePickerEl] = React.useState<HTMLDivElement | null>(null);
  const [validationErrors, setValidationErrors] = React.useState<ValidationError[]>([]);
  const [isFocused, setIsFocused] = React.useState(false);
  // eslint-disable-next-line react-hooks/refs -- initial-render read of the value/defaultValue snapshot; the ref only diverges after input events
  const [isEmpty, setIsEmpty] = React.useState(!currentValueRef.current);
  // Only the setter is consumed — the flag's re-render is what plain-mode
  // rendering keys off; reads go through the `plain` local in processInput.
  const [, setIsPlainMode] = React.useState(
    // eslint-disable-next-line react-hooks/refs -- same initial-render snapshot read as isEmpty above
    plainModeLength != null && currentValueRef.current.length >= plainModeLength
  );
  const [cursorOffset, setCursorOffset] = React.useState(0);
  const [selectionEnd, setSelectionEnd] = React.useState(0);
  const [autocompleteContext, setAutocompleteContext] = React.useState('');
  const [cursorContext, setCursorContext] = React.useState<CursorContext | null>(null);
  const [datePickerInit, setDatePickerInit] = React.useState<DatePickerInit | null>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [barFlipped, setBarFlipped] = React.useState(false);
  const apiRef = React.useRef<ElasticInputAPI | null>(null);
  const sheetElRef = React.useRef<HTMLDivElement | null>(null);
  const barElRef = React.useRef<HTMLDivElement | null>(null);

  // Keep refs to latest state values needed in callbacks
  const stateRef = React.useRef({
    tokens, ast, suggestions, selectedSuggestionIndex, showDropdown, showDatePicker,
    cursorOffset, selectionEnd, autocompleteContext, validationErrors, cursorContext,
    fieldsLoading, menuOpen,
  });
  // eslint-disable-next-line react-hooks/refs -- stateRef pattern: handlers read the latest committed state without subscribing to it; render-phase mirror is the mechanism
  stateRef.current = {
    tokens, ast, suggestions, selectedSuggestionIndex, showDropdown, showDatePicker,
    cursorOffset, selectionEnd, autocompleteContext, validationErrors, cursorContext,
    fieldsLoading, menuOpen,
  };

  // --- Helpers ---

  // True while the focused editor holds text the input handler has not
  // processed: a character the browser just inserted (React 16–17 flush
  // pending effects before dispatching its `input` event) or an open IME
  // composition. An effect that rewrites the editor from stored state would
  // erase that text, and the pending input re-processes everything anyway.
  const hasUnprocessedInput = React.useCallback((): boolean => {
    const editor = editorRef.current;
    return !!editor && document.activeElement === editor
      && !rendersAs(getPlainText(editor), currentValueRef.current);
  }, []);

  // True when a DOM node belongs to this component: the container (editor and
  // slot content) or one of the body portals (dropdown, date picker). Used to
  // distinguish focus moves *within* the component from focus leaving it.
  const isInternalNode = React.useCallback((node: Node | null): boolean => {
    if (!node) return false;
    if (containerRef.current?.contains(node)) return true;
    if (dropdownListRef.current?.contains(node)) return true;
    if (datePickerElRef.current?.contains(node)) return true;
    if (sheetElRef.current?.contains(node)) return true;
    if (barElRef.current?.contains(node)) return true;
    return false;
  }, []);

  // Helper: compute dropdown position. When dropdownAlignToInput is true,
  // position relative to the container instead of the caret.
  const computeDropdownPosition = React.useCallback((dropdownHeight: number, dropdownWidth: number): DropdownPosition | null => {
    if (dropdownAlignToInput && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const vp = getVisibleViewport();
      return {
        top: rect.bottom + window.scrollY + 4,
        left: rect.left + window.scrollX,
        maxHeight: Math.max(96, Math.floor(vp.top + vp.height - rect.bottom - 12)),
      };
    }
    const rect = getCaretRect();
    return rect ? getDropdownPosition(rect, dropdownHeight, dropdownWidth) : null;
  }, [dropdownAlignToInput]);

  // Lazily read container width for full-width dropdown mode
  const getDropdownFixedWidth = React.useCallback((): number | undefined => {
    if (!dropdownAlignToInput || !containerRef.current) return undefined;
    return containerRef.current.getBoundingClientRect().width;
  }, [dropdownAlignToInput]);

  // Pending caret-following dropdown-show frame. Tracked separately from
  // rafIdsRef so close/clear paths can cancel it — otherwise a frame armed by
  // an earlier keystroke can fire AFTER a synchronous close and resurrect
  // showDropdown over an emptied suggestion list (a zombie state that renders
  // nothing but swallows keys gated on the flag).
  const dropdownShowRafRef = React.useRef<number | null>(null);
  const cancelPendingDropdownShow = React.useCallback(() => {
    if (dropdownShowRafRef.current != null) {
      cancelAnimationFrame(dropdownShowRafRef.current);
      rafIdsRef.current.delete(dropdownShowRafRef.current);
      dropdownShowRafRef.current = null;
    }
  }, []);
  // Drops the list work queued for the text as it was: a show waiting on its
  // frame, a fetch waiting on its debounce or in flight, a spinner on its
  // delay. Left alone, any of them brings a list back after a close.
  const cancelPendingList = React.useCallback(() => {
    cancelPendingDropdownShow();
    asyncActiveRef.current = false;
    abortControllerRef.current?.abort();
    if (debounceTimerRef.current) { clearTimeout(debounceTimerRef.current); debounceTimerRef.current = null; }
    if (loadingDelayTimerRef.current) { clearTimeout(loadingDelayTimerRef.current); loadingDelayTimerRef.current = null; }
  }, [cancelPendingDropdownShow]);

  // Show dropdown, updating position. In full-width mode the position is always
  // the container bottom-left, so we set it synchronously (no rAF) to avoid
  // stale-position flash and jitter. In caret-following mode we use rAF so the
  // caret rect is measured after the DOM has updated.
  const showDropdownAtPosition = React.useCallback((height: number, width: number, kind: 'dropdown' | 'datePicker' = 'dropdown') => {
    // Cap height to the rendered max — the CSS maxHeight clips the dropdown,
    // but positioning (flip logic) must use the actual rendered size to avoid
    // placing the dropdown off-screen when there are many suggestions.
    const cappedHeight = kind === 'datePicker' ? height : capDropdownHeight(height, dropdownMaxHeightPx);

    // Full-width mode only applies to the suggestion dropdown, not custom
    // dropdowns like date pickers — those stay compact and caret-relative.
    const useContainerAlign = dropdownAlignToInput && kind !== 'datePicker';

    if (useContainerAlign) {
      // Container-relative: position is stable, set synchronously
      setShowDropdown(true);
      setDropdownPosition(computeDropdownPosition(cappedHeight, width));
      return;
    }
    // Caret-following: defer to rAF so caret rect is fresh. Only one show may
    // be pending — a newer show (or a close) supersedes it.
    cancelPendingDropdownShow();
    const id = requestAnimationFrame(() => {
      rafIdsRef.current.delete(id);
      dropdownShowRafRef.current = null;
      if (kind === 'datePicker') {
        setShowDatePicker(true);
      } else {
        setShowDropdown(true);
      }
      const rect = getCaretRect();
      const pos = rect ? getDropdownPosition(rect, cappedHeight, width) : null;
      setDropdownPosition(pos);
    });
    rafIdsRef.current.add(id);
    dropdownShowRafRef.current = id;
  }, [dropdownAlignToInput, computeDropdownPosition, dropdownMaxHeightPx, cancelPendingDropdownShow]);

  // Threshold: above this token count, debounce the expensive innerHTML replacement
  const HIGHLIGHT_DEBOUNCE_THRESHOLD = 80;
  const HIGHLIGHT_DEBOUNCE_MS = 60;

  // Simple mode: the inline CSS of a box's parts; null in editor mode
  const boxCss = React.useMemo(() => simple ? buildBoxCss(mergeColors(colors)) : null, [simple, colors]);

  // The editor's HTML for a caret position: paren match, per-type colours and
  // the filter the caret is in (§9.5.7). Remembers the caret-dependent parts
  // so the caret-move effect can skip a rebuild that would change nothing.
  const highlightKeyRef = React.useRef<string | null>(null);
  const renderHighlight = React.useCallback((tokens: Token[], ast: ASTNode | null, offset: number): string => {
    const match = findMatchingParen(tokens, offset);
    const clause = getActiveClauseRangeAtOffset(ast, offset);
    highlightKeyRef.current = highlightKey(match, clause);
    const text = boxCss ? tokens.map(t => t.value).join('') : '';
    const boxes = boxCss ? collectBoxes(ast, text) : null;
    return buildHighlightedHTML(tokens, colors, {
      cursorOffset: offset,
      tokenClassName: classNames?.token,
      fieldTypeMap,
      activeClause: clause,
      activeClauseClassName: classNames?.activeClause,
      boxes: boxes && boxCss
        ? { list: boxes, css: boxCss, active: boxAtOffset(boxes, offset), open: openBox(boxes, text, offset) }
        : undefined,
    });
  }, [colors, classNames?.token, classNames?.activeClause, fieldTypeMap, boxCss]);

  const applyHighlight = React.useCallback((tokens: Token[], ast: ASTNode | null, offset: number) => {
    if (!editorRef.current) return;
    editorRef.current.innerHTML = renderHighlight(tokens, ast, offset);
    // Only restore caret when the editor is focused — setting a selection range
    // on a blurred contentEditable re-focuses it.
    if (document.activeElement === editorRef.current) {
      setCaretCharOffset(editorRef.current, offset);
    }
  }, [renderHighlight]);

  const isPlainLength = React.useCallback(
    (text: string) => plainModeLength != null && text.length >= plainModeLength,
    [plainModeLength],
  );

  // Lex, parse and validate `text` (external errors included). Shared by
  // processInput and the prop-change re-validation below.
  const analyzeText = React.useCallback((text: string) => {
    const tokens = new Lexer(text, lexerOptions).tokenize();
    const parser = new Parser(tokens);
    const ast = parser.parse();
    const syntaxErrors = parser.getErrors().map((e: ErrorNode) => ({ message: e.message, start: e.start, end: e.end, type: 'SYNTAX_ERROR' as const }));
    const errors = mergeExternalErrors(externalErrorsRef, text, deduplicateErrors([...syntaxErrors, ...validatorRef.current.validate(ast, validateValueRef.current, parseDateProp, defaultFieldName)]));
    return { tokens, ast, errors };
  }, [lexerOptions, parseDateProp, defaultFieldName, validatorRef]);

  const processInput = React.useCallback((text: string, updateDropdown: boolean) => {
    // Plain mode: skip Lexer/Parser/Validator, no highlighting or autocomplete
    const plain = isPlainLength(text);
    setIsPlainMode(plain);
    if (plain) {
      const plainErrors = mergeExternalErrors(externalErrorsRef, text, []);
      setTokens([]);
      setAst(null);
      setValidationErrors(plainErrors);
      setIsEmpty(text.length === 0);
      setSuggestions([]);
      stateRef.current.tokens = [];
      stateRef.current.ast = null;
      stateRef.current.validationErrors = plainErrors;
      setShowDropdown(false);
      setShowDatePicker(false);
      if (editorRef.current) {
        const offset = getCaretCharOffset(editorRef.current);
        // Show plain text: strip leftover highlighting, and write the text
        // when it didn't come from typing (mount, setValue, controlled value)
        if (editorRef.current.querySelector('span') || getPlainText(editorRef.current) !== text) {
          editorRef.current.textContent = text;
          // Setting a caret on a blurred contentEditable would focus it
          if (document.activeElement === editorRef.current) {
            setCaretCharOffset(editorRef.current, offset);
          }
        }
        setCursorOffset(offset);
        setSelectionEnd(offset);
      }
      if (onChange) onChange(text, null);
      if (onValidationChange) onValidationChange(plainErrors);
      return;
    }

    const { tokens: newTokens, ast: newAst, errors: newErrors } = analyzeText(text);

    if (editorRef.current) {
      const offset = getCaretCharOffset(editorRef.current);

      // For large inputs during user typing, debounce the expensive DOM rebuild
      if (updateDropdown && newTokens.length > HIGHLIGHT_DEBOUNCE_THRESHOLD) {
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
          highlightTimerRef.current = null;
          if (editorRef.current) {
            const freshOffset = getCaretCharOffset(editorRef.current);
            applyHighlight(newTokens, newAst, freshOffset);
          }
        }, HIGHLIGHT_DEBOUNCE_MS);
      } else {
        if (highlightTimerRef.current) { clearTimeout(highlightTimerRef.current); highlightTimerRef.current = null; }
        applyHighlight(newTokens, newAst, offset);
      }

      setTokens(newTokens);
      setAst(newAst);
      setValidationErrors(newErrors);
      setIsEmpty(text.length === 0);
      setCursorOffset(offset);
      setSelectionEnd(offset);

      // Update stateRef synchronously so other effects in the same flush
      // (e.g. paren-match) and API reads right after a programmatic change
      // see the new tokens/AST/errors instead of stale state.
      stateRef.current.tokens = newTokens;
      stateRef.current.ast = newAst;
      stateRef.current.validationErrors = newErrors;

      if (updateDropdown) {
        updateSuggestionsRef.current(newTokens, offset);
      }
    } else {
      setTokens(newTokens);
      setAst(newAst);
      setValidationErrors(newErrors);
      setIsEmpty(text.length === 0);
      // Update stateRef synchronously (same reason as above)
      stateRef.current.tokens = newTokens;
      stateRef.current.ast = newAst;
      stateRef.current.validationErrors = newErrors;
    }

    if (onChange) onChange(text, newAst);
    if (onValidationChange) onValidationChange(newErrors);
  }, [onChange, onValidationChange, applyHighlight, isPlainLength, analyzeText]);

  // Plain-mode counterpart of the highlighted rewrite done by direct edits
  // (accept, undo/redo, wrap): show the text unstyled and place the selection.
  const applyPlainValue = React.useCallback((text: string, selStart: number, selEnd: number) => {
    currentValueRef.current = text;
    processInput(text, false);
    const editor = editorRef.current;
    if (editor && document.activeElement === editor) {
      setSelectionCharRange(editor, selStart, selEnd);
      setCursorOffset(selStart);
      setSelectionEnd(selEnd);
    }
  }, [processInput]);

  // Apply renderFieldHint in a field value context. If a hint suggestion already
  // exists it gets customContent replaced; otherwise a new hint is injected at the top.
  const applyFieldHint = React.useCallback((suggestions: Suggestion[], context: { type: string; fieldName?: string; partial: string; start?: number; end?: number }) => {
    if (!renderFieldHint || context.type !== 'FIELD_VALUE' || !context.fieldName) return suggestions;
    const resolved = engineRef.current.resolveField(context.fieldName);
    if (!resolved) return suggestions;
    const custom = renderFieldHint(resolved, context.partial);
    if (custom == null) return suggestions;

    const hasHint = suggestions.some(s => s.type === 'hint');
    if (hasHint) {
      return suggestions.map(s => s.type === 'hint' ? { ...s, customContent: custom } : s);
    }
    // No existing hint — inject one at the top
    return [
      { text: '', label: '', type: 'hint' as const, customContent: custom, replaceStart: context.start ?? 0, replaceEnd: context.end ?? 0 },
      ...suggestions,
    ];
  }, [renderFieldHint, engineRef]);

  /** Try to show a "no results" message via renderNoResults. Returns true if shown. */
  const tryShowNoResults = React.useCallback((context: CursorContext): boolean => {
    if (!renderNoResults) return false;
    const content = renderNoResults({ cursorContext: context, partial: context.partial });
    if (content == null) return false;
    const noResultsSuggestion: Suggestion = {
      text: '',
      label: '',
      type: 'noResults',
      customContent: content,
      replaceStart: 0,
      replaceEnd: 0,
    };
    setSuggestions([noResultsSuggestion]);
    setSelectedSuggestionIndex(-1);
    setShowDatePicker(false);
    showDropdownAtPosition(32, 300);
    return true;
  }, [renderNoResults, showDropdownAtPosition]);

  const updateSuggestionsFromTokens = React.useCallback((toks: Token[], offset: number, selEnd?: number, options?: SuggestOptions) => {
    // Plain mode has no tokens — they would read as an empty query and offer
    // every field at any caret position.
    if (isPlainLength(currentValueRef.current)) {
      cancelPendingDropdownShow();
      setShowDropdown(false);
      setShowDatePicker(false);
      setSuggestions([]);
      return;
    }
    const result = engineRef.current.getSuggestions(toks, offset, options);
    if (!showOperators) {
      result.suggestions = result.suggestions.filter(s => s.type !== 'operator');
    }
    const contextType = result.context.type;
    setCursorContext(result.context);

    // Dropdown open gating: a callback may decide outright (true/false),
    // defer to the engine (null), or hand this evaluation to a preset.
    const close = () => {
      // What is queued goes too, or its arrival opens the list just refused.
      // Not on focus: a list the app asks for right after focusing is on its way.
      if (dropdownSourceRef.current !== 'focus') cancelPendingList();
      setShowDropdown(false);
      setShowDatePicker(false);
      setSuggestions([]);
    };
    let mode: DropdownOpenPreset | null = dropdownMode;
    // The context an open callback and the auto-select rule are given
    const openCtx = (context: DropdownOpenContext['context'], suggestions: DropdownOpenContext['suggestions']): DropdownOpenContext => ({
      trigger: dropdownTriggerRef.current,
      source: dropdownSourceRef.current,
      context,
      tokens: toks,
      suggestions,
      isOpen: stateRef.current.showDropdown || stateRef.current.showDatePicker,
      value: currentValueRef.current,
      selectionStart: offset,
      selectionEnd: selEnd ?? offset,
    });
    // Simple mode: no row is highlighted where the next filter is typed, whatever
    // `autoSelect` says, so Tab leaves the input from there and Enter searches
    const freeEnd = simple && atFreeEnd(currentValueRef.current, offset, selEnd);
    const highlight = (context: DropdownOpenContext['context'], suggestions: DropdownOpenContext['suggestions']): number =>
      !freeEnd && wantsHighlight(autoSelect, openCtx(context, suggestions)) ? 0 : -1;
    if (dropdownOpenIsCallback) {
      const decision = dropdownOpen(openCtx(result.context, result.suggestions));
      if (decision === false) {
        close();
        return;
      }
      // true or null: proceed (engine decides what to show)
      mode = typeof decision === 'string' ? decision : null;
    }
    if (mode === 'never') {
      close();
      return;
    }
    if (mode === 'manual') {
      // If manual activation is set but context changed, dismiss
      if (manualActivationContextRef.current && manualActivationContextRef.current !== contextType) {
        manualActivationContextRef.current = null;
        close();
        return;
      }
      // If not activated, don't show anything
      if (!manualActivationContextRef.current) {
        close();
        return;
      }
    }
    if (mode === 'input') {
      // Only typing (or Ctrl+Space) opens, and only while a term is being
      // typed at the caret — not after whitespace or a closing delimiter
      // (`(a)|` is a boundary like `(a) |`).
      const trigger = dropdownTriggerRef.current;
      if (trigger !== 'input' && trigger !== 'ctrlSpace') {
        close();
        return;
      }
      if (trigger === 'input' && atTermBoundary(currentValueRef.current, offset)) {
        // Also drop any fetch the previous keystroke started
        cancelPendingList();
        setSelectedSuggestionIndex(-1);
        displayedTaskRef.current = null;
        close();
        return;
      }
    }
    // 'always': no completion makes sense on or inside a boolean operator or
    // a fuzzy/boost suffix. Prefix operators (+/-/!) are not suppressed.
    if (mode === 'always' && isOnOperatorToken(toks, offset)) {
      close();
      return;
    }

    // Determine if this context will trigger an async fetch
    const resolvedField = result.context.fieldName
      ? engineRef.current.resolveField(result.context.fieldName)
      : undefined;
    // The completion task this update belongs to — aliases resolve to the
    // canonical field name so alias/canonical don't count as a task change.
    const taskKey = completionTaskKey(
      result.context.type,
      resolvedField ? resolvedField.name : result.context.fieldName,
    );
    const ctx = result.context;
    const partial = ctx.partial;
    const replaceStart = ctx.token ? ctx.token.start : offset;
    const replaceEnd = ctx.token ? ctx.token.end : offset;
    const source: AsyncSource | null = (() => {
      if (ctx.type === 'SAVED_SEARCH' && typeof savedSearches === 'function') {
        const load = savedSearches;
        return { label: 'Searching...', debounce: true, fetch: async () => (await load(partial)).map((item): Suggestion => ({
          text: item.query, label: item.label || item.query, description: item.description, type: 'savedSearch',
          replaceStart, replaceEnd, matchPartial: partial, sourceData: item,
        })) };
      }
      if (ctx.type === 'HISTORY_REF' && typeof searchHistory === 'function') {
        const load = searchHistory;
        return { label: 'Searching...', debounce: true, fetch: async () => (await load(partial)).map((item): Suggestion => ({
          text: AutocompleteEngine.wrapHistoryQuery(item.query), label: item.label || item.query, description: item.description, type: 'history',
          replaceStart, replaceEnd, matchPartial: partial, sourceData: item,
        })) };
      }
      if (ctx.type === 'FIELD_VALUE' && fetchSuggestionsProp && ctx.fieldName && resolvedField?.type !== 'boolean' && resolvedField?.suggestions !== false) {
        const load = fetchSuggestionsProp;
        const fieldName = resolvedField ? resolvedField.name : ctx.fieldName; // alias → canonical
        return { label: 'Searching...', debounce: true, fetch: async () => (await load(fieldName, partial)).map((item): Suggestion => ({
          text: item.text, label: item.label || item.text, description: item.description, type: item.type,
          replaceStart, replaceEnd, matchPartial: partial,
        })) };
      }
      if (stateRef.current.fieldsLoading && (ctx.type === 'FIELD_NAME' || ctx.type === 'EMPTY')) {
        // The field list itself is what is loading — the first load or a re-run
        // after the prop's identity changed: wait for the engine to have it.
        // A list already showing for this task holds until loadingDelay passes.
        return { label: 'Loading fields...', debounce: false, fetch: async () => {
          await fieldsReadyRef.current;
          const loaded = engineRef.current.getSuggestions(stateRef.current.tokens, offset);
          return applyFieldHint(loaded.suggestions, loaded.context);
        } };
      }
      return null;
    })();

    if (result.showDatePicker) {
      // Context changed to date picker — cancel any async cycle
      asyncActiveRef.current = false;
      abortControllerRef.current?.abort();
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (loadingDelayTimerRef.current) { clearTimeout(loadingDelayTimerRef.current); loadingDelayTimerRef.current = null; }

      // Parse range bounds for pre-populating the date picker
      const init = computeDatePickerInit(result.context, parseDateProp);
      const prevInit = datePickerInitRef.current;
      datePickerInitRef.current = init;
      setDatePickerInit(init);

      // Save the replacement range for handleDateSelect.
      // For RANGE context the token covers `[... TO ...]`; for FIELD_VALUE it
      // is the value being edited. With no value yet there is no token and
      // the date is inserted at the caret.
      const ctxToken = result.context.token;
      if (ctxToken) {
        datePickerReplaceRef.current = { start: ctxToken.start, end: ctxToken.end };
      } else {
        datePickerReplaceRef.current = { start: offset, end: offset };
      }

      // Force remount when mode changes (e.g. range → single after pasting a
      // single date over a range expression). Without this, DateRangePicker
      // stays mounted and useState ignores the new initialMode prop.
      if (stateRef.current.showDatePicker && shouldRemountDatePicker(prevInit, init)) {
        setShowDatePicker(false);
      }

      setSuggestions([]);
      if (!dropdownAlignToInput) setShowDropdown(false);
      setAutocompleteContext(contextType);
      displayedTaskRef.current = taskKey;
      showDropdownAtPosition(350, 300, 'datePicker');
      return;
    }

    // Async path: show "Searching..." (subject to loadingDelay) on every async
    // context update — first entry AND subsequent keystrokes. The loadingDelay
    // timer is restarted each keystroke, so rapid typing never flashes the
    // spinner; it only surfaces if the user pauses and the fetch is slow.
    if (source) {
      // Held-result preservation is per completion task: previous results may
      // stay visible across keystrokes only while the user keeps typing the
      // SAME field's value (type-ahead — accepting a shown stale result is
      // meaningful there). When the task changed (field name → value, value of
      // field A → value of field B, …), the held suggestions belong to a
      // finished task: a leftover item shown as selected could not be sensibly
      // accepted, and its stale replace range would eat typed input. Discard
      // immediately — the dropdown stays closed until the spinner or results.
      if (displayedTaskRef.current !== taskKey) {
        cancelPendingDropdownShow();
        setSuggestions([]);
        setSelectedSuggestionIndex(-1);
        setShowDropdown(false);
        setShowDatePicker(false);
      }
      displayedTaskRef.current = taskKey;

      const showSpinner = () => {
        loadingDelayTimerRef.current = null;
        const loadingSuggestion: Suggestion = {
          text: '',
          label: source.label,
          type: 'loading',
          replaceStart,
          replaceEnd,
        };
        setSuggestions([loadingSuggestion]);
        if (!dropdownAlignToInput) setShowDropdown(false);
        setShowDatePicker(false);
        setSelectedSuggestionIndex(-1);
        showDropdownAtPosition(32, 300);
      };

      if (loadingDelayTimerRef.current) clearTimeout(loadingDelayTimerRef.current);
      if (loadingDelay > 0) {
        loadingDelayTimerRef.current = setTimeout(showSpinner, loadingDelay);
      } else {
        showSpinner();
      }
      setAutocompleteContext(contextType);
    } else {
      // Context changed away from async field — cancel any in-flight async work
      asyncActiveRef.current = false;
      abortControllerRef.current?.abort();
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (loadingDelayTimerRef.current) { clearTimeout(loadingDelayTimerRef.current); loadingDelayTimerRef.current = null; }

      // Sync path replaces (or closes) the display immediately — whatever ends
      // up shown belongs to this task
      displayedTaskRef.current = taskKey;

      const newSuggestions = applyFieldHint(result.suggestions, result.context);
      if (newSuggestions.length > 0) {
        setSuggestions(newSuggestions);
        if (!dropdownAlignToInput) setShowDropdown(false);
        setShowDatePicker(false);
        setSelectedSuggestionIndex(highlight(result.context, newSuggestions));
        setAutocompleteContext(contextType);
        showDropdownAtPosition(newSuggestions.length * 32, 300);
      } else {
        setAutocompleteContext(contextType);
        // "No results" only when a source was actually searched. No fetch ran
        // on this path, so that means the engine's own lists; a non-boolean
        // field value or a range has none.
        const searched = hasSyncSuggestionSource(result.context.type, resolvedField?.type);
        if (!searched || !tryShowNoResults(result.context)) {
          setShowDropdown(false);
          setShowDatePicker(false);
          setSuggestions([]);
        }
      }
    }

    // Run the source: field values, saved searches, history, or the fields loader
    if (source) {
      const debounceMs = source.debounce ? (suggestDebounceMs || DEFAULT_DEBOUNCE_MS) : 0;

      asyncActiveRef.current = true;
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

      // Abort previous fetch and create new controller
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      debounceTimerRef.current = setTimeout(async () => {
        try {
          let mapped = await source.fetch();
          if (controller.signal.aborted) return;

          // Cancel loading delay — results arrived before spinner was needed
          if (loadingDelayTimerRef.current) { clearTimeout(loadingDelayTimerRef.current); loadingDelayTimerRef.current = null; }

          // This fetch cycle is settled — nothing pending anymore. (Aborted
          // fetches return above without touching the flag: a newer cycle
          // owns it.)
          asyncActiveRef.current = false;

          // Truncate to maxSuggestions — async providers may return unbounded results
          mapped = mapped.slice(0, effectiveMaxSuggestions);

          if (mapped.length > 0) {
            // When showFieldSuggestions is enabled, append field suggestions after async values
            if (defaultFieldConfig?.showFieldSuggestions) {
              const fieldSuggs = engineRef.current.getFieldSuggestions(partial, replaceStart, replaceEnd);
              mapped = [...mapped, ...fieldSuggs].slice(0, effectiveMaxSuggestions);
            }
            setSuggestions(mapped);
            setSelectedSuggestionIndex(highlight(result.context, mapped));
            showDropdownAtPosition(mapped.length * 32, 300);
          } else {
            // No async results — try renderNoResults (only with a non-empty partial),
            // then fall back to the sync hint, then hide.
            const syncResult = engineRef.current.getSuggestions(stateRef.current.tokens, stateRef.current.cursorOffset, options);
            if (partial && tryShowNoResults(syncResult.context)) {
              // Custom no-results message shown
            } else {
              const hintSuggestions = applyFieldHint(
                syncResult.suggestions.filter(s => s.type === 'hint'),
                syncResult.context,
              );
              if (hintSuggestions.length > 0) {
                setSuggestions(hintSuggestions);
                setSelectedSuggestionIndex(highlight(syncResult.context, hintSuggestions));
                showDropdownAtPosition(hintSuggestions.length * 32, 300);
              } else if (!tryShowNoResults(syncResult.context)) {
                setShowDropdown(false);
                setSuggestions([]);
              }
            }
          }
        } catch (e) {
          if (loadingDelayTimerRef.current) { clearTimeout(loadingDelayTimerRef.current); loadingDelayTimerRef.current = null; }
          // Only update if this is still the latest request
          if (!controller.signal.aborted) {
            const errorMsg = e instanceof Error ? e.message : 'Error loading suggestions';
            const errorSuggestion: Suggestion = {
              text: '',
              label: errorMsg,
              type: 'error',
              replaceStart,
              replaceEnd,
            };
            setSuggestions([errorSuggestion]);
            setSelectedSuggestionIndex(-1);
            showDropdownAtPosition(32, 300);
            asyncActiveRef.current = false;
          }
        }
      }, debounceMs);
    }
  }, [fetchSuggestionsProp, savedSearches, searchHistory, suggestDebounceMs, applyFieldHint, showDropdownAtPosition, dropdownAlignToInput, dropdownOpen, dropdownOpenIsCallback, dropdownMode, showOperators, effectiveMaxSuggestions, loadingDelay, autoSelect, simple, tryShowNoResults, cancelPendingDropdownShow, cancelPendingList, isPlainLength, defaultFieldConfig, engineRef, parseDateProp]);

  // Keep the ref current so processInput always calls the latest version
  // eslint-disable-next-line react-hooks/refs -- latest-value ref pattern (see validateValueRef above)
  updateSuggestionsRef.current = updateSuggestionsFromTokens;

  const closeDropdown = React.useCallback(() => {
    cancelPendingList();
    setShowDropdown(false);
    setShowDatePicker(false);
    setSheetOpen(false);
    setMenuOpen(false);
    setDatePickerInit(null);
    datePickerInitRef.current = null;
    datePickerReplaceRef.current = null;
    setSuggestions([]);
    setSelectedSuggestionIndex(-1);
    displayedTaskRef.current = null;
    if (navDelayTimerRef.current) { clearTimeout(navDelayTimerRef.current); navDelayTimerRef.current = null; }
    // Reset manual activation so next Ctrl+Space re-activates
    manualActivationContextRef.current = null;
  }, [cancelPendingList]);

  // Explicit request for suggestions (Ctrl+Space, api.openDropdown): passes
  // the 'input'-mode gate and activates 'manual' mode for the current context.
  const requestSuggestions = React.useCallback((toks: Token[], offset: number, selEnd?: number, source: DropdownSource = 'ctrlSpace') => {
    setDropdownTrigger('ctrlSpace', source);
    // Recorded in every mode: a callback may hand an evaluation to 'manual'
    manualActivationContextRef.current = engineRef.current.getSuggestions(toks, offset).context.type;
    updateSuggestionsFromTokens(toks, offset, selEnd);
  }, [updateSuggestionsFromTokens, engineRef]);

  // The bar's button. Opening with nothing to show (e.g. 'manual' mode, or a
  // dismissed list) first requests suggestions, as Ctrl+Space would.
  const toggleSheet = React.useCallback(() => {
    if (!sheetOpen) {
      const s = stateRef.current;
      if (!s.showDatePicker && !(s.showDropdown && s.suggestions.length > 0) && editorRef.current) {
        requestSuggestions(s.tokens, getCaretCharOffset(editorRef.current), undefined, 'bar');
      }
    }
    setSheetOpen(!sheetOpen);
  }, [sheetOpen, requestSuggestions]);

  // The bar's ⋯ menu
  const toggleMenu = React.useCallback(() => { setMenuOpen(open => !open); }, []);
  const clearQuery = React.useCallback(() => {
    setMenuOpen(false);
    apiRef.current?.setValue('');
  }, []);
  const runBarAction = React.useCallback((action: BarAction) => {
    setMenuOpen(false);
    if (apiRef.current) action.onSelect({ query: currentValueRef.current, api: apiRef.current });
  }, []);

  // Navigation trigger wrapper: respects onNavigation and navigationDelay settings.
  // Typing-triggered updates (via processInput/updateSuggestionsRef) bypass this entirely.
  const triggerSuggestionsFromNavigation = React.useCallback((toks: Token[], offset: number, selEnd?: number, options?: SuggestOptions & { source?: DropdownSource }) => {
    if (navDelayTimerRef.current) { clearTimeout(navDelayTimerRef.current); navDelayTimerRef.current = null; }
    if (!triggerOnNavigation) {
      // Navigation won't open the dropdown: an open one closes, and what is
      // queued for the old caret is dropped (focus moves no caret, see `close`)
      if (stateRef.current.showDropdown || stateRef.current.showDatePicker) closeDropdown();
      else if (options?.source !== 'focus') cancelPendingList();
      return;
    }
    setDropdownTrigger('navigation', options?.source ?? 'click');
    if (navigationDelay > 0) {
      // The list for the new caret comes after the delay. Until then nothing
      // for the old one may arrive or stay up: accepted at the new caret, a
      // row replaces the text between its term and the caret.
      if (options?.source !== 'focus') {
        cancelPendingList();
        setShowDropdown(false);
        setShowDatePicker(false);
        setSuggestions([]);
      }
      navDelayTimerRef.current = setTimeout(() => {
        navDelayTimerRef.current = null;
        updateSuggestionsFromTokens(toks, offset, selEnd, options);
      }, navigationDelay);
    } else {
      updateSuggestionsFromTokens(toks, offset, selEnd, options);
    }
  }, [triggerOnNavigation, navigationDelay, updateSuggestionsFromTokens, closeDropdown, cancelPendingList]);

  // Record a whole-value replacement as its own undo entry (ends any typing
  // group so it doesn't get folded into the last keystrokes).
  const recordUndoEntry = React.useCallback((value: string, cursorPos: number) => {
    if (typingGroupTimerRef.current) {
      clearTimeout(typingGroupTimerRef.current);
      typingGroupTimerRef.current = null;
    }
    undoStackRef.current.push({ value, cursorPos });
  }, []);

  const applyNewValue = React.useCallback((
    newValue: string,
    newCursorPos: number,
    thenDo?: (newTokens: Token[], newAst: ASTNode | null) => void,
  ) => {
    newValue = lineNormalize(newValue);
    currentValueRef.current = newValue;
    recordUndoEntry(newValue, newCursorPos);
    // The list closes with the old text, and nothing queued for it may reopen one
    cancelPendingList();

    if (isPlainLength(newValue)) {
      applyPlainValue(newValue, newCursorPos, newCursorPos);
      if (thenDo) {
        const id = requestAnimationFrame(() => { rafIdsRef.current.delete(id); thenDo([], null); });
        rafIdsRef.current.add(id);
      }
      return;
    }

    const lexer = new Lexer(newValue, lexerOptions);
    const newTokens = lexer.tokenize();
    const parser = new Parser(newTokens);
    const newAst = parser.parse();
    const syntaxErrors = parser.getErrors().map((e: ErrorNode) => ({ message: e.message, start: e.start, end: e.end, type: 'SYNTAX_ERROR' as const }));
    const newErrors = mergeExternalErrors(externalErrorsRef, newValue, deduplicateErrors([...syntaxErrors, ...validatorRef.current.validate(newAst, validateValueRef.current, parseDateProp, defaultFieldName)]));

    if (editorRef.current) {
      editorRef.current.innerHTML = renderHighlight(newTokens, newAst, newCursorPos);
      setCaretCharOffset(editorRef.current, newCursorPos);
    }

    setTokens(newTokens);
    setAst(newAst);
    setValidationErrors(newErrors);
    setIsEmpty(newValue.length === 0);
    setCursorOffset(newCursorPos);
    setSelectionEnd(newCursorPos);
    setShowDropdown(false);
    setShowDatePicker(false);

    // Mirror into stateRef now so API reads right after an accept (getAST,
    // openDropdown, …) don't see the pre-edit state while React batches.
    stateRef.current.tokens = newTokens;
    stateRef.current.ast = newAst;
    stateRef.current.validationErrors = newErrors;

    if (onChange) onChange(newValue, newAst);
    if (onValidationChange) onValidationChange(newErrors);

    // Deferred callback — runs after state batch
    if (thenDo) {
      // Use rAF to let React flush the state updates first
      const id = requestAnimationFrame(() => { rafIdsRef.current.delete(id); thenDo(newTokens, newAst); });
      rafIdsRef.current.add(id);
    }
  }, [recordUndoEntry, cancelPendingList, lineNormalize, isPlainLength, applyPlainValue, renderHighlight, onChange, onValidationChange, defaultFieldName, lexerOptions, parseDateProp, validatorRef]);

  // Simple mode (BEHAVIORS §16): the box rules, beside the editor's own handling
  const { enabled: boxesEnabled, keyDown: boxKeyDown, mouseDown: boxMouseDown, click: boxClick, focusLanding: boxFocusLanding, accept: boxAccept, onSearch, widen: boxWiden } = useSimpleMode({
    css: boxCss,
    editorRef,
    getText: () => currentValueRef.current,
    getAst: () => stateRef.current.ast,
    isComposing: () => isComposingRef.current,
    hasUnprocessedInput,
    applyEdit: (newValue, caret, typing, then) => {
      if (typing) setDropdownTrigger('input', 'typing');
      applyNewValue(newValue, caret, typing ? toks => updateSuggestionsFromTokens(toks, caret) : then);
    },
    // Blurred, the caret is left alone: placing one would focus the editor
    replaceText: (newValue, caret) => {
      if (document.activeElement === editorRef.current) {
        applyNewValue(newValue, caret);
      } else {
        currentValueRef.current = newValue;
        recordUndoEntry(newValue, newValue.length);
        processInput(newValue, false);
      }
    },
    closeList: closeDropdown,
    onSelection: (start, end, how) => {
      setCursorOffset(start);
      setSelectionEnd(end);
      if (editorRef.current) scrollEditorToCaret(editorRef.current);
      if (how === 'edit') return;
      const toks = stateRef.current.tokens;
      const [si, ei] = getTokenIndexRange(toks, start, end);
      // Several tokens have no one context, so no list (§5.5)
      if (start !== end && si !== ei) closeDropdown();
      else triggerSuggestionsFromNavigation(toks, start, end, how === 'landing' ? { ignorePartial: true, source: 'valueNavigation' } : { source: how === 'click' ? 'click' : 'arrowKeys' });
    },
    onSearch: onSearchProp,
    config: boxesConfig,
  });

  // Menu entries "Saved searches" / "History": insert the trigger at the caret
  // (replacing a selection) as typing it would, then show its list in the
  // sheet. The trigger must start a term, so it gets a space on the side(s)
  // where it would otherwise join one. The menu stays until the sheet switches
  // to the list, in the same task, so the overlay never unmounts in between.
  const insertTrigger = React.useCallback((ch: '#' | '!') => {
    const s = stateRef.current;
    const text = currentValueRef.current;
    // Simple mode: at the end of the text, where the next filter goes. At the caret it would split a box
    const atCaret = s.cursorOffset >= 0 && !boxesEnabled;
    const start = atCaret ? Math.min(s.cursorOffset, s.selectionEnd) : text.length;
    const end = atCaret ? Math.max(s.cursorOffset, s.selectionEnd) : text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const pre = before && !/[\s(]$/.test(before) ? ' ' : '';
    const post = /^[^\s)]/.test(after) ? ' ' : '';
    const caret = before.length + pre.length + 1;
    applyNewValue(before + pre + ch + post + after, caret, (toks) => {
      requestSuggestions(toks, caret, undefined, 'bar');
      setSheetOpen(true);
      setMenuOpen(false);
    });
  }, [applyNewValue, requestSuggestions, boxesEnabled]);

  const acceptSuggestion = React.useCallback((
    suggestion: Suggestion,
    key: 'Enter' | 'Tab' = 'Enter',
    afterAccept?: (newValue: string, newAst: ASTNode | null) => void,
    triggerEvent?: React.KeyboardEvent | React.MouseEvent,
  ) => {
    if (!suggestion) return;
    // Inert items (spinner, error, no-results) have empty text — accepting
    // one would replace the typed partial with nothing. Guarded here as well
    // as at the call sites so no path can wipe user input.
    if (isInertSuggestion(suggestion)) return;
    const isTriggerHint = suggestion.type === 'hint' && (suggestion.text === '#' || suggestion.text === '!');
    // Other hints are informational — nothing to insert
    if (suggestion.type === 'hint' && !isTriggerHint) return;

    const s = stateRef.current;
    const ctx = s.autocompleteContext;
    const isCompleteTerm = ctx === 'FIELD_VALUE' || ctx === 'SAVED_SEARCH' || ctx === 'HISTORY_REF';
    const shouldSubmit = !isTriggerHint && key === 'Enter' && ctx === 'FIELD_VALUE';
    // Simple mode's submit reads the event's key, a frame after React 16 has released it
    if (simple && shouldSubmit) triggerEvent?.persist();
    const replaceStart = isTriggerHint ? suggestion.replaceStart : Math.min(suggestion.replaceStart, s.cursorOffset);
    const replaceEnd = Math.max(suggestion.replaceEnd, s.selectionEnd);

    if (onAcceptSuggestion) {
      const query = currentValueRef.current;
      const result = onAcceptSuggestion({
        suggestion: { ...suggestion, replaceStart, replaceEnd },
        cursorContext: s.cursorContext || { type: 'EMPTY' as const, partial: '' },
        query,
        event: triggerEvent,
      });
      // A changed value means the handler already edited the input — the
      // default insert's offsets no longer apply, so that counts as handled.
      if (result === false || currentValueRef.current !== query) {
        if (isCompleteTerm) setDropdownTrigger('navigation', 'accept');
        // The rest of the accept runs against whatever the handler left
        const id = requestAnimationFrame(() => {
          rafIdsRef.current.delete(id);
          const value = currentValueRef.current;
          const ast = stateRef.current.ast;
          if (afterAccept) {
            afterAccept(value, ast);
          } else if (shouldSubmit) {
            setSheetOpen(false);
            if (onSearch) onSearch(value, ast, triggerEvent);
          } else if (editorRef.current && document.activeElement === editorRef.current) {
            updateSuggestionsFromTokens(stateRef.current.tokens, getCaretCharOffset(editorRef.current));
          }
        });
        rafIdsRef.current.add(id);
        return;
      }
    }

    // For complete terms (values, saved searches, history), mark as navigation so
    // 'input'-mode gating prevents the dropdown from re-opening after acceptance.
    // For field names, keep the trigger as 'input' so value suggestions appear.
    if (isCompleteTerm) {
      setDropdownTrigger('navigation', 'accept');
    }

    const before = currentValueRef.current.slice(0, replaceStart);
    const after = currentValueRef.current.slice(replaceEnd);

    // Special hint items (#, !) — insert the trigger char and show suggestions
    if (isTriggerHint) {
      const newValue = before + suggestion.text + after;
      const newCursorPos = before.length + suggestion.text.length;

      applyNewValue(newValue, newCursorPos, (newTokens, newAst) => {
        if (afterAccept) {
          afterAccept(newValue, newAst);
        } else if (isInternalNode(document.activeElement) && currentValueRef.current === newValue) {
          updateSuggestionsFromTokens(newTokens, newCursorPos);
        }
      });
      return;
    }

    const { space: trailingSpace, after: finalAfter } = exitSpace(after, isCompleteTerm && trailingSpaceOnAccept);
    const newValue = before + suggestion.text + trailingSpace + finalAfter;
    const newCursorPos = before.length + suggestion.text.length + trailingSpace.length;

    // Simple mode passes the text as it has settled, and reads the rest live
    const finish = (value: string, caret: number, newTokens = stateRef.current.tokens, newAst = stateRef.current.ast) => {
      if (afterAccept) {
        afterAccept(value, newAst);
      } else if (shouldSubmit) {
        setSheetOpen(false);
        if (onSearch) onSearch(value, newAst, triggerEvent);
      } else if (isInternalNode(document.activeElement) && currentValueRef.current === value) {
        // A frame has passed. After a blur in it the list stays closed, and
        // text typed in it already has its own list.
        updateSuggestionsFromTokens(newTokens, caret);
      }
    };
    // Simple mode: a value taken is done with, so the caret goes to the end of the text
    if (isCompleteTerm && boxAccept(newValue, finish)) return;
    applyNewValue(newValue, newCursorPos, (newTokens, newAst) => finish(newValue, newCursorPos, newTokens, newAst));
  }, [applyNewValue, updateSuggestionsFromTokens, onSearch, onAcceptSuggestion, trailingSpaceOnAccept, isInternalNode, simple, boxAccept]);

  // Stable, so the memoized suggestion rows skip re-rendering on a selection change
  const acceptFromDropdown = React.useCallback((suggestion: Suggestion, e: React.MouseEvent) => {
    acceptSuggestion(suggestion, 'Tab', undefined, e);
  }, [acceptSuggestion]);

  // A pick in the sheet closes it, except a field marked `followUp` (its value
  // is picked next) and the `#`/`!` hints (their list is the point).
  const acceptFromSheet = React.useCallback((suggestion: Suggestion, e: React.MouseEvent) => {
    const ctx = stateRef.current.autocompleteContext;
    const isTriggerHint = suggestion.type === 'hint' && (suggestion.text === '#' || suggestion.text === '!');
    const isField = suggestion.text.endsWith(':') && (ctx === 'FIELD_NAME' || ctx === 'FIELD_VALUE');
    const field = isField ? engineRef.current.resolveField(suggestion.text.slice(0, -1)) : undefined;
    acceptSuggestion(suggestion, 'Tab', undefined, e);
    if (!isTriggerHint && !field?.followUp) setSheetOpen(false);
  }, [acceptSuggestion, engineRef]);

  // --- Lifecycle ---

  // Load sync data arrays into engine (callback forms are handled per-keystroke)
  React.useEffect(() => {
    if (Array.isArray(savedSearches)) {
      engineRef.current.updateSavedSearches(savedSearches);
    }
    if (Array.isArray(searchHistory)) {
      engineRef.current.updateSearchHistory(searchHistory);
    }
  }, [savedSearches, searchHistory, engineRef]);

  // Rebuild engine/validator when resolved fields change
  React.useEffect(() => {
    engineRef.current = new AutocompleteEngine(
      resolvedFields, [], [],
      maxSuggestions || DEFAULT_MAX_SUGGESTIONS,
      { showSavedSearchHint, showHistoryHint, hasSavedSearchProvider: typeof savedSearches === 'function', hasHistoryProvider: typeof searchHistory === 'function' },
    );
    engineRef.current.setDefaultField(defaultFieldConfig);
    engineRef.current.setFilterFields(filterFields);
    validatorRef.current = new Validator(resolvedFields);
    // Re-load sync data arrays for new engine
    if (Array.isArray(savedSearches)) {
      engineRef.current.updateSavedSearches(savedSearches);
    }
    if (Array.isArray(searchHistory)) {
      engineRef.current.updateSearchHistory(searchHistory);
    }
    // Re-validate current input with new fields (e.g. after async fields load)
    if (currentValueRef.current && !hasUnprocessedInput()) {
      processInput(currentValueRef.current, false);
    }
    // Async fields just arrived and the engine now has them: release any
    // suggestion request waiting on them (a first load is shown by that
    // request). A re-run that changed the fields refreshes a list that is
    // open, or the completion of a partial being typed, in place.
    if (fieldsJustLoadedRef.current) {
      fieldsJustLoadedRef.current = false;
      fieldsReadySettleRef.current?.resolve();
      const editor = editorRef.current;
      if (fieldsReloadRef.current && editor && document.activeElement === editor) {
        const s = stateRef.current;
        const partial = s.cursorContext?.partial ?? '';
        if (s.showDropdown || partial.length > 0) {
          setDropdownTrigger(s.showDropdown ? 'ctrlSpace' : 'input', 'fieldsLoaded');
          updateSuggestionsRef.current(s.tokens, getCaretCharOffset(editor));
        }
      }
    }
    // Deliberately keyed on the field/engine options only: savedSearches /
    // searchHistory may be inline arrays (identity churn per render) and
    // processInput changes identity with its own deps — including them would
    // rebuild the engine, and drop its state, on unrelated renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedFields, maxSuggestions, showSavedSearchHint, showHistoryHint]);

  // Expose imperative API
  React.useEffect(() => {
    const api: ElasticInputAPI = {
        getValue: () => currentValueRef.current,
        setValue: (raw: string) => {
          const v = lineNormalize(raw);
          currentValueRef.current = v;
          recordUndoEntry(v, v.length);
          processInput(v, false);
        },
        focus: () => {
          const editor = editorRef.current;
          if (!editor) return;
          const had = document.activeElement === editor;
          editor.focus();
          if (!had) boxFocusLanding('end'); // simple mode: the place to add a filter
        },
        blur: () => editorRef.current?.blur(),
        // DOM truth rather than isFocused state, which lags a render behind
        isFocused: (scope: 'component' | 'editor' = 'component') => scope === 'editor'
          ? !!editorRef.current && document.activeElement === editorRef.current
          : isInternalNode(document.activeElement),
        getAST: () => stateRef.current.ast,
        getValidationErrors: () => stateRef.current.validationErrors,
        setValidationErrors: (errors: ValidationError[], forQuery?: string) => {
          const text = currentValueRef.current;
          // Stale response: the input no longer holds the query these describe
          if (forQuery !== undefined && forQuery !== text) return;
          const external = normalizeExternalErrors(errors, text.length);
          if (external.length === 0 && !externalErrorsRef.current) return;
          externalErrorsRef.current = external.length > 0 ? { value: text, errors: external } : null;
          const builtIn = stateRef.current.validationErrors.filter(e => e.type !== 'EXTERNAL');
          const merged = [...builtIn, ...external];
          stateRef.current.validationErrors = merged;
          setValidationErrors(merged);
          if (onValidationChange) onValidationChange(merged);
        },
        getSelection: () => {
          const editor = editorRef.current;
          const sel = window.getSelection();
          if (!editor || !sel) return null;
          // No selection on the page: WebKit drops a blurred editor's. The one it
          // had is still the one a focus returns to.
          if (sel.rangeCount === 0) return document.activeElement === editor ? null : selectionMemory.recall();
          // A selection elsewhere on the page is not ours to report
          const range = sel.getRangeAt(0);
          if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return null;
          return getSelectionCharRange(editor);
        },
        setSelection: (start: number, end: number) => {
          if (!editorRef.current) return;
          editorRef.current.focus();
          setSelectionCharRange(editorRef.current, start, end);
          setCursorOffset(start);
          setSelectionEnd(end);
        },
        submit: () => {
          const s = stateRef.current;
          const selected = s.showDropdown && s.selectedSuggestionIndex >= 0
            ? s.suggestions[s.selectedSuggestionIndex]
            : null;
          const acceptable = selected
            && !isInertSuggestion(selected)
            && selected.type !== 'hint';
          if (acceptable) {
            // Same as Enter: accept the highlighted suggestion first, then
            // search with the post-accept query — an external button must
            // never submit a different string than the Enter key would.
            acceptSuggestion(selected, 'Enter', (newValue, newAst) => {
              if (onSearch) onSearch(newValue, newAst);
            });
          } else {
            closeDropdown();
            if (onSearch) onSearch(currentValueRef.current, s.ast);
          }
        },
        openDropdown: () => {
          const editor = editorRef.current;
          // The dropdown belongs to the focused editor — blur is what dismisses it
          if (!editor || document.activeElement !== editor) return;
          // Live caret, not state: the caller may have just changed the value
          const { start, end } = getSelectionCharRange(editor);
          setCursorOffset(start);
          setSelectionEnd(end);
          requestSuggestions(stateRef.current.tokens, start, end, 'api');
        },
        closeDropdown,
        acceptSuggestion: () => {
          const s = stateRef.current;
          const selected = s.showDropdown && s.selectedSuggestionIndex >= 0
            ? s.suggestions[s.selectedSuggestionIndex]
            : undefined;
          if (!selected || !isAcceptableSuggestion(selected)) return false;
          acceptSuggestion(selected, 'Tab');
          return true;
        },
        set: ({ value, selection }: InputUpdate) => {
          const next = value === undefined ? currentValueRef.current : lineNormalize(value);
          const valueChanged = next !== currentValueRef.current;
          if (!valueChanged && selection === undefined) return;
          const clamp = (n: number) => Math.max(0, Math.min(n, next.length));
          const range = selection === undefined ? null
            : typeof selection === 'number' ? { start: clamp(selection), end: clamp(selection) }
            : { start: clamp(selection.start), end: clamp(selection.end) };
          // Held suggestions carry offsets into the old value/caret
          closeDropdown();
          if (valueChanged) {
            currentValueRef.current = next;
            recordUndoEntry(next, range ? range.end : next.length);
            processInput(next, false);
          }
          // Setting a range on a blurred contentEditable would focus it
          const editor = editorRef.current;
          if (range && editor && document.activeElement === editor) {
            setSelectionCharRange(editor, range.start, range.end);
            setCursorOffset(range.start);
            setSelectionEnd(range.end);
          }
        },
    };
    apiRef.current = api; // the bar's menu actions use it too
    if (inputRef) inputRef(api);
  }, [inputRef, processInput, acceptSuggestion, closeDropdown, requestSuggestions, onSearch, onValidationChange, recordUndoEntry, isInternalNode, lineNormalize, selectionMemory, boxFocusLanding]);

  // Process initial value
  React.useEffect(() => {
    const initial = lineNormalize(currentValueRef.current);
    currentValueRef.current = initial;
    undoStackRef.current.push({ value: initial, cursorPos: initial.length });
    if (initial) {
      processInput(initial, false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle controlled value changes. A parent echoing onChange is a no-op
  // here (equal value); a genuine external change is an edit and gets its
  // own undo entry. Only a change to the prop itself counts: this also
  // re-runs when its callbacks change identity, and the same value passed
  // again may be older than the editor (a keystroke the parent has not
  // rendered yet) — resetting to it undid that keystroke. A layout effect,
  // so the comparison is made at commit and cannot run after later input.
  const lastValuePropRef = React.useRef(value);
  React.useLayoutEffect(() => {
    const prevValue = lastValuePropRef.current;
    lastValuePropRef.current = value;
    if (value === undefined || value === prevValue) return;
    const next = lineNormalize(value);
    if (next !== currentValueRef.current) {
      currentValueRef.current = next;
      recordUndoEntry(next, next.length);
      processInput(next, false);
    }
  }, [value, processInput, recordUndoEntry, lineNormalize]);

  // multiline turned off with newlines in the value: collapse them as one edit.
  // processInput keeps the caret (same-length replacement) and never focuses.
  React.useEffect(() => {
    const current = currentValueRef.current;
    const next = lineNormalize(current);
    if (next === current || hasUnprocessedInput()) return;
    const editor = editorRef.current;
    const caret = editor && document.activeElement === editor ? getCaretCharOffset(editor) : next.length;
    currentValueRef.current = next;
    recordUndoEntry(next, caret);
    processInput(next, false);
  }, [lineNormalize, processInput, recordUndoEntry, hasUnprocessedInput]);

  // Props that change validation without changing the text: re-validate the
  // current value in place (no undo entry, no onChange), publishing only when
  // the errors differ — an inline validateValue (new identity every render)
  // must not feed an update loop. A plainModeLength change that moves the
  // text across the threshold needs the full reprocess instead.
  const validationPropsRef = React.useRef({ validateValue, parseDateProp, defaultFieldName, plainModeLength });
  React.useEffect(() => {
    const prev = validationPropsRef.current;
    validationPropsRef.current = { validateValue, parseDateProp, defaultFieldName, plainModeLength };
    if (prev.validateValue === validateValue && prev.parseDateProp === parseDateProp
      && prev.defaultFieldName === defaultFieldName && prev.plainModeLength === plainModeLength) return;
    const text = currentValueRef.current;
    if (!text || hasUnprocessedInput()) return;
    const wasPlain = prev.plainModeLength != null && text.length >= prev.plainModeLength;
    if (wasPlain !== isPlainLength(text)) {
      processInput(text, false);
      return;
    }
    if (isPlainLength(text)) return;
    const { errors } = analyzeText(text);
    if (errorsEqual(errors, stateRef.current.validationErrors)) return;
    stateRef.current.validationErrors = errors;
    setValidationErrors(errors);
    if (onValidationChange) onValidationChange(errors);
  }, [validateValue, parseDateProp, defaultFieldName, plainModeLength, isPlainLength, processInput, analyzeText, onValidationChange, hasUnprocessedInput]);

  // Cleanup debounce timer and abort in-flight fetches
  React.useEffect(() => {
    // The Set instance is created once and never reassigned, so capturing it
    // here reads the same collection the unmount cleanup needs.
    const rafIds = rafIdsRef.current;
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (navDelayTimerRef.current) clearTimeout(navDelayTimerRef.current);
      if (loadingDelayTimerRef.current) clearTimeout(loadingDelayTimerRef.current);
      rafIds.forEach(id => cancelAnimationFrame(id));
      rafIds.clear();
      abortControllerRef.current?.abort();
    };
  }, []);

  // Proactively close dropdown when dropdown.open changes
  React.useEffect(() => {
    if (dropdownOpenIsCallback) {
      // Evaluate callback to decide if the dropdown should close
      const s = stateRef.current;
      if (s.cursorContext) {
        const decision = dropdownOpen({
          trigger: 'modeChange',
          source: 'modeChange',
          context: s.cursorContext,
          tokens: s.tokens,
          suggestions: s.suggestions,
          isOpen: s.showDropdown || s.showDatePicker,
          value: currentValueRef.current,
          selectionStart: s.cursorOffset,
          selectionEnd: s.selectionEnd,
        });
        if (decision === false || decision === 'never') {
          setShowDropdown(false);
          setShowDatePicker(false);
          setSuggestions([]);
        }
      }
    } else if (dropdownMode === 'never') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- closing UI in response to a prop change is this effect's entire job; runs only when dropdown.open changes
      setShowDropdown(false);
      setShowDatePicker(false);
      setSuggestions([]);
    }
    // Reset manual activation when open changes
    manualActivationContextRef.current = null;
  }, [dropdownOpen, dropdownMode, dropdownOpenIsCallback]);

  // After the dropdown renders, check if it overflows the viewport and nudge left.
  // This handles custom content (renderFieldHint grids, etc.) that may be wider
  // than the 300px estimate used during initial positioning.
  const dropdownNudgedRef = React.useRef(false);
  React.useLayoutEffect(() => {
    if (dropdownNudgedRef.current) { dropdownNudgedRef.current = false; return; }
    if (sheetMode) return; // the sheet is not caret-positioned
    const el = dropdownListRef.current;
    if (!el || !dropdownPosition) return;
    const rect = el.getBoundingClientRect();
    const vp = getVisibleViewport();
    const vw = vp.left + vp.width;
    if (rect.right > vw - 8) {
      const shift = rect.right - vw + 8;
      dropdownNudgedRef.current = true;
      setDropdownPosition(prev => prev ? { ...prev, left: Math.max(8, prev.left - shift) } : prev);
    }
  }, [dropdownPosition, showDropdown, showDatePicker, suggestions, sheetMode]);

  // After the dropdown/date picker renders, re-evaluate the flip decision with
  // the actual rendered height. The initial decision uses an estimate that
  // custom content (tall renderFieldHint panels, date picker variants) can far
  // exceed, leaving the dropdown overflowing the bottom of the viewport.
  const flipAdjustedRef = React.useRef(false);
  React.useLayoutEffect(() => {
    if (flipAdjustedRef.current) { flipAdjustedRef.current = false; return; }
    if (!dropdownPosition || sheetMode) return;
    // Full-width dropdowns are docked to the container and never flip
    const el = showDatePicker ? datePickerEl : (showDropdown && !dropdownAlignToInput ? dropdownListRef.current : null);
    if (!el) return;
    const caretRect = getCaretRect();
    if (!caretRect) return;
    const adjusted = adjustFlippedPosition(
      dropdownPosition, el.getBoundingClientRect().height, caretRect, getVisibleViewport(), window.scrollY,
    );
    if (adjusted) {
      flipAdjustedRef.current = true;
      setDropdownPosition(adjusted);
    }
  }, [dropdownPosition, showDropdown, showDatePicker, suggestions, dropdownAlignToInput, datePickerEl, sheetMode]);

  // Keep the dropdown / date picker anchored across scroll, resize, the
  // visual viewport and the container's own size
  useReposition(() => {
    {
      const s = stateRef.current;
      if (!s.showDropdown && !s.showDatePicker) return;

      if (s.showDropdown && dropdownAlignToInput && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const vp = getVisibleViewport();
        setDropdownPosition({
          top: rect.bottom + window.scrollY + 4,
          left: rect.left + window.scrollX,
          maxHeight: Math.max(96, Math.floor(vp.top + vp.height - rect.bottom - 12)),
        });
      } else {
        // Caret-relative (date picker, or non-full-width dropdown)
        const rect = getCaretRect();
        if (rect) {
          const height = s.showDatePicker ? 350 : capDropdownHeight(s.suggestions.length * 32, dropdownMaxHeightPx);
          setDropdownPosition(getDropdownPosition(rect, height, 300));
        }
      }
    }
  }, containerRef);

  // Track Tab presses and pointer activity for selectAllOnTabFocus: focus
  // counts as a Tab only when it follows a Tab keydown. Focus with neither
  // (the window regaining focus, api.focus()) restores the caret as-is.
  React.useEffect(() => {
    if (!selectAllOnTabFocus && !simple) return;
    const onPointerDown = () => { lastPointerDownRef.current = Date.now(); };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        lastTabKeyRef.current = Date.now();
        lastTabShiftRef.current = e.shiftKey;
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [selectAllOnTabFocus, simple]);

  // Close dropdown when the editor is scrolled (wheel, scrollbar drag, touch swipe)
  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const onEditorScroll = () => {
      if (stateRef.current.showDropdown || stateRef.current.showDatePicker) {
        closeDropdown();
      }
    };
    editor.addEventListener('scroll', onEditorScroll);
    return () => editor.removeEventListener('scroll', onEditorScroll);
  }, [closeDropdown]);

  // Re-render highlighted HTML when the caret moves (paren match, active
  // clause) or the colours / highlight options change
  const prevRenderRef = React.useRef(renderHighlight);
  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const currentTokens = stateRef.current.tokens;
    if (currentTokens.length === 0) return;

    // Skip while text is selected — an innerHTML rebuild collapses the
    // selection. Check the DOM as well as state: state trails a programmatic
    // selection (selectAllOnTabFocus, api.setSelection) by a render.
    if (isFocused && selectionEnd !== cursorOffset) return;
    const sel = window.getSelection();
    const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    if (range && !range.collapsed && editor.contains(range.commonAncestorContainer)) return;

    // Force a rebuild when the colours or highlight options change (theme switch)
    const optionsChanged = renderHighlight !== prevRenderRef.current;
    prevRenderRef.current = renderHighlight;

    // Gate on real DOM focus, not isFocused state. A spurious blur (window
    // blur, an extension swallowing the refocus event) can leave isFocused
    // false while the editor still has DOM focus and receives keystrokes;
    // gating on state then rewrites innerHTML without restoring, the selection
    // detaches, and Chrome re-seeds the caret at the removed token's slot —
    // every subsequent character types in backwards. Gating on activeElement
    // keeps the original protection too: no range is ever set on a genuinely
    // blurred editor (which would re-focus it).
    const domFocused = document.activeElement === editor;

    // Blurred: nothing is caret-dependent. Strip the marks in place — a rebuild
    // would wipe the selection a blurred editor keeps, and with it the caret a
    // refocus (Tab away and back) returns to.
    if (!domFocused && !optionsChanged) {
      if (boxCss) syncBoxMarks(editor, boxCss, null, null);
      if (highlightKeyRef.current !== EMPTY_HIGHLIGHT_KEY) {
        clearCaretMarks(editor, classNames?.activeClause);
        highlightKeyRef.current = EMPTY_HIGHLIGHT_KEY;
      }
      return;
    }

    // Skip when neither the paren match nor the active clause would change
    const effectiveCursor = domFocused ? cursorOffset : -1;
    const ast = stateRef.current.ast;
    const key = highlightKey(findMatchingParen(currentTokens, effectiveCursor), getActiveClauseRangeAtOffset(ast, effectiveCursor));
    if (key === highlightKeyRef.current && !optionsChanged) return;

    if (hasUnprocessedInput()) return; // those tokens are older than the editor's text
    const savedOffset = domFocused ? getCaretCharOffset(editor) : -1;
    editor.innerHTML = renderHighlight(currentTokens, ast, effectiveCursor);
    if (domFocused && savedOffset >= 0) {
      setCaretCharOffset(editor, savedOffset);
    }
  }, [cursorOffset, selectionEnd, isFocused, renderHighlight, classNames?.activeClause, hasUnprocessedInput, boxCss]);

  // collapseOnBlur: swap <br> ↔ space when collapsed state changes
  const isCollapsed = collapseOnBlur && !isFocused;
  const prevCollapsedRef = React.useRef(isCollapsed);
  React.useEffect(() => {
    if (!editorRef.current) return;
    const wasCollapsed = prevCollapsedRef.current;
    prevCollapsedRef.current = isCollapsed;
    if (wasCollapsed === isCollapsed) return;
    if (isCollapsed) {
      // Collapsing: replace <br> with spaces so everything flows on one line
      editorRef.current.innerHTML = editorRef.current.innerHTML.replace(/<br\s*\/?>/gi, ' ');
    } else {
      // Expanding: rebuild HTML with proper <br> tags
      const toks = stateRef.current.tokens;
      if (toks.length > 0) {
        // Same DOM-focus gate as the paren-match effect (see comment there).
        // Preserves a full range, not just the caret, so a select-all from
        // keyboard focus survives this rebuild.
        const domFocused = document.activeElement === editorRef.current;
        const sel = domFocused ? getSelectionCharRange(editorRef.current) : null;
        editorRef.current.innerHTML = renderHighlight(toks, stateRef.current.ast, sel ? sel.start : -1);
        if (sel) {
          setSelectionCharRange(editorRef.current, sel.start, sel.end);
        }
      }
    }
  }, [isCollapsed, renderHighlight]);

  // --- Event handlers ---

  const handleInput = React.useCallback(() => {
    if (isComposingRef.current) return;
    if (!editorRef.current) return;
    expandSelRef.current = null; // typing resets expand selection
    clauseStopIndexRef.current = -1; // typing resets clause navigation
    // Cancel any pending navigation delay — typing shows dropdown immediately
    if (navDelayTimerRef.current) { clearTimeout(navDelayTimerRef.current); navDelayTimerRef.current = null; }

    let text = getPlainText(editorRef.current);

    // Skip if the DOM text hasn't changed from what we last processed.
    // This handles spurious input events from programmatic DOM updates
    // (e.g. innerHTML changes during undo/redo or suggestion acceptance).
    if (text === currentValueRef.current) return;
    let cursorPos = getCaretCharOffset(editorRef.current);

    // Normalize typographic characters (smart quotes, em dashes, etc.)
    const normalized = normalizeTypographicChars(text);
    if (normalized !== text) {
      text = normalized;
      // Length might change (e.g. ellipsis → 3 dots), adjust cursor
      cursorPos = Math.min(cursorPos, text.length);
    }
    text = lineNormalize(text);
    currentValueRef.current = text;

    // Group consecutive typing: replace current entry, then after a pause push a new one
    const undo = undoStackRef.current;
    const prev = undo.current();
    const isSmallChange = prev && Math.abs(text.length - prev.value.length) <= 2;

    if (isSmallChange && typingGroupTimerRef.current) {
      // Still in a typing group — replace the current entry
      undo.replaceCurrent({ value: text, cursorPos });
    } else {
      // Start of a new typing group
      undo.push({ value: text, cursorPos });
    }

    // Reset the grouping timer — if user pauses for 300ms, next keystroke starts a new group
    if (typingGroupTimerRef.current) clearTimeout(typingGroupTimerRef.current);
    typingGroupTimerRef.current = setTimeout(() => {
      typingGroupTimerRef.current = null;
    }, 300);

    setDropdownTrigger('input', 'typing');

    processInput(text, true);

    if (editorRef.current) scrollEditorToCaret(editorRef.current);
  }, [processInput, lineNormalize]);

  const handleCompositionStart = React.useCallback(() => {
    isComposingRef.current = true;
  }, []);

  const handleCompositionEnd = React.useCallback(() => {
    isComposingRef.current = false;
    handleInput();
  }, [handleInput]);

  const restoreUndoEntry = React.useCallback((entry: { value: string; cursorPos: number; selStart?: number } | null) => {
    if (!entry) return;
    // An entry from before multiline was turned off may still hold newlines
    entry = { ...entry, value: lineNormalize(entry.value) };
    currentValueRef.current = entry.value;

    if (isPlainLength(entry.value)) {
      applyPlainValue(entry.value, entry.selStart ?? entry.cursorPos, entry.cursorPos);
      closeDropdown();
      return;
    }

    const lexer = new Lexer(entry.value, lexerOptions);
    const newTokens = lexer.tokenize();
    const parser = new Parser(newTokens);
    const newAst = parser.parse();
    const syntaxErrors = parser.getErrors().map((e: ErrorNode) => ({ message: e.message, start: e.start, end: e.end, type: 'SYNTAX_ERROR' as const }));
    const newErrors = mergeExternalErrors(externalErrorsRef, entry.value, deduplicateErrors([...syntaxErrors, ...validatorRef.current.validate(newAst, validateValueRef.current, parseDateProp, defaultFieldName)]));

    const hasSelection = entry.selStart != null && entry.selStart !== entry.cursorPos;
    if (editorRef.current) {
      editorRef.current.innerHTML = renderHighlight(newTokens, newAst, entry.cursorPos);
      if (hasSelection) {
        setSelectionCharRange(editorRef.current, entry.selStart!, entry.cursorPos);
      } else {
        setCaretCharOffset(editorRef.current, entry.cursorPos);
      }
    }

    setTokens(newTokens);
    setAst(newAst);
    setValidationErrors(newErrors);
    setIsEmpty(entry.value.length === 0);
    setCursorOffset(hasSelection ? entry.selStart! : entry.cursorPos);
    setSelectionEnd(entry.cursorPos);
    closeDropdown();
    stateRef.current.tokens = newTokens;
    stateRef.current.ast = newAst;
    stateRef.current.validationErrors = newErrors;

    if (onChange) onChange(entry.value, newAst);
    if (onValidationChange) onValidationChange(newErrors);
  }, [lineNormalize, isPlainLength, applyPlainValue, renderHighlight, onChange, onValidationChange, closeDropdown, defaultFieldName, lexerOptions, parseDateProp, validatorRef]);

  const getDropdownPageSize = React.useCallback((): number => {
    const list = dropdownListRef.current;
    if (!list) return 10;
    const visibleHeight = list.clientHeight;
    // Find the first suggestion item (skip header if present)
    const items = list.querySelectorAll('.ei-dropdown-item');
    const firstItem = items[0] as HTMLElement | undefined;
    if (!firstItem) return 10;
    const itemHeight = firstItem.offsetHeight;
    if (itemHeight <= 0) return 10;
    return Math.max(1, Math.floor(visibleHeight / itemHeight));
  }, []);

  const handleKeyDown = React.useCallback((e: React.KeyboardEvent) => {
    // External handler gets first shot; if it preventDefault()s, skip internal handling
    if (onKeyDownProp) onKeyDownProp(e as React.KeyboardEvent<HTMLDivElement>);
    if (e.defaultPrevented) return;

    const s = stateRef.current;
    // Physical key code — immune to Alt/Option character remapping on macOS
    const code = e.nativeEvent.code;

    // Simple mode: typing, arrows, deletion and Ctrl+A at the edges of a box
    if (boxKeyDown(e, 'other')) return;

    // Alt+Shift+F — format query (opt-in via features.formatQuery)
    if (enableFormatQuery && code === 'KeyF' && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const formatted = formatQuery(currentValueRef.current, formatQueryOptions);
      if (formatted !== currentValueRef.current) {
        applyNewValue(formatted, formatted.length);
      }
      return;
    }

    // Performance: before bulk selection operations on large highlighted DOM,
    // strip spans to plain text so the browser doesn't have to split/merge
    // hundreds of elements. Only triggers for large selections — single-char
    // backspace/delete at a cursor position only touches 1-2 spans and is fast.
    if (editorRef.current && editorRef.current.childNodes.length > 40) {
      const sel = window.getSelection();
      const hasSelection = sel != null && !sel.isCollapsed;

      if (hasSelection) {
        const selRange = getSelectionCharRange(editorRef.current);
        const selectionSize = selRange.end - selRange.start;

        if (selectionSize > 20) {
          const isDestructive = e.key === 'Backspace' || e.key === 'Delete'
            || (e.key === 'x' && (e.ctrlKey || e.metaKey)); // cut
          const willReplace = !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1;

          if (isDestructive || willReplace) {
            editorRef.current.textContent = currentValueRef.current;
            setSelectionCharRange(editorRef.current, selRange.start, selRange.end);
          }
        }
      }
    }

    // Bracket/quote/wildcard wrapping: when text is selected and user types an opening
    // bracket, quote, or * wrap the selection instead of replacing it (VS Code style).
    // Wildcard wrapping (*) only applies to single VALUE/WILDCARD tokens.
    {
      let openChar: string | null = null;
      let closeChar: string | null = null;
      if (WRAP_PAIRS[e.key]) {
        openChar = e.key;
        closeChar = WRAP_PAIRS[e.key];
      } else if (wildcardWrap && e.key === '*' && editorRef.current) {
        const selRange = getSelectionCharRange(editorRef.current);
        if (selRange.start !== selRange.end) {
          const [si, ei] = getTokenIndexRange(s.tokens, selRange.start, selRange.end);
          if (si >= 0 && si === ei) {
            const tok = s.tokens[si];
            if (tok.type === TokenType.VALUE || tok.type === TokenType.WILDCARD) {
              openChar = '*';
              closeChar = '*';
            }
          }
        }
      }
    if (openChar && closeChar && editorRef.current) {
      const selRange = getSelectionCharRange(editorRef.current);
      if (selRange.start !== selRange.end) {
        e.preventDefault();
        const { newValue, newSelStart, newSelEnd } = wrapSelection(
          currentValueRef.current, selRange.start, selRange.end,
          openChar, closeChar,
        );
        // Snapshot pre-surround selection on the current undo entry so undo restores it
        const undo = undoStackRef.current;
        const cur = undo.current();
        if (cur && cur.value === currentValueRef.current) {
          cur.selStart = selRange.start;
          cur.cursorPos = selRange.end;
        }

        currentValueRef.current = newValue;

        // Record post-surround entry with the inner selection
        if (typingGroupTimerRef.current) {
          clearTimeout(typingGroupTimerRef.current);
          typingGroupTimerRef.current = null;
        }
        undo.push({ value: newValue, cursorPos: newSelEnd, selStart: newSelStart });

        if (isPlainLength(newValue)) {
          applyPlainValue(newValue, newSelStart, newSelEnd);
          closeDropdown();
          return;
        }

        const lexer = new Lexer(newValue, lexerOptions);
        const newTokens = lexer.tokenize();
        const parser = new Parser(newTokens);
        const newAst = parser.parse();
        const syntaxErrors = parser.getErrors().map((err: ErrorNode) => ({ message: err.message, start: err.start, end: err.end, type: 'SYNTAX_ERROR' as const }));
        const newErrors = mergeExternalErrors(externalErrorsRef, newValue, deduplicateErrors([...syntaxErrors, ...validatorRef.current.validate(newAst, validateValueRef.current, parseDateProp, defaultFieldName)]));

        editorRef.current.innerHTML = renderHighlight(newTokens, newAst, newSelEnd);
        setSelectionCharRange(editorRef.current, newSelStart, newSelEnd);

        setTokens(newTokens);
        setAst(newAst);
        setValidationErrors(newErrors);
        setIsEmpty(false);
        setCursorOffset(newSelStart);
        setSelectionEnd(newSelEnd);
        closeDropdown();
        stateRef.current.tokens = newTokens;
        stateRef.current.ast = newAst;
        stateRef.current.validationErrors = newErrors;

        if (onChange) onChange(newValue, newAst);
        if (onValidationChange) onValidationChange(newErrors);
        return;
      }
    }
    }

    // Undo: Ctrl+Z
    if (e.key === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
      e.preventDefault();
      restoreUndoEntry(undoStackRef.current.undo());
      return;
    }

    // Redo: Ctrl+Y or Ctrl+Shift+Z
    if (
      (e.key === 'y' && (e.ctrlKey || e.metaKey)) ||
      (e.key === 'z' && (e.ctrlKey || e.metaKey) && e.shiftKey)
    ) {
      e.preventDefault();
      restoreUndoEntry(undoStackRef.current.redo());
      return;
    }

    // Ctrl+A: smart select — first press selects token, second selects all
    if (e.key === 'a' && (e.ctrlKey || e.metaKey) && smartSelectAll && editorRef.current) {
      const selRange = getSelectionCharRange(editorRef.current);
      const tokenRange = getSmartSelectRange(s.tokens, selRange.start, selRange.end);
      if (tokenRange) {
        e.preventDefault();
        setSelectionCharRange(editorRef.current, tokenRange.start, tokenRange.end);
        setCursorOffset(tokenRange.start);
        setSelectionEnd(tokenRange.end);
        return;
      }
      // Otherwise fall through to browser default select-all
    }

    // Alt+Shift+Right/Left: expand/shrink selection through AST hierarchy
    if (expandSelection && e.altKey && e.shiftKey && (code === 'ArrowRight' || code === 'ArrowLeft') && editorRef.current) {
      const isExpand = code === 'ArrowRight';
      let state = expandSelRef.current;

      if (!state) {
        // Build expansion hierarchy from current cursor position
        const selRange = getSelectionCharRange(editorRef.current);
        const ranges = getExpansionRanges(s.ast, s.tokens, selRange.start);
        if (ranges.length === 0) return; // nothing to expand to
        state = { ranges, level: -1 };
        expandSelRef.current = state;
      }

      const newLevel = isExpand
        ? Math.min(state.level + 1, state.ranges.length - 1)
        : Math.max(state.level - 1, -1);

      if (newLevel === state.level) return; // already at boundary
      // eslint-disable-next-line react-hooks/immutability -- expandSelRef holds mutable per-gesture state (the cached range hierarchy); mutating it is the design
      state.level = newLevel;

      if (newLevel < 0) {
        // Shrunk past first level — collapse to caret
        const selRange = getSelectionCharRange(editorRef.current);
        setCaretCharOffset(editorRef.current, selRange.start);
        expandSelRef.current = null;
      } else {
        e.preventDefault();
        const range = state.ranges[newLevel];
        setSelectionCharRange(editorRef.current, range.start, range.end);
        setCursorOffset(range.start);
        setSelectionEnd(range.end);
      }
      return;
    }

    // Any other key resets the expand/shrink selection state
    expandSelRef.current = null;

    // Ctrl+Alt+Arrow: clause navigation
    if (clauseNavigation && e.ctrlKey && e.altKey && (code === 'ArrowRight' || code === 'ArrowLeft') && editorRef.current) {
      e.preventDefault();
      const direction = code === 'ArrowRight' ? 'forward' : 'backward';
      const stops = collectClauseStops(s.ast);
      const selRange = getSelectionCharRange(editorRef.current);
      const cursorPos = direction === 'forward' ? selRange.end : selRange.start;
      const result = findNextClauseStop(stops, clauseStopIndexRef.current, cursorPos, direction);
      if (result) {
        clauseStopIndexRef.current = result.index;
        setSelectionCharRange(editorRef.current, result.stop.start, result.stop.end);
        setCursorOffset(result.stop.start);
        setSelectionEnd(result.stop.end);
      }
      return;
    }
    // Any other key resets clause navigation state
    clauseStopIndexRef.current = -1;

    // Ctrl+Space: activate/restore dropdown
    if (e.key === ' ' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      requestSuggestions(s.tokens, s.cursorOffset);
      return;
    }

    // Ctrl+Enter always submits
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      closeDropdown();
      if (onSearch) onSearch(currentValueRef.current, s.ast, e);
      return;
    }

    // Shift+Enter inserts a newline when multiline is enabled.
    // Insert the <br> in the DOM first so the caret moves to the new line,
    // then compute the text directly (getPlainText returns '' for <br>-only
    // DOM due to the browser artifact guard).
    if (e.key === 'Enter' && e.shiftKey && multiline) {
      e.preventDefault();
      insertLineBreakAtCursor();
      const cursorPos = editorRef.current ? getCaretCharOffset(editorRef.current) : currentValueRef.current.length + 1;
      const prev = currentValueRef.current;
      const newText = prev.slice(0, cursorPos - 1) + '\n' + prev.slice(cursorPos - 1);
      currentValueRef.current = newText;
      expandSelRef.current = null;
      if (navDelayTimerRef.current) { clearTimeout(navDelayTimerRef.current); navDelayTimerRef.current = null; }
      setDropdownTrigger('input', 'typing');
      undoStackRef.current.push({ value: newText, cursorPos });
      processInput(newText, true);
      if (editorRef.current) scrollEditorToCaret(editorRef.current);
      return;
    }

    // Backspace/Delete in newline-only content: handle manually because
    // getPlainText returns '' for <br>-only DOM (the textContent guard
    // can't distinguish browser-artifact <br> from intentional newlines).
    if ((e.key === 'Backspace' || e.key === 'Delete') && editorRef.current && !editorRef.current.textContent) {
      const text = currentValueRef.current;
      if (!text) return; // already empty
      const { start, end } = getSelectionCharRange(editorRef.current);
      let newText: string;
      let newCursor: number;
      if (start !== end) {
        newText = text.slice(0, start) + text.slice(end);
        newCursor = start;
      } else if (e.key === 'Backspace' && start > 0) {
        newText = text.slice(0, start - 1) + text.slice(start);
        newCursor = start - 1;
      } else if (e.key === 'Delete' && start < text.length) {
        newText = text.slice(0, start) + text.slice(start + 1);
        newCursor = start;
      } else {
        return; // at boundary
      }
      e.preventDefault();
      currentValueRef.current = newText;
      expandSelRef.current = null;
      if (navDelayTimerRef.current) { clearTimeout(navDelayTimerRef.current); navDelayTimerRef.current = null; }
      setDropdownTrigger('input', 'typing');
      undoStackRef.current.push({ value: newText, cursorPos: newCursor });
      // Move caret in old DOM so processInput reads the correct offset
      setCaretCharOffset(editorRef.current, newCursor);
      processInput(newText, true);
      if (editorRef.current) scrollEditorToCaret(editorRef.current);
      return;
    }

    keyConsumedByDropdownRef.current = false;
    if (e.key === 'Escape' && s.menuOpen) {
      e.preventDefault();
      setMenuOpen(false); // the suggestion list under it stays
      return;
    }

    if (s.showDropdown && s.suggestions.length > 0) {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          keyConsumedByDropdownRef.current = true;
          setSelectedSuggestionIndex(i => i >= s.suggestions.length - 1 ? 0 : i + 1);
          return;
        case 'ArrowUp':
          e.preventDefault();
          keyConsumedByDropdownRef.current = true;
          setSelectedSuggestionIndex(i => i <= 0 ? s.suggestions.length - 1 : i - 1);
          return;
        case 'PageDown': {
          e.preventDefault();
          keyConsumedByDropdownRef.current = true;
          const pageSize = getDropdownPageSize();
          setSelectedSuggestionIndex(i => Math.min(i + pageSize, s.suggestions.length - 1));
          return;
        }
        case 'PageUp': {
          e.preventDefault();
          keyConsumedByDropdownRef.current = true;
          const pageSize = getDropdownPageSize();
          setSelectedSuggestionIndex(i => Math.max(i - pageSize, 0));
          return;
        }
        case 'Home':
        case 'End': {
          const target = resolveHomeEndKey(homeEndKeys, e.key, s.selectedSuggestionIndex, s.suggestions.length);
          if (target !== null) {
            e.preventDefault();
            keyConsumedByDropdownRef.current = true;
            setSelectedSuggestionIndex(target);
            return;
          }
          break; // fall through to default cursor behavior
        }
        case 'Enter':
          if (s.selectedSuggestionIndex >= 0) {
            const selected = s.suggestions[s.selectedSuggestionIndex];
            if (!isAcceptableSuggestion(selected)) {
              // Inert items (spinner/error/no-results) and informational hints
              // are not picks: close and submit the query as typed (§7.10)
              e.preventDefault();
              closeDropdown();
              if (onSearch) onSearch(currentValueRef.current, s.ast, e);
              return;
            }
            e.preventDefault();
            acceptSuggestion(selected, 'Enter', undefined, e);
            return;
          }
          // No item selected — close dropdown and submit
          e.preventDefault();
          closeDropdown();
          if (onSearch) onSearch(currentValueRef.current, s.ast, e);
          return;
        case 'Tab': {
          if (onTabProp) {
            e.preventDefault();
            const selectedSugg = s.selectedSuggestionIndex >= 0 ? s.suggestions[s.selectedSuggestionIndex] : null;
            // Filter out non-acceptable suggestion types
            const acceptableSugg = selectedSugg && isAcceptableSuggestion(selectedSugg) ? selectedSugg : null;
            const ctx = s.cursorContext || { type: 'EMPTY' as const, partial: '' };
            const result = onTabProp({ suggestion: acceptableSugg, cursorContext: ctx, query: currentValueRef.current });
            if (result.accept && acceptableSugg) {
              acceptSuggestion(acceptableSugg, 'Tab', (newValue, newAst) => {
                if (result.submit && onSearch) onSearch(newValue, newAst, e);
                if (result.blur) editorRef.current?.blur();
              }, e);
            } else {
              closeDropdown();
              if (result.submit && onSearch) onSearch(currentValueRef.current, s.ast, e);
              if (result.blur) editorRef.current?.blur();
            }
            return;
          }
          // Simple mode: Shift+Tab walks back and takes no suggestion
          if (simple && e.shiftKey) break;
          // Default Tab behavior: accept suggestion if selected
          if (s.selectedSuggestionIndex >= 0) {
            const selected = s.suggestions[s.selectedSuggestionIndex];
            if (selected.type === 'loading') {
              // A completion may still arrive — hold focus, accept nothing
              e.preventDefault();
              return;
            }
            if (selected.type === 'error' || selected.type === 'noResults') {
              // Nothing is coming — treat as no selection (tab out below)
              break;
            }
            if (selected.type === 'hint' && selected.text !== '#' && selected.text !== '!') {
              // Simple mode: a hint is not a pick, so Tab walks on as with nothing highlighted
              if (simple) break;
              // Exit the value: caret to the end of its token, then the same
              // trailing space an accept adds — never a space inside the token (§7.10)
              e.preventDefault();
              closeDropdown();
              const text = currentValueRef.current;
              const end = Math.min(Math.max(selected.replaceEnd, s.cursorOffset), text.length);
              const { space, after } = exitSpace(text.slice(end), trailingSpaceOnAccept);
              const newValue = text.slice(0, end) + space + after;
              const newPos = end + space.length;
              if (newValue !== text || newPos !== s.cursorOffset) {
                applyNewValue(newValue, newPos, (newTokens) => {
                  updateSuggestionsFromTokens(newTokens, newPos);
                });
              }
              return;
            }
            e.preventDefault();
            acceptSuggestion(selected, 'Tab', undefined, e);
            return;
          }
          break; // Tab with no selection falls through to browser default
        }
        case 'Escape':
          e.preventDefault();
          closeDropdown();
          return;
      }
    }

    if (boxKeyDown(e, 'homeEnd')) return;

    // Tab with no dropdown — onTab intercepts if provided
    if (e.key === 'Tab' && onTabProp) {
      e.preventDefault();
      const ctx = s.cursorContext || { type: 'EMPTY' as const, partial: '' };
      const result = onTabProp({ suggestion: null, cursorContext: ctx, query: currentValueRef.current });
      if (result.submit && onSearch) onSearch(currentValueRef.current, s.ast, e);
      if (result.blur) editorRef.current?.blur();
      return;
    }

    // Block Tab from leaving the input while a completion for the partial
    // being typed may still arrive: async fields haven't loaded, or an async
    // suggestion fetch is in flight. Once results land, the dropdown opens
    // (auto-selecting the partial match) and the next Tab accepts it — the
    // same behavior as if the data had already been loaded. Tab from an
    // empty/whitespace position is never blocked (no keyboard trap), and
    // Shift+Tab is never held.
    if (e.key === 'Tab' && !e.shiftKey) {
      const partial = s.cursorContext?.partial ?? '';
      if (partial.length > 0 && (s.fieldsLoading || asyncActiveRef.current)) {
        e.preventDefault();
        return;
      }
    }

    // Simple mode: Tab walks the boxes' value regions, then the end of the text
    if (boxKeyDown(e, 'tab')) return;

    // Tab / Shift+Tab between values (§14): a highlighted suggestion was taken
    // above and onTab took over entirely; with nothing that way, the browser
    // moves focus out.
    if (e.key === 'Tab' && valueNavigation && !e.altKey && !e.ctrlKey && !e.metaKey && editorRef.current) {
      const editor = editorRef.current;
      const stops = collectValueStops(s.ast, currentValueRef.current, { select: valueNavSelect, contiguousTerms: valueNavContiguous });
      const sel = getSelectionCharRange(editor);
      const stop = findValueStop(stops, sel.start, sel.end, e.shiftKey ? 'backward' : 'forward');
      if (stop) {
        e.preventDefault();
        setSelectionCharRange(editor, stop.start, stop.end);
        setCursorOffset(stop.start);
        setSelectionEnd(stop.end);
        scrollEditorToCaret(editor);
        // One token: its field's whole list, nothing pre-highlighted (wantsHighlight).
        // Several: no one context, so no list (§5.5).
        const [si, ei] = getTokenIndexRange(s.tokens, stop.start, stop.end);
        if (si !== ei) closeDropdown();
        else triggerSuggestionsFromNavigation(s.tokens, stop.start, stop.end, { ignorePartial: true, source: 'valueNavigation' });
        return;
      }
      // `end`: with no value ahead, Tab goes to the end of the text, adding the
      // space the next term needs. From there the browser moves focus out.
      const text = currentValueRef.current;
      const end = valueNavEnd && !e.shiftKey && !isPlainLength(text) ? findEndStop(text, sel.start, sel.end, lexerOptions) : null;
      if (end) {
        e.preventDefault();
        const land = (toks: Token[]) => triggerSuggestionsFromNavigation(toks, end.caret, undefined, { source: 'valueNavigation' });
        if (end.value !== text) {
          // A frame passes: after a blur or more typing in it, the list is left alone
          applyNewValue(end.value, end.caret, toks => {
            if (document.activeElement === editor && currentValueRef.current === end.value) land(toks);
          });
        } else {
          setSelectionCharRange(editor, end.caret, end.caret);
          setCursorOffset(end.caret);
          setSelectionEnd(end.caret);
          land(s.tokens);
        }
        scrollEditorToCaret(editor);
        return;
      }
    }

    if (s.showDatePicker && e.key === 'Escape') {
      e.preventDefault();
      closeDropdown();
      return;
    }

    // Enter with the date picker open: close it and submit, like Enter with
    // the suggestion dropdown open and nothing selected. Without this branch
    // Enter fell through to the browser and inserted a newline.
    if (s.showDatePicker && e.key === 'Enter') {
      e.preventDefault();
      closeDropdown();
      if (onSearch) onSearch(currentValueRef.current, s.ast, e);
      return;
    }

    // Note: gate on "effectively open" (visible content), not the showDropdown
    // flag alone — a stale flag with an emptied suggestion list must not
    // swallow the submit.
    if (e.key === 'Enter' && !(s.showDropdown && s.suggestions.length > 0) && !s.showDatePicker) {
      e.preventDefault();
      // Cancel any pending async work (debounce, in-flight fetch, spinner
      // delay) so results from a superseded fetch can't pop the dropdown
      // open over the search results the user just asked for.
      closeDropdown();
      if (onSearch) onSearch(currentValueRef.current, s.ast, e);
      return;
    }
  }, [onSearch, closeDropdown, acceptSuggestion, applyNewValue, restoreUndoEntry, isPlainLength, applyPlainValue, multiline, requestSuggestions, updateSuggestionsFromTokens, onKeyDownProp, onTabProp, smartSelectAll, expandSelection, clauseNavigation, valueNavigation, valueNavSelect, valueNavContiguous, valueNavEnd, triggerSuggestionsFromNavigation, homeEndKeys, getDropdownPageSize, enableFormatQuery, renderHighlight, defaultFieldName, formatQueryOptions, lexerOptions, onChange, onValidationChange, parseDateProp, processInput, validatorRef, wildcardWrap, trailingSpaceOnAccept, boxKeyDown, simple]);

  const handleKeyUp = React.useCallback((e: React.KeyboardEvent) => {
    // If the keydown was consumed by dropdown navigation, don't treat keyup as a text cursor move
    if (keyConsumedByDropdownRef.current) {
      keyConsumedByDropdownRef.current = false;
      return;
    }
    const navKeys = ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];
    const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
    if (vertical || navKeys.includes(e.key)) {
      if (!editorRef.current) return;
      const selRange = getSelectionCharRange(editorRef.current);
      setCursorOffset(selRange.start);
      setSelectionEnd(selRange.end);
      // Up and Down ask for no list: an open one would take the next press
      // from the caret. They still drop what is queued for the old caret.
      if (vertical) cancelPendingList();
      else triggerSuggestionsFromNavigation(stateRef.current.tokens, selRange.start, selRange.end, { source: 'arrowKeys' });
    }
  }, [triggerSuggestionsFromNavigation, cancelPendingList]);

  // Focus/blur handlers live on the container (focus events bubble), so slot
  // content participates in the component's focus state (focus-within
  // semantics). Editor-specific caret logic only runs when the editor itself
  // gains focus.
  const handleFocus = React.useCallback((e: React.FocusEvent) => {
    // Focus moves within the component don't re-enter: isFocused is already true
    const fromOutside = !isInternalNode(e.relatedTarget);
    if (fromOutside) {
      setIsFocused(true);
      onFocusProp?.();
    }
    if (e.target !== editorRef.current) return;
    selectionMemory.restore();
    // Focus right after a Tab keydown, with no pointerdown since = Tab/Shift+Tab
    const byTab = fromOutside &&
      Date.now() - lastTabKeyRef.current < 300 &&
      lastTabKeyRef.current > lastPointerDownRef.current;
    const selectAll = selectAllOnTabFocus && byTab;
    // Defer suggestion update so isFocused state is committed
    const id = requestAnimationFrame(() => {
      rafIdsRef.current.delete(id);
      if (!editorRef.current) return;
      const len = currentValueRef.current.length;
      if (selectAll && len > 0) {
        setSelectionCharRange(editorRef.current, 0, len);
        setCursorOffset(0);
        setSelectionEnd(len);
        // Full selection spans multiple tokens — ambiguous context, no
        // dropdown (same rule as triple-click)
        closeDropdown();
        return;
      }
      const toks = stateRef.current.tokens;
      if (byTab && boxesEnabled && toks.length > 0) {
        // Simple mode: Tab in selects the first box's value, Shift+Tab in goes to the end
        boxFocusLanding(lastTabShiftRef.current ? 'end' : 'tab');
        const sel = getSelectionCharRange(editorRef.current);
        setCursorOffset(sel.start);
        setSelectionEnd(sel.end);
        triggerSuggestionsFromNavigation(toks, sel.start, sel.end, { ignorePartial: sel.end > sel.start, source: 'focus' });
        return;
      }
      // Restore the selection from the DOM (blur teardown sets cursorOffset to
      // -1): the whole range, which may have been set since the focus event
      const sel = toks.length > 0 ? getSelectionCharRange(editorRef.current) : { start: 0, end: 0 };
      const offset = sel.start;
      setCursorOffset(offset);
      setSelectionEnd(sel.end);
      triggerSuggestionsFromNavigation(toks, offset, undefined, { source: 'focus' });
    });
    rafIdsRef.current.add(id);
  }, [isInternalNode, triggerSuggestionsFromNavigation, onFocusProp, selectAllOnTabFocus, closeDropdown, selectionMemory, boxesEnabled, boxFocusLanding]);

  const handleBlur = React.useCallback((e: React.FocusEvent) => {
    // Focus moving to another part of the component (a slot button, the
    // dropdown, the date picker) is not a blur — keep the dropdown, the
    // suggestions, and the focus state intact.
    if (isInternalNode(e.relatedTarget)) return;
    setIsFocused(false);
    // Nothing queued may pop up after the blur
    cancelPendingList();
    setShowDropdown(false);
    setSheetOpen(false);
    setMenuOpen(false);
    setShowDatePicker(false);
    setSuggestions([]);
    displayedTaskRef.current = null;
    // Set cursor to -1 so deferred display shows all errors when blurred
    setCursorOffset(-1);
    onBlurProp?.();
  }, [onBlurProp, isInternalNode, cancelPendingList]);

  // Slot mousedown: keep the editor's focus, caret, and open dropdown intact
  // when interacting with slot content (the click still fires on buttons).
  // Focus-needing controls (inputs, selects) are exempted so they stay usable
  // inside slots. Clicking empty slot area focuses the editor, matching the
  // click-anywhere-in-the-box behavior of the rest of the input.
  const handleSlotMouseDown = React.useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    if (target === e.currentTarget && editorRef.current && document.activeElement !== editorRef.current) {
      editorRef.current.focus();
      setCaretCharOffset(editorRef.current, currentValueRef.current.length);
    }
  }, []);

  // After a click or a drag: caret and selection state from the DOM, then the
  // dropdown for the new position. A selection spanning several tokens (a
  // triple-click's `field:value`) has no one context, so the dropdown closes;
  // one within a token (a double-clicked field name or value) proceeds (§5.5).
  const syncSelectionState = React.useCallback(() => {
    if (!editorRef.current) return;
    const selRange = getSelectionCharRange(editorRef.current);
    setCursorOffset(selRange.start);
    setSelectionEnd(selRange.end);
    if (selRange.start !== selRange.end) {
      const [si, ei] = getTokenIndexRange(stateRef.current.tokens, selRange.start, selRange.end);
      if (si !== ei) {
        closeDropdown();
        return;
      }
    }
    triggerSuggestionsFromNavigation(stateRef.current.tokens, selRange.start, selRange.end, { source: 'click' });
  }, [triggerSuggestionsFromNavigation, closeDropdown]);

  // Double-click selects a word and triple-click a clause (§5.3, §5.3.1). The
  // browser's own double-click takes the trailing space along and reads
  // "status:active" as one word, so the gesture is handled from the mousedown
  // on, and a drag then extends the selection by the same unit.
  const dragCancelRef = React.useRef<(() => void) | null>(null);
  React.useEffect(() => {
    const ref = dragCancelRef;
    return () => { ref.current?.(); };
  }, []);

  const handleMouseDown = React.useCallback((e: React.MouseEvent) => {
    const editor = editorRef.current;
    if (boxMouseDown(e)) return; // simple mode: a ×, or a triple-click on a box
    if (!editor || (e.detail !== 2 && e.detail !== 3)) return;
    const text = currentValueRef.current;
    const ast = stateRef.current.ast;
    // Plain mode skips parsing, so there is no clause: the browser's own triple-click
    if (e.detail === 3 && !ast) return;
    const anchor = offsetAtPoint(editor, e.clientX, e.clientY);
    if (anchor == null) return;
    const clauses = e.detail === 3; // read now: the pooled event is gone by the first move
    const spanBetween = (a: number, b: number) => {
      // Once the text changes under the drag (a keystroke replaced the
      // selection), it extends no further, as in native inputs
      if (currentValueRef.current !== text) return null;
      return clauses ? getClauseSpanBetween(ast, text, a, b) : getWordSpanBetween(text, a, b);
    };
    const cancel = startRangeDrag(editor, anchor, {
      spanBetween,
      // The dropdown's suggestions are for one token; once the selection
      // spans more it has no context and closes now, not at the release (§5.5)
      onExtend: (range) => {
        if (!stateRef.current.showDropdown) return;
        const [si, ei] = getTokenIndexRange(stateRef.current.tokens, range.start, range.end);
        if (si !== ei) closeDropdown();
      },
      onEnd: (_range, clickFollows) => {
        dragCancelRef.current = null;
        // A release over the editor is followed by a click, which syncs; a
        // drag ended by a blur leaves the blur handler's state alone
        if (!clickFollows && document.hasFocus() && document.activeElement === editor) syncSelectionState();
      },
    });
    if (!cancel) return; // no clause there: the browser's own triple-click
    dragCancelRef.current = cancel;
    e.preventDefault();
  }, [syncSelectionState, closeDropdown, boxMouseDown]);

  // Simple mode takes a click on a × or past the last box, and snaps the caret
  const handleClick = React.useCallback((e: React.MouseEvent) => {
    if (!boxClick(e)) syncSelectionState();
  }, [boxClick, syncSelectionState]);

  const doPaste = React.useCallback((text: string) => {
    // Break typing group so paste is its own undo entry
    if (typingGroupTimerRef.current) {
      clearTimeout(typingGroupTimerRef.current);
      typingGroupTimerRef.current = null;
    }

    // Insert text at cursor, replacing any selection (simple mode: whole boxes, when it spans them)
    boxWiden();
    insertTextAtCursor(text);
    handleInput();
  }, [handleInput, boxWiden]);

  const handlePaste = React.useCallback((e: React.ClipboardEvent) => {
    e.preventDefault();
    const pastedText = normalizeTypographicChars(e.clipboardData.getData('text/plain'));

    if (interceptPaste) {
      const result = interceptPaste(pastedText, e);
      if (result != null && typeof (result as Promise<unknown>)?.then === 'function') {
        // Async — the component stays interactive, text is inserted when the promise resolves
        (result as Promise<string | null>).then(transformed => {
          if (transformed != null) doPaste(transformed);
        }).catch(() => { /* promise rejected — treat as cancelled paste */ });
      } else if (result != null) {
        doPaste(result as string);
      }
      // result === null → paste cancelled
    } else {
      doPaste(pastedText);
    }
  }, [interceptPaste, doPaste]);

  // Copy and cut write the selected query text alone, as text/plain. The
  // browser's own copy adds a text/html flavour with the spans' colours and
  // the active clause's stylesheet styles inlined, which rich-text targets
  // (Outlook, Word) keep on paste (§7.16).
  const copySelection = React.useCallback((e: React.ClipboardEvent): boolean => {
    const editor = editorRef.current;
    if (!editor) return false;
    const { start, end } = getSelectionCharRange(editor);
    if (start === end) return false;
    e.preventDefault();
    e.clipboardData.setData('text/plain', currentValueRef.current.slice(start, end));
    return true;
  }, []);
  const handleCopy = React.useCallback((e: React.ClipboardEvent) => { copySelection(e); }, [copySelection]);
  // The deletion goes through the paste path: one undo step, dropdown re-evaluated.
  // Simple mode: a selection that spans boxes is copied and removed as whole boxes.
  const handleCut = React.useCallback((e: React.ClipboardEvent) => {
    boxWiden();
    if (copySelection(e) && !boxWiden(true)) doPaste('');
  }, [copySelection, doPaste, boxWiden]);

  // The bar menu's editing row. Phones have no Ctrl+X/C/A, and the native
  // selection toolbar is easy to miss. No Paste: reading the clipboard needs
  // a permission prompt on Android, and the keyboard pastes already.
  const copyText = React.useCallback((text: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => { /* denied */ });
      return;
    }
    // No async clipboard (insecure context): copy a select-all, then restore
    const api = apiRef.current;
    if (!api) return;
    const sel = api.getSelection();
    api.setSelection(0, text.length);
    try { document.execCommand('copy'); } catch { /* unsupported */ }
    if (sel) api.setSelection(sel.start, sel.end);
  }, []);
  const copyQuery = React.useCallback(() => {
    setMenuOpen(false);
    copyText(currentValueRef.current);
  }, [copyText]);
  const cutQuery = React.useCallback(() => {
    setMenuOpen(false);
    copyText(currentValueRef.current);
    apiRef.current?.setValue(''); // one undo step
  }, [copyText]);
  const selectAllQuery = React.useCallback(() => {
    setMenuOpen(false);
    apiRef.current?.setSelection(0, currentValueRef.current.length);
  }, []);

  const handleDateSelect = React.useCallback((dateStr: string) => {
    // Mark as navigation so 'input'-mode gating prevents date picker from re-opening
    setDropdownTrigger('navigation', 'accept');
    const s = stateRef.current;
    // Use the replacement range captured when the date picker was opened,
    // so we always replace the right token regardless of where the cursor
    // has drifted since then (e.g. after clicking inside the picker).
    const saved = datePickerReplaceRef.current;
    const start = saved ? saved.start : s.cursorOffset;
    const end = saved ? saved.end : s.cursorOffset;

    // A pick behaves like accepting a suggestion, so the interceptor sees one:
    // synthetic, type 'date', text = what the picker would insert
    if (onAcceptSuggestion) {
      const query = currentValueRef.current;
      const result = onAcceptSuggestion({
        suggestion: { text: dateStr, label: dateStr, type: 'date', replaceStart: start, replaceEnd: end },
        cursorContext: s.cursorContext || { type: 'FIELD_VALUE' as const, partial: '' },
        query,
      });
      // false, or a value the handler already changed: the insert is theirs.
      // The picker still closes as after a pick; a changed value gets the
      // suggestions for wherever the handler left the caret.
      if (result === false || currentValueRef.current !== query) {
        const changed = currentValueRef.current !== query;
        if (!changed) closeDropdown();
        const id = requestAnimationFrame(() => {
          rafIdsRef.current.delete(id);
          const editor = editorRef.current;
          if (!editor) return;
          editor.focus();
          if (changed) updateSuggestionsFromTokens(stateRef.current.tokens, getCaretCharOffset(editor));
        });
        rafIdsRef.current.add(id);
        return;
      }
    }

    const before = currentValueRef.current.slice(0, start);
    const after = currentValueRef.current.slice(end);

    // No trailing space after an empty date string (a "clear" preset)
    const { space: trailingSpace, after: finalAfter } = exitSpace(after, trailingSpaceOnAccept && dateStr.length > 0);

    const newValue = before + dateStr + trailingSpace + finalAfter;
    const newCursorPos = before.length + dateStr.length + trailingSpace.length;

    // Simple mode: a date picked is a value taken, so the caret goes to the end of the text
    if (dateStr.length > 0 && boxAccept(newValue, (_, caret) => {
      if (editorRef.current) editorRef.current.focus();
      updateSuggestionsFromTokens(stateRef.current.tokens, caret);
    })) return;

    applyNewValue(newValue, newCursorPos, (newTokens) => {
      if (editorRef.current) editorRef.current.focus();
      updateSuggestionsFromTokens(newTokens, newCursorPos);
    });
  }, [applyNewValue, updateSuggestionsFromTokens, trailingSpaceOnAccept, onAcceptSuggestion, closeDropdown, boxAccept]);

  // --- Render ---

  const mergedColors = React.useMemo(() => mergeColors(colors), [colors]);
  // Memoized: the bar and sheet receive these as props on every render
  const mergedStyleConfig = React.useMemo(() => mergeStyles(stylesProp), [stylesProp]);
  const containerStyle = getInputContainerStyle(mergedColors, mergedStyleConfig, isFocused, style);
  // Sheet presentation: the bar lives while the editor is focused (a stable
  // row, no layout jumps between completion steps); the sheet while opened
  const barSuggestions = showDropdown && suggestions.length > 0 ? suggestions : [];
  const barVisible = sheetMode && isFocused && dropdownMode !== 'never';
  const barActions: ActionEntry[] = menuOpen ? [
    { id: 'edit', segments: [
      { id: 'cut', label: 'Cut', disabled: isEmpty, onSelect: cutQuery },
      { id: 'copy', label: 'Copy', disabled: isEmpty, onSelect: copyQuery },
      { id: 'select-all', label: 'Select all', disabled: isEmpty, onSelect: selectAllQuery },
    ] },
    ...(enableSavedSearches ? [{ id: 'saved-searches', label: 'Saved searches', hint: '#', onSelect: () => insertTrigger('#') }] : []),
    ...(enableHistorySearch ? [{ id: 'history', label: 'History', hint: '!', onSelect: () => insertTrigger('!') }] : []),
    { id: 'clear', label: 'Clear', disabled: isEmpty, onSelect: clearQuery },
    ...(barActionsProp ?? []).map(a => ({ id: a.id, label: a.label, hint: a.hint, disabled: a.disabled, onSelect: () => runBarAction(a) })),
  ] : [];
  const sheetHeader = sheetMode && barSuggestions.length > 0 && renderDropdownHeader && cursorContext ? renderDropdownHeader(cursorContext) : null;
  const editableStyle: React.CSSProperties = {
    ...getEditableStyle(mergedColors, mergedStyleConfig),
  };
  if (isCollapsed) {
    editableStyle.whiteSpace = 'nowrap';
    editableStyle.overflow = 'hidden';
    editableStyle.textOverflow = 'ellipsis';
  }
  const placeholderStyle = getPlaceholderStyle(mergedColors, mergedStyleConfig);

  // Live status for prefix/suffix render props. Every value change flows
  // through setState (processInput/applyNewValue), so reading the value ref
  // during render is always fresh.
  const status: InputStatus = {
    // eslint-disable-next-line react-hooks/refs -- see comment above: every value change also sets state, so this render-phase read is never stale
    value: currentValueRef.current,
    ast,
    errors: validationErrors,
    isValid: isQueryValid(validationErrors),
    isLoading: hasPendingSuggestion(suggestions),
    isOpen: showDropdown || showDatePicker,
    isFocused,
  };
  const resolveSlot = (content: SlotContent | undefined): React.ReactNode =>
    typeof content === 'function' ? (content as (s: InputStatus) => React.ReactNode)(status) : content;
  // eslint-disable-next-line react-hooks/refs -- resolveSlot only forwards the status snapshot built above
  const prefixContent = resolveSlot(prefix);
  // eslint-disable-next-line react-hooks/refs -- resolveSlot only forwards the status snapshot built above
  const suffixContent = resolveSlot(suffix);
  // Squiggles need the wrap element itself (their coordinate space); it exists
  // from the first commit onward and ValidationSquiggles re-measures on every
  // errors/cursor change, so a stale-null first render is fine.
  // eslint-disable-next-line react-hooks/refs
  const editorWrapEl = editorWrapRef.current;
  // eslint-disable-next-line react-hooks/refs -- reads container width lazily; recomputed every render
  const dropdownFixedWidth = getDropdownFixedWidth();

  return (
    <div
      ref={containerRef}
      // While the bar shows: an inline bar is a second row (the box wraps); a
      // floating bar has the box square the corners it shares with it (the
      // shorthand, not longhands: React does not re-apply a shorthand after
      // clearing a longhand that overrode it)
      style={!barVisible ? containerStyle
        : barInline ? { ...containerStyle, flexWrap: 'wrap' }
        : { ...containerStyle, borderRadius: barFlipped ? `0 0 ${mergedStyleConfig.inputBorderRadius} ${mergedStyleConfig.inputBorderRadius}` : `${mergedStyleConfig.inputBorderRadius} ${mergedStyleConfig.inputBorderRadius} 0 0` }}
      className={cx('ei-container', className, classNames?.container)}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onMouseDownCapture={selectionMemory.press}
    >
      {prefixContent != null && prefixContent !== false ? (
        <div
          className={cx('ei-prefix', classNames?.prefix)}
          style={getSlotStyle('prefix', mergedStyleConfig)}
          onMouseDown={handleSlotMouseDown}
        >
          {prefixContent}
        </div>
      ) : null}

      <div ref={editorWrapRef} className={cx('ei-editor-wrap', classNames?.editorWrap)} style={getEditorWrapStyle()}>
        <div
          ref={editorRefCallback}
          contentEditable
          suppressContentEditableWarning
          className={cx('ei-editor', classNames?.editor)}
          style={editableStyle}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onMouseDown={handleMouseDown}
          onClick={handleClick}
          onCopy={handleCopy}
          onCut={handleCut}
          onPaste={handlePaste}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />

        {isEmpty && !isFocused ? (
          <div className={cx('ei-placeholder', classNames?.placeholder)} style={placeholderStyle}>{placeholder}</div>
        ) : null}

        <ValidationSquiggles
          errors={validationErrors}
          editorRef={editorEl}
          cursorOffset={cursorOffset}
          colors={mergedColors}
          styles={mergedStyleConfig}
          containerRef={editorWrapEl}
          classNames={classNames ? { squiggly: classNames.squiggly, tooltip: classNames.tooltip } : undefined}
        />
      </div>

      {suffixContent != null && suffixContent !== false ? (
        <div
          className={cx('ei-suffix', classNames?.suffix)}
          style={getSlotStyle('suffix', mergedStyleConfig)}
          onMouseDown={handleSlotMouseDown}
        >
          {suffixContent}
        </div>
      ) : null}

      {barVisible ? (
        <SuggestionBar
          suggestions={barSuggestions}
          selectedIndex={selectedSuggestionIndex}
          datePicker={showDatePicker}
          idle={!showDropdown && !showDatePicker}
          sheetOpen={sheetOpen}
          onSelect={acceptFromDropdown}
          onToggleSheet={toggleSheet}
          menuOpen={menuOpen}
          onToggleMenu={toggleMenu}
          colors={mergedColors}
          styles={mergedStyleConfig}
          className={classNames?.bar}
          anchorRef={containerRef}
          elRef={el => { barElRef.current = el; }}
          onFlip={setBarFlipped}
          placement={barInline ? 'inline' : 'floating'}
          touch={coarsePointer}
        />
      ) : null}

      <AutocompleteDropdown
        suggestions={suggestions}
        selectedIndex={selectedSuggestionIndex}
        onSelect={acceptFromDropdown}
        position={dropdownPosition}
        colors={mergedColors}
        styles={mergedStyleConfig}
        itemMinHeight={coarsePointer ? 44 : undefined}
        visible={showDropdown && !sheetMode}
        fixedWidth={dropdownFixedWidth}
        renderHistoryItem={renderHistoryItem}
        renderSavedSearchItem={renderSavedSearchItem}
        renderDropdownHeader={renderDropdownHeader}
        cursorContext={cursorContext}
        listRefCallback={el => { dropdownListRef.current = el; }}
        renderType={renderType}
        classNames={classNames ? { dropdown: classNames.dropdown, dropdownHeader: classNames.dropdownHeader, dropdownItem: classNames.dropdownItem } : undefined}
      />

      {showDatePicker && dropdownPosition && !sheetMode ? (
        <DatePickerPortal
          position={dropdownPosition}
          colors={mergedColors}
          touch={coarsePointer}
          onSelect={handleDateSelect}
          styles={mergedStyleConfig}
          datePickerInit={datePickerInit}
          fixedWidth={undefined}
          datePresets={datePresetsProp}
          datePickerClassName={classNames?.datePicker}
          wheelNavigation={datePickerWheelNavigation}
          elRef={el => { datePickerElRef.current = el; setDatePickerEl(el); }}
        />
      ) : null}

      {sheetMode && (sheetOpen || menuOpen) ? (
        <SuggestionSheet
          title={menuOpen ? 'Actions' : showDatePicker ? 'Date' : 'Suggestions'}
          // eslint-disable-next-line react-hooks/refs -- the status snapshot built above (see the slot render props)
          detail={status.value}
          fit={menuOpen}
          onClose={() => { setSheetOpen(false); setMenuOpen(false); }}
          colors={mergedColors}
          styles={mergedStyleConfig}
          className={classNames?.sheet}
          elRef={el => { sheetElRef.current = el; }}
          bodyRef={el => { dropdownListRef.current = el; }}
          selectedChildIndex={!menuOpen && barSuggestions.length > 0 ? selectedSuggestionIndex + (sheetHeader != null ? 1 : 0) : undefined}
        >
          {menuOpen ? (
            <ActionList actions={barActions} colors={mergedColors} styles={mergedStyleConfig} />
          ) : showDatePicker ? (
            <DateRangePicker
              onSelect={(d: string) => { handleDateSelect(d); setSheetOpen(false); }}
              colors={mergedColors}
              styles={mergedStyleConfig}
              touch={coarsePointer}
              initialMode={datePickerInit?.mode}
              initialStart={datePickerInit?.start}
              initialEnd={datePickerInit?.end}
              presets={datePresetsProp}
              className={classNames?.datePicker}
              wheelNavigation={datePickerWheelNavigation}
            />
          ) : barSuggestions.length === 0 ? (
            <div className="ei-sheet-empty" style={{ padding: '24px 16px', color: mergedColors.placeholder, fontSize: mergedStyleConfig.dropdownItemFontSize }}>
              No suggestions
            </div>
          ) : (
            <SuggestionList
              header={sheetHeader}
              headerClassName={classNames?.dropdownHeader}
              suggestions={barSuggestions}
              selectedIndex={selectedSuggestionIndex}
              onSelect={acceptFromSheet}
              colors={mergedColors}
              styles={mergedStyleConfig}
              renderHistoryItem={renderHistoryItem}
              renderSavedSearchItem={renderSavedSearchItem}
              renderType={renderType}
              itemClassName={classNames?.dropdownItem}
              minHeight={48}
            />
          )}
        </SuggestionSheet>
      ) : null}
    </div>
  );
}
