/**
 * api.set({ value, selection }) updates the value and the selection as one
 * edit: one onChange, one undo entry, the caret placed where asked. It closes
 * the dropdown and never steals focus.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import * as React from 'react';
import { ElasticInput } from '../../components/ElasticInput';
import { ElasticInputAPI, ElasticInputProps, FieldConfig } from '../../types';
import { getSelectionCharRange } from '../../utils/cursorUtils';
import { renderInto, cleanup } from './renderHelper';
import { waitFor, pause, pointAt } from './helpers';

afterEach(cleanup);

const FIELDS: FieldConfig[] = [{ name: 'status', type: 'string' }];

const isOpen = () => document.querySelectorAll('.ei-dropdown-item').length > 0;

function setup(props: Partial<ElasticInputProps> = {}) {
  const handle: { api: ElasticInputAPI | null } = { api: null };
  const changes: string[] = [];
  renderInto(React.createElement(ElasticInput, {
    fields: FIELDS,
    onChange: (q: string) => { changes.push(q); },
    ...props,
    inputRef: (a: ElasticInputAPI) => { handle.api = a; },
  }));
  const editorEl = document.querySelector('.ei-editor') as HTMLElement;
  return { handle, changes, editorEl, editor: page.elementLocator(editorEl) };
}

/** Focus the editor and type `text`, letting the typing undo group close. */
async function typeAndSettle(editor: ReturnType<typeof page.elementLocator>, text: string) {
  await editor.click();
  await userEvent.type(editor, text);
  await pause(400); // > typing-group debounce (300ms)
}

describe('api.set', () => {
  it('sets value and caret as one edit: one onChange, one undo step', async () => {
    const { handle, changes, editorEl, editor } = setup();
    await typeAndSettle(editor, 'foo');
    changes.length = 0;

    handle.api!.set({ value: 'status:()', selection: 8 });
    expect(handle.api!.getValue()).toBe('status:()');
    expect(editorEl.textContent).toBe('status:()');
    expect(getSelectionCharRange(editorEl)).toEqual({ start: 8, end: 8 });
    expect(changes).toEqual(['status:()']);

    // Typing lands at the caret that was set
    await userEvent.keyboard('x');
    expect(await waitFor(() => handle.api!.getValue() === 'status:(x)')).toBe(true);
    await pause(400);

    await userEvent.keyboard('{Control>}z{/Control}');
    expect(await waitFor(() => handle.api!.getValue() === 'status:()')).toBe(true);
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(await waitFor(() => handle.api!.getValue() === 'foo')).toBe(true);
  });

  it('accepts a selection range and clamps it to the value', async () => {
    const { handle, editorEl, editor } = setup();
    await typeAndSettle(editor, 'foo');

    handle.api!.set({ value: 'status:active', selection: { start: 7, end: 13 } });
    expect(getSelectionCharRange(editorEl)).toEqual({ start: 7, end: 13 });

    handle.api!.set({ selection: { start: -5, end: 99 } });
    expect(getSelectionCharRange(editorEl)).toEqual({ start: 0, end: 13 });
  });

  it('selection only: moves the caret without an onChange or an undo entry', async () => {
    const { handle, changes, editorEl, editor } = setup();
    await typeAndSettle(editor, 'one');
    await userEvent.type(editor, ' two');
    await pause(400);
    changes.length = 0;

    handle.api!.set({ selection: 1 });
    expect(getSelectionCharRange(editorEl)).toEqual({ start: 1, end: 1 });
    expect(changes).toEqual([]);

    await userEvent.keyboard('{Control>}z{/Control}');
    expect(await waitFor(() => handle.api!.getValue() === 'one')).toBe(true);
  });

  it('setting the current value again does nothing', async () => {
    const { handle, changes, editor } = setup();
    await typeAndSettle(editor, 'foo');
    changes.length = 0;

    handle.api!.set({ value: 'foo' });
    handle.api!.set({});
    expect(changes).toEqual([]);
  });

  it('value only: leaves the caret where it was', async () => {
    const { handle, editorEl, editor } = setup();
    await typeAndSettle(editor, 'foo bar');
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(getSelectionCharRange(editorEl)).toEqual({ start: 3, end: 3 });

    handle.api!.set({ value: 'foo baz qux' });
    expect(getSelectionCharRange(editorEl)).toEqual({ start: 3, end: 3 });
  });

  it('closes the dropdown', async () => {
    const { handle, editor } = setup();
    await editor.click();
    await userEvent.type(editor, 'st');
    expect(await waitFor(isOpen)).toBe(true);

    handle.api!.set({ value: 'status:x', selection: 8 });
    expect(await waitFor(() => !isOpen())).toBe(true);
    await pause(300);
    expect(isOpen()).toBe(false);
  });

  it('does not steal focus when the input is unfocused', async () => {
    const { handle, editorEl } = setup({ defaultValue: 'foo' });
    expect(document.activeElement).not.toBe(editorEl);

    handle.api!.set({ value: 'status:active', selection: 3 });
    expect(handle.api!.getValue()).toBe('status:active');
    expect(editorEl.textContent).toBe('status:active');
    expect(document.activeElement).not.toBe(editorEl);
  });

  it('API reads are current immediately, even inside a React event handler', async () => {
    const seen: { value: string; ast: string; errors: number }[] = [];
    const { handle, editor } = setup({
      onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== 'F2') return;
        const api = handle.api!;
        api.set({ value: 'status:(', selection: 8 });
        seen.push({
          value: api.getValue(),
          ast: JSON.stringify(api.getAST()),
          errors: api.getValidationErrors().length,
        });
      },
    });
    await typeAndSettle(editor, 'foo');

    await userEvent.keyboard('{F2}');
    expect(seen.length).toBe(1);
    expect(seen[0].value).toBe('status:(');
    expect(seen[0].ast).toContain('"status"');
    expect(seen[0].errors).toBeGreaterThan(0); // unclosed paren
  });
});

