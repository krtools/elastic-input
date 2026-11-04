import { describe, it, expect } from 'vitest';
import { Lexer } from '../lexer/Lexer';
import { AutocompleteEngine, defaultFilterFields } from '../autocomplete/AutocompleteEngine';
import { FieldConfig, SavedSearch, HistoryEntry } from '../types';

const FIELDS: FieldConfig[] = [
  { name: 'status', label: 'Status', type: 'string', placeholder: 'Search statuses...' },
  { name: 'level', label: 'Log Level', type: 'string' },
  { name: 'name', label: 'Contact Name', type: 'string' },
  { name: 'price', label: 'Price', type: 'number' },
  { name: 'created', label: 'Created Date', type: 'date' },
  { name: 'last_contact', label: 'Last Contact', type: 'date' },
  { name: 'is_vip', label: 'VIP', type: 'boolean' },
  { name: 'ip', label: 'Client IP', type: 'ip' },
  { name: 'added_date', label: 'Added Date', type: 'date' },
];

const SAVED_SEARCHES: SavedSearch[] = [
  { query: '#vip-active', description: 'Active VIPs' },
  { query: '#high-value', description: 'Expensive items' },
  { query: '#recent-errors', description: 'Recent errors' },
];

const HISTORY: HistoryEntry[] = [
  { query: 'status:active AND price:>5000', label: 'Active expensive', description: '1 hour ago' },
  { query: 'level:ERROR AND service:api', label: 'API errors', description: '2 hours ago' },
];

const ALL_FEATURES = { savedSearches: true, historySearch: true } as const;

function getSuggestions(input: string, cursorOffset?: number) {
  const engine = new AutocompleteEngine(FIELDS, SAVED_SEARCHES, HISTORY, 10, { showSavedSearchHint: true, showHistoryHint: true });
  const tokens = new Lexer(input, ALL_FEATURES).tokenize();
  return engine.getSuggestions(tokens, cursorOffset ?? input.length);
}

function suggestionLabels(input: string, cursorOffset?: number): string[] {
  return getSuggestions(input, cursorOffset).suggestions.map(s => s.label);
}

function suggestionTexts(input: string, cursorOffset?: number): string[] {
  return getSuggestions(input, cursorOffset).suggestions.map(s => s.text);
}

