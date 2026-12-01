import { FieldConfig, SavedSearch, HistoryEntry, SuggestionItem, ValidateValueContext, ValidateReturn } from '../src/types';

export const CRM_FIELDS: FieldConfig[] = [
  { name: 'name', label: 'Contact Name', type: 'string', description: 'Full name of the contact', suggestions: false },
  { name: 'email', label: 'Email', type: 'string', description: 'Email address' },
  { name: 'phone', label: 'Phone', type: 'string', description: 'Phone number' },
  { name: 'status', label: 'Status', type: 'string', description: 'Contact status', placeholder: 'Search statuses...' },
  { name: 'company', label: 'Company', type: 'string', description: 'Company name', placeholder: 'Search companies...' },
  { name: 'deal_value', label: 'Deal Value', type: 'number', description: 'Deal value in dollars' },
  { name: 'created', label: 'Created Date', type: 'date', description: 'When the contact was created' },
  { name: 'last_contact', label: 'Last Contact', type: 'date', description: 'Last interaction date' },
  { name: 'is_vip', label: 'VIP', type: 'boolean', description: 'Whether the contact is a VIP' },
  { name: 'tags', label: 'Tags', type: 'string', description: 'Contact tags' },
  { name: 'age', label: 'Age', type: 'string', description: 'Contact age (years since DOB)', placeholder: false },
  { name: 'code', label: 'Code', type: 'string', description: 'Internal code (may contain special chars)' },
  { name: 'segment', label: 'Segment', type: 'string', description: 'Contact segment (see grid hint)', suggestions: false },
  { name: 'slow', label: 'Slow Field', type: 'string', description: 'Slow async fetch (3s delay)' },
  { name: 'broken', label: 'Broken Field', type: 'string', description: 'Always fails (async error demo)' },
  { name: 'internal_id', label: 'Internal ID', type: 'string', description: 'Hidden — not in dropdown, validates without "Unknown field"', hide: true },
];

export const LOG_FIELDS: FieldConfig[] = [
  { name: 'level', label: 'Log Level', type: 'string', description: 'Severity level' },
  { name: 'service', label: 'Service', type: 'string', description: 'Microservice name' },
  { name: 'message', label: 'Message', type: 'string', description: 'Log message content' },
  { name: 'timestamp', label: 'Timestamp', type: 'date', description: 'When the log was recorded' },
  { name: 'request_id', label: 'Request ID', type: 'string', description: 'Unique request identifier' },
  { name: 'status_code', label: 'Status Code', type: 'number', description: 'HTTP status code' },
  { name: 'duration_ms', label: 'Duration (ms)', type: 'number', description: 'Request duration' },
  { name: 'host', label: 'Host', type: 'string', description: 'Server hostname' },
  { name: 'ip', label: 'Client IP', type: 'ip', description: 'Client IP address' },
];

export const ECOMMERCE_FIELDS: FieldConfig[] = [
  { name: 'product', label: 'Product Name', type: 'string', description: 'Product name' },
  { name: 'category', label: 'Category', type: 'string', description: 'Product category' },
  { name: 'price', label: 'Price', type: 'number', description: 'Product price' },
  { name: 'brand', label: 'Brand', type: 'string', description: 'Brand name', placeholder: 'Search brands...' },
  { name: 'in_stock', label: 'In Stock', type: 'boolean', description: 'Availability' },
  { name: 'rating', label: 'Rating', type: 'number', description: 'Customer rating (1-5)' },
  { name: 'added_date', label: 'Added Date', type: 'date', description: 'When product was added' },
  { name: 'sku', label: 'SKU', type: 'string', description: 'Stock keeping unit' },
];

/** Top-level demo validator — handles all custom validation in one place. */
export function demoValidateValue(ctx: ValidateValueContext): ValidateReturn {
  // A lone `*` asks whether the field has any value: not a pattern, nothing to check
  if (!ctx.quoted && ctx.value === '*') return null;

  // Leading wildcard warning (applies to all non-phrase values)
  if (!ctx.quoted && (ctx.value.startsWith('*') || ctx.value.startsWith('?'))) {
    return { message: 'Leading wildcard — query may be slow and could be queued', severity: 'warning' };
  }

  // Wildcard values bypass all further validation
  if (!ctx.quoted && (ctx.value.includes('*') || ctx.value.includes('?'))) {
    return null;
  }

  // Email-specific warnings
  if (ctx.fieldName === 'email') {
    if (!ctx.value.includes('*') && !ctx.value.includes('?') && !ctx.value.includes('@')) {
      return { message: 'Not a valid email — did you mean to use a wildcard (*)?', severity: 'warning' as const };
    }
  }

  // Phone format validation
  if (ctx.fieldName === 'phone') {
    if (!/^[\d\-\+\(\)\s]+$/.test(ctx.value)) {
      return 'Invalid phone format';
    }
  }

  // Age format: single number, range (21-27), or comma-separated (21,24,23-29)
  if (ctx.fieldName === 'age' && ctx.position === 'field_value') {
    if (!/^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(ctx.value)) {
      return 'Expected age, range (21-27), or list (21,24,23-29)';
    }
  }

  // Rating range check
  if (ctx.fieldName === 'rating' && (ctx.position === 'field_value' || ctx.position === 'field_group_term')) {
    const n = Number(ctx.value);
    if (!(n >= 1 && n <= 5)) {
      return 'Rating must be between 1 and 5';
    }
  }

  return null;
}