describe('api.getSelection', () => {
  it('returns the caret as a collapsed range', async () => {
    const { handle, editor } = setup();
    await editor.click();
    await userEvent.type(editor, 'status:x');
    expect(handle.api!.getSelection()).toEqual({ start: 8, end: 8 });

    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(handle.api!.getSelection()).toEqual({ start: 6, end: 6 });
  });

  it('round-trips with setSelection and set', async () => {
    const { handle } = setup({ defaultValue: 'status:active' });

    handle.api!.setSelection(7, 13);
    expect(handle.api!.getSelection()).toEqual({ start: 7, end: 13 });

    handle.api!.set({ selection: { start: 0, end: 6 } });
    expect(handle.api!.getSelection()).toEqual({ start: 0, end: 6 });
  });

  it('reflects a keyboard selection, ordered start to end', async () => {
    const { handle, editor } = setup();
    await editor.click();
    await userEvent.type(editor, 'status:x');

    await userEvent.keyboard('{Shift>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Shift}');
    expect(handle.api!.getSelection()).toEqual({ start: 5, end: 8 });
  });

  it('is null when the selection is not in the editor', async () => {
    const { handle } = setup({ defaultValue: 'status:active' });
    expect(handle.api!.getSelection()).toBeNull();

    // Select text elsewhere on the page
    const other = document.createElement('p');
    other.textContent = 'elsewhere';
    document.body.appendChild(other);
    try {
      handle.api!.setSelection(1, 3);
      expect(handle.api!.getSelection()).toEqual({ start: 1, end: 3 });

      const range = document.createRange();
      range.selectNodeContents(other);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      expect(handle.api!.getSelection()).toBeNull();
    } finally {
      other.remove();
    }
  });

  it('still reports the selection after focus moves to a button', async () => {
    const { handle, editorEl } = setup({ defaultValue: 'status:active' });
    const button = document.createElement('button');
    document.body.appendChild(button);
    try {
      handle.api!.setSelection(7, 13);
      button.focus();
      expect(document.activeElement).not.toBe(editorEl);
      expect(handle.api!.getSelection()).toEqual({ start: 7, end: 13 });
    } finally {
      button.remove();
    }
  });
});

