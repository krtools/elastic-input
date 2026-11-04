/**
 * dropdown.autoSelect presets decide when the first suggestion is
 * pre-highlighted, and a dropdown.open or autoSelect callback is told what
 * caused the update through `source` (§7.10, §7.12). A boolean field keeps
 * the suggestions synchronous, so every update goes through the highlight rule.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import * as React from 'react';
import { ElasticInput } from '../../components/ElasticInput';
import { DropdownConfig, DropdownOpenContext, DropdownSource, ElasticInputAPI, FieldConfig } from '../../types';
import { renderInto, cleanup } from './renderHelper';
import { waitFor, pause } from './helpers';

afterEach(cleanup);

const FIELDS: FieldConfig[] = [{ name: 'is_vip', type: 'boolean' }];

const items = () => Array.from(document.querySelectorAll('.ei-dropdown-item'));
// A row's text ends with its type badge
const label = (el: Element | null) => el ? (el.textContent ?? '').replace(/boolean$/, '') : null;
const labels = () => items().map(el => label(el));
const selectedLabel = () => label(document.querySelector('.ei-dropdown-item--selected'));

function setup(dropdown: DropdownConfig = {}) {
  const handle: { api: ElasticInputAPI | null } = { api: null };
  renderInto(React.createElement(ElasticInput, {
    fields: FIELDS,
    inputRef: (a: ElasticInputAPI) => { handle.api = a; },
    dropdown,
  }));
  const editorEl = document.querySelector('.ei-editor') as HTMLElement;
  return { api: () => handle.api!, editorEl, editor: page.elementLocator(editorEl) };
}

async function typeInto(editor: ReturnType<typeof page.elementLocator>, text: string) {
  await editor.click();
  await userEvent.type(editor, text);
  expect(await waitFor(() => items().length > 0)).toBe(true);
  await pause(50);
}

async function caretLeft() {
  await userEvent.keyboard('{ArrowLeft}');
  await pause(100);
}

describe('autoSelect presets', () => {
  it("'partial' (default) highlights a typed partial and keeps it across a caret move", async () => {
    const t = setup();
    await typeInto(t.editor, 'is_vip:t');
    expect(labels()).toEqual(['true']);
    expect(selectedLabel()).toBe('true');
    await caretLeft();
    expect(selectedLabel()).toBe('true');
  });

  it("'input' highlights only when typing caused the update", async () => {
    const t = setup({ autoSelect: 'input' });
    await typeInto(t.editor, 'is_vip:t');
    expect(selectedLabel()).toBe('true');
    await caretLeft();
    expect(labels()).toEqual(['true']); // the list is still there
    expect(selectedLabel()).toBeNull(); // a caret move does not pre-highlight
    await userEvent.keyboard('{End}{Backspace}');
    await pause(100);
    expect(labels()).toEqual(['true', 'false']);
    expect(selectedLabel()).toBe('true'); // typing again does, even with an empty partial
  });

  it("'always' highlights an empty-partial list, where the default does not", async () => {
    const a = setup();
    await typeInto(a.editor, 'is_vip:');
    expect(labels()).toEqual(['true', 'false']);
    expect(selectedLabel()).toBeNull();
    cleanup();

    const b = setup({ autoSelect: 'always' });
    await typeInto(b.editor, 'is_vip:');
    expect(selectedLabel()).toBe('true');
  });

  it("'never' leaves the arrow keys as the only way to a highlight", async () => {
    const t = setup({ autoSelect: 'never' });
    await typeInto(t.editor, 'is_vip:t');
    expect(selectedLabel()).toBeNull();
    await userEvent.keyboard('{ArrowDown}');
    expect(await waitFor(() => selectedLabel() === 'true')).toBe(true);
  });

  it('a callback and the open callback are both told the source', async () => {
    const seen: DropdownSource[] = [];
    const opened: DropdownSource[] = [];
    const t = setup({
      autoSelect: (ctx: DropdownOpenContext) => { seen.push(ctx.source); return false; },
      open: (ctx: DropdownOpenContext) => { opened.push(ctx.source); return null; },
    });
    await typeInto(t.editor, 'is_vip:t');
    expect(selectedLabel()).toBeNull(); // the callback said no
    await caretLeft();
    await t.editor.click();
    await pause(100);
    t.api().openDropdown();
    await pause(100);
    for (const s of ['typing', 'arrowKeys', 'click', 'api'] as const) {
      expect(seen, `autoSelect saw ${seen.join(',')}`).toContain(s);
      expect(opened, `open saw ${opened.join(',')}`).toContain(s);
    }
  });
});
