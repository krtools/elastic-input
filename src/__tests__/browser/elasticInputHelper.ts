/** Shared by ElasticInput.browser.test.tsx and ElasticInputSuggestions.browser.test.tsx: fields, a mock fetch and reads of the list. */
import { FieldConfig, SuggestionItem } from '../../types';

export const FIELDS: FieldConfig[] = [
  { name: 'status', label: 'Status', type: 'string' },
  { name: 'level', label: 'Level', type: 'string' },
  { name: 'name', label: 'Name', type: 'string' },
  { name: 'created', label: 'Created', type: 'date' },
  { name: 'is_vip', label: 'VIP', type: 'boolean' },
];

export const STATUS_VALUES = ['active', 'inactive', 'lead', 'prospect', 'churned'];

export function mockFetchSuggestions(fieldName: string, partial: string): Promise<SuggestionItem[]> {
  if (fieldName !== 'status') return Promise.resolve([]);
  const lower = partial.toLowerCase();
  return Promise.resolve(
    STATUS_VALUES
      .filter(v => v.includes(lower))
      .map(v => ({ text: v }))
  );
}

export const DROPDOWN = '.ei-dropdown';
export const EDITOR = '.ei-editor';

export function dropdownVisible(): boolean {
  const el = document.querySelector(DROPDOWN);
  return el !== null && (el as HTMLElement).offsetParent !== null;
}

export function dropdownText(): string {
  return document.querySelector(DROPDOWN)?.textContent ?? '';
}

export function editorText(): string {
  return document.querySelector(EDITOR)?.textContent ?? '';
}