describe('AutocompleteEngine', () => {
  describe('field name suggestions', () => {
    it('suggests all fields on empty input', () => {
      const result = getSuggestions('');
      const fieldSuggs = result.suggestions.filter(s => s.type !== 'hint');
      const labels = fieldSuggs.map(s => s.label);
      expect(labels).toContain('Status');
      expect(labels).toContain('Log Level');
      expect(labels).toContain('Contact Name');
      expect(labels.length).toBe(FIELDS.length);
    });

    it('filters fields by prefix (startsWith name)', () => {
      const labels = suggestionLabels('st');
      expect(labels).toContain('Status');
      expect(labels).not.toContain('Log Level');
    });

    it('filters fields by prefix (startsWith label)', () => {
      const labels = suggestionLabels('Con');
      expect(labels).toContain('Contact Name');
    });

    it('matches fields by includes (name contains)', () => {
      const labels = suggestionLabels('tat');
      expect(labels).toContain('Status'); // "status" contains "tat"
    });

    it('matches fields by includes (label contains)', () => {
      const labels = suggestionLabels('Dat');
      expect(labels).toContain('Created Date');  // label contains "Dat"
      expect(labels).toContain('Added Date');    // label contains "Dat"
      expect(labels).not.toContain('Last Contact'); // "Last Contact" does not contain "Dat"
    });

    it('ranks startsWith higher than includes', () => {
      // "is" starts with "is_vip" name, but also is included in other labels
      const result = getSuggestions('is');
      const fieldSuggs = result.suggestions.filter(s => s.type !== 'hint');
      expect(fieldSuggs[0].label).toBe('VIP'); // is_vip starts with "is"
    });

    it('appends colon to field suggestion text', () => {
      const texts = suggestionTexts('st');
      expect(texts).toContain('status:');
    });

    it('suggests fields after AND', () => {
      const result = getSuggestions('status:active AND ');
      const fieldSuggs = result.suggestions.filter(s => s.type !== 'hint');
      expect(fieldSuggs.length).toBe(FIELDS.length);
    });

    it('suggests fields while typing after AND', () => {
      const labels = suggestionLabels('status:active AND lev');
      expect(labels).toContain('Log Level');
    });

    it('suggests fields inside parens', () => {
      const labels = suggestionLabels('(st');
      expect(labels).toContain('Status');
    });

    it('suggests fields after prefix operator -', () => {
      const labels = suggestionLabels('-st');
      expect(labels).toContain('Status');
    });

    it('suggests fields after prefix operator +', () => {
      const labels = suggestionLabels('+st');
      expect(labels).toContain('Status');
    });

    it('includes matchPartial in suggestions', () => {
      const result = getSuggestions('sta');
      const fieldSuggs = result.suggestions.filter(s => s.type !== 'hint');
      expect(fieldSuggs[0].matchPartial).toBe('sta');
    });
  });

  describe('field value suggestions (string fields)', () => {
    it('string field with placeholder shows hint after colon', () => {
      const result = getSuggestions('status:');
      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].type).toBe('hint');
      expect(result.suggestions[0].label).toBe('Search statuses...');
    });

    it('string field without placeholder shows no suggestions', () => {
      const result = getSuggestions('level:');
      expect(result.suggestions).toHaveLength(0);
    });

    it('string field returns no value suggestions (values come from fetchSuggestions)', () => {
      const result = getSuggestions('name:john');
      expect(result.suggestions).toHaveLength(0);
    });
  });

  describe('field value suggestions (boolean)', () => {
    it('suggests true/false for boolean fields', () => {
      const labels = suggestionLabels('is_vip:');
      expect(labels).toContain('true');
      expect(labels).toContain('false');
    });

    it('filters boolean values by prefix', () => {
      const labels = suggestionLabels('is_vip:tr');
      expect(labels).toContain('true');
      expect(labels).not.toContain('false');
    });
  });

  describe('field value suggestions (freeform hints)', () => {
    it('shows no hint for string field without placeholder', () => {
      const result = getSuggestions('name:');
      expect(result.suggestions).toHaveLength(0);
    });

    it('shows hint for number field', () => {
      const result = getSuggestions('price:');
      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].type).toBe('hint');
      expect(result.suggestions[0].label).toBe('Enter a number');
    });

    it('shows hint for IP field', () => {
      const result = getSuggestions('ip:');
      expect(result.suggestions[0].label).toBe('Enter an IP address');
    });

    it('shows no hint while typing in string field without placeholder', () => {
      const result = getSuggestions('name:john');
      expect(result.suggestions).toHaveLength(0);
    });

    it('keeps hint visible while typing in number field', () => {
      const result = getSuggestions('price:1');
      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].type).toBe('hint');
      expect(result.suggestions[0].label).toBe('Enter a number');
    });

    it('uses custom placeholder from field config', () => {
      const fields: FieldConfig[] = [
        { name: 'company', type: 'string', placeholder: 'Search companies...' },
      ];
      const engine = new AutocompleteEngine(fields, [], [], 10);
      const tokens = new Lexer('company:').tokenize();
      const result = engine.getSuggestions(tokens, 8);
      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].label).toBe('Search companies...');
    });

    it('custom placeholder stays visible while typing', () => {
      const fields: FieldConfig[] = [
        { name: 'company', type: 'string', placeholder: 'Search companies...' },
      ];
      const engine = new AutocompleteEngine(fields, [], [], 10);
      const tokens = new Lexer('company:ac').tokenize();
      const result = engine.getSuggestions(tokens, 10);
      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].label).toBe('Search companies...');
    });

    it('suppresses hint when placeholder is false', () => {
      const fields: FieldConfig[] = [
        { name: 'code', type: 'string', placeholder: false },
      ];
      const engine = new AutocompleteEngine(fields, [], [], 10);
      const tokens = new Lexer('code:').tokenize();
      const result = engine.getSuggestions(tokens, 5);
      expect(result.suggestions).toHaveLength(0);
    });
  });

  describe('date field handling', () => {
    it('shows date picker for date field', () => {
      const result = getSuggestions('created:');
      expect(result.showDatePicker).toBe(true);
      expect(result.suggestions).toHaveLength(0);
    });

    it('shows date picker for another date field', () => {
      const result = getSuggestions('last_contact:');
      expect(result.showDatePicker).toBe(true);
    });

    it('shows date picker for date field with comparison', () => {
      const result = getSuggestions('created:>');
      expect(result.showDatePicker).toBe(true);
    });
  });

  describe('operator suggestions', () => {
    it('suggests operators after a complete value', () => {
      const labels = suggestionLabels('status:active ');
      expect(labels).toContain('AND');
      expect(labels).toContain('OR');
      expect(labels).toContain('NOT');
    });

    it('suggests operators after closing paren', () => {
      const labels = suggestionLabels('(a OR b) ');
      expect(labels).toContain('AND');
      expect(labels).toContain('OR');
    });

    it('caret at the colon with a space before the next value: unfiltered values, inserted at the caret', () => {
      // is_vip:| asdf — previously filtered by "asdf", which matched nothing
      const result = getSuggestions('is_vip: asdf', 7);
      const values = result.suggestions.filter(s => s.type !== 'hint');
      expect(values.map(s => s.label)).toEqual(expect.arrayContaining(['true', 'false']));
      for (const s of values) {
        expect([s.replaceStart, s.replaceEnd]).toEqual([7, 7]);
      }
    });

    it('after `field: ` with no value, suggestions insert at the caret instead of replacing the colon', () => {
      const values = getSuggestions('is_vip: ').suggestions.filter(s => s.type !== 'hint');
      expect(values.length).toBeGreaterThan(0);
      for (const s of values) {
        expect([s.replaceStart, s.replaceEnd]).toEqual([8, 8]);
      }
    });

    it('right after a field group closes, offers operators — not that field\'s values', () => {
      // is_vip is boolean: inside the group the engine offers true/false
      expect(suggestionLabels('is_vip:(true OR )', 16)).toContain('false');
      const labels = suggestionLabels('is_vip:(true OR false)');
      expect(labels).toContain('AND');
      expect(labels).not.toContain('true');
      expect(labels).not.toContain('false');
    });

    it('also suggests fields in operator context (implicit AND)', () => {
      const result = getSuggestions('status:active ');
      const fieldSuggs = result.suggestions.filter(s => s.text.endsWith(':'));
      expect(fieldSuggs.length).toBe(FIELDS.length);
      expect(fieldSuggs.map(s => s.label)).toContain('Status');
      expect(fieldSuggs.map(s => s.label)).toContain('Log Level');
    });

    it('suggests fields after closing paren with space', () => {
      const result = getSuggestions('(a OR b) ');
      const fieldSuggs = result.suggestions.filter(s => s.text.endsWith(':'));
      expect(fieldSuggs.length).toBe(FIELDS.length);
    });
  });

  describe('saved search suggestions', () => {
    it('suggests saved searches for #', () => {
      const labels = suggestionLabels('#');
      expect(labels).toContain('#vip-active');
      expect(labels).toContain('#high-value');
      expect(labels).toContain('#recent-errors');
    });

    it('returns all saved searches regardless of partial (filtering is caller responsibility)', () => {
      const labels = suggestionLabels('#vip');
      expect(labels).toContain('#vip-active');
      expect(labels).toContain('#high-value');
      expect(labels).toContain('#recent-errors');
    });

    it('includes # in suggestion text', () => {
      const texts = suggestionTexts('#vip');
      expect(texts).toContain('#vip-active');
    });

    it('includes description', () => {
      const result = getSuggestions('#vip');
      expect(result.suggestions[0].description).toBe('Active VIPs');
    });
  });

  describe('history suggestions', () => {
    it('suggests history for !', () => {
      const labels = suggestionLabels('!');
      expect(labels).toContain('Active expensive');
      expect(labels).toContain('API errors');
    });

    it('returns all history regardless of partial (filtering is caller responsibility)', () => {
      const labels = suggestionLabels('!API');
      expect(labels).toContain('API errors');
      expect(labels).toContain('Active expensive');
    });

    it('wraps history with top-level boolean ops in parens', () => {
      const texts = suggestionTexts('!');
      const activeExpensive = texts.find(t => t.includes('status:active'));
      expect(activeExpensive).toBe('(status:active AND price:>5000)');
    });

    it('wraps history with implicit boolean (adjacency) in parens', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [
        { query: 'name:john name:jane', label: 'Johns and Janes' },
      ]);
      const tokens = new Lexer('!', ALL_FEATURES).tokenize();
      const result = engine.getSuggestions(tokens, 1);
      expect(result.suggestions[0].text).toBe('(name:john name:jane)');
    });

    it('does not wrap history already grouped in parens', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [
        { query: '(status:lead OR status:prospect)', label: 'Leads' },
      ]);
      const tokens = new Lexer('!', ALL_FEATURES).tokenize();
      const result = engine.getSuggestions(tokens, 1);
      expect(result.suggestions[0].text).toBe('(status:lead OR status:prospect)');
    });

    it('does not wrap negated group history', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [
        { query: '-(is_vip:true AND status:churned)', label: 'Exclude churned VIPs' },
      ]);
      const tokens = new Lexer('!', ALL_FEATURES).tokenize();
      const result = engine.getSuggestions(tokens, 1);
      expect(result.suggestions[0].text).toBe('-(is_vip:true AND status:churned)');
    });

    it('does not wrap boosted group history', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [
        { query: '(tags:enterprise OR deal_value:>10000)^2', label: 'Boosted' },
      ]);
      const tokens = new Lexer('!', ALL_FEATURES).tokenize();
      const result = engine.getSuggestions(tokens, 1);
      expect(result.suggestions[0].text).toBe('(tags:enterprise OR deal_value:>10000)^2');
    });

    it('does not wrap single filter value history', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [
        { query: 'status:inactive', label: 'Inactive' },
      ]);
      const tokens = new Lexer('!', ALL_FEATURES).tokenize();
      const result = engine.getSuggestions(tokens, 1);
      expect(result.suggestions[0].text).toBe('status:inactive');
    });

    it('does not wrap quoted string history', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [
        { query: '"quick brown fox"', label: 'Phrase' },
      ]);
      const tokens = new Lexer('!', ALL_FEATURES).tokenize();
      const result = engine.getSuggestions(tokens, 1);
      expect(result.suggestions[0].text).toBe('"quick brown fox"');
    });

    it('wraps history with top-level AND even when subexpressions have parens', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [
        { query: '(status:lead OR status:prospect) AND name:Acme*', label: 'Acme leads' },
      ]);
      const tokens = new Lexer('!', ALL_FEATURES).tokenize();
      const result = engine.getSuggestions(tokens, 1);
      expect(result.suggestions[0].text).toBe('((status:lead OR status:prospect) AND name:Acme*)');
    });

    it('does not wrap simple bare term history', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [
        { query: 'simple-query', label: 'simple' },
      ]);
      const tokens = new Lexer('!', ALL_FEATURES).tokenize();
      const result = engine.getSuggestions(tokens, 1);
      expect(result.suggestions[0].text).toBe('simple-query');
    });
  });

  describe('replacement ranges', () => {
    it('sets correct replacement range for field name', () => {
      const result = getSuggestions('sta');
      const suggestion = result.suggestions[0];
      expect(suggestion.replaceStart).toBe(0);
      expect(suggestion.replaceEnd).toBe(3);
    });

    it('sets correct replacement range for value', () => {
      const result = getSuggestions('is_vip:tr');
      const suggestion = result.suggestions[0];
      expect(suggestion.replaceStart).toBe(7);
      expect(suggestion.replaceEnd).toBe(9);
    });

    it('sets correct replacement range for saved search', () => {
      const result = getSuggestions('#vip');
      const suggestion = result.suggestions[0];
      expect(suggestion.replaceStart).toBe(0);
      expect(suggestion.replaceEnd).toBe(4);
    });

    it('sets correct replacement range for history ref', () => {
      const result = getSuggestions('!API');
      const suggestion = result.suggestions[0];
      expect(suggestion.replaceStart).toBe(0);
      expect(suggestion.replaceEnd).toBe(4);
    });
  });

  describe('bare quoted phrases (no field suggestions)', () => {
    it('typing a bare double-quote shows no suggestions', () => {
      const result = getSuggestions('"');
      expect(result.suggestions).toHaveLength(0);
    });

    it('typing an unclosed quoted phrase shows no suggestions', () => {
      const result = getSuggestions('"hello');
      expect(result.suggestions).toHaveLength(0);
    });

    it('typing a closed quoted phrase shows no suggestions', () => {
      const result = getSuggestions('"hello world"');
      expect(result.suggestions).toHaveLength(0);
    });

    it('quote after a field:value pair shows no field suggestions', () => {
      const result = getSuggestions('status:active "');
      expect(result.suggestions).toHaveLength(0);
    });

    it('unclosed quote after field:value shows no suggestions', () => {
      const result = getSuggestions('status:active "foo');
      expect(result.suggestions).toHaveLength(0);
    });

    it('quoted value AFTER colon still enters FIELD_VALUE context', () => {
      const result = getSuggestions('status:"act');
      expect(result.context.type).toBe('FIELD_VALUE');
      expect(result.context.fieldName).toBe('status');
      // Placeholder hint shown (values come via fetchSuggestions)
      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].type).toBe('hint');
    });

    it('bare single-quote is treated as regular text (no field match)', () => {
      const result = getSuggestions("'");
      // Single quote is not a quote delimiter — it's a regular character
      // No field name matches "'" so no suggestions
      expect(result.suggestions).toHaveLength(0);
    });

    it('single-quoted phrase is treated as regular text', () => {
      // Without quote-delimiter behavior, "'hello" and "world'" are just bare terms
      const result = getSuggestions("'hello world'");
      expect(result.suggestions).toHaveLength(0);
    });
  });

  describe('special hints (#saved-search, !history)', () => {
    it('shows #saved-search hint on empty input when saved searches exist', () => {
      const result = getSuggestions('');
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.map(s => s.text)).toContain('#');
      expect(hints.find(s => s.text === '#')!.label).toBe('#saved-search');
    });

    it('shows !history hint on empty input when history exists', () => {
      const result = getSuggestions('');
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.map(s => s.text)).toContain('!');
      expect(hints.find(s => s.text === '!')!.label).toBe('!history');
    });

    it('shows hints in operator context', () => {
      const result = getSuggestions('status:active ');
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.map(s => s.text)).toContain('#');
      expect(hints.map(s => s.text)).toContain('!');
    });

    it('shows hints in field name context after AND', () => {
      const result = getSuggestions('status:active AND ');
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.map(s => s.text)).toContain('#');
      expect(hints.map(s => s.text)).toContain('!');
    });

    it('does not show hints when no saved searches or history exist', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [], 10);
      const tokens = new Lexer('').tokenize();
      const result = engine.getSuggestions(tokens, 0);
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints).toHaveLength(0);
    });

    it('does not show #hint when showSavedSearchHint is false', () => {
      const engine = new AutocompleteEngine(FIELDS, SAVED_SEARCHES, HISTORY, 10, {
        showSavedSearchHint: false,
        showHistoryHint: true,
      });
      const tokens = new Lexer('').tokenize();
      const result = engine.getSuggestions(tokens, 0);
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.map(s => s.text)).not.toContain('#');
      expect(hints.map(s => s.text)).toContain('!');
    });

    it('does not show !hint when showHistoryHint is false', () => {
      const engine = new AutocompleteEngine(FIELDS, SAVED_SEARCHES, HISTORY, 10, {
        showSavedSearchHint: true,
        showHistoryHint: false,
      });
      const tokens = new Lexer('').tokenize();
      const result = engine.getSuggestions(tokens, 0);
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.map(s => s.text)).toContain('#');
      expect(hints.map(s => s.text)).not.toContain('!');
    });

    it('does not show hints when both are disabled', () => {
      const engine = new AutocompleteEngine(FIELDS, SAVED_SEARCHES, HISTORY, 10, {
        showSavedSearchHint: false,
        showHistoryHint: false,
      });
      const tokens = new Lexer('').tokenize();
      const result = engine.getSuggestions(tokens, 0);
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints).toHaveLength(0);
    });

    it('does not show hints in field value context', () => {
      const result = getSuggestions('status:');
      const hints = result.suggestions.filter(s => s.type === 'hint' && (s.text === '#' || s.text === '!'));
      expect(hints).toHaveLength(0);
    });
  });

  describe('suggestion ordering by priority', () => {
    it('hints appear before fields on empty input', () => {
      const result = getSuggestions('');
      const types = result.suggestions.map(s => s.type);
      const firstHintIdx = types.indexOf('hint');
      const firstFieldIdx = types.findIndex(t => t !== 'hint');
      expect(firstHintIdx).toBeLessThan(firstFieldIdx);
    });

    it('no hints when user has started typing a partial', () => {
      // "is" matches is_vip and some labels; but hints should NOT appear
      // because the user has started typing (partial is non-empty)
      const result = getSuggestions('is');
      const hints = result.suggestions.filter(s => s.type === 'hint');
      const fields = result.suggestions.filter(s => s.type !== 'hint');
      expect(hints.length).toBe(0);
      expect(fields.length).toBeGreaterThan(0);
    });

    it('no hints when typing partial after AND', () => {
      const result = getSuggestions('status:active AND st');
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.length).toBe(0);
    });

    it('hints appear after AND with no partial', () => {
      const result = getSuggestions('status:active AND ');
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.length).toBeGreaterThan(0);
    });

    it('in operator context: operators first, then hints, then fields', () => {
      const result = getSuggestions('status:active ');
      const suggs = result.suggestions;

      // Find index ranges for each category
      const operatorIdxs = suggs.map((s, i) => s.type === 'operator' ? i : -1).filter(i => i >= 0);
      const hintIdxs = suggs.map((s, i) => s.type === 'hint' ? i : -1).filter(i => i >= 0);
      const fieldIdxs = suggs.map((s, i) => s.type !== 'operator' && s.type !== 'hint' ? i : -1).filter(i => i >= 0);

      expect(operatorIdxs.length).toBeGreaterThan(0);
      expect(hintIdxs.length).toBeGreaterThan(0);
      expect(fieldIdxs.length).toBeGreaterThan(0);

      // All operators before all hints
      expect(Math.max(...operatorIdxs)).toBeLessThan(Math.min(...hintIdxs));
      // All hints before all fields
      expect(Math.max(...hintIdxs)).toBeLessThan(Math.min(...fieldIdxs));
    });

    it('suggestions have correct priority values', () => {
      const result = getSuggestions('status:active ');
      const opSugg = result.suggestions.find(s => s.type === 'operator');
      const hintSugg = result.suggestions.find(s => s.type === 'hint');
      const fieldSugg = result.suggestions.find(s => s.text.endsWith(':'));

      expect(opSugg!.priority).toBe(30);
      expect(hintSugg!.priority).toBe(20);
      expect(fieldSugg!.priority).toBe(10);
    });
  });

  describe('placeholder hints', () => {
    const hintFields: FieldConfig[] = [
      { name: 'company', type: 'string', placeholder: 'Search companies...' },
      { name: 'email', type: 'string' },
      { name: 'brand', type: 'string', placeholder: 'Search brands...' },
    ];

    function getHintSuggs(input: string, cursorOffset?: number) {
      const tokens = new Lexer(input).tokenize();
      const engine = new AutocompleteEngine(hintFields);
      return engine.getSuggestions(tokens, cursorOffset ?? input.length);
    }

    it('string field with placeholder shows hint', () => {
      const result = getHintSuggs('company:');
      const hints = result.suggestions.filter(s => s.type === 'hint');
      expect(hints.length).toBe(1);
      expect(hints[0].label).toBe('Search companies...');
    });

    it('string field without placeholder shows nothing', () => {
      const result = getHintSuggs('email:');
      expect(result.suggestions).toHaveLength(0);
    });

    it('placeholder hint stays visible while typing', () => {
      const result = getHintSuggs('brand:ac');
      expect(result.suggestions).toHaveLength(1);
      expect(result.suggestions[0].label).toBe('Search brands...');
    });
  });

  describe('field aliases', () => {
    const aliasedFields: FieldConfig[] = [
      { name: 'name', type: 'string', label: 'Contact Name', aliases: ['contact_name', 'full_name'] },
      { name: 'is_active', type: 'boolean', aliases: ['active'] },
      { name: 'price', type: 'number' },
    ];

    function getSuggs(input: string, cursorOffset?: number) {
      const tokens = new Lexer(input).tokenize();
      const engine = new AutocompleteEngine(aliasedFields);
      return engine.getSuggestions(tokens, cursorOffset ?? input.length);
    }

    it('matches field by alias in autocomplete', () => {
      const result = getSuggs('contact_');
      const fieldSuggs = result.suggestions.filter(s => s.text.endsWith(':'));
      expect(fieldSuggs.some(s => s.text === 'name:')).toBe(true);
    });

    it('matches partial alias with startsWith scoring', () => {
      const result = getSuggs('full_');
      const fieldSuggs = result.suggestions.filter(s => s.text.endsWith(':'));
      expect(fieldSuggs.some(s => s.text === 'name:')).toBe(true);
    });

    it('resolves alias for boolean value suggestions', () => {
      const result = getSuggs('active:');
      // Should resolve to is_active (boolean) and show true/false
      expect(result.suggestions.some(s => s.text === 'true')).toBe(true);
      expect(result.suggestions.some(s => s.text === 'false')).toBe(true);
    });

    it('resolveField returns canonical config for alias', () => {
      const engine = new AutocompleteEngine(aliasedFields);
      const resolved = engine.resolveField('contact_name');
      expect(resolved).toBeDefined();
      expect(resolved!.name).toBe('name');
    });

    it('resolveField returns undefined for unknown name', () => {
      const engine = new AutocompleteEngine(aliasedFields);
      expect(engine.resolveField('unknown')).toBeUndefined();
    });
  });

  describe('hidden fields', () => {
    const hiddenFields: FieldConfig[] = [
      { name: 'status', type: 'string', label: 'Status' },
      { name: 'hidden_id', type: 'string', label: 'Hidden ID', hide: true },
      { name: 'legacy', type: 'string', aliases: ['old_legacy'], hide: true },
      { name: 'is_vip', type: 'boolean' },
    ];

    function getSuggs(input: string, cursorOffset?: number) {
      const tokens = new Lexer(input).tokenize();
      const engine = new AutocompleteEngine(hiddenFields);
      return engine.getSuggestions(tokens, cursorOffset ?? input.length);
    }

    it('excludes hidden fields from empty-input suggestions', () => {
      const result = getSuggs('');
      const fieldTexts = result.suggestions.filter(s => s.text.endsWith(':')).map(s => s.text);
      expect(fieldTexts).toContain('status:');
      expect(fieldTexts).toContain('is_vip:');
      expect(fieldTexts).not.toContain('hidden_id:');
      expect(fieldTexts).not.toContain('legacy:');
    });

    it('excludes hidden fields even on prefix match', () => {
      const result = getSuggs('hid');
      const fieldTexts = result.suggestions.filter(s => s.text.endsWith(':')).map(s => s.text);
      expect(fieldTexts).not.toContain('hidden_id:');
    });

    it("excludes hidden field's aliases from suggestions", () => {
      const result = getSuggs('old_');
      const fieldTexts = result.suggestions.filter(s => s.text.endsWith(':')).map(s => s.text);
      expect(fieldTexts).not.toContain('legacy:');
    });

    it('still resolves a hidden field when typed explicitly', () => {
      // Typing `hidden_id:` should produce no field-name suggestions but
      // value-context behavior must still see the field config (e.g. resolveField returns it).
      const engine = new AutocompleteEngine(hiddenFields);
      expect(engine.resolveField('hidden_id')).toBeDefined();
      expect(engine.resolveField('old_legacy')).toBeDefined();
    });

    it('hidden boolean field still gives value suggestions when typed', () => {
      const booleanHidden: FieldConfig[] = [
        { name: 'visible', type: 'string' },
        { name: 'secret_flag', type: 'boolean', hide: true },
      ];
      const tokens = new Lexer('secret_flag:').tokenize();
      const engine = new AutocompleteEngine(booleanHidden);
      const result = engine.getSuggestions(tokens, 'secret_flag:'.length);
      expect(result.suggestions.some(s => s.text === 'true')).toBe(true);
      expect(result.suggestions.some(s => s.text === 'false')).toBe(true);
    });
  });

  describe('range expression context', () => {
    it('returns no suggestions when cursor is inside a range', () => {
      // company:[a TO b] with cursor on 'b' (offset 14)
      const result = getSuggestions('company:[a TO b]', 14);
      expect(result.suggestions).toHaveLength(0);
      expect(result.context.type).toBe('RANGE');
    });

    it('returns no suggestions at start of range content', () => {
      const result = getSuggestions('price:[10 TO 100]', 7);
      expect(result.suggestions).toHaveLength(0);
      expect(result.context.type).toBe('RANGE');
    });

    it('returns no suggestions for standalone range', () => {
      const result = getSuggestions('[abc TO def]', 5);
      expect(result.suggestions).toHaveLength(0);
    });

    it('shows date picker for RANGE + date field', () => {
      const result = getSuggestions('created:[2024-01-01 TO 2024-12-31]', 15);
      expect(result.showDatePicker).toBe(true);
      expect(result.dateFieldName).toBe('created');
      expect(result.suggestions).toHaveLength(0);
    });

    it('does not show date picker for RANGE + non-date field', () => {
      const result = getSuggestions('price:[10 TO 100]', 10);
      expect(result.showDatePicker).toBe(false);
      expect(result.suggestions).toHaveLength(0);
    });

    it('does not show date picker for standalone range (no field)', () => {
      const result = getSuggestions('[abc TO def]', 5);
      expect(result.showDatePicker).toBe(false);
    });
  });

  describe('defaultField', () => {
    function getWithDefault(input: string, defaultField: string, showFieldSuggestions = false, cursorOffset?: number) {
      const engine = new AutocompleteEngine(FIELDS, [], [], 10);
      engine.setDefaultField({ name: defaultField, showFieldSuggestions });
      const tokens = new Lexer(input).tokenize();
      return engine.getSuggestions(tokens, cursorOffset ?? input.length);
    }

    it('remaps empty input to FIELD_VALUE for a string field', () => {
      const result = getWithDefault('', 'status');
      expect(result.context.type).toBe('FIELD_VALUE');
      expect(result.context.fieldName).toBe('status');
      expect(result.showDatePicker).toBe(false);
    });

    it('remaps bare term to FIELD_VALUE for a string field', () => {
      const result = getWithDefault('act', 'status');
      expect(result.context.type).toBe('FIELD_VALUE');
      expect(result.context.fieldName).toBe('status');
      expect(result.context.partial).toBe('act');
      // Should not contain field name suggestions
      expect(result.suggestions.every(s => !s.text.endsWith(':'))).toBe(true);
    });

    it('shows date picker for a date defaultField on empty input', () => {
      const result = getWithDefault('', 'created');
      expect(result.showDatePicker).toBe(true);
      expect(result.dateFieldName).toBe('created');
      expect(result.context.type).toBe('FIELD_VALUE');
      expect(result.context.fieldName).toBe('created');
    });

    it('shows date picker for a date defaultField on bare term', () => {
      const result = getWithDefault('2024', 'created');
      expect(result.showDatePicker).toBe(true);
      expect(result.dateFieldName).toBe('created');
    });

    it('shows boolean suggestions for a boolean defaultField', () => {
      const result = getWithDefault('', 'is_vip');
      expect(result.context.type).toBe('FIELD_VALUE');
      expect(result.suggestions.map(s => s.text)).toEqual(['true', 'false']);
    });

    it('filters boolean suggestions by partial', () => {
      const result = getWithDefault('tr', 'is_vip');
      expect(result.suggestions.map(s => s.text)).toEqual(['true']);
    });

    it('shows value hint for a number defaultField', () => {
      const result = getWithDefault('', 'price');
      expect(result.context.type).toBe('FIELD_VALUE');
      expect(result.suggestions.some(s => s.type === 'hint' && s.label === 'Enter a number')).toBe(true);
    });

    it('does not interfere with explicit field:value syntax', () => {
      const result = getWithDefault('level:err', 'created');
      // Parser returns FIELD_VALUE with fieldName='level', not 'created'
      expect(result.context.type).toBe('FIELD_VALUE');
      expect(result.context.fieldName).toBe('level');
      expect(result.showDatePicker).toBe(false);
    });

    it('does not remap when defaultField is not set', () => {
      const engine = new AutocompleteEngine(FIELDS, [], [], 10);
      const tokens = new Lexer('act').tokenize();
      const result = engine.getSuggestions(tokens, 3);
      expect(result.context.type).toBe('FIELD_NAME');
      expect(result.suggestions.some(s => s.text.endsWith(':'))).toBe(true);
    });

    describe('showFieldSuggestions', () => {
      it('includes field suggestions below value suggestions when enabled', () => {
        const result = getWithDefault('', 'status', true);
        expect(result.context.type).toBe('FIELD_VALUE');
        // Should contain both value-type suggestions and field suggestions (ending with ':')
        const fieldSuggs = result.suggestions.filter(s => s.text.endsWith(':'));
        expect(fieldSuggs.length).toBeGreaterThan(0);
      });

      it('does not include field suggestions when disabled (default)', () => {
        const result = getWithDefault('', 'status', false);
        const fieldSuggs = result.suggestions.filter(s => s.text.endsWith(':'));
        expect(fieldSuggs.length).toBe(0);
      });

      it('filters field suggestions by partial', () => {
        const result = getWithDefault('pr', 'status', true);
        const fieldSuggs = result.suggestions.filter(s => s.text.endsWith(':'));
        // 'pr' should match 'price:'
        expect(fieldSuggs.some(s => s.text === 'price:')).toBe(true);
        // Should not include non-matching fields
        expect(fieldSuggs.every(s => s.label.toLowerCase().includes('pr') || s.text.toLowerCase().includes('pr'))).toBe(true);
      });
    });
  });
});