const MOCK_COMPANIES = [
  'Acme Corp', 'Globex Inc', 'Initech', 'Hooli', 'Piedmont Partners',
  'Soylent Corp', 'Wonka Industries', 'Stark Industries', 'Wayne Enterprises',
  'Umbrella Corp', 'Cyberdyne Systems', 'Oscorp', 'LexCorp', 'Massive Dynamic',
  'Weyland-Yutani', 'Tyrell Corp', 'Aperture Science', 'Black Mesa',
];

const MOCK_BRANDS = [
  'Apple', 'Samsung', 'Sony', 'Nike', 'Adidas', 'Patagonia',
  'Bose', 'LG', 'Dell', 'HP', 'Lenovo', 'Canon', 'Dyson',
];

// Large dataset for testing async suggestions with many results
const MOCK_SKUS = Array.from({ length: 500 }, (_, i) => `SKU-${String(i + 1).padStart(5, '0')}`);

/** Lookup of all field values for the mock fetch callback. */
const ALL_FIELD_VALUES: Record<string, string[]> = {
  status: ['active', 'inactive', 'lead', 'prospect', 'churned'],
  tags: ['enterprise', 'startup', 'smb', 'partner', 'referral'],
  level: ['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'],
  service: ['api-gateway', 'auth-service', 'user-service', 'payment-service', 'notification-service'],
  category: ['electronics', 'clothing', 'books', 'home', 'sports', 'toys'],
  code: ['A1', '?N', 'B+', 'C#', 'X/Y', 'N/A', '100%', '$REF', 'OK'],
  company: MOCK_COMPANIES,
  brand: MOCK_BRANDS,
  sku: MOCK_SKUS,
};

export function mockFetchSuggestions(fieldName: string, partial: string): Promise<SuggestionItem[]> {
  if (fieldName === 'name') return Promise.resolve([]);

  // Simulate a very slow endpoint for testing blur-cancels-async behavior
  if (fieldName === 'slow') {
    const values = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
    const lower = partial.toLowerCase();
    const filtered = values.filter(v => v.includes(lower)).map(v => ({ text: v, description: 'slow result' }));
    return new Promise(resolve => setTimeout(() => resolve(filtered), 3000));
  }

  // Simulate a broken endpoint for the "broken" demo field
  if (fieldName === 'broken') {
    return new Promise((_, reject) => setTimeout(() => reject(new Error('Service unavailable')), 300));
  }

  const items = ALL_FIELD_VALUES[fieldName];
  if (!items) return Promise.resolve([]);

  const lower = partial.toLowerCase();
  // Characters that are special in Elasticsearch query_string syntax and need
  // the value to be double-quoted to be treated as literals.
  const NEEDS_QUOTING = /[?*+!(){}[\]^"~\\:\/&|#$%]|\s/;
  const filtered = items
    .filter(item => item.toLowerCase().includes(lower))
    .map(item => {
      const text = NEEDS_QUOTING.test(item) ? `"${item}"` : item;
      return { text, label: item, description: `${fieldName} match` };
    });

  // Simulate network delay — longer for async-only fields, shorter for enum fields
  const delay = (fieldName === 'company' || fieldName === 'brand') ? 800 : 150;
  return new Promise(resolve => setTimeout(() => resolve(filtered), delay));
}

export const SAMPLE_SAVED_SEARCHES: SavedSearch[] = [
  { query: '#vip-active', description: 'Mar 15, 2026' },
  { query: '#high-value', description: 'Mar 8, 2026' },
  { query: '#recent-errors', description: 'Feb 20, 2026' },
  { query: '#stale-leads' },
];

export const SAMPLE_HISTORY: HistoryEntry[] = [
  { query: 'status:active AND deal_value:>5000', label: 'Active high-value deals', description: '1 hour ago' },
  { query: 'level:ERROR AND service:api-gateway', label: 'API gateway errors', description: '2 hours ago' },
  { query: 'category:electronics AND price:<100', label: 'Cheap electronics', description: 'Yesterday' },
  { query: 'name:John* OR name:Jane*', label: 'J names', description: '2 days ago' },
  { query: '(status:lead OR status:prospect) AND company:Acme*', label: 'Acme leads/prospects', description: '3 days ago' },
  { query: '-(is_vip:true AND status:churned)', label: 'Exclude churned VIPs', description: '4 days ago' },
  { query: '(tags:enterprise OR deal_value:>10000)^2', label: 'Boosted enterprise/high-value', description: '5 days ago' },
  { query: '"quick brown fox"', label: 'Exact phrase search', description: '6 days ago' },
  { query: 'status:inactive', label: 'Inactive contacts' },
];

export function mockFetchSavedSearches(partial: string): Promise<SavedSearch[]> {
  const lower = partial.toLowerCase();
  const filtered = SAMPLE_SAVED_SEARCHES
    .filter(s => s.query.toLowerCase().includes(lower) ||
      (typeof s.description === 'string' && s.description.toLowerCase().includes(lower)));
  return new Promise(resolve => setTimeout(() => resolve(filtered), 100));
}

export function mockFetchHistory(partial: string): Promise<HistoryEntry[]> {
  const lower = partial.toLowerCase();
  const filtered = SAMPLE_HISTORY
    .filter(h => h.query.toLowerCase().includes(lower) || (h.label || '').toLowerCase().includes(lower));
  return new Promise(resolve => setTimeout(() => resolve(filtered), 100));
}
