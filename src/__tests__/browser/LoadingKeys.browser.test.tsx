/**
 * Tab/Enter behavior while dropdown content is still loading:
 * - async `fields` not yet resolved (engine knows nothing)
 * - async value suggestions in flight (spinner / debounce window)
 *
 * Tab must not kick focus out of the input while a completion for the
 * partial being typed may still arrive; Enter keeps meaning "search what I
 * typed" but must not leave ghost dropdowns or wipe the partial via an
 * arrow-selected inert item.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import * as React from 'react';
import { ElasticInput } from '../../components/ElasticInput';
import { DropdownConfig, DropdownOpenContext, ElasticInputAPI, ElasticInputProps, FieldConfig, SuggestionItem } from '../../types';
import { renderInto, cleanup } from './renderHelper';
import { waitFor } from './helpers';

afterEach(cleanup);

const FIELDS: FieldConfig[] = [
  { name: 'source', label: 'Source', type: 'string' },
  { name: 'status', label: 'Status', type: 'string' },
];

const EDITOR = '.ei-editor';
const DROPDOWN = '.ei-dropdown';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function dropdownVisible(): boolean {
  const el = document.querySelector(DROPDOWN);
  return el !== null && (el as HTMLElement).offsetParent !== null;
}

function dropdownText(): string {
  return document.querySelector(DROPDOWN)?.textContent ?? '';
}

function editorEl(): HTMLElement {
  return document.querySelector(EDITOR) as HTMLElement;
}

describe('Tab while async fields are loading', () => {
  it('blocks Tab mid-partial, then completes once fields arrive', async () => {
    const d = deferred<FieldConfig[]>();
    renderInto(
      React.createElement(ElasticInput, { fields: () => d.promise }),
    );

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'sourc');
    expect(editorEl().textContent).toBe('sourc');

    // Fields still loading: Tab must not steal focus or change the text
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(editorEl());
    expect(editorEl().textContent).toBe('sourc');

    // Fields arrive: the suggestion for the pending partial surfaces on its own
    d.resolve(FIELDS);
    expect(await waitFor(() => dropdownVisible() && dropdownText().toLowerCase().includes('source'))).toBe(true);

    // Now Tab behaves exactly as if the fields had been loaded all along
    await userEvent.keyboard('{Tab}');
    expect(await waitFor(() => editorEl().textContent === 'source:')).toBe(true);
    expect(document.activeElement).toBe(editorEl());
  });

  it('does not block Tab from an empty input (no keyboard trap)', async () => {
    const d = deferred<FieldConfig[]>();
    renderInto(
      React.createElement(ElasticInput, { fields: () => d.promise }),
    );

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).not.toBe(editorEl());
  });

  it('does not block Tab after the fields loader rejects', async () => {
    const d = deferred<FieldConfig[]>();
    renderInto(
      React.createElement(ElasticInput, { fields: () => d.promise }),
    );

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'sourc');

    d.reject(new Error('fields backend down'));
    await new Promise(r => setTimeout(r, 100));

    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).not.toBe(editorEl());
  });

  it('Enter still submits the raw partial while fields load', async () => {
    const d = deferred<FieldConfig[]>();
    const searches: string[] = [];
    renderInto(
      React.createElement(ElasticInput, {
        fields: () => d.promise,
        onSearch: (q: string) => searches.push(q),
      }),
    );

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'sourc');
    await userEvent.keyboard('{Enter}');

    expect(await waitFor(() => searches.length === 1)).toBe(true);
    expect(searches[0]).toBe('sourc');
  });
});

describe('Tab/Enter while async value suggestions are in flight', () => {
  function setup(opts: { loadingDelay?: number } = {}) {
    const d = deferred<SuggestionItem[]>();
    const searches: string[] = [];
    let api: ElasticInputAPI | null = null;
    renderInto(
      React.createElement(ElasticInput, {
        fields: FIELDS,
        fetchSuggestions: () => d.promise,
        onSearch: (q: string) => searches.push(q),
        inputRef: (a: ElasticInputAPI) => { api = a; },
        dropdown: { suggestDebounceMs: 0, loadingDelay: opts.loadingDelay ?? 0 },
      }),
    );
    return { d, searches, getApi: () => api! };
  }

  it('blocks Tab while the spinner shows, then accepts once results land', async () => {
    const { d } = setup();

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'status:act');
    expect(await waitFor(() => dropdownText().includes('Searching'))).toBe(true);

    await userEvent.keyboard('{Tab}');
    expect(document.activeElement).toBe(editorEl());
    expect(editorEl().textContent).toBe('status:act');

    d.resolve([{ text: 'active' }, { text: 'inactive' }]);
    expect(await waitFor(() => dropdownText().includes('active') && !dropdownText().includes('Searching'))).toBe(true);

    // Partial match auto-selects the first result — Tab accepts it
    await userEvent.keyboard('{Tab}');
    expect(await waitFor(() => editorEl().textContent === 'status:active ')).toBe(true);
  });

  it('ArrowDown onto the spinner + Tab does not wipe the partial', async () => {
    const { d } = setup();

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'status:act');
    expect(await waitFor(() => dropdownText().includes('Searching'))).toBe(true);

    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Tab}');
    expect(editorEl().textContent).toBe('status:act');
    expect(document.activeElement).toBe(editorEl());
    d.resolve([]);
  });

  it('ArrowDown onto the spinner + Enter submits the raw query intact', async () => {
    const { searches } = setup();

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'status:act');
    expect(await waitFor(() => dropdownText().includes('Searching'))).toBe(true);

    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Enter}');

    expect(await waitFor(() => searches.length === 1)).toBe(true);
    expect(searches[0]).toBe('status:act');
    expect(editorEl().textContent).toBe('status:act');
  });

  it('Enter during the silent debounce window leaves no ghost dropdown behind', async () => {
    // Large loadingDelay: fetch is in flight but no spinner yet — dropdown closed
    const { d, searches } = setup({ loadingDelay: 5000 });

    const editor = page.elementLocator(editorEl());
    await editor.click();
    // Typing ":" changes the completion task (field name → value), which
    // discards the held field-name suggestions — the silent window naturally
    // has a closed dropdown
    await userEvent.type(editor, 'status:act');
    // Give the 0ms debounce a beat to start the fetch; spinner is 5s away
    await new Promise(r => setTimeout(r, 50));
    expect(dropdownVisible()).toBe(false);

    await userEvent.keyboard('{Enter}');
    expect(await waitFor(() => searches.length === 1)).toBe(true);
    expect(searches[0]).toBe('status:act');

    // The fetch resolving afterwards must not pop the dropdown open,
    // and the pending spinner timer must not fire either
    d.resolve([{ text: 'active' }]);
    await new Promise(r => setTimeout(r, 200));
    expect(dropdownVisible()).toBe(false);
  });
});

describe('completion-task staleness during the spinner delay window', () => {
  it('discards held field-name suggestions when typing moves into the value', async () => {
    const d = deferred<SuggestionItem[]>();
    const searches: string[] = [];
    renderInto(
      React.createElement(ElasticInput, {
        fields: FIELDS,
        fetchSuggestions: () => d.promise,
        onSearch: (q: string) => searches.push(q),
        dropdown: { suggestDebounceMs: 0, loadingDelay: 5000 },
      }),
    );

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'statu');
    expect(await waitFor(() => dropdownVisible() && dropdownText().toLowerCase().includes('status'))).toBe(true);

    // ":" finishes the field-name task — the held "Status" suggestion must
    // disappear rather than sit highlighted where Enter would accept it
    await userEvent.type(editor, 's:');
    expect(await waitFor(() => !dropdownVisible())).toBe(true);

    // Enter now submits what was typed instead of accepting the stale
    // field-name suggestion (which used to produce "status: ", eating input)
    await userEvent.type(editor, 'act');
    await userEvent.keyboard('{Enter}');
    expect(await waitFor(() => searches.length === 1)).toBe(true);
    expect(searches[0]).toBe('status:act');
    expect(editorEl().textContent).toBe('status:act');
    d.resolve([]);
  });

  it('keeps previous results usable while a same-task fetch is in flight (type-ahead)', async () => {
    const calls: { partial: string; d: ReturnType<typeof deferred<SuggestionItem[]>> }[] = [];
    const searches: string[] = [];
    renderInto(
      React.createElement(ElasticInput, {
        fields: FIELDS,
        fetchSuggestions: (_field: string, partial: string) => {
          const dd = deferred<SuggestionItem[]>();
          calls.push({ partial, d: dd });
          return dd.promise;
        },
        onSearch: (q: string) => searches.push(q),
        dropdown: { suggestDebounceMs: 0, loadingDelay: 5000 },
      }),
    );

    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'status:a');
    expect(await waitFor(() => calls.some(c => c.partial === 'a'))).toBe(true);
    calls.find(c => c.partial === 'a')!.d.resolve([{ text: 'active' }, { text: 'inactive' }]);
    expect(await waitFor(() => dropdownText().includes('active'))).toBe(true);

    // Same task ("status" value), fresh fetch in flight: previous results
    // stay visible and acceptable — that's the 0.10.0 type-ahead behavior
    await userEvent.type(editor, 'c');
    await new Promise(r => setTimeout(r, 100));
    expect(dropdownText().includes('active')).toBe(true);

    await userEvent.keyboard('{Enter}');
    expect(await waitFor(() => searches.length === 1)).toBe(true);
    expect(searches[0]).toBe('status:active ');
    expect(editorEl().textContent).toBe('status:active ');
  });
});

/** An input whose every value fetch waits for the test to resolve it. */
function setupFetches(dropdown: DropdownConfig, props: Partial<ElasticInputProps> = {}) {
  const calls: { partial: string; d: ReturnType<typeof deferred<SuggestionItem[]>> }[] = [];
  const searches: string[] = [];
  let api: ElasticInputAPI | null = null;
  renderInto(
    React.createElement(ElasticInput, {
      fields: FIELDS,
      fetchSuggestions: (_field: string, partial: string) => {
        const d = deferred<SuggestionItem[]>();
        calls.push({ partial, d });
        return d.promise;
      },
      onSearch: (q: string) => searches.push(q),
      inputRef: (a: ElasticInputAPI) => { api = a; },
      ...props,
      dropdown,
    }),
  );
  const fetchFor = (partial: string) => calls.find(c => c.partial === partial);
  return { calls, searches, fetchFor, getApi: () => api! };
}
const highlighted = () => document.querySelector('.ei-dropdown-item--selected')?.textContent ?? '';