describe('bare wildcard words', () => {
  // Regression: `asdfasdf*|` read as an empty position and offered every field
  it('offers nothing for a bare wildcard word', () => {
    expect(suggestionTexts('asdfasdf*')).toEqual([]);
    expect(suggestionTexts('sta*')).toEqual([]);
    expect(suggestionTexts('*asdf')).toEqual([]);
  });

  it('with a default field, is that field\'s value context with the wildcard as the partial', () => {
    const engine = new AutocompleteEngine(FIELDS, [], [], 10);
    engine.setDefaultField({ name: 'status', showFieldSuggestions: false });
    const result = engine.getSuggestions(new Lexer('asdfasdf*').tokenize(), 9);
    expect(result.context).toMatchObject({ type: 'FIELD_VALUE', fieldName: 'status', partial: 'asdfasdf*' });
    expect(result.suggestions.filter(s => s.type !== 'hint')).toEqual([]);
  });
});

describe('dropdown.filterFields (custom field matching)', () => {
  const PEOPLE: FieldConfig[] = [
    { name: 'firstName', type: 'string' },
    { name: 'lastName', type: 'string' },
    { name: 'phone', type: 'string', label: 'Phone number' },
    { name: 'secret', type: 'string', hide: true },
  ];
  const isSubsequence = (needle: string, hay: string) => {
    let i = 0;
    for (const ch of hay.toLowerCase()) if (ch === needle[i]) i++;
    return i === needle.length;
  };
  function engineWith(filter?: (fields: FieldConfig[], partial: string) => FieldConfig[], max = 10) {
    const engine = new AutocompleteEngine(PEOPLE, [], [], max);
    engine.setFilterFields(filter);
    return engine;
  }
  const texts = (engine: AutocompleteEngine, input: string) =>
    engine.getSuggestions(new Lexer(input).tokenize(), input.length).suggestions.map(s => s.text);

  it('replaces the built-in matching and keeps the returned order', () => {
    const engine = engineWith((fields, partial) => fields.filter(f => isSubsequence(partial.toLowerCase(), f.name)).reverse());
    expect(texts(engine, 'fn')).toEqual(['firstName:']);
    expect(texts(engine, 'ne')).toEqual(['phone:', 'lastName:', 'firstName:']);
    expect(texts(engineWith(), 'fn')).toEqual([]); // default: no prefix/substring match
  });

  it('receives only visible fields, and the raw partial', () => {
    const seen: { names: string[]; partial: string }[] = [];
    const engine = engineWith((fields, partial) => { seen.push({ names: fields.map(f => f.name), partial }); return fields; });
    texts(engine, 'Fi');
    expect(seen).toEqual([{ names: ['firstName', 'lastName', 'phone'], partial: 'Fi' }]);
  });

  it('is called with an empty partial at an empty position', () => {
    const partials: string[] = [];
    const engine = engineWith((fields, partial) => { partials.push(partial); return fields.slice(0, 1); });
    expect(texts(engine, '')).toEqual(['firstName:']);
    expect(partials).toEqual(['']);
  });

  it('maxSuggestions applies after the function', () => {
    const engine = engineWith(fields => fields, 2);
    expect(texts(engine, '')).toEqual(['firstName:', 'lastName:']);
  });

  it('composes with defaultFilterFields as a fallback', () => {
    const engine = engineWith((fields, partial) => {
      const base = defaultFilterFields(fields, partial);
      return [...base, ...fields.filter(f => !base.includes(f) && isSubsequence(partial.toLowerCase(), f.name))];
    });
    expect(texts(engine, 'la')).toEqual(['lastName:']);
    expect(texts(engine, 'ln')).toEqual(['lastName:']);
  });

  it('does not affect value, operator, or default-field value suggestions', () => {
    const engine = engineWith(() => []);
    expect(texts(engine, 'firstName:a ')).toContain('AND ');
    engine.setDefaultField({ name: 'firstName', showFieldSuggestions: true });
    const withDefault = engine.getSuggestions(new Lexer('x').tokenize(), 1);
    expect(withDefault.context).toMatchObject({ type: 'FIELD_VALUE', fieldName: 'firstName' });
    expect(withDefault.suggestions.filter(s => s.type !== 'hint')).toEqual([]); // field list emptied by the filter
  });
});

