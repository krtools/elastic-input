/**
 * features.valueNavigation: Tab / Shift+Tab select the next / previous value,
 * a landing opens the field's full list with nothing highlighted, and focus
 * leaves the input at either end (§14).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import * as React from 'react';
import { ElasticInput } from '../../components/ElasticInput';
import { ElasticInputAPI, ElasticInputProps, FieldConfig } from '../../types';
import { renderInto, cleanup } from './renderHelper';
import { waitFor, pause, q, qa } from './helpers';

afterEach(cleanup);

const FIELDS: FieldConfig[] = [
  { name: 'filter1', type: 'string' },
  { name: 'filter2', type: 'string' },
  { name: 'filter3', type: 'string' },
  { name: 'is_vip', type: 'boolean' },
  { name: 'name', type: 'string' },
];

const EXAMPLE = 'filter1:value1 standaloneValue filter2:value2 filter3:(value3a value3b) ';

const selected = () => window.getSelection()?.toString() ?? '';
const items = () => qa('.ei-dropdown-item');
const label = (el: Element | null) => el ? (el.textContent ?? '').replace(/boolean$/, '') : null;
const highlighted = () => label(q('.ei-dropdown-item--selected'));

/** The input between two buttons, so a Tab that leaves it has somewhere to go. */
async function setup(value: string, selection: number, props: Partial<ElasticInputProps> = {}) {
  const handle: { api: ElasticInputAPI | null } = { api: null };
  renderInto(React.createElement('div', null,
    React.createElement('button', { id: 'before' }, 'before'),
    React.createElement(ElasticInput, {
      fields: FIELDS,
      features: { valueNavigation: true },
      ...props,
      inputRef: (a: ElasticInputAPI) => { handle.api = a; },
    }),
    React.createElement('button', { id: 'after' }, 'after'),
  ));
  const editorEl = q('.ei-editor')!;
  await page.elementLocator(editorEl).click();
  // The focus shows its list a frame later. Firefox and WebKit return from the
  // click before that, and the list would then open on the value set below.
  await waitFor(() => items().length > 0, 500);
  handle.api!.set({ value, selection });
  expect(await waitFor(() => handle.api?.getValue() === value)).toBe(true);
  await pause(50);
  return { api: () => handle.api!, editorEl };
}

const tab = async () => { await userEvent.keyboard('{Tab}'); await pause(80); };
const shiftTab = async () => { await userEvent.keyboard('{Shift>}{Tab}{/Shift}'); await pause(80); };

describe('value navigation', () => {
  it('Shift+Tab walks back through the values, then leaves the input backwards', async () => {
    const { editorEl } = await setup(EXAMPLE, EXAMPLE.length);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) { await shiftTab(); seen.push(selected()); }
    expect(seen).toEqual(['value3a value3b', 'value2', 'standaloneValue', 'value1']);
    expect(document.activeElement).toBe(editorEl);
    await shiftTab();
    expect(document.activeElement?.id).toBe('before');
  });

  it('Tab walks forward through the values, then leaves the input forwards', async () => {
    const { editorEl } = await setup(EXAMPLE, 0);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) { await tab(); seen.push(selected()); }
    expect(seen).toEqual(['value1', 'standaloneValue', 'value2', 'value3a value3b']);
    expect(document.activeElement).toBe(editorEl);
    await tab();
    expect(document.activeElement?.id).toBe('after');
  });

  it('a landing opens the field\'s full list with nothing highlighted; arrows then Tab take a row', async () => {
    const { api } = await setup('is_vip:true', 0);
    await tab();
    expect(selected()).toBe('true');
    expect(await waitFor(() => items().length === 2)).toBe(true);
    expect(items().map(label)).toEqual(['true', 'false']);
    expect(highlighted()).toBeNull();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(await waitFor(() => highlighted() === 'false')).toBe(true);
    await tab(); // a highlight is accepted before any navigation
    expect(await waitFor(() => api().getValue().startsWith('is_vip:false'))).toBe(true);
  });

  it('typing after a landing replaces the value', async () => {
    const { api } = await setup('is_vip:true', 0);
    await tab();
    await userEvent.keyboard('f');
    expect(await waitFor(() => api().getValue() === 'is_vip:f')).toBe(true);
  });

  it("'whole' selects quotes and modifiers, and a multi-token stop opens no list", async () => {
    await setup('name:"jon smith"~2', 0, { features: { valueNavigation: { select: 'whole' } } });
    await tab();
    expect(selected()).toBe('"jon smith"~2');
    await pause(150);
    expect(items()).toHaveLength(0);
  });

  it('contiguousTerms lands on a run of bare terms as one value', async () => {
    await setup('a:1 standalone value b:2', 3, { features: { valueNavigation: { contiguousTerms: true } } });
    await tab();
    expect(selected()).toBe('standalone value');
  });

  it('a whole-query selection goes to the first value on Tab', async () => {
    const { api } = await setup(EXAMPLE, 0);
    api().setSelection(0, EXAMPLE.length);
    await pause(50);
    await tab();
    expect(selected()).toBe('value1');
  });

  it('onTab takes precedence', async () => {
    const { editorEl } = await setup(EXAMPLE, 0, { onTab: () => ({ accept: false }) });
    await tab();
    expect(selected()).toBe('');
    expect(document.activeElement).toBe(editorEl);
  });

  it('is off by default: Tab leaves the input', async () => {
    await setup(EXAMPLE, 0, { features: {} });
    await tab();
    expect(document.activeElement?.id).toBe('after');
  });
});
