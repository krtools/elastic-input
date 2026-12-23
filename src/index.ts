// ---------------------------------------------------------------------------
// ElasticInput — Elasticsearch query_string syntax input component
// ---------------------------------------------------------------------------

// Core component
export { ElasticInput } from './components/ElasticInput';

// Standalone date-selection calendar (pure, fully controlled)
export { Calendar } from './components/Calendar';
export type { CalendarProps } from './components/Calendar';

// Standalone syntax highlighting (pure function — no React/DOM required)
export { buildHighlightedHTML } from './components/HighlightedContent';
export type { HighlightOptions } from './components/HighlightedContent';

// Internal building blocks (for advanced usage / custom integrations)
export { Lexer } from './lexer/Lexer';
export type { LexerOptions } from './lexer/Lexer';
export { Parser } from './parser/Parser';
export { Validator, deduplicateErrors, isQueryValid } from './validation/Validator';
export { defaultFilterFields } from './autocomplete/AutocompleteEngine';
export type { FilterFieldsFn } from './autocomplete/AutocompleteEngine';
export { AutocompleteEngine } from './autocomplete/AutocompleteEngine';
export type { AutocompleteOptions } from './autocomplete/AutocompleteEngine';

// Standalone utilities (pure functions — no React/DOM required, tree-shakeable)
export { extractValues } from './utils/extractValues';
export type { ExtractedValue, ExtractedValueKind } from './utils/extractValues';
export { formatQuery } from './utils/formatQuery';
export type { FormatQueryOptions } from './utils/formatQuery';
export { stripRedundantParens } from './utils/stripRedundantParens';
export { collectBoxes } from './boxes/collectBoxes';
export type { Box, BoxKind } from './boxes/collectBoxes';
export { normalizeTypographicChars, atTermBoundary, isOnOperatorToken } from './utils/textUtils';
export { validateDate } from './validation/dateValidator';
export type { ParseDateFn } from './validation/dateValidator';
export { findMatchingParen } from './highlighting/parenMatch';
export type { ParenMatch } from './highlighting/parenMatch';

// Color and style presets
export { DEFAULT_COLORS, DARK_COLORS, DEFAULT_STYLES, DARK_STYLES } from './constants';

// Public types — props, config, and data structures
export type {
  ElasticInputProps,
  ElasticInputAPI,
  InputUpdate,
  AcceptSuggestionContext,
  FieldConfig,
  FieldsSource,
  FieldType,
  SavedSearch,
  BarAction,
  BarActionContext,
  HistoryEntry,
  SuggestionItem,
  ColorConfig,
  StyleConfig,
  ValidateValueContext,
  ValidationResult,
  ValidateReturn,
  TabContext,
  TabActionResult,
  DropdownConfig,
  DropdownOpenContext,
  DropdownOpenProp,
  DropdownOpenPreset,
  ValueNavigationOptions,
  DropdownSource,
  AutoSelectPreset,
  AutoSelectProp,
  FeaturesConfig,
  BoxesConfig,
  ClassNamesConfig,
  DefaultFieldConfig,
  InputStatus,
  SlotContent,
} from './types';

// Low-level types — tokens, AST, and internal structures
export type { Token, TokenType } from './lexer/tokens';
export type { ASTNode } from './parser/ast';
export type { CursorContext, CursorContextType } from './parser/Parser';
export type { ValidationError, ValidationErrorType, ValidateValueFn } from './validation/Validator';
export type { Suggestion } from './autocomplete/suggestionTypes';
export { isInertSuggestion, isAcceptableSuggestion, hasPendingSuggestion } from './autocomplete/suggestionTypes';