describe('an accept drops the list work queued for the old text', () => {
  const setup = setupFetches;

  /** `status:a` with its values listed, then `c`: the list is held while the next fetch waits. */
  async function typeToHeldList(fetchFor: ReturnType<typeof setup>['fetchFor']) {
    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'status:a');
    expect(await waitFor(() => !!fetchFor('a'))).toBe(true);
    fetchFor('a')!.d.resolve([{ text: 'active' }, { text: 'archived' }]);
    expect(await waitFor(() => highlighted().includes('active'))).toBe(true);
    await userEvent.type(editor, 'c');
  }

  it('Enter in the frame the values arrive: the show still queued does not reopen the list', async () => {
    const { searches, fetchFor } = setup({});
    const editor = page.elementLocator(editorEl());
    await editor.click();
    await userEvent.type(editor, 'status:act');
    expect(await waitFor(() => !!fetchFor('act'))).toBe(true);

    // One task: the values arrive, and the key follows before the next frame
    fetchFor('act')!.d.resolve([{ text: 'active' }]);
    for (let i = 0; i < 50 && !highlighted(); i++) await Promise.resolve();
    expect(highlighted()).toContain('active');
    editorEl().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(await waitFor(() => searches.length === 1)).toBe(true);
    expect(searches[0]).toBe('status:active ');
    await new Promise(r => setTimeout(r, 200));
    expect(dropdownVisible()).toBe(false);
  });

  for (const [key, open] of [['Enter', 'always'], ['Tab', 'input']] as const) {
    it(`${key} from a held list (open: '${open}'): the fetch in flight does not reopen it`, async () => {
      const { fetchFor } = setup({ open, loadingDelay: 5000 });
      await typeToHeldList(fetchFor);
      expect(await waitFor(() => !!fetchFor('ac'))).toBe(true);

      await userEvent.keyboard(`{${key}}`);
      expect(await waitFor(() => editorEl().textContent === 'status:active ')).toBe(true);
      expect(await waitFor(() => !dropdownVisible())).toBe(true);

      fetchFor('ac')!.d.resolve([{ text: 'active' }]);
      await new Promise(r => setTimeout(r, 200));
      expect(dropdownVisible()).toBe(false);
    });
  }

  it('Enter from a held list: the fetch still waiting on its debounce never opens one', async () => {
    const { calls, searches, fetchFor } = setup({ suggestDebounceMs: 1000, loadingDelay: 5000 });
    await typeToHeldList(fetchFor);

    await userEvent.keyboard('{Enter}');
    expect(await waitFor(() => searches.length === 1)).toBe(true);
    expect(searches[0]).toBe('status:active ');

    // Past the debounce. On a machine slow enough for the fetch to have started
    // before the key, its values arrive here instead.
    await new Promise(r => setTimeout(r, 1200));
    calls.forEach(c => c.d.resolve([{ text: 'active' }]));
    await new Promise(r => setTimeout(r, 200));
    expect(dropdownVisible()).toBe(false);
  });
});

