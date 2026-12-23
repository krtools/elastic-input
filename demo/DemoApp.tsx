import * as React from 'react';
import { useMediaQuery } from './useMediaQuery';
import { ElasticInput } from '../src/components/ElasticInput';
import { ASTNode } from '../src/parser/ast';
import { CursorContext } from '../src/parser/Parser';
import { ValidationError } from '../src/validation/Validator';
import { ElasticInputAPI, FieldConfig, SuggestionItem, TabContext, TabActionResult } from '../src/types';
import { DEFAULT_COLORS, DARK_COLORS } from '../src/constants';
import {
  CRM_FIELDS, LOG_FIELDS, ECOMMERCE_FIELDS,
  mockFetchSuggestions, mockFetchSavedSearches, mockFetchHistory,
  demoValidateValue,
} from './DemoConfig';
import { formatQuery } from '../src/utils/formatQuery';
import { lightTheme, darkTheme, getAppStyles, ThemeColors } from './styles';
import { ColorConfig } from '../src/types';

type TabId = 'crm' | 'logs' | 'ecommerce' | 'spreadsheet';

interface TabConfig {
  id: TabId;
  label: string;
  fields: FieldConfig[];
  placeholder: string;
}

const TABS: TabConfig[] = [
  { id: 'crm', label: 'CRM Search', fields: CRM_FIELDS, placeholder: 'Search contacts... e.g. status:active AND deal_value:>5000' },
  { id: 'logs', label: 'Log Explorer', fields: LOG_FIELDS, placeholder: 'Search logs... e.g. level:ERROR AND service:api-gateway' },
  { id: 'ecommerce', label: 'E-Commerce', fields: ECOMMERCE_FIELDS, placeholder: 'Search products... e.g. category:electronics AND price:<100' },
  { id: 'spreadsheet', label: 'Spreadsheet', fields: CRM_FIELDS, placeholder: '' },
];

// --- Example queries per tab ---

interface ExampleQuery { label: string; query: string; desc: string }

// Generate a large query to demonstrate plain mode
function generateLargeQuery(): string {
  const statuses = ['active', 'lead', 'prospect', 'churned', 'inactive'];
  const tags = ['enterprise', 'smb', 'startup', 'partner', 'trial', 'premium'];
  const lines: string[] = [];
  for (let i = 0; i < 40; i++) {
    const status = statuses[i % statuses.length];
    const tag = tags[i % tags.length];
    const value = (i + 1) * 1000;
    lines.push(`(status:${status} AND tags:${tag} AND deal_value:>${value})`);
  }
  return lines.join('\nOR ');
}

const EXAMPLE_QUERIES: Record<TabId, ExampleQuery[]> = {
  crm: [
    { label: 'status:active AND deal_value:>5000',
      query: 'status:active AND deal_value:>5000',
      desc: 'Field values with comparison operator' },
    { label: 'Multiline boolean',
      query: '(status:active OR status:lead)\nAND deal_value:[1000 TO 50000]\nAND created:>now-90d',
      desc: 'Multiline query with range and relative date' },
    { label: 'Wildcards + boost',
      query: 'name:John* OR (tags:enterprise AND company:Acme*)^2',
      desc: 'Wildcards, grouping, and boost syntax' },
    { label: 'Leading wildcard (warning)',
      query: '*corp AND status:active',
      desc: 'Leading wildcard triggers a slow-query warning' },
    { label: 'Bad email (warning)',
      query: 'email:john.doe AND status:active',
      desc: 'Email without @ triggers a format warning' },
    { label: 'Errors: unknown + type',
      query: 'status:active AND region:west AND deal_value:abc',
      desc: 'Unknown field "region" and non-numeric deal_value' },
    { label: 'Fuzzy + phrase',
      query: '"enterprise deal" AND name:Jhon~2 AND is_vip:true',
      desc: 'Exact phrase, fuzzy match, and boolean field' },
    { label: 'Saved search + NOT',
      query: '#vip-active AND NOT tags:churned',
      desc: 'Saved search reference with NOT operator' },
    { label: 'Complex multiline',
      query: '(\n  (status:active AND deal_value:>10000)\n  OR (status:lead AND tags:enterprise)\n)\nAND created:[2024-01-01 TO 2024-12-31]\nAND NOT company:"Umbrella Corp"',
      desc: 'Nested groups, ranges, NOT, and quoted phrase on multiple lines' },
    { label: 'Regex',
      query: 'name:/[Jj]oh?n(athan)?/ AND status:(active OR lead)',
      desc: 'Regex pattern with field group' },
    { label: 'Age validation',
      query: 'age:abc AND status:active',
      desc: 'Invalid age format triggers custom validation' },
    { label: 'Plain mode (large query)',
      query: generateLargeQuery(),
      desc: 'Exceeds plainModeLength — highlighting and autocomplete disabled' },
  ],
  logs: [
    { label: 'level:ERROR AND service:api-gateway',
      query: 'level:ERROR AND service:api-gateway',
      desc: 'Basic field value filtering' },
    { label: 'Multiline log search',
      query: '(level:ERROR OR level:FATAL)\nAND service:(api-gateway OR auth-service)\nAND timestamp:>now-1h',
      desc: 'Multi-service error search with recency filter' },
    { label: 'Status codes + duration',
      query: 'status_code:[500 TO 599] AND duration_ms:>2000',
      desc: 'Range for 5xx errors with slow response filter' },
    { label: 'IP + wildcard',
      query: 'ip:192.168.* AND level:WARN AND NOT service:notification-service',
      desc: 'IP wildcard with NOT exclusion' },
    { label: 'Errors: bad IP + type',
      query: 'ip:not-an-ip AND status_code:fast AND fakefield:x',
      desc: 'Invalid IP, non-numeric status_code, unknown field' },
    { label: 'Regex request ID',
      query: 'request_id:/req-[a-f0-9]{8}/ AND level:ERROR',
      desc: 'Regex pattern matching request IDs' },
    { label: 'Complex multiline',
      query: '(\n  level:(ERROR OR FATAL)\n  AND status_code:>=500\n  AND duration_ms:>1000\n)\nOR (\n  message:"connection refused"\n  AND service:payment-service\n)\nAND timestamp:[2024-06-01 TO 2024-06-30]',
      desc: 'Complex OR of two condition groups with date range' },
    { label: 'Leading wildcard (warning)',
      query: '*timeout* AND level:ERROR',
      desc: 'Leading wildcard triggers slow-query warning' },
  ],
  ecommerce: [
    { label: 'category:electronics AND price:<100',
      query: 'category:electronics AND price:<100',
      desc: 'Category filter with price comparison' },
    { label: 'Multiline product search',
      query: 'category:(electronics OR books)\nAND price:[10 TO 200]\nAND in_stock:true\nAND rating:>=4',
      desc: 'Multi-category with price range and availability' },
    { label: 'Boost + fuzzy',
      query: '(category:electronics)^3 OR product:headphone~ AND in_stock:true',
      desc: 'Category boost with fuzzy product match' },
    { label: 'Errors: bad rating + unknown',
      query: 'rating:99 AND color:red AND price:cheap',
      desc: 'Rating out of range, unknown field, non-numeric price' },
    { label: 'Regex SKU',
      query: 'sku:/[A-Z]{3}-\\d{4}/ AND in_stock:true',
      desc: 'Regex SKU pattern with availability filter' },
    { label: 'Wildcard brand',
      query: 'brand:Sam* AND price:[100 TO 500] AND NOT category:clothing',
      desc: 'Brand wildcard with range and NOT' },
    { label: 'Complex multiline',
      query: '(\n  (category:electronics AND price:<500 AND rating:>=4)\n  OR (category:books AND price:<30)\n)\nAND in_stock:true\nAND added_date:>now-30d\nAND NOT product:"refurbished"',
      desc: 'Nested OR groups with date, NOT, and phrase exclusion' },
    { label: 'Leading wildcard (warning)',
      query: '*phone* AND category:electronics',
      desc: 'Leading wildcard triggers slow-query warning' },
  ],
  spreadsheet: [],
};

