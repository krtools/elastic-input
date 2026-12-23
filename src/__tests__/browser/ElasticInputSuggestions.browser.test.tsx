import { describe, it, expect, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import * as React from 'react';
import { ElasticInput } from '../../components/ElasticInput';
import { ElasticInputAPI, FieldConfig, SuggestionItem } from '../../types';
import { setCaretCharOffset } from '../../utils/cursorUtils';
import { renderInto, cleanup } from './renderHelper';
import { waitFor } from './helpers';
import { FIELDS, STATUS_VALUES, mockFetchSuggestions, EDITOR, dropdownVisible, dropdownText, editorText } from './elasticInputHelper';

afterEach(cleanup);

describe('ElasticInput browser tests: suggestions', () => {
  describe('Tab vs Enter field acceptance', () => {
    for (const key of ['Enter', 'Tab'] as const) {
      it(`${key} accepts field name and shows value suggestions (open="always")`, async () => {
        renderInto(
          React.createElement(ElasticInput, {
            fields: FIELDS,
            fetchSuggestions: mockFetchSuggestions,
            dropdown: { open: 'always' as const },
          }),
        );

        const editor = page.elementLocator(document.querySelector(EDITOR) as HTMLElement);
        await editor.click();
        await userEvent.type(editor, 'stat');

        // Wait for field dropdown
        expect(await waitFor(dropdownVisible)).toBe(true);
        expect(dropdownText().toLowerCase()).toContain('status');

        // Select and accept
        await userEvent.keyboard('{ArrowDown}');
        await userEvent.keyboard(key === 'Enter' ? '{Enter}' : '{Tab}');

        // Field should be accepted
        expect(await waitFor(() => editorText().includes(':'))).toBe(true);
        expect(editorText()).toContain('status:');

        // Value suggestions should appear (async, small delay)
        const hasValues = await waitFor(() => {
          const text = dropdownText();
          return text.includes('active') || text.includes('inactive');
        });
        expect(hasValues).toBe(true);
      });

      it(`${key} accepts field name and shows value suggestions (open="input")`, async () => {
        renderInto(
          React.createElement(ElasticInput, {
            fields: FIELDS,
            fetchSuggestions: mockFetchSuggestions,
            dropdown: { open: 'input' as const },
          }),
        );

        const editor = page.elementLocator(document.querySelector(EDITOR) as HTMLElement);
        await editor.click();
        await userEvent.type(editor, 'stat');

        expect(await waitFor(dropdownVisible)).toBe(true);

        await userEvent.keyboard('{ArrowDown}');
        await userEvent.keyboard(key === 'Enter' ? '{Enter}' : '{Tab}');

        expect(await waitFor(() => editorText().includes(':'))).toBe(true);
        expect(editorText()).toContain('status:');

        const hasValues = await waitFor(() => {
          const text = dropdownText();
          return text.includes('active') || text.includes('inactive');
        });
        expect(hasValues).toBe(true);
      });
    }
  });

  describe('Tab with transient blur', () => {
    it('Tab still shows suggestions even if a blur/refocus happens after keyup', async () => {
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          fetchSuggestions: mockFetchSuggestions,
          dropdown: { open: 'always' as const },
        }),
      );

      const editorEl = document.querySelector(EDITOR) as HTMLElement;

      // Simulate focus management that blurs/refocuses on Tab keyup
      editorEl.addEventListener('keyup', (e) => {
        if (e.key === 'Tab') {
          editorEl.blur();
          setTimeout(() => editorEl.focus(), 10);
        }
      });

      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, 'stat');

      expect(await waitFor(dropdownVisible)).toBe(true);

      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('{Tab}');

      expect(await waitFor(() => editorText().includes(':'))).toBe(true);

      // Give extra time for blur/refocus cycle to settle
      await new Promise(r => setTimeout(r, 200));

      const hasValues = await waitFor(() => {
        const text = dropdownText();
        return text.includes('active') || text.includes('inactive');
      });
      expect(hasValues).toBe(true);
    });
  });

  describe('Tab with async fields', () => {
    it('Tab shows value suggestions when fields is an async function', async () => {
      const fieldsAsync = () => Promise.resolve(FIELDS);

      renderInto(
        React.createElement(ElasticInput, {
          fields: fieldsAsync,
          fetchSuggestions: mockFetchSuggestions,
          dropdown: { open: 'always' as const },
        }),
      );

      // Wait for async fields to resolve
      await new Promise(r => setTimeout(r, 200));

      const editor = page.elementLocator(document.querySelector(EDITOR) as HTMLElement);
      await editor.click();
      await userEvent.type(editor, 'stat');

      expect(await waitFor(dropdownVisible)).toBe(true);

      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('{Tab}');

      expect(await waitFor(() => editorText().includes(':'))).toBe(true);
      expect(editorText()).toContain('status:');

      const hasValues = await waitFor(() => {
        const text = dropdownText();
        return text.includes('active') || text.includes('inactive');
      });
      expect(hasValues).toBe(true);
    });
  });

  describe('blur cancels async suggestions', () => {
    it('blurring before async suggestions resolve prevents dropdown from appearing', async () => {
      // Slow fetch — 500ms delay
      const slowFetch = (fieldName: string, partial: string): Promise<SuggestionItem[]> => {
        if (fieldName !== 'status') return Promise.resolve([]);
        const lower = partial.toLowerCase();
        return new Promise(resolve => setTimeout(() => resolve(
          STATUS_VALUES.filter(v => v.includes(lower)).map(v => ({ text: v }))
        ), 500));
      };

      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          fetchSuggestions: slowFetch,
          dropdown: { open: 'always' as const },
        }),
      );

      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, 'stat');

      // Wait for field dropdown, accept field
      expect(await waitFor(dropdownVisible)).toBe(true);
      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('{Enter}');
      expect(await waitFor(() => editorText().includes(':'))).toBe(true);

      // Blur immediately — before the 500ms async fetch resolves
      editorEl.blur();
      await new Promise(r => setTimeout(r, 50));

      // Wait long enough for the fetch to have resolved if it wasn't cancelled
      await new Promise(r => setTimeout(r, 800));

      // Dropdown should NOT be visible
      expect(dropdownVisible()).toBe(false);
    });

    it('blurring cancels loading spinner from appearing', async () => {
      // Very slow fetch
      const verySlowFetch = (_fieldName: string, _partial: string): Promise<SuggestionItem[]> => {
        return new Promise(resolve => setTimeout(() => resolve([{ text: 'result' }]), 2000));
      };

      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          fetchSuggestions: verySlowFetch,
          dropdown: { open: 'always' as const },
        }),
      );

      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, 'stat');

      expect(await waitFor(dropdownVisible)).toBe(true);
      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('{Tab}');
      expect(await waitFor(() => editorText().includes(':'))).toBe(true);

      // Blur before loading spinner or results appear
      editorEl.blur();
      await new Promise(r => setTimeout(r, 50));

      // Wait and verify dropdown stays closed
      await new Promise(r => setTimeout(r, 500));
      expect(dropdownVisible()).toBe(false);
    });

    it('a blur in the same frame as an accept leaves the list closed', async () => {
      // The accept shows the next list a frame later; the two tests above reach
      // their blur before or after that frame, as the engine's timing has it
      const handle: { api: ElasticInputAPI | null } = { api: null };
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          fetchSuggestions: mockFetchSuggestions,
          dropdown: { open: 'always' as const },
          inputRef: (a: ElasticInputAPI) => { handle.api = a; },
        }),
      );
      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, 'stat');
      expect(await waitFor(dropdownVisible)).toBe(true);
      await userEvent.keyboard('{ArrowDown}');

      expect(handle.api!.acceptSuggestion()).toBe(true);
      handle.api!.blur();
      expect(editorText()).toBe('status:');
      await new Promise(r => setTimeout(r, 400));
      expect(dropdownVisible()).toBe(false);
    });
  });

  describe('typing right after an accept', () => {
    it('text typed in the same frame as an accept keeps its own list', async () => {
      // The accept shows the next list a frame later, from the text as it was
      // then: over anything typed in that frame it would be the wrong list
      const handle: { api: ElasticInputAPI | null } = { api: null };
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          fetchSuggestions: mockFetchSuggestions,
          dropdown: { open: 'always' as const },
          inputRef: (a: ElasticInputAPI) => { handle.api = a; },
        }),
      );
      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      const highlighted = () => (document.querySelector('.ei-dropdown-item--selected')?.textContent ?? '').toLowerCase();
      await editor.click();
      await userEvent.type(editor, 'is_v');
      expect(await waitFor(() => highlighted().includes('vip'))).toBe(true);
      await userEvent.keyboard('{Enter}');
      expect(await waitFor(() => handle.api!.getValue() === 'is_vip:')).toBe(true);
      await userEvent.keyboard('t');
      expect(await waitFor(() => highlighted().includes('true'))).toBe(true);

      expect(handle.api!.acceptSuggestion()).toBe(true);
      expect(handle.api!.getValue()).toBe('is_vip:true ');
      document.execCommand('insertText', false, 'lev'); // typed before the frame is out
      expect(await waitFor(() => handle.api!.getValue() === 'is_vip:true lev')).toBe(true);
      await new Promise(r => setTimeout(r, 300));
      expect(highlighted()).toContain('level');
    });
  });

  describe('always-mode operator suppression', () => {
    async function setCaret(editorEl: HTMLElement, offset: number) {
      setCaretCharOffset(editorEl, offset);
      // handleKeyUp only runs nav logic when e.key is a nav key — dispatch a
      // proper KeyboardEvent so suggestion state recomputes at the new caret.
      editorEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
      await new Promise(r => setTimeout(r, 80));
    }

    it('suppresses dropdown when caret is on/inside AND/OR/&&/||', async () => {
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          dropdown: { open: 'always' as const },
        }),
      );
      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, 'status:active AND level:1');
      await new Promise(r => setTimeout(r, 100));

      // 'status:active AND level:1' — AND is at offsets [14, 17)
      // Check |AND (14), A|ND (15), AN|D (16), AND| (17)
      for (const caret of [14, 15, 16, 17]) {
        await setCaret(editorEl, caret);
        expect(dropdownVisible(), `caret=${caret}`).toBe(false);
      }
    });

    it('suppresses dropdown on/inside && and ||', async () => {
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          dropdown: { open: 'always' as const },
        }),
      );
      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, 'a && b || c');
      await new Promise(r => setTimeout(r, 100));

      // 'a && b || c'
      // '&&' at [2, 4), '||' at [7, 9)
      for (const caret of [2, 3, 4, 7, 8, 9]) {
        await setCaret(editorEl, caret);
        expect(dropdownVisible(), `caret=${caret}`).toBe(false);
      }
    });

    it('suppresses dropdown when caret is on/inside ~fuzzy', async () => {
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          dropdown: { open: 'always' as const },
        }),
      );
      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, '"hello"~2');
      await new Promise(r => setTimeout(r, 100));

      // '"hello"~2' — TILDE '~2' is at offsets [7, 9)
      for (const caret of [7, 8, 9]) {
        await setCaret(editorEl, caret);
        expect(dropdownVisible(), `caret=${caret}`).toBe(false);
      }
    });

    it('suppresses dropdown when caret is on/inside NOT keyword', async () => {
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          dropdown: { open: 'always' as const },
        }),
      );
      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, 'NOT status:active');
      await new Promise(r => setTimeout(r, 100));

      // 'NOT status:active' — NOT at [0, 3)
      for (const caret of [0, 1, 2, 3]) {
        await setCaret(editorEl, caret);
        expect(dropdownVisible(), `caret=${caret}`).toBe(false);
      }
    });

    it('does NOT suppress dropdown for prefix operators +/-/!', async () => {
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          dropdown: { open: 'always' as const },
        }),
      );
      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, '-');
      await new Promise(r => setTimeout(r, 150));

      // After typing '-', the caret is at offset 1 (just after the prefix op).
      // The dropdown should still surface field suggestions.
      expect(dropdownVisible()).toBe(true);
    });

    it('suppresses dropdown when caret is on/inside ^boost', async () => {
      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          dropdown: { open: 'always' as const },
        }),
      );
      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, '(abc)^5');
      await new Promise(r => setTimeout(r, 100));

      // '(abc)^5' — BOOST '^5' is at offsets [5, 7)
      for (const caret of [5, 6, 7]) {
        await setCaret(editorEl, caret);
        expect(dropdownVisible(), `caret=${caret}`).toBe(false);
      }
    });
  });

  describe('loading spinner on subsequent slow fetches', () => {
    it('shows "Searching..." on subsequent slow fetch (unified behavior)', async () => {
      const FETCH_MS = 600;
      const slowFetch = (fieldName: string, partial: string): Promise<SuggestionItem[]> => {
        if (fieldName !== 'status') return Promise.resolve([]);
        const lower = partial.toLowerCase();
        return new Promise(resolve => setTimeout(() => resolve(
          STATUS_VALUES.filter(v => v.includes(lower)).map(v => ({ text: v }))
        ), FETCH_MS));
      };

      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS,
          fetchSuggestions: slowFetch,
          dropdown: { open: 'always' as const, loadingDelay: 100 },
        }),
      );

      const editor = page.elementLocator(document.querySelector(EDITOR) as HTMLElement);
      await editor.click();
      await userEvent.type(editor, 'status:a');

      // First fetch: "Searching..." should appear after loadingDelay, then results
      expect(await waitFor(() => dropdownText().includes('Searching'))).toBe(true);
      expect(await waitFor(() => dropdownText().includes('active'), 2000)).toBe(true);

      // Sanity: spinner is gone once results are in
      expect(dropdownText()).not.toContain('Searching');

      // Second keystroke while still in async context — this is the new behavior.
      // Previously the dropdown would "freeze" on the last results for the whole
      // 600ms; now it should flip to "Searching..." after loadingDelay.
      await userEvent.type(editor, 'c');

      expect(await waitFor(() => dropdownText().includes('Searching'), 1000)).toBe(true);
      expect(await waitFor(() => dropdownText().includes('active') && !dropdownText().includes('Searching'), 2000)).toBe(true);
    });
  });

  describe('wildcard value acceptance preserves colon', () => {
    it('accepting a quoted suggestion for a wildcard partial keeps the colon', async () => {
      // fetchSuggestions returns a quoted value for the special-char match
      const fetch = (fieldName: string, partial: string): Promise<SuggestionItem[]> => {
        if (fieldName !== 'code') return Promise.resolve([]);
        const items = [{ text: '"?N"', label: '?N' }];
        return Promise.resolve(
          items.filter(i => i.label.toLowerCase().includes(partial.toLowerCase()))
        );
      };

      const FIELDS_WITH_CODE: FieldConfig[] = [
        ...FIELDS,
        { name: 'code', label: 'Code', type: 'string' },
      ];

      renderInto(
        React.createElement(ElasticInput, {
          fields: FIELDS_WITH_CODE,
          fetchSuggestions: fetch,
          dropdown: { open: 'always' as const },
        }),
      );

      const editorEl = document.querySelector(EDITOR) as HTMLElement;
      const editor = page.elementLocator(editorEl);
      await editor.click();
      await userEvent.type(editor, 'code:?N');
      await new Promise(r => setTimeout(r, 200));

      // Dropdown should show the ?N suggestion
      expect(await waitFor(() => dropdownText().includes('?N'))).toBe(true);

      // Accept the suggestion
      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('{Tab}');
      await new Promise(r => setTimeout(r, 100));

      // Should be code:"?N", NOT code"?N"
      const text = editorText();
      expect(text).toContain('code:');
      expect(text).toBe('code:"?N" ');
    });
  });
});