describe('a caret move drops the list work queued for the old caret', () => {
  const VALUES = [{ text: 'active' }, { text: 'actual' }];

  /** Types `text`, ending in `status:act`, and waits for that fetch to be under way. */
  async function typeToPendingFetch(fetchFor: ReturnType<typeof setupFetches>['fetchFor'], text = 'status:act') {
    await page.elementLocator(editorEl()).click();
    await userEvent.keyboard(text);
    expect(await waitFor(() => !!fetchFor('act'))).toBe(true);
  }

  /** The values arrive after the move: no list, and Enter searches the text as typed. */
  async function expectNoLateList(s: ReturnType<typeof setupFetches>, text = 'status:act') {
    s.fetchFor('act')!.d.resolve(VALUES);
    await new Promise(r => setTimeout(r, 200));
    expect(dropdownVisible()).toBe(false);
    await userEvent.keyboard('{Enter}');
    expect(await waitFor(() => s.searches.length === 1)).toBe(true);
    expect(s.searches[0]).toBe(text);
  }

  // No list is up while the fetch is pending: the spinner is `loadingDelay` away
  const QUIET: [string, DropdownConfig][] = [
    ["open: 'input'", { open: 'input', loadingDelay: 5000 }],
    ['onNavigation: false', { onNavigation: false, loadingDelay: 5000 }],
  ];
  for (const [name, dropdown] of QUIET) {
    it(`Home with a fetch pending (${name}): its values open no list`, async () => {
      const s = setupFetches(dropdown);
      await typeToPendingFetch(s.fetchFor);
      expect(dropdownVisible()).toBe(false);
      await userEvent.keyboard('{Home}');
      await expectNoLateList(s);
    });
  }

  it('Home with a fetch pending and a navigationDelay: its values open no list in the delay', async () => {
    const s = setupFetches({ navigationDelay: 2000, loadingDelay: 5000 });
    await typeToPendingFetch(s.fetchFor);
    expect(dropdownVisible()).toBe(false);
    await userEvent.keyboard('{Home}');
    await expectNoLateList(s);
  });

  /** `status:act` with its values listed and `active` highlighted. */
  async function typeToListedValues(s: ReturnType<typeof setupFetches>) {
    await typeToPendingFetch(s.fetchFor);
    s.fetchFor('act')!.d.resolve(VALUES);
    expect(await waitFor(() => highlighted().includes('active'))).toBe(true);
  }

  it('Home with a list up and a navigationDelay: the list goes at once, and Enter searches the text as typed', async () => {
    const s = setupFetches({ navigationDelay: 2000 });
    await typeToListedValues(s);
    await userEvent.keyboard('{Home}');
    expect(await waitFor(() => !dropdownVisible())).toBe(true);
    await userEvent.keyboard('{Enter}');
    expect(await waitFor(() => s.searches.length === 1)).toBe(true);
    expect(s.searches[0]).toBe('status:act');
    expect(editorEl().textContent).toBe('status:act');
  });

  it('with a navigationDelay the list for the new caret still comes after it', async () => {
    const s = setupFetches({ navigationDelay: 300 });
    await typeToListedValues(s);
    await userEvent.keyboard('{Home}');
    // The field under the caret, where the values were
    expect(await waitFor(() => dropdownVisible() && dropdownText().includes('Status') && !dropdownText().includes('actual'))).toBe(true);
  });

  it("a click with a fetch pending (open: 'input'): its values open no list", async () => {
    const s = setupFetches({ open: 'input', loadingDelay: 5000 });
    await typeToPendingFetch(s.fetchFor);
    await userEvent.click(editorEl(), { position: { x: 3, y: 8 } });
    await expectNoLateList(s);
  });

  it('an open callback refusing the move: the fetch pending opens no list after it', async () => {
    const s = setupFetches({ open: (ctx: DropdownOpenContext) => (ctx.trigger === 'navigation' ? false : null) });
    await typeToPendingFetch(s.fetchFor);
    expect(await waitFor(() => dropdownText().includes('Searching'))).toBe(true);
    await userEvent.keyboard('{ArrowLeft}');
    expect(await waitFor(() => !dropdownVisible())).toBe(true);
    await expectNoLateList(s);
  });

  it('Up to another line with a fetch pending: its values open no list', async () => {
    const s = setupFetches({ loadingDelay: 5000 });
    await typeToPendingFetch(s.fetchFor, 'source:x{Shift>}{Enter}{/Shift}status:act');
    expect(dropdownVisible()).toBe(false);
    await userEvent.keyboard('{ArrowUp}');
    await expectNoLateList(s, 'source:x\nstatus:act');
  });

  // Focus moves no caret: what the app asks for right after it is not dropped
  it("focus then api.openDropdown() opens the list in 'input' mode", async () => {
    const { getApi } = setupFetches({ open: 'input' });
    getApi().focus();
    getApi().openDropdown();
    expect(await waitFor(() => dropdownVisible() && dropdownText().includes('Status'))).toBe(true);
  });

  it('focus then api.openDropdown() is not held back by a navigationDelay', async () => {
    const { getApi } = setupFetches({ navigationDelay: 3000 });
    getApi().focus();
    getApi().openDropdown();
    expect(await waitFor(() => dropdownVisible() && dropdownText().includes('Status'), 1500)).toBe(true);
  });

  it('focus then api.openDropdown() outlives an open callback that refuses the focus', async () => {
    const s = setupFetches({ open: (ctx: DropdownOpenContext) => (ctx.source === 'focus' ? false : null) }, { defaultValue: 'status:act' });
    s.getApi().focus();
    s.getApi().setSelection(10, 10);
    s.getApi().openDropdown();
    expect(await waitFor(() => !!s.fetchFor('act'))).toBe(true);
    s.fetchFor('act')!.d.resolve(VALUES);
    expect(await waitFor(() => dropdownVisible() && dropdownText().includes('active'))).toBe(true);
  });
});
