/**
 * The controlled `value` prop is an external edit only when the prop itself
 * changes. A re-render that passes the same value again must never reset the
 * editor, even when the editor is ahead of it — that undid keystrokes the
 * parent had not rendered yet (BEHAVIORS §9.3.5).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { ElasticInput } from '../../components/ElasticInput';
import { ElasticInputAPI, FieldConfig } from '../../types';
import { renderInto, cleanup } from './renderHelper';
import { waitFor, pause, q } from './helpers';

afterEach(cleanup);

const FIELDS: FieldConfig[] = [{ name: 'status', type: 'string' }];

interface Harness {
  api: ElasticInputAPI | null;
  log: string[];
  /** Re-renders the parent with its current value. */
  rerender: () => void;
  /** Sets the parent's value from outside the input. */
  setValue: (v: string) => void;
  parentValue: () => string;
}

const insert = (ch: string) => document.execCommand('insertText', false, ch);

/**
 * A controlled parent with an inline `onChange` (a new function every render,
 * which re-runs the controlled-value effect on every render). `echo: false`
 * keeps the parent's value where it is, like an app that only stores the
 * query on search.
 */
function mount(echo: boolean): Harness {
  const h: Harness = { api: null, log: [], rerender: () => {}, setValue: () => {}, parentValue: () => '' };
  const Parent = () => {
    const [value, setValue] = React.useState('');
    const [, setTick] = React.useState(0);
    h.rerender = () => setTick(t => t + 1);
    h.setValue = setValue;
    h.parentValue = () => value;
    // The race: a re-render committed synchronously, then a key delivered
    // before that render's passive effects have run. React 16 flushes pending
    // passive effects before each discrete event; delivering the key from
    // inside another handler skips that, which is the order React 18 gives.
    const commitThenType = () => {
      ReactDOM.flushSync(() => setTick(t => t + 1));
      insert('b');
    };
    return React.createElement('div', null,
      React.createElement('button', { id: 'race', onClick: commitThenType }, 'race'),
      React.createElement(ElasticInput, {
        fields: FIELDS,
        value,
        onChange: (v: string) => { h.log.push(v); if (echo) setValue(v); },
        inputRef: (a: ElasticInputAPI) => { h.api = a; },
      }),
    );
  };
  renderInto(React.createElement(Parent));
  return h;
}

async function typeInto(h: Harness, text: string) {
  const editorEl = q('.ei-editor')!;
  await page.elementLocator(editorEl).click();
  await userEvent.keyboard(text);
  expect(await waitFor(() => h.api?.getValue() === text)).toBe(true);
  await pause(350); // past the typing group and any pending effects
  h.log.length = 0;
  return editorEl;
}

describe('controlled value', () => {
  it('a keystroke delivered before a re-render\'s effects have run is kept', async () => {
    const h = mount(true);
    const editorEl = await typeInto(h, 'red ri');

    q('#race')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(h.log).toEqual(['red rib']); // not followed by a reset to 'red ri'
    expect(editorEl.textContent).toBe('red rib');
    expect(h.api!.getSelection()).toEqual({ start: 7, end: 7 });

    insert('b'); insert('o'); insert('n');
    expect(await waitFor(() => h.parentValue() === 'red ribbon')).toBe(true);
    expect(editorEl.textContent).toBe('red ribbon');
    expect(h.api!.getSelection()).toEqual({ start: 10, end: 10 });
  });

  it('a re-render with the same value never resets an editor that is ahead of it', async () => {
    const h = mount(false); // the parent keeps '' while the user types
    const editorEl = await typeInto(h, 'abc');

    h.rerender();
    await pause(100);
    expect(editorEl.textContent).toBe('abc');
    expect(h.api!.getValue()).toBe('abc');
    expect(h.log).toEqual([]); // no onChange('') announcing a reset
  });

  it('a changed value still replaces the text, whatever the editor held', async () => {
    const h = mount(false);
    const editorEl = await typeInto(h, 'abc');

    h.setValue('status:active');
    expect(await waitFor(() => editorEl.textContent === 'status:active')).toBe(true);
    expect(h.api!.getValue()).toBe('status:active');

    // Back to the value it had at mount: a change, so it applies too.
    h.setValue('');
    expect(await waitFor(() => editorEl.textContent === '')).toBe(true);
    expect(h.api!.getValue()).toBe('');
  });
});