// --- Options panel helpers ---

function OptionToggle({ label, checked, onChange, theme }: {
  label: string; checked: boolean; onChange: (v: boolean) => void; theme: ThemeColors;
}) {
  return (
    <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', color: theme.text }}>
      <input type="checkbox" checked={checked} onChange={e => onChange(e.currentTarget.checked)} />
      {label}
    </label>
  );
}

/** An example for `boxes.toSimple` / `boxes.toEditor`: the word `active` in one mode is `inactive` in the other. */
const swapActive = (query: string): string => query.replace(/\b(?:in)?active\b/g, w => (w === 'active' ? 'inactive' : 'active'));

function OptionSelect<T extends string | number>({ label, value, options, onChange, theme }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; theme: ThemeColors;
}) {
  return (
    <label style={{ display: 'contents', fontSize: '13px', color: theme.text }}>
      <span style={{ whiteSpace: 'nowrap' }}>{label}</span>
      <select
        style={{
          minWidth: 0,
          padding: '3px 6px',
          border: `1px solid ${theme.border}`,
          borderRadius: '4px',
          backgroundColor: theme.surface,
          color: theme.text,
          fontSize: '12px',
          cursor: 'pointer',
        }}
        value={value}
        onChange={e => {
          const raw = e.target.value;
          onChange((typeof value === 'number' ? Number(raw) : raw) as T);
        }}
      >
        {options.map(o => <option key={String(o.value)} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

function OptionNumber({ label, value, onChange, min, max, theme }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; theme: ThemeColors;
}) {
  return (
    <label style={{ display: 'contents', fontSize: '13px', color: theme.text }}>
      <span style={{ whiteSpace: 'nowrap' }}>{label}</span>
      <input
        type="number"
        style={{
          justifySelf: 'start',
          width: '72px',
          padding: '3px 6px',
          border: `1px solid ${theme.border}`,
          borderRadius: '4px',
          backgroundColor: theme.surface,
          color: theme.text,
          fontSize: '12px',
        }}
        value={value}
        min={min}
        max={max}
        onChange={e => {
          const n = parseInt(e.target.value, 10);
          if (!isNaN(n)) onChange(n);
        }}
      />
    </label>
  );
}

function OptionColor({ label, value, onChange, theme }: {
  label: string; value: string; onChange: (v: string) => void; theme: ThemeColors;
}) {
  return (
    <label style={{ display: 'contents', fontSize: '13px', color: theme.text }}>
      <span>{label}</span>
      <input
        type="color"
        value={value}
        onChange={e => onChange(e.target.value)}
        style={{ justifySelf: 'start', alignSelf: 'center', width: '28px', height: '22px', padding: 0, border: `1px solid ${theme.border}`, borderRadius: '3px', cursor: 'pointer', backgroundColor: 'transparent' }}
      />
    </label>
  );
}

function OptionGroup({ label, children, theme }: { label: string; children: React.ReactNode; theme: ThemeColors }) {
  return (
    <div style={{ marginBottom: '16px' }}>
      <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.06em', color: theme.text, paddingBottom: '5px', marginBottom: '8px', borderBottom: `1px solid ${theme.border}` }}>
        {label}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', columnGap: '10px', rowGap: '7px', alignItems: 'baseline' }}>
        {children}
      </div>
    </div>
  );
}

// --- Spreadsheet demo ---

interface SpreadsheetColumn {
  field: string;
  label: string;
  type: 'string' | 'number' | 'date';
}

const SPREADSHEET_COLUMNS: SpreadsheetColumn[] = [
  { field: 'status', label: 'Status', type: 'string' },
  { field: 'deal_value', label: 'Deal Value', type: 'number' },
  { field: 'created', label: 'Created', type: 'date' },
];

const SPREADSHEET_ROWS = 3;

function SpreadsheetDemo({ theme, colors }: { theme: ThemeColors; colors: ColorConfig }) {
  const [cells, setCells] = React.useState<string[][]>(
    () => Array.from({ length: SPREADSHEET_ROWS }, () => SPREADSHEET_COLUMNS.map(() => ''))
  );

  const handleCellChange = React.useCallback((row: number, col: number, value: string) => {
    setCells(prev => {
      const next = prev.map(r => [...r]);
      next[row][col] = value;
      return next;
    });
  }, []);

  const headerStyle: React.CSSProperties = {
    padding: '8px 12px',
    fontSize: '12px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    color: theme.textSecondary,
    backgroundColor: theme.surface,
    borderBottom: `2px solid ${theme.border}`,
    textAlign: 'left',
  };

  const cellStyle: React.CSSProperties = {
    padding: '4px',
    borderBottom: `1px solid ${theme.border}`,
    borderRight: `1px solid ${theme.border}`,
    verticalAlign: 'top',
  };

  const rowNumStyle: React.CSSProperties = {
    ...cellStyle,
    width: '36px',
    textAlign: 'center',
    fontSize: '12px',
    color: theme.textSecondary,
    backgroundColor: theme.surface,
    fontFamily: 'monospace',
    verticalAlign: 'middle',
  };

  return (
    <div style={{ marginTop: '16px' }}>
      <div style={{
        marginBottom: '16px',
        padding: '12px 16px',
        borderRadius: '8px',
        backgroundColor: theme.surface,
        border: `1px solid ${theme.border}`,
        fontSize: '13px',
        lineHeight: 1.6,
        color: theme.textSecondary,
      }}>
        Each cell is an <code style={{ backgroundColor: theme.codeBg, padding: '1px 5px', borderRadius: '3px', fontSize: '12px' }}>ElasticInput</code> with{' '}
        <code style={{ backgroundColor: theme.codeBg, padding: '1px 5px', borderRadius: '3px', fontSize: '12px' }}>defaultField</code> set to the column.
        Bare terms autocomplete as values of that field — the Status column shows value suggestions,
        Deal Value validates as a number, and Created opens a date picker.
        You can still type <code style={{ backgroundColor: theme.codeBg, padding: '1px 5px', borderRadius: '3px', fontSize: '12px' }}>field:value</code> to override.
      </div>

      <div style={{
        border: `1px solid ${theme.border}`,
        borderRadius: '8px',
        overflow: 'hidden',
      }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          <thead>
            <tr>
              <th style={{ ...headerStyle, width: '36px', borderRight: `1px solid ${theme.border}` }}>#</th>
              {SPREADSHEET_COLUMNS.map((col, i) => (
                <th key={col.field} style={{
                  ...headerStyle,
                  borderRight: i < SPREADSHEET_COLUMNS.length - 1 ? `1px solid ${theme.border}` : undefined,
                }}>
                  {col.label}
                  <span style={{ fontWeight: 400, opacity: 0.6, marginLeft: '6px', textTransform: 'none', letterSpacing: 0 }}>
                    ({col.type})
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: SPREADSHEET_ROWS }, (_, row) => (
              <tr key={row}>
                <td style={rowNumStyle}>{row + 1}</td>
                {SPREADSHEET_COLUMNS.map((col, colIdx) => (
                  <td key={col.field} style={{
                    ...cellStyle,
                    borderRight: colIdx < SPREADSHEET_COLUMNS.length - 1 ? `1px solid ${theme.border}` : undefined,
                  }}>
                    <ElasticInput
                      fields={CRM_FIELDS}
                      defaultField={col.field}
                      colors={colors}
                      styles={{
                        fontSize: '13px',
                        lineHeight: '1.4',
                        inputMinHeight: '28px',
                        inputPadding: '4px 8px',
                        inputBorderWidth: '0px',
                        inputBorderRadius: '0px',
                        inputFocusBorderColor: theme.accent,
                        inputFocusShadow: `inset 0 0 0 1px ${theme.accent}`,
                        dropdownMinWidth: '180px',
                        dropdownMaxWidth: '300px',
                      }}
                      value={cells[row][colIdx]}
                      onChange={(q) => handleCellChange(row, colIdx, q)}
                      fetchSuggestions={mockFetchSuggestions}
                      validateValue={demoValidateValue}
                      features={{ multiline: false }}
                      trailingSpaceOnAccept={false}
                      dropdown={{
                        showOperators: false,
                        open: 'input',
                        onNavigation: false,
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{
        marginTop: '12px',
        padding: '10px 16px',
        borderRadius: '8px',
        backgroundColor: theme.surface,
        border: `1px solid ${theme.border}`,
        fontSize: '12px',
        fontFamily: 'monospace',
        color: theme.textSecondary,
        lineHeight: 1.8,
      }}>
        <div style={{ fontWeight: 600, marginBottom: '4px', fontSize: '13px', color: theme.text }}>Cell Values</div>
        {cells.map((row, r) => (
          <div key={r}>
            Row {r + 1}:{' '}
            {SPREADSHEET_COLUMNS.map((col, c) => (
              <span key={col.field}>
                <span style={{ color: theme.accent }}>{col.field}</span>
                {':'}
                <span style={{ color: theme.text }}>{row[c] || '(empty)'}</span>
                {c < SPREADSHEET_COLUMNS.length - 1 ? '  |  ' : ''}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// --- Main component ---

export function DemoApp() {
  const [isDark, setIsDark] = React.useState(false);
  // URL hash presets for device checks: #placement=middle|bottom pushes the
  // input down the page (keyboard overlap); #presentation=sheet|floating
  const hashParams = React.useMemo(() => new URLSearchParams(window.location.hash.replace(/^#/, '')), []);
  const placement = hashParams.get('placement');
  const [activeTab, setActiveTab] = React.useState<TabId>('crm');
  const [showInspector, setShowInspector] = React.useState(false);
  // Below 900px the options panel is a full-screen drawer instead of a column
  const narrow = useMediaQuery('(max-width: 900px)');
  const phone = useMediaQuery('(max-width: 600px)');
  const [showOptions, setShowOptions] = React.useState(() => !window.matchMedia('(max-width: 900px)').matches);
  const [lastQuery, setLastQuery] = React.useState('');
  const [lastAST, setLastAST] = React.useState<ASTNode | null>(null);
  const [searchResult, setSearchResult] = React.useState('');
  const [validationErrors, setValidationErrors] = React.useState<ValidationError[]>([]);

  // Dropdown options
  const [dropdownOpen, setDropdownOpen] = React.useState<'always' | 'never' | 'manual' | 'input'>('input');
  const [presentation, setPresentation] = React.useState<'auto' | 'floating' | 'sheet'>(() => {
    const p = hashParams.get('presentation');
    return p === 'sheet' || p === 'floating' ? p : 'auto';
  });
  const [barPlacement, setBarPlacement] = React.useState<'floating' | 'inline'>(() => (hashParams.get('barPlacement') === 'inline' ? 'inline' : 'floating'));
  const [dropdownAlignToInput, setDropdownAlignToInput] = React.useState(false);
  const [showDropdownHeaders, setShowDropdownHeaders] = React.useState(false);
  const [showOperators, setShowOperators] = React.useState(false);
  const [navTrigger, setNavTrigger] = React.useState(true);
  const [navDelay, setNavDelay] = React.useState(0);

  // Feature options
  const [multiline, setMultiline] = React.useState(true);
  const [inputMaxHeight, setInputMaxHeight] = React.useState<'none' | '80px' | '160px'>(() => {
    const h = hashParams.get('maxHeight');
    return h === '80px' || h === '160px' ? h : 'none';
  });
  const [collapseOnBlur, setCollapseOnBlur] = React.useState(false);
  const [embeddedSearchButton, setEmbeddedSearchButton] = React.useState(false);
  const [smartSelectAll, setSmartSelectAll] = React.useState(true);
  const [expandSelection, setExpandSelection] = React.useState(true);
  const [wildcardWrap, setWildcardWrap] = React.useState(true);
  const [savedSearchesEnabled, setSavedSearchesEnabled] = React.useState(true);
  const [historySearchEnabled, setHistorySearchEnabled] = React.useState(true);
  const [clauseNavigation, setClauseNavigation] = React.useState(true);
  const [valueNav, setValueNav] = React.useState<'off' | 'value' | 'whole' | 'terms'>('value');
  const [valueNavEnd, setValueNavEnd] = React.useState(false);
  const [selectAllOnTabFocus, setSelectAllOnTabFocus] = React.useState(false);
  const [simpleMode, setSimpleMode] = React.useState(() => new URLSearchParams(window.location.hash.replace(/^#/, '')).get('mode') === 'simple');
  const [tabOnText, setTabOnText] = React.useState<'box' | 'field'>('box');
  const [rewriteOnSwitch, setRewriteOnSwitch] = React.useState(false);

  // Selection options
  const [autoSelect, setAutoSelect] = React.useState<'partial' | 'always' | 'input' | 'never'>('partial');
  const [homeEndMode, setHomeEndMode] = React.useState<'off' | 'always' | 'once'>('off');
  const homeEndKeys = homeEndMode === 'always' ? true : homeEndMode === 'once' ? 'once' as const : false;

  // Hint options
  const [showSavedSearchHint, setShowSavedSearchHint] = React.useState(true);
  const [showHistoryHint, setShowHistoryHint] = React.useState(true);

  // Limit options
  const [maxSuggestions, setMaxSuggestions] = React.useState(8);
  const [suggestDebounceMs, setSuggestDebounceMs] = React.useState(200);
  const [loadingDelay, setLoadingDelay] = React.useState(150);

  // Value type colors
  const [vtString, setVtString] = React.useState(isDark ? '#a5d6ff' : '#0550ae');
  const [vtNumber, setVtNumber] = React.useState(isDark ? '#79c0ff' : '#0a3069');
  const [vtDate, setVtDate] = React.useState(isDark ? '#d2a8ff' : '#8250df');
  const [vtBoolean, setVtBoolean] = React.useState(isDark ? '#ff7b72' : '#cf222e');
  const [vtIp, setVtIp] = React.useState(isDark ? '#7ee787' : '#116329');
  const [highlightActiveClause, setHighlightActiveClause] = React.useState(false);

  // No-results message
  const [showNoResults, setShowNoResults] = React.useState(false);

  // Type badge mode: 'default' | 'hidden' | 'custom'
  const [typeBadgeMode, setTypeBadgeMode] = React.useState<'default' | 'hidden' | 'custom'>('default');

  // Tab override
  const [useOnTab, setUseOnTab] = React.useState(false);
  const [tabActions, setTabActions] = React.useState<{ accept: boolean; blur: boolean; submit: boolean }>({ accept: true, blur: false, submit: false });

  // Controlled value for reactivity testing
  const [controlledValue, setControlledValue] = React.useState('');

  const inputApiRef = React.useRef<ElasticInputAPI | null>(null);
  (window as unknown as { elasticInput: React.RefObject<ElasticInputAPI | null> }).elasticInput = inputApiRef;

  const theme = isDark ? darkTheme : lightTheme;
  // Stable identity: ColorConfig is a dependency of ElasticInput's internal
  // effects — a fresh object every render forces per-keystroke re-highlighting.
  const colors = React.useMemo(() => ({
    ...(isDark ? DARK_COLORS : DEFAULT_COLORS),
    valueTypes: { string: vtString, number: vtNumber, date: vtDate, boolean: vtBoolean, ip: vtIp },
  }), [isDark, vtString, vtNumber, vtDate, vtBoolean, vtIp]);
  const styles = getAppStyles(theme);
  const tab = TABS.find(t => t.id === activeTab) || TABS[0];

  const handleSearch = React.useCallback((query: string, ast: ASTNode | null) => {
    setSearchResult(query ? `Searching: ${query}` : '');
    setLastQuery(query);
    setLastAST(ast);
  }, []);

  const handleChange = React.useCallback((query: string, ast: ASTNode | null) => {
    setLastQuery(query);
    setLastAST(ast);
    setControlledValue(query);
  }, []);

  const handleTab = React.useCallback((ctx: TabContext): TabActionResult => {
    if (ctx.suggestion) return { accept: true };
    return { accept: tabActions.accept, blur: tabActions.blur, submit: tabActions.submit };
  }, [tabActions]);

  const renderDropdownHeader = React.useCallback((ctx: CursorContext) => {
    switch (ctx.type) {
      case 'FIELD_NAME': return 'Filter by field';
      case 'FIELD_VALUE': return ctx.fieldName ? `Values for ${ctx.fieldName}` : 'Enter a value';
      case 'OPERATOR': return 'Operators & fields';
      case 'SAVED_SEARCH': return 'Insert saved search';
      case 'HISTORY_REF': return 'Insert query from history';
      default: return null;
    }
  }, []);

  const renderFieldHint = React.useCallback((field: FieldConfig, partial: string) => {
    if (field.name === 'age') {
      return React.createElement('div', { style: { padding: '4px 0' } },
        React.createElement('div', { style: { fontWeight: 700, fontSize: '14px', marginBottom: '4px' } }, 'Entering Ages'),
        React.createElement('div', { style: { fontSize: '12px', lineHeight: 1.5, opacity: 0.85 } },
          'Ages are date-of-birth queries where the value represents years since today. ',
          'Enter a single age (e.g. 30) or a range like 21-26 to match contacts whose age falls within that span.',
        ),
      );
    }
    if (field.name === 'phone') {
      const isValid = !partial || /^[\d\-\+\(\)\s]+$/.test(partial);
      return React.createElement('div', { style: { padding: '4px 0' } },
        !isValid && React.createElement('div', { style: { color: '#e5534b', fontSize: '12px', marginBottom: '4px' } },
          '\u26A0 Only digits, spaces, +, -, (, ) are allowed',
        ),
        React.createElement('div', { style: { fontSize: '12px', lineHeight: 1.5, opacity: 0.85 } },
          'Enter a phone number — e.g. +1 (555) 123-4567, 555-0100, or 15551234567',
        ),
      );
    }
    if (field.name === 'segment') {
      const segments = [
        'enterprise-annual', 'mid-market-growth', 'smb-starter',
        'new-lead-inbound', 'sales-qualified', 'demo-scheduled',
        'partner-referral', 'outbound-cold', 'marketing-qualified',
        'high-value-renewal', 'at-risk-churn', 'expansion-ready',
        'onboarding-active', 'trial-converted', 'self-serve-free',
      ];
      return React.createElement('div', { style: { padding: '4px 0' } },
        React.createElement('div', { style: { fontWeight: 700, fontSize: '13px', marginBottom: '6px' } }, 'Segments'),
        React.createElement('div', {
          style: { display: 'grid', gridTemplateColumns: 'repeat(3, auto)', gap: '4px 12px', fontSize: '12px' },
        },
          ...segments.map(s =>
            React.createElement('div', {
              key: s,
              style: { opacity: 0.85, whiteSpace: 'nowrap' },
            }, s)
          ),
        ),
      );
    }
    return null;
  }, []);

  const renderNoResults = React.useCallback((ctx: { cursorContext: { type: string; fieldName?: string; partial: string }; partial: string }) => {
    if (ctx.cursorContext.type === 'FIELD_VALUE' && ctx.cursorContext.fieldName) {
      // Freeform fields — fall back to the hint instead of "no results"
      const freeform = ['name', 'company', 'message', 'product', 'brand', 'request_id'];
      if (freeform.includes(ctx.cursorContext.fieldName)) return null;
      return React.createElement('span', { style: { fontStyle: 'italic', fontSize: '13px' } },
        `No values matching "${ctx.partial}" for ${ctx.cursorContext.fieldName}`
      );
    }
    if (ctx.cursorContext.type === 'FIELD_NAME' && ctx.partial) {
      return React.createElement('span', { style: { fontStyle: 'italic', fontSize: '13px' } },
        `No fields matching "${ctx.partial}"`
      );
    }
    return null;
  }, []);

  const switchTab = React.useCallback((id: TabId) => {
    setActiveTab(id);
    setLastQuery('');
    setLastAST(null);
    setSearchResult('');
    setControlledValue('');
  }, []);

  const panelStyle: React.CSSProperties = narrow
    ? { padding: '14px 16px 32px' }
    : {
      width: '264px',
      flexShrink: 0,
      backgroundColor: theme.surface,
      border: `1px solid ${theme.border}`,
      borderRadius: '8px',
      padding: '12px 14px 14px',
      alignSelf: 'flex-start',
      position: 'sticky',
      top: '16px',
    };
  // Drawer chrome for the options panel on narrow screens
  const drawerStyle: React.CSSProperties = {
    position: 'fixed',
    inset: 0,
    zIndex: 1000,
    overflowY: 'auto',
    backgroundColor: theme.surface,
    color: theme.text,
  };
  const drawerBarStyle: React.CSSProperties = {
    position: 'sticky',
    top: 0,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '12px 16px',
    borderBottom: `1px solid ${theme.border}`,
    backgroundColor: theme.surface,
    fontWeight: 600,
  };

  return (
    <div style={styles.app}>
      {/* Header */}
      <div style={{ ...styles.header, padding: phone ? '16px' : styles.header.padding }}>
        <div>
          <div style={styles.title}>Elastic Input</div>
          <div style={styles.subtitle}>
            Syntax-aware smart autocomplete input for Elastic query syntax
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            style={styles.themeToggle}
            onClick={() => setShowOptions(s => !s)}
          >
            {showOptions ? 'Hide Options' : 'Show Options'}
          </button>
          <button
            style={styles.themeToggle}
            onClick={() => {
              setIsDark(d => {
                const dark = !d;
                setVtString(dark ? '#a5d6ff' : '#0550ae');
                setVtNumber(dark ? '#79c0ff' : '#0a3069');
                setVtDate(dark ? '#d2a8ff' : '#8250df');
                setVtBoolean(dark ? '#ff7b72' : '#cf222e');
                setVtIp(dark ? '#7ee787' : '#116329');
                return dark;
              });
            }}
          >
            {isDark ? 'Light Mode' : 'Dark Mode'}
          </button>
        </div>
      </div>

      {/* Main content — two-column when options visible */}
      <div style={{ maxWidth: '1140px', margin: '0 auto', padding: phone ? '16px' : '32px 24px', display: 'flex', gap: '24px' }}>
        {/* Left: main content */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Tabs */}
          <div style={styles.tabs}>
            {TABS.map(t => (
              <button
                key={t.id}
                style={styles.tab(t.id === activeTab)}
                onClick={() => switchTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === 'spreadsheet' ? (
            <SpreadsheetDemo theme={theme} colors={colors} />
          ) : (
          <React.Fragment>

          {placement === 'middle' || placement === 'bottom' ? (
            <div aria-hidden style={{ height: placement === 'bottom' ? 'calc(100vh - 300px)' : '40vh' }} />
          ) : null}

          {/* Search section */}
          <div style={styles.searchSection}>
            <div style={styles.searchRow}>
              {/* Phones: input on its own row, buttons below */}
              <div style={{ flex: phone ? '1 1 100%' : 1, minWidth: 0 }}>
                <ElasticInput
                  fields={tab.fields}
                  colors={colors}
                  styles={inputMaxHeight === 'none' ? undefined : { inputMaxHeight }}
                  placeholder={tab.placeholder}
                  value={controlledValue}
                  onSearch={handleSearch}
                  onChange={handleChange}
                  onValidationChange={setValidationErrors}
                  savedSearches={mockFetchSavedSearches}
                  searchHistory={mockFetchHistory}
                  fetchSuggestions={mockFetchSuggestions}
                  dropdown={{
                    open: dropdownOpen,
                    presentation,
                    barPlacement,
                    alignToInput: dropdownAlignToInput,
                    autoSelect,
                    homeEndKeys,
                    maxSuggestions,
                    suggestDebounceMs,
                    loadingDelay,
                    showSavedSearchHint,
                    showHistoryHint,
                    showOperators,
                    onNavigation: navTrigger,
                    navigationDelay: navDelay,
                    renderFieldHint,
                    renderHeader: showDropdownHeaders ? renderDropdownHeader : undefined,
                    renderNoResults: showNoResults ? renderNoResults : undefined,
                    renderType: typeBadgeMode === 'hidden' ? false
                      : typeBadgeMode === 'custom' ? (type: string, _suggestion: SuggestionItem) => type.charAt(0).toUpperCase()
                      : undefined,
                  }}
                  features={{
                    multiline,
                    smartSelectAll,
                    expandSelection,
                    wildcardWrap,
                    savedSearches: savedSearchesEnabled,
                    historySearch: historySearchEnabled,
                    clauseNavigation,
                    valueNavigation: valueNav === 'off' ? false : { select: valueNav === 'whole' ? 'whole' : 'value', contiguousTerms: valueNav === 'terms', end: valueNavEnd },
                    selectAllOnTabFocus,
                    formatQuery: true,
                  }}
                  mode={simpleMode ? 'simple' : 'editor'}
                  boxes={{ tabOnText, ...(rewriteOnSwitch ? { toSimple: swapActive, toEditor: swapActive } : null) }}
                  validateValue={demoValidateValue}
                  onTab={useOnTab ? handleTab : undefined}
                  inputRef={api => { inputApiRef.current = api; }}
                  plainModeLength={2000}
                  datePresets={[
                    { label: 'Today', value: 'now/d', type: 'single' },
                    { label: 'Yesterday', value: 'now-1d/d', type: 'single' },
                    { label: 'Last 7 days', value: '[now-7d TO now]', type: 'range' },
                    { label: 'Last 30 days', value: '[now-30d TO now]', type: 'range' },
                    { label: 'Last 90 days', value: '[now-90d TO now]', type: 'range' },
                    { label: 'This year', value: '[now/y TO now]', type: 'range' },
                    { label: 'Clear', value: '' },
                  ]}
                  collapseOnBlur={collapseOnBlur}
                  suffix={embeddedSearchButton ? (status => (
                    <button
                      type="button"
                      aria-label="Search"
                      title={status.isValid ? 'Search' : 'Fix validation errors to search'}
                      disabled={!status.value.trim() || !status.isValid}
                      onClick={() => inputApiRef.current?.submit()}
                      style={{
                        width: '28px',
                        height: '28px',
                        display: 'grid',
                        placeItems: 'center',
                        padding: 0,
                        borderRadius: '6px',
                        border: `1px solid ${theme.border}`,
                        backgroundColor: theme.surface,
                        color: theme.textSecondary,
                        cursor: (!status.value.trim() || !status.isValid) ? 'default' : 'pointer',
                        opacity: (!status.value.trim() || !status.isValid) ? 0.4 : 1,
                        transition: 'opacity 0.15s',
                      }}
                    >
                      {status.isLoading ? (
                        <span style={{
                          width: '12px', height: '12px', borderRadius: '50%',
                          border: `2px solid ${theme.textSecondary}`,
                          borderTopColor: 'transparent',
                          display: 'inline-block',
                          animation: 'elastic-input-spin 1s linear infinite',
                        }} />
                      ) : (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                          <circle cx="11" cy="11" r="7" />
                          <path d="m20 20-3.6-3.6" />
                        </svg>
                      )}
                    </button>
                  )) : undefined}
                />
              </div>
              <button
                style={styles.searchButton}
                onClick={() => handleSearch(lastQuery, lastAST)}
              >
                Search
              </button>
              <button
                style={{ ...styles.searchButton, backgroundColor: theme.textSecondary }}
                onClick={() => {
                  const api = inputApiRef.current;
                  if (!api) return;
                  const formatted = formatQuery(api.getValue());
                  api.setValue(formatted);
                  setControlledValue(formatted);
                }}
              >
                Format
              </button>
            </div>
            {searchResult && <div style={styles.queryResult}>{searchResult}</div>}
          </div>

          {/* Validation errors */}
          {validationErrors.length > 0 && (
            <div style={{
              marginBottom: '12px',
              padding: '8px 12px',
              borderRadius: '6px',
              backgroundColor: theme.bg,
              border: `1px solid ${theme.border}`,
              fontSize: '12px',
              lineHeight: 1.6,
            }}>
              <div style={{ fontWeight: 600, marginBottom: '4px', color: theme.text }}>
                Errors ({validationErrors.length})
              </div>
              {validationErrors.map((e, i) => (
                <div
                  key={i}
                  style={{ color: e.severity === 'warning' ? '#d4a72c' : '#cf222e', cursor: 'pointer', borderRadius: '3px', padding: '1px 4px', margin: '0 -4px' }}
                  onClick={() => inputApiRef.current?.setSelection(e.start, e.end)}
                  onMouseEnter={ev => { (ev.currentTarget as HTMLElement).style.backgroundColor = theme.border; }}
                  onMouseLeave={ev => { (ev.currentTarget as HTMLElement).style.backgroundColor = 'transparent'; }}
                >
                  {e.severity === 'warning' ? '\u26a0' : '\u2716'}{' '}
                  <span style={{ color: theme.textSecondary, fontFamily: 'monospace' }}>[{e.start}:{e.end}]</span>{' '}
                  {e.message}
                  {e.field ? <span style={{ color: theme.textSecondary }}> ({e.field})</span> : null}
                </div>
              ))}
            </div>
          )}

          {/* Inspector toggle */}
          <div style={{ marginBottom: '16px' }}>
            <button
              style={styles.inspectorToggle}
              onClick={() => setShowInspector(s => !s)}
            >
              {showInspector ? 'Hide Inspector' : 'Show Token/AST Inspector'}
            </button>
          </div>

          {/* Inspector */}
          {showInspector && (
            <div style={styles.inspector}>
              <div style={{ marginBottom: '8px', fontWeight: 600 }}>Query:</div>
              <div style={{ marginBottom: '12px' }}>{lastQuery || '(empty)'}</div>
              <div style={{ marginBottom: '8px', fontWeight: 600 }}>Validation Errors:</div>
              <div style={{ marginBottom: '12px', color: validationErrors.length > 0 ? '#cf222e' : undefined }}>
                {validationErrors.length > 0
                  ? validationErrors.map((e, i) => (
                      <div key={i}>
                        {`[${e.start}-${e.end}] ${e.message}${e.field ? ` (field: ${e.field})` : ''}`}
                      </div>
                    ))
                  : '(none)'}
              </div>
              <div style={{ marginBottom: '8px', fontWeight: 600 }}>AST:</div>
              <div>{lastAST ? JSON.stringify(lastAST, null, 2) : '(none)'}</div>
            </div>
          )}

          {/* Feature showcase */}
          <div style={styles.featureGrid}>
            {[
              { title: 'Syntax Highlighting', desc: 'Fields, values, operators, and special tokens are color-coded in real time.' },
              { title: 'Smart Autocomplete', desc: 'Context-aware suggestions for field names, enum values, and operators.' },
              { title: 'Date Picker', desc: 'Visual calendar picker with range support for date-type fields.' },
              { title: 'Validation', desc: 'Red squiggly underlines for type mismatches, unknown fields, and custom rules.' },
              { title: 'Saved Searches (#)', desc: 'Type # to quickly access saved search shortcuts.' },
              { title: 'History (!)', desc: 'Type ! to search through previous queries.' },
              { title: 'Boolean Logic', desc: 'AND, OR, NOT operators with implicit AND between terms.' },
              { title: 'Theme Support', desc: 'Fully customizable color scheme with light and dark presets.' },
            ].map((feature, i) => (
              <div key={i} style={styles.featureCard}>
                <div style={styles.featureTitle}>{feature.title}</div>
                <div style={styles.featureDesc}>{feature.desc}</div>
              </div>
            ))}
          </div>

          {/* Example queries */}
          <div style={{ ...styles.card, marginTop: '24px' }}>
            <div style={styles.cardTitle}>Examples</div>
            <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: '6px' }}>
              {(EXAMPLE_QUERIES[activeTab] || []).map((ex, i) => (
                <button
                  key={i}
                  title={ex.desc}
                  onClick={() => { inputApiRef.current?.setValue(ex.query); setControlledValue(ex.query); }}
                  style={{
                    padding: '4px 10px',
                    fontSize: '12px',
                    fontFamily: 'monospace',
                    whiteSpace: 'pre' as const,
                    border: `1px solid ${theme.border}`,
                    borderRadius: '4px',
                    backgroundColor: theme.surface,
                    color: theme.text,
                    cursor: 'pointer',
                  }}
                  onMouseEnter={ev => { (ev.currentTarget as HTMLElement).style.backgroundColor = theme.border; }}
                  onMouseLeave={ev => { (ev.currentTarget as HTMLElement).style.backgroundColor = theme.surface; }}
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>
          </React.Fragment>)}
        </div>

        {/* Right: options panel (a full-screen drawer on narrow screens) */}
        {showOptions && (
          <div style={narrow ? drawerStyle : undefined}>
          {narrow && (
            <div style={drawerBarStyle}>
              <span>Options</span>
              <button
                aria-label="Close options"
                onClick={() => setShowOptions(false)}
                style={{ ...styles.themeToggle, width: '44px', height: '44px', padding: 0, fontSize: '26px', lineHeight: 1 }}
              >
                ×
              </button>
            </div>
          )}
          <div style={panelStyle}>
            <OptionGroup label="props.value" theme={theme}>
              <input
                type="text"
                value={controlledValue}
                onChange={e => setControlledValue(e.target.value)}
                placeholder="(empty)"
                style={{
                  width: '100%',
                  padding: '4px 8px',
                  border: `1px solid ${theme.border}`,
                  borderRadius: '4px',
                  backgroundColor: theme.surface,
                  color: theme.text,
                  fontSize: '12px',
                  fontFamily: 'monospace',
                  boxSizing: 'border-box' as const,
                  gridColumn: '1 / -1',
                }}
              />
              <button
                onClick={() => setControlledValue('')}
                style={{
                  gridColumn: '1 / -1',
                  justifySelf: 'end',
                  padding: '3px 10px',
                  fontSize: '11px',
                  border: `1px solid ${theme.border}`,
                  borderRadius: '4px',
                  backgroundColor: theme.surface,
                  color: theme.text,
                  cursor: 'pointer',
                }}
              >
                Clear
              </button>
            </OptionGroup>

            <OptionGroup label="Dropdown" theme={theme}>
              <OptionSelect
                label="Open"
                value={dropdownOpen}
                options={[
                  { value: 'always', label: 'Always' },
                  { value: 'input', label: 'On Input' },
                  { value: 'never', label: 'Never' },
                  { value: 'manual', label: 'Ctrl+Space' },
                ]}
                onChange={setDropdownOpen}
                theme={theme}
              />
              <OptionSelect
                label="Presentation"
                value={presentation}
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'floating', label: 'Floating' },
                  { value: 'sheet', label: 'Sheet' },
                ]}
                onChange={setPresentation}
                theme={theme}
              />
              <OptionSelect
                label="Bar placement"
                value={barPlacement}
                options={[
                  { value: 'floating', label: 'Floating' },
                  { value: 'inline', label: 'Inline' },
                ]}
                onChange={setBarPlacement}
                theme={theme}
              />
              <OptionToggle label="Full-width align" checked={dropdownAlignToInput} onChange={setDropdownAlignToInput} theme={theme} />
              <OptionToggle label="Section headers" checked={showDropdownHeaders} onChange={setShowDropdownHeaders} theme={theme} />
              <OptionSelect
                label="Type badge"
                value={typeBadgeMode}
                options={[
                  { value: 'default' as const, label: 'Default' },
                  { value: 'hidden' as const, label: 'Hidden' },
                  { value: 'custom' as const, label: 'Initial only' },
                ]}
                onChange={setTypeBadgeMode}
                theme={theme}
              />
              <OptionToggle label="No results message" checked={showNoResults} onChange={setShowNoResults} theme={theme} />
              <OptionSelect
                label="Auto-select first"
                value={autoSelect}
                options={[
                  { value: 'partial' as const, label: 'Once a partial is typed' },
                  { value: 'always' as const, label: 'Always' },
                  { value: 'input' as const, label: 'Only when typing' },
                  { value: 'never' as const, label: 'Never' },
                ]}
                onChange={setAutoSelect}
                theme={theme}
              />
              <OptionSelect
                label="Home/End keys"
                value={homeEndMode}
                options={[
                  { value: 'off' as const, label: 'Off (text caret)' },
                  { value: 'always' as const, label: 'Always (dropdown)' },
                  { value: 'once' as const, label: 'Once (then text caret)' },
                ]}
                onChange={setHomeEndMode}
                theme={theme}
              />
              <OptionToggle label="Operator suggestions" checked={showOperators} onChange={setShowOperators} theme={theme} />
              <OptionToggle label="Show on navigation" checked={navTrigger} onChange={setNavTrigger} theme={theme} />
              <OptionSelect
                label="Nav delay"
                value={navDelay}
                options={[
                  { value: 0, label: '0ms' },
                  { value: 200, label: '200ms' },
                  { value: 500, label: '500ms' },
                ]}
                onChange={setNavDelay}
                theme={theme}
              />
            </OptionGroup>

            <OptionGroup label="Features" theme={theme}>
              <OptionToggle label="Multiline" checked={multiline} onChange={setMultiline} theme={theme} />
              <OptionSelect
                label="Max height"
                value={inputMaxHeight}
                options={[
                  { value: 'none', label: 'None' },
                  { value: '80px', label: '80px (scrolls)' },
                  { value: '160px', label: '160px (scrolls)' },
                ]}
                onChange={setInputMaxHeight}
                theme={theme}
              />
              <OptionToggle label="Collapse on blur" checked={collapseOnBlur} onChange={setCollapseOnBlur} theme={theme} />
              <OptionToggle label="Embedded search button" checked={embeddedSearchButton} onChange={setEmbeddedSearchButton} theme={theme} />
              <OptionToggle label="Smart Ctrl+A" checked={smartSelectAll} onChange={setSmartSelectAll} theme={theme} />
              <OptionToggle label="Expand selection" checked={expandSelection} onChange={setExpandSelection} theme={theme} />
              <OptionToggle label="Wildcard wrap (*)" checked={wildcardWrap} onChange={setWildcardWrap} theme={theme} />
              <OptionToggle label="#saved-search syntax" checked={savedSearchesEnabled} onChange={setSavedSearchesEnabled} theme={theme} />
              <OptionToggle label="!history syntax" checked={historySearchEnabled} onChange={setHistorySearchEnabled} theme={theme} />
              <OptionToggle label="Clause nav (Ctrl+Alt+Arrow)" checked={clauseNavigation} onChange={setClauseNavigation} theme={theme} />
              <OptionSelect
                label="Tab between values"
                value={valueNav}
                options={[
                  { value: 'off' as const, label: 'Off' },
                  { value: 'value' as const, label: 'Values' },
                  { value: 'whole' as const, label: 'Whole values (quotes, parens, ~ ^)' },
                  { value: 'terms' as const, label: 'Values, contiguous terms as one' },
                ]}
                onChange={setValueNav}
                theme={theme}
              />
              <OptionToggle label="Tab stops at the end of the text" checked={valueNavEnd} onChange={setValueNavEnd} theme={theme} />
              <OptionToggle label="Select all on tab focus" checked={selectAllOnTabFocus} onChange={setSelectAllOnTabFocus} theme={theme} />
            </OptionGroup>

            <OptionGroup label="Simple mode" theme={theme}>
              <OptionToggle label="Simple mode (boxes)" checked={simpleMode} onChange={setSimpleMode} theme={theme} />
              <OptionSelect
                label="Tab on free text"
                value={tabOnText}
                options={[
                  { value: 'box' as const, label: 'Makes it a box' },
                  { value: 'field' as const, label: 'Makes it a field' },
                ]}
                onChange={setTabOnText}
                theme={theme}
              />
              <OptionToggle label="Rewrite on mode switch (active ⇄ inactive)" checked={rewriteOnSwitch} onChange={setRewriteOnSwitch} theme={theme} />
            </OptionGroup>

            <OptionGroup label="Hints" theme={theme}>
              <OptionToggle label="#saved-search hint" checked={showSavedSearchHint} onChange={setShowSavedSearchHint} theme={theme} />
              <OptionToggle label="!history hint" checked={showHistoryHint} onChange={setShowHistoryHint} theme={theme} />
            </OptionGroup>

            <OptionGroup label="Limits" theme={theme}>
              <OptionNumber
                label="Max suggestions"
                value={maxSuggestions}
                onChange={setMaxSuggestions}
                min={1}
                max={100}
                theme={theme}
              />
              <OptionSelect
                label="Async debounce"
                value={suggestDebounceMs}
                options={[
                  { value: 0, label: '0ms' },
                  { value: 100, label: '100ms' },
                  { value: 200, label: '200ms' },
                  { value: 500, label: '500ms' },
                ]}
                onChange={setSuggestDebounceMs}
                theme={theme}
              />
              <OptionSelect
                label="Loading spinner delay"
                value={loadingDelay}
                options={[
                  { value: 0, label: '0ms (instant)' },
                  { value: 100, label: '100ms' },
                  { value: 150, label: '150ms' },
                  { value: 300, label: '300ms' },
                  { value: 500, label: '500ms' },
                  { value: 1500, label: '1500ms' },
                ]}
                onChange={setLoadingDelay}
                theme={theme}
              />
            </OptionGroup>

            <OptionGroup label="Tab Key" theme={theme}>
              <OptionToggle label="Override Tab" checked={useOnTab} onChange={setUseOnTab} theme={theme} />
              {useOnTab && (
                <div style={{ paddingLeft: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {(['accept', 'blur', 'submit'] as const).map(action => (
                    <OptionToggle
                      key={action}
                      label={action.charAt(0).toUpperCase() + action.slice(1)}
                      checked={tabActions[action]}
                      onChange={v => setTabActions(prev => ({ ...prev, [action]: v }))}
                      theme={theme}
                    />
                  ))}
                </div>
              )}
            </OptionGroup>

            <OptionGroup label="Value Type Colors" theme={theme}>
              <OptionColor label="string" value={vtString} onChange={setVtString} theme={theme} />
              <OptionColor label="number" value={vtNumber} onChange={setVtNumber} theme={theme} />
              <OptionColor label="date" value={vtDate} onChange={setVtDate} theme={theme} />
              <OptionColor label="boolean" value={vtBoolean} onChange={setVtBoolean} theme={theme} />
              <OptionColor label="ip" value={vtIp} onChange={setVtIp} theme={theme} />
            </OptionGroup>

            <OptionGroup label="Active Clause" theme={theme}>
              <OptionToggle label="Highlight the clause at the caret" checked={highlightActiveClause} onChange={setHighlightActiveClause} theme={theme} />
              {highlightActiveClause && <style>{'.ei-clause--active { background: rgba(9, 105, 218, 0.14); }'}</style>}
            </OptionGroup>
          </div>
          </div>
        )}
      </div>
    </div>
  );
}
