/**
 * A keystroke right after a parent re-render is kept, whichever props the
 * parent passes inline (a new identity on every render) and in whichever
 * order React runs that render's effects against the keystroke
 * (BEHAVIORS §9.3.6):
 *
 * - "effects before the input event": React 16.9–17 flush pending effects
 *   just before dispatching `input`, when the browser has already inserted
 *   the character but the component has not processed it. An effect that
 *   rebuilt the editor from what it had stored erased the character.
 * - "effects after the input event": React 18 flushes them after the handler.
 *   An effect holding the older render's values must not win over the input.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { page } from 'vitest/browser';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { ElasticInput } from '../../components/ElasticInput';
import { ElasticInputAPI, ElasticInputProps, FieldConfig } from '../../types';
import { renderInto, cleanup } from './renderHelper';
import { waitFor, pause, q } from './helpers';

afterEach(cleanup);

const FIELDS: FieldConfig[] = [
  { name: 'status', type: 'string' },
  { name: 'created', type: 'date' },
];

interface Harness {
  api: ElasticInputAPI | null;
  log: string[];
  rerender: () => void;
  parentValue: () => string;
}

const insert = (ch: string) => document.execCommand('insertText', false, ch);

/** Each entry builds its prop afresh, so every parent render passes a new identity. */
const INLINE_PROPS: Record<string, (h: Harness, setValue: (v: string) => void) => Partial<ElasticInputProps>> = {
  'onChange': (h, setValue) => ({ onChange: (v: string) => { h.log.push(v); setValue(v); } }),
  'onValidationChange': () => ({ onValidationChange: () => {} }),
  'onSearch, onKeyDown, onFocus, onBlur': () => ({ onSearch: () => {}, onKeyDown: () => {}, onFocus: () => {}, onBlur: () => {} }),
  'onTab, onAcceptSuggestion': () => ({ onTab: () => ({}), onAcceptSuggestion: () => {} }),
  'colors': () => ({ colors: { fieldName: '#0550ae' } }),
  'classNames': () => ({ classNames: { token: 'tok', activeClause: 'active' } }),
  'styles': () => ({ styles: { fontSize: '14px' } }),
  'fields (new array, same objects)': () => ({ fields: [...FIELDS] }),
  'fields (new objects)': () => ({ fields: FIELDS.map(f => ({ ...f })) }),
  'features': () => ({ features: { smartSelectAll: true, valueNavigation: true } }),
  'dropdown': () => ({ dropdown: { open: () => true, renderHeader: () => null } }),
  'validateValue': () => ({ validateValue: () => null }),
  'parseDate': () => ({ parseDate: () => null }),
  'defaultField': () => ({ defaultField: { name: 'status' } }),
  'savedSearches, searchHistory': () => ({ savedSearches: [{ name: 's', query: 'status:a' }], searchHistory: [{ query: 'status:b' }] }),
  'fetchSuggestions': () => ({ fetchSuggestions: () => Promise.resolve([]) }),
  'datePresets, prefix, suffix': () => ({ datePresets: [], prefix: React.createElement('span', null, 'p'), suffix: React.createElement('span', null, 's') }),
  'interceptPaste': () => ({ interceptPaste: (text: string) => text }),
};

function mount(prop: string): Harness {
  const h: Harness = { api: null, log: [], rerender: () => {}, parentValue: () => '' };
  const Parent = () => {
    const [value, setValue] = React.useState('');
    const [, setTick] = React.useState(0);
    h.rerender = () => setTick(t => t + 1);
    h.parentValue = () => value;
    const onChange = React.useCallback((v: string) => { h.log.push(v); setValue(v); }, []);
    // "Effects after the input event": a re-render committed synchronously,
    // then the key, from inside a handler so that React 16 does not flush the
    // pending effects before dispatching `input`.
    const commitThenType = () => {
      ReactDOM.flushSync(() => setTick(t => t + 1));
      insert('b');
    };
    return React.createElement('div', null,
      React.createElement('button', { id: 'race', onClick: commitThenType }, 'race'),
      React.createElement(ElasticInput, {
        fields: FIELDS,
        value,
        onChange,
        inputRef: (a: ElasticInputAPI) => { h.api = a; },
        ...INLINE_PROPS[prop](h, setValue),
      }),
    );
  };
  renderInto(React.createElement(Parent));
  return h;
}

async function seed(h: Harness) {
  const editorEl = q('.ei-editor')!;
  await page.elementLocator(editorEl).click();
  h.api!.set({ value: 'red ri', selection: 6 });
  expect(await waitFor(() => h.parentValue() === 'red ri')).toBe(true);
  await pause(60); // let that render's effects run
  h.log.length = 0;
  return editorEl;
}

/** The new value was reported, and nothing older was reported after it. */
function expectNoStepBack(log: string[], value: string) {
  const first = log.indexOf(value);
  expect(first).toBeGreaterThanOrEqual(0);
  expect(log.slice(first).filter(v => v !== value)).toEqual([]);
}

const ORDERS = {
  'effects before the input event': (h: Harness) => { h.rerender(); insert('b'); },
  'effects after the input event': () => { q('#race')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); },
};

describe('a deletion right after a parent re-render, effects before the input event', () => {
  it('stays deleted with an inline colors', async () => {
    const h = mount('colors');
    const editorEl = await seed(h);

    h.rerender();
    document.execCommand('delete');
    expect(editorEl.textContent).toBe('red r');
    expect(h.api!.getValue()).toBe('red r');
    expect(h.api!.getSelection()).toEqual({ start: 5, end: 5 });
    expect(await waitFor(() => h.parentValue() === 'red r')).toBe(true);
  });
});

for (const [order, run] of Object.entries(ORDERS)) {

  describe(`a keystroke right after a parent re-render, ${order}`, () => {
    for (const prop of Object.keys(INLINE_PROPS)) {
      it(`is kept with an inline ${prop}`, async () => {
        const h = mount(prop);
        const editorEl = await seed(h);

        run(h);
        expect(editorEl.textContent).toBe('red rib');
        expect(h.api!.getValue()).toBe('red rib');
        expect(h.api!.getSelection()).toEqual({ start: 7, end: 7 });
        expectNoStepBack(h.log, 'red rib');

        insert('b'); insert('o'); insert('n');
        expect(await waitFor(() => h.parentValue() === 'red ribbon')).toBe(true);
        await pause(60);
        expect(editorEl.textContent).toBe('red ribbon');
        expect(h.api!.getValue()).toBe('red ribbon');
        expect(h.api!.getSelection()).toEqual({ start: 10, end: 10 });
        expect(h.parentValue()).toBe('red ribbon');
      });
    }
  });
}