// WebKit drops the selection of an editor that loses the focus and starts a
// scripted or keyboard focus at offset 0; the editor remembers it (§10.3)
describe('the selection across a blur', () => {
  /** The editor between two buttons, holding `status:active more` with `active` selected. */
  async function selected(props: Partial<ElasticInputProps> = {}) {
    const handle: { api: ElasticInputAPI | null } = { api: null };
    renderInto(React.createElement('div', null,
      React.createElement('button', { id: 'before' }, 'before'),
      React.createElement(ElasticInput, {
        fields: FIELDS, defaultValue: 'status:active more', dropdown: { open: 'never' }, ...props,
        inputRef: (a: ElasticInputAPI) => { handle.api = a; },
      }),
      React.createElement('button', { id: 'after' }, 'after'),
    ));
    const editorEl = document.querySelector('.ei-editor') as HTMLElement;
    await page.elementLocator(editorEl).click();
    await pause(100);
    handle.api!.setSelection(7, 13);
    await pause(100);
    return { api: handle.api!, editorEl };
  }

  it('is still reported after api.blur(), and api.focus() returns to it', async () => {
    const { api, editorEl } = await selected();
    api.blur();
    await pause(100);
    expect(document.activeElement).not.toBe(editorEl);
    expect(api.getSelection()).toEqual({ start: 7, end: 13 });
    api.focus();
    await pause(100);
    expect(document.activeElement).toBe(editorEl);
    expect(api.getSelection()).toEqual({ start: 7, end: 13 });
    expect(getSelectionCharRange(editorEl)).toEqual({ start: 7, end: 13 });
  });

  it('a selection made by the keyboard is remembered too', async () => {
    const { api } = await selected();
    await userEvent.keyboard('{ArrowRight}{Shift>}{ArrowRight}{ArrowRight}{/Shift}'); // caret at 13, then 13-15
    await pause(100);
    expect(api.getSelection()).toEqual({ start: 13, end: 15 });
    api.blur();
    await pause(100);
    expect(api.getSelection()).toEqual({ start: 13, end: 15 });
    api.focus();
    await pause(100);
    expect(api.getSelection()).toEqual({ start: 13, end: 15 });
  });

  it('Tab away and Shift+Tab back returns to it', async () => {
    const { api, editorEl } = await selected();
    await userEvent.keyboard('{Tab}');
    await pause(100);
    expect(document.activeElement?.id).toBe('after');
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await pause(150);
    expect(document.activeElement).toBe(editorEl);
    expect(api.getSelection()).toEqual({ start: 7, end: 13 });
  });

  it('a click puts the caret where it lands, not back where it was', async () => {
    const { api, editorEl } = await selected();
    api.blur();
    await pause(100);
    const p = pointAt(editorEl, 16); // in "more"
    const e = editorEl.getBoundingClientRect();
    await userEvent.click(editorEl, { position: { x: p.x - e.left, y: p.y - e.top } });
    await pause(150);
    expect(api.getSelection()).toEqual({ start: 16, end: 16 });
  });

  it('is not given back to a text that changed while the editor was blurred', async () => {
    const { api } = await selected();
    api.blur();
    await pause(100);
    api.setValue('something else entirely');
    await pause(100);
    expect(api.getSelection()).not.toEqual({ start: 7, end: 13 });
    api.focus();
    await pause(100);
    const sel = api.getSelection()!;
    expect(sel.start).toBe(sel.end); // a caret, wherever the browser puts it
  });

  it('selectAllOnTabFocus still selects everything on a Tab in', async () => {
    const { api } = await selected({ features: { selectAllOnTabFocus: true } });
    await userEvent.keyboard('{Tab}');
    await pause(100);
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await pause(200);
    expect(api.getSelection()).toEqual({ start: 0, end: 18 });
  });
});