describe('defaultFilterFields', () => {
  const FIELDS2: FieldConfig[] = [
    { name: 'status', type: 'string' },
    { name: 'contact', type: 'string', label: 'Status contact', aliases: ['cstat'] },
    { name: 'last_status', type: 'string' },
  ];

  it('ranks name prefix, then label/alias prefix, then substrings; drops non-matches', () => {
    expect(defaultFilterFields(FIELDS2, 'stat').map(f => f.name)).toEqual(['status', 'contact', 'last_status']);
    expect(defaultFilterFields(FIELDS2, 'cst').map(f => f.name)).toEqual(['contact']);
    expect(defaultFilterFields(FIELDS2, 'zzz')).toEqual([]);
  });

  it('keeps every field for an empty partial', () => {
    expect(defaultFilterFields(FIELDS2, '')).toHaveLength(3);
  });
});

describe('ignorePartial', () => {
  const suggest = (input: string, offset: number, options?: { ignorePartial?: boolean }) => {
    const engine = new AutocompleteEngine(FIELDS, SAVED_SEARCHES, HISTORY, 10, { showSavedSearchHint: true, showHistoryHint: true });
    return engine.getSuggestions(new Lexer(input, ALL_FEATURES).tokenize(), offset, options);
  };

  it('offers every value for the token and keeps the token as the replacement range', () => {
    const filtered = suggest('is_vip:true', 7);
    expect(filtered.suggestions.map(s => s.text)).toEqual(['true']);
    const all = suggest('is_vip:true', 7, { ignorePartial: true });
    expect(all.suggestions.map(s => s.text)).toEqual(['true', 'false']);
    expect(all.context.partial).toBe('');
    expect(all.context.token?.value).toBe('true');
    expect(all.suggestions.map(s => [s.replaceStart, s.replaceEnd])).toEqual([[7, 11], [7, 11]]);
    expect(all.suggestions.map(s => s.matchPartial)).toEqual(['', '']);
  });

  it('offers every field for a bare word', () => {
    expect(suggest('stat', 2).suggestions.map(s => s.text)).toEqual(['status:']);
    const all = suggest('stat', 2, { ignorePartial: true });
    const fields = all.suggestions.filter(s => s.text.endsWith(':'));
    expect(fields).toHaveLength(FIELDS.length);
    expect(fields.every(s => s.replaceStart === 0 && s.replaceEnd === 4)).toBe(true);
  });

  it('changes nothing where there is no token', () => {
    const a = suggest('is_vip:', 7);
    const b = suggest('is_vip:', 7, { ignorePartial: true });
    expect(b).toEqual(a);
  });
});
