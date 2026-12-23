/**
 * mode="simple": the query as boxes. Rendering, caret snapping, the keys at a
 * box's edges, removal, wrap-on-space and normalising, Tab and focus.
 * In comments `|` is the caret.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import * as React from 'react';
import { ElasticInput } from '../../components/ElasticInput';
import { ElasticInputAPI, ElasticInputProps, FieldConfig } from '../../types';
import { renderInto, cleanup } from './renderHelper';
import { waitFor, pause, q, qa, fireClipboard, firePaste, pointAt, MouseStep } from './helpers';

afterEach(cleanup);

const FIELDS: FieldConfig[] = [
  { name: 'status', type: 'string' },
  { name: 'name', type: 'string' },
  { name: 'a', type: 'string' },
  { name: 'b', type: 'string' },
];

interface Harness {
  api: () => ElasticInputAPI;
  editorEl: HTMLElement;
  changes: string[];
  searches: string[];
  setProps: (p: Partial<ElasticInputProps>) => void;
}

/** The input between two buttons, in simple mode, with its value and selection set. */
async function setup(value: string, selection: number | { start: number; end: number } | null, props: Partial<ElasticInputProps> = {}): Promise<Harness> {
  const handle: { api: ElasticInputAPI | null; setProps: (p: Partial<ElasticInputProps>) => void } = { api: null, setProps: () => {} };
  const changes: string[] = [];
  const searches: string[] = [];
  function Wrapper() {
    const [extra, setExtra] = React.useState<Partial<ElasticInputProps>>({});
    handle.setProps = p => setExtra(prev => ({ ...prev, ...p }));
    return React.createElement('div', { style: { width: 520, padding: 20 } },
      React.createElement('button', { id: 'before' }, 'before'),
      React.createElement(ElasticInput, {
        fields: FIELDS,
        mode: 'simple',
        dropdown: { open: 'manual' },
        defaultValue: value,
        onChange: (v: string) => { changes.push(v); },
        onSearch: (v: string) => { searches.push(v); },
        ...props,
        ...extra,
        inputRef: (a: ElasticInputAPI) => { handle.api = a; },
      } as ElasticInputProps),
      React.createElement('button', { id: 'after' }, 'after'),
    );
  }
  renderInto(React.createElement(Wrapper));
  const editorEl = q('.ei-editor')!;
  expect(await waitFor(() => handle.api?.getValue() === value)).toBe(true);
  if (selection !== null) {
    // Not a click: one past the last box would add the space to type after
    const sel = typeof selection === 'number' ? { start: selection, end: selection } : selection;
    handle.api!.setSelection(sel.start, sel.end);
    await pause(60);
  }
  changes.length = 0;
  return { api: () => handle.api!, editorEl, changes, searches, setProps: p => handle.setProps(p) };
}

const key = async (keys: string, wait = 70) => { await userEvent.keyboard(keys); await pause(wait); };
const sel = (h: Harness) => h.api().getSelection();
const caret = (n: number) => ({ start: n, end: n });
const boxTexts = () => qa('.ei-box').map(el => el.textContent);
const selectedBox = () => q('.ei-box--selected')?.textContent ?? null;
const activeBox = () => q('.ei-box--active')?.textContent ?? null;

/** A real click at a fraction of an element's first line box. */
async function clickOn(editorEl: HTMLElement, el: Element, fx = 0.5, dx = 0) {
  const r = el.getClientRects()[0];
  const e = editorEl.getBoundingClientRect();
  await userEvent.click(editorEl, { position: { x: r.left + r.width * fx + dx - e.left, y: r.top + r.height / 2 - e.top } });
  await pause(80);
}

/** The colours painted at viewport points, read from a screenshot of the editor. */
async function coloursAt(editorEl: HTMLElement, points: { x: number; y: number }[]): Promise<number[][]> {
  // Not saved, the screenshot comes back as the base64 string itself
  const shot = await page.screenshot({ element: editorEl, base64: true, save: false }) as string | { base64: string };
  const img = new Image();
  img.src = `data:image/png;base64,${typeof shot === 'string' ? shot : shot.base64}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const r = editorEl.getBoundingClientRect();
  const scale = img.width / r.width;
  return points.map(p => Array.from(ctx.getImageData(Math.round((p.x - r.left) * scale), Math.round((p.y - r.top) * scale), 1, 1).data.slice(0, 3)));
}
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 8);

describe('simple mode: rendering', () => {
  it('wraps each top-level operand in a box and leaves the text as it is', async () => {
    const text = 'status:active (some free text) name:jon OR free words';
    const h = await setup(text, null);
    expect(boxTexts()).toEqual(['status:active', '(some free text)', 'name:jon', 'free words']);
    expect(h.editorEl.textContent).toBe(text);
    expect(h.api().getValue()).toBe(text);
    expect(qa('.ei-box__remove').length).toBe(4);
    expect(qa('.ei-box__label').map(el => el.textContent)).toEqual(['status:', 'name:']);
  });

  it('shows a group’s parens at no width, and keeps them when the group has a boost', async () => {
    await setup('status:(a b) name:(c d)^2', null);
    const parens = qa('.ei-box__paren');
    expect(parens.map(el => el.textContent)).toEqual(['(', ')']);
    expect(parens.every(el => el.getBoundingClientRect().width === 0)).toBe(true);
    expect(qa('.ei-box__value').map(el => el.textContent)).toEqual(['a b', '(c d)^2']);
  });

  it('does not change the height of the input, and renders no boxes in editor mode', async () => {
    const text = 'status:active name:jon free';
    const h = await setup(text, null);
    const boxed = h.editorEl.offsetHeight;
    h.setProps({ mode: 'editor' });
    expect(await waitFor(() => qa('.ei-box').length === 0)).toBe(true);
    expect(h.editorEl.offsetHeight).toBe(boxed);
    expect(h.editorEl.textContent).toBe(text);
  });

  it('marks the box the caret is in', async () => {
    const h = await setup('status:active name:jon', 9);
    expect(activeBox()).toBe('status:active');
    h.api().setSelection(20, 20);
    expect(await waitFor(() => activeBox() === 'name:jon')).toBe(true);
  });
});

describe('simple mode: the caret stays out of frames', () => {
  it('a click on a label puts the caret at the value’s start', async () => {
    const h = await setup('a:1 status:active', 0);
    await clickOn(h.editorEl, qa('.ei-box__label')[1]);
    expect(sel(h)).toEqual(caret(11));
  });

  it('typing after a click on a label goes into the value', async () => {
    const h = await setup('a:1 status:(x y)', 0);
    await clickOn(h.editorEl, qa('.ei-box__label')[1]);
    await key('Z');
    expect(h.api().getValue()).toBe('a:1 status:(Zx y)');
  });

  it('a selection set into a frame is moved to the value', async () => {
    const h = await setup('a:1 status:(x y)', 0);
    h.api().setSelection(6, 6);
    expect(await waitFor(() => sel(h)?.start === 12)).toBe(true);
    h.api().setSelection(16, 16); // after the hidden )
    expect(await waitFor(() => sel(h)?.start === 15)).toBe(true);
  });

  it('a triple-click on a box selects its value region', async () => {
    const h = await setup('a:1 status:(x y) b:2', 0);
    const r = qa('.ei-box__value')[1].getClientRects()[0];
    const e = h.editorEl.getBoundingClientRect();
    await userEvent.tripleClick(h.editorEl, { position: { x: r.left + 3 - e.left, y: r.top + r.height / 2 - e.top } });
    await pause(80);
    expect(sel(h)).toEqual({ start: 12, end: 15 });
  });
});

// Real pointer input, held as a hand holds it. A frame after the press that
// gives the input focus its content is rebuilt, so no click event follows the
// release: the snap is the release's own, not the click's
describe('simple mode: the pointer released', () => {
  type Pt = { x: number; y: number };
  /** A press at `from`, held, dragged to `to` when given, and released. */
  async function press(from: Pt, to?: Pt) {
    const steps: MouseStep[] = [{ type: 'move', x: from.x, y: from.y }, { type: 'down', clickCount: 1 }, { type: 'wait', ms: 120 }];
    for (let i = 1; to && i <= 6; i++) {
      steps.push({ type: 'move', x: from.x + (to.x - from.x) * i / 6, y: from.y + (to.y - from.y) * i / 6 }, { type: 'wait', ms: 15 });
    }
    steps.push({ type: 'up', clickCount: 1 });
    await commands.mouseGesture(steps);
    await pause(150);
  }
  /** Whether the selection's moving end is its left end. */
  const backward = () => {
    const s = window.getSelection()!;
    const r = s.getRangeAt(0);
    return !r.collapsed && s.focusNode === r.startContainer && s.focusOffset === r.startOffset;
  };

  it('a click on a label of an input without focus puts the caret in the value', async () => {
    const h = await setup('a:1 status:active', null);
    await press(pointAt(h.editorEl, 7)); // sta|tus
    expect(document.activeElement).toBe(h.editorEl);
    expect(sel(h)).toEqual(caret(11));
    expect(activeBox()).toBe('status:active');
    await key('x');
    expect(h.api().getValue()).toBe('a:1 status:xactive');
  });

  it('the list after that click is the value’s, not the field name’s', async () => {
    const fields: FieldConfig[] = [{ name: 'is_vip', type: 'boolean' }, { name: 'a', type: 'string' }];
    const h = await setup('a:1 is_vip:tr', null, { fields, dropdown: { open: 'always' } });
    await press(pointAt(h.editorEl, 7)); // is_|vip
    expect(sel(h)).toEqual(caret(11));
    expect(await waitFor(() => qa('.ei-dropdown-item').length > 0)).toBe(true);
    expect(qa('.ei-dropdown-item').map(r => r.textContent!.replace(/boolean$/, ''))).toEqual(['true']);
  });

  it('a drag that gives the input focus is snapped when it is released', async () => {
    const h = await setup('a:1 status:active', null);
    await press(pointAt(h.editorEl, 14), pointAt(h.editorEl, 6)); // from act|ive back into the label
    expect(sel(h)).toEqual({ start: 11, end: 14 });
    expect(backward()).toBe(true);
  });

  it('a drag released outside the input is snapped', async () => {
    const h = await setup('status:active', 13);
    const from = pointAt(h.editorEl, 10);
    await press(from, { x: h.editorEl.getBoundingClientRect().left - 12, y: from.y });
    expect(sel(h)).toEqual({ start: 7, end: 10 });
  });

  it('a drag across boxes takes whole boxes when it is released', async () => {
    const h = await setup('a:1 status:active name:jon b:2', 0);
    await press(pointAt(h.editorEl, 6), pointAt(h.editorEl, 24)); // st|atus to j|on
    expect(sel(h)).toEqual({ start: 4, end: 26 });
    expect(backward()).toBe(false);
    expect(fireClipboard(h.editorEl, 'copy').text).toBe('status:active name:jon');
    expect(h.changes).toEqual([]);
    await key('{Backspace}');
    expect(h.api().getValue()).toBe('a:1 b:2');
  });

  it('and keeps its direction, so Shift+Arrow goes on from where it was released', async () => {
    const h = await setup('a:1 status:active name:jon', 0);
    await press(pointAt(h.editorEl, 24), pointAt(h.editorEl, 6));
    expect(sel(h)).toEqual({ start: 4, end: 26 });
    expect(backward()).toBe(true);
    await key('{Shift>}{ArrowLeft}{/Shift}'); // a box more at the end that was moved
    expect(sel(h)).toEqual({ start: 0, end: 26 });
    await key('{Shift>}{ArrowRight}{ArrowRight}{/Shift}'); // and two given up: one box left, as a whole
    expect(selectedBox()).toBe('name:jon');
  });

  it('free text it ends in is taken as selected', async () => {
    const h = await setup('a:1 OR status:active', 0);
    await press(pointAt(h.editorEl, 13), pointAt(h.editorEl, 5)); // from st|atus:ac|tive back to O|R
    expect(sel(h)).toEqual({ start: 5, end: 20 });
  });

  it('a drag from a value past the end of its box stays in the value', async () => {
    const h = await setup('a:1 status:active name:jon', 0);
    const to = pointAt(h.editorEl, 18); // the n of name
    await press(pointAt(h.editorEl, 14), { x: to.x - 3, y: to.y });
    expect(sel(h)).toEqual({ start: 14, end: 17 });
  });

  it('a drag inside one box is the value’s part of it, as before', async () => {
    const h = await setup('a:1 status:active name:jon', 0);
    await press(pointAt(h.editorEl, 6), pointAt(h.editorEl, 14));
    expect(sel(h)).toEqual({ start: 11, end: 14 });
  });
});

// What an on-screen keyboard and a touch screen give the page, as recorded on an
// Android emulator (DEVICE-TESTING §5): a typed character's keydown names no
// key, and a long press ends in pointercancel
describe('simple mode: an on-screen keyboard and touch', () => {
  /** A keydown that names no key, then the `beforeinput` that says what the keyboard is about to do. False when the page stopped it. */
  function keyboard(el: HTMLElement, inputType: string, data: string | null = null, init: InputEventInit = {}): boolean {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode: 229, bubbles: true, cancelable: true }));
    return el.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true, ...init }));
  }

  it('a space wraps the value, as from a hardware keyboard', async () => {
    const h = await setup('status:active b:2', 13);
    expect(keyboard(h.editorEl, 'insertText', ' ')).toBe(false);
    await pause(80);
    expect(h.api().getValue()).toBe('status:(active ) b:2');
    expect(sel(h)).toEqual(caret(15));
    expect(h.changes).toEqual(['status:(active ) b:2']);
  });

  it('a character over a selection across boxes replaces whole boxes', async () => {
    const h = await setup('a:1 status:active name:jon', { start: 6, end: 24 });
    expect(keyboard(h.editorEl, 'insertText', 'x')).toBe(false);
    await pause(80);
    expect(h.api().getValue()).toBe('a:1 x');
    expect(sel(h)).toEqual(caret(5));
    expect(h.changes).toEqual(['a:1 x']);
  });

  it('so does a word put in whole, as from the keyboard’s own suggestions', async () => {
    const h = await setup('a:1 status:(x y)', { start: 2, end: 16 });
    expect(keyboard(h.editorEl, 'insertText', 'job ')).toBe(false);
    await pause(80);
    expect(h.api().getValue()).toBe('job ');
    expect(sel(h)).toEqual(caret(4));
  });

  it('Backspace over a selection across boxes removes whole boxes', async () => {
    const h = await setup('a:1 status:active name:jon b:2', { start: 6, end: 24 });
    expect(keyboard(h.editorEl, 'deleteContentBackward')).toBe(false);
    await pause(80);
    expect(h.api().getValue()).toBe('a:1 b:2');
    expect(h.changes).toEqual(['a:1 b:2']);
  });

  it('typing and deleting inside a value are left to the keyboard', async () => {
    const h = await setup('a:1 status:active', 14);
    expect(keyboard(h.editorEl, 'insertText', 'x')).toBe(true);
    expect(keyboard(h.editorEl, 'deleteContentBackward')).toBe(true);
    h.api().setSelection(11, 14);
    await pause(60);
    expect(keyboard(h.editorEl, 'insertText', 'x')).toBe(true);
    expect(keyboard(h.editorEl, 'insertText', 'job ')).toBe(true);
    expect(h.changes).toEqual([]);
  });

  it('a composition is left alone', async () => {
    const h = await setup('a:1 status:active name:jon', { start: 6, end: 24 });
    expect(keyboard(h.editorEl, 'insertText', 'x', { isComposing: true })).toBe(true);
    expect(keyboard(h.editorEl, 'insertCompositionText', 'x')).toBe(true);
    expect(h.changes).toEqual([]);
  });

  it('a long press on a label, which selects the label’s word, ends with the value selected', async () => {
    const h = await setup('a:1 status:active', 2);
    const label = qa('.ei-box__label')[1].firstElementChild ?? qa('.ei-box__label')[1];
    label.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'touch' }));
    h.api().setSelection(4, 10); // the browser's word selection, made while the finger is down
    await pause(60);
    expect(sel(h)).toEqual({ start: 4, end: 10 });
    label.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }));
    await pause(80);
    expect(sel(h)).toEqual({ start: 11, end: 17 });
    expect(activeBox()).toBe('status:active');
    await key('x');
    expect(h.api().getValue()).toBe('a:1 status:x');
  });

  it('a long press on a word in a value leaves the selection as the browser made it', async () => {
    const h = await setup('a:1 status:(x yes)', 2);
    const value = qa('.ei-box__value')[1];
    value.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'touch' }));
    h.api().setSelection(14, 17);
    await pause(60);
    value.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }));
    await pause(80);
    expect(sel(h)).toEqual({ start: 14, end: 17 });
  });

  it('everything selected other than by a press stays selected in a one-box input (the browser’s Select all, the API)', async () => {
    for (const value of ['status:active', 'status:active ', 'status:(a b)']) {
      const h = await setup(value, 9);
      h.api().setSelection(0, value.length);
      await pause(200);
      expect(sel(h)).toEqual({ start: 0, end: value.length });
      expect(keyboard(h.editorEl, 'insertText', 'z')).toBe(false);
      await pause(80);
      expect(h.api().getValue()).toBe('z');
      cleanup();
    }
  });

  it('“Saved searches” in the bar’s menu puts its # at the end of the text, not in the value the caret is in', async () => {
    const h = await setup('status:active b:2', 10, {
      savedSearches: [{ query: '#vip' }, { query: '#new' }],
      dropdown: { presentation: 'sheet', suggestDebounceMs: 0 },
    });
    await page.elementLocator(q('.ei-bar-more')!).click();
    const rows = () => qa('.ei-sheet .ei-action:not(.ei-action-segment)');
    expect(await waitFor(() => rows().some(r => r.firstElementChild?.textContent === 'Saved searches'))).toBe(true);
    await page.elementLocator(rows().find(r => r.firstElementChild?.textContent === 'Saved searches')!).click();
    expect(await waitFor(() => h.api().getValue() === 'status:active b:2 #')).toBe(true);
    expect(sel(h)).toEqual(caret(19));
    expect(boxTexts()).toEqual(['status:active', 'b:2', '#']);
    expect(await waitFor(() => qa('.ei-sheet .ei-dropdown-item').length === 2)).toBe(true);
  });
});

describe('simple mode: arrows', () => {
  it('Left at a value’s start selects the box, then goes to the previous box’s value end', async () => {
    const h = await setup('a:1 status:active', 11);
    await key('{ArrowLeft}');
    expect(sel(h)).toEqual({ start: 11, end: 17 });
    expect(selectedBox()).toBe('status:active');
    await key('{ArrowLeft}');
    expect(sel(h)).toEqual(caret(3));
    expect(selectedBox()).toBeNull();
  });

  it('Right at a value’s end selects the next box, then puts the caret at its value’s start', async () => {
    const h = await setup('a:(x y) status:active', 6);
    await key('{ArrowRight}');
    expect(sel(h)).toEqual({ start: 15, end: 21 });
    expect(selectedBox()).toBe('status:active');
    await key('{ArrowRight}');
    expect(sel(h)).toEqual(caret(15));
    expect(selectedBox()).toBeNull();
    await key('{ArrowLeft}');
    expect(selectedBox()).toBe('status:active');
    await key('{ArrowLeft}');
    expect(sel(h)).toEqual(caret(6));
  });

  it('Left retraces Right stop for stop across a whole query, never resting in a frame', async () => {
    const text = 'a:(x y) status:active OR free ';
    const h = await setup(text, 3);
    const stop = () => {
      const s = sel(h)!;
      return `${s.start === s.end ? s.start : `${s.start}-${s.end}`}${selectedBox() ? ' box' : ''}`;
    };
    const walk = async (arrow: string): Promise<string[]> => {
      const stops = [stop()];
      for (let i = 0; i < 40; i++) {
        await key(arrow, 40);
        if (stop() === stops[stops.length - 1]) break;
        stops.push(stop());
      }
      return stops;
    };
    await key('{ArrowLeft}'); // the far left: the first box, selected
    const right = await walk('{ArrowRight}');
    const left = await walk('{ArrowLeft}');
    expect(right).toEqual([
      '3-6 box', '3', '4', '5', '6',
      '15-21 box', '15', '16', '17', '18', '19', '20', '21',
      '22', '23', '24', // OR, between the boxes
      '25', '26', '27', '28', '29', // the word at the end: text, with no stop as a box
      '30',
    ]);
    expect(left).toEqual([...right].reverse());
    expect(h.changes).toEqual([]);
  });

  it('Shift+Arrow selects in the value, then the box as a whole, then a box more at each press', async () => {
    const h = await setup('a:1 status:act b:2', 13); // status:ac|t
    const shift = async (arrow: string) => { await key(`{Shift>}{${arrow}}{/Shift}`); };
    await shift('ArrowRight');
    expect(sel(h)).toEqual({ start: 13, end: 14 });
    expect(selectedBox()).toBeNull();
    await shift('ArrowRight'); // at the value's end: the box
    expect(selectedBox()).toBe('status:act');
    expect(sel(h)).toEqual({ start: 11, end: 14 });
    await shift('ArrowRight');
    expect(sel(h)).toEqual({ start: 4, end: 18 });
    expect(selectedBox()).toBeNull();
    await shift('ArrowRight'); // nothing more that way
    expect(sel(h)).toEqual({ start: 4, end: 18 });
    await shift('ArrowLeft'); // the moving end gives its box up
    expect(selectedBox()).toBe('status:act');
    await shift('ArrowLeft');
    expect(sel(h)).toEqual({ start: 0, end: 14 });
    await pause(200); // and the snap that follows a selection change leaves it alone
    expect(sel(h)).toEqual({ start: 0, end: 14 });
    expect(h.changes).toEqual([]);
    await key('{Backspace}');
    expect(h.api().getValue()).toBe('b:2');
  });

  it('Shift+Left from where the next filter is typed takes the last box', async () => {
    const h = await setup('a:1 status:act ', 15);
    await key('{Shift>}{ArrowLeft}{/Shift}');
    expect(selectedBox()).toBe('status:act');
    await key('{Shift>}{ArrowLeft}{/Shift}');
    expect(sel(h)).toEqual({ start: 0, end: 14 });
    await key('x');
    expect(h.api().getValue()).toBe('x ');
  });

  it('Shift+Arrow crosses an operator between boxes a character at a time', async () => {
    const h = await setup('a:1 OR b:2', 3);
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      await key('{Shift>}{ArrowRight}{/Shift}');
      const s = sel(h)!;
      seen.push(selectedBox() ? `[${selectedBox()}]` : h.api().getValue().slice(s.start, s.end));
    }
    expect(seen).toEqual(['[a:1]', 'a:1 O', 'a:1 OR', 'a:1 OR b:2', 'a:1 OR b:2']);
  });

  it('Home and End go to the value’s edges', async () => {
    const h = await setup('a:1 status:(x y) b:2', 13);
    await key('{Home}');
    expect(sel(h)).toEqual(caret(12));
    await key('{End}');
    expect(sel(h)).toEqual(caret(15));
  });

  it('Ctrl+A selects the value, then everything', async () => {
    const h = await setup('a:1 status:(x y) b:2', 13);
    await key('{Control>}a{/Control}');
    expect(sel(h)).toEqual({ start: 12, end: 15 });
    await key('{Control>}a{/Control}');
    expect(sel(h)).toEqual({ start: 0, end: 20 });
  });

  it('with one box too: everything stays selected, label and all', async () => {
    const cases: [string, number, number][] = [['status:active', 7, 13], ['status:active ', 7, 13], ['status:(a b)', 8, 11]];
    for (const [value, from, to] of cases) {
      const h = await setup(value, 9);
      await key('{Control>}a{/Control}');
      expect(sel(h)).toEqual({ start: from, end: to });
      await key('{Control>}a{/Control}', 250); // long enough for the snap that follows a selection change
      expect(sel(h)).toEqual({ start: 0, end: value.length });
      expect(selectedBox()).toBeNull();
      await key('x');
      expect(h.api().getValue()).toBe('x');
      cleanup();
    }
  });

  it('Backspace on everything selected in a one-box input removes the box', async () => {
    const h = await setup('status:active ', 9);
    await key('{Control>}a{/Control}');
    await key('{Control>}a{/Control}', 250);
    await key('{Backspace}');
    expect(h.api().getValue()).toBe('');
    expect(h.changes).toEqual(['']);
  });
});

describe('simple mode: removing boxes', () => {
  it('Backspace at a value’s start removes the box in one change and one undo step', async () => {
    const h = await setup('a:1 status:(x y) b:2', 12);
    await key('{Backspace}');
    expect(h.api().getValue()).toBe('a:1 b:2');
    expect(h.changes).toEqual(['a:1 b:2']);
    expect(sel(h)).toEqual(caret(3));
    await key('{Control>}z{/Control}');
    expect(h.api().getValue()).toBe('a:1 status:(x y) b:2');
  });

  it('Backspace on a value selected as text empties it and keeps the frame', async () => {
    const h = await setup('a:1 status:(x y) b:2', 13);
    await key('{Control>}a{/Control}');
    await key('{Backspace}');
    expect(h.api().getValue()).toBe('a:1 status:() b:2');
    expect(sel(h)).toEqual(caret(12));
    await key('z');
    expect(h.api().getValue()).toBe('a:1 status:(z) b:2');
  });

  it('Delete at a value’s end removes the next box and never the hidden paren', async () => {
    const h = await setup('a:(x y) b:2', 6);
    await key('{Delete}');
    expect(h.api().getValue()).toBe('a:(x y)');
    await key('{Delete}');
    expect(h.api().getValue()).toBe('a:(x y)');
  });

  it('a click on a box’s × removes the box in one change', async () => {
    const h = await setup('a:1 status:active b:2', 2);
    await clickOn(h.editorEl, qa('.ei-box__remove')[1]);
    expect(h.api().getValue()).toBe('a:1 b:2');
    expect(h.changes).toEqual(['a:1 b:2']);
    expect(boxTexts()).toEqual(['a:1', 'b:2']);
  });

  it('typing over a selection that spans boxes replaces whole boxes', async () => {
    const h = await setup('a:1 status:active b:2', { start: 2, end: 14 });
    await key('x');
    expect(h.api().getValue()).toBe('x b:2');
  });

  it('Backspace on a selection that spans boxes removes whole boxes', async () => {
    const h = await setup('a:1 status:active b:2', { start: 2, end: 14 });
    await key('{Backspace}');
    expect(h.api().getValue()).toBe('b:2');
  });
});

describe('simple mode: cut and paste', () => {
  const TEXT = 'a:1 status:active b:2';
  const SPANNING = { start: 2, end: 14 }; // a:[1 status:act]ive b:2

  it('a cut on a selection that spans boxes takes the whole boxes, as Backspace does', async () => {
    const h = await setup(TEXT, SPANNING);
    const cut = fireClipboard(h.editorEl, 'cut');
    await pause(80);
    expect(cut.text).toBe('a:1 status:active');
    expect(h.api().getValue()).toBe('b:2');
    expect(h.changes).toEqual(['b:2']);
    expect(sel(h)).toEqual(caret(2));
    await key('{Control>}z{/Control}');
    expect(h.api().getValue()).toBe(TEXT); // one undo entry
  });

  it('a paste over a selection that spans boxes replaces the whole boxes, as typing does', async () => {
    const h = await setup(TEXT, SPANNING);
    firePaste(h.editorEl, 'x:9');
    await pause(80);
    expect(h.api().getValue()).toBe('x:9 b:2');
    expect(h.changes).toEqual(['x:9 b:2']);
    expect(sel(h)).toEqual(caret(3));
    expect(boxTexts()).toEqual(['x:9', 'b:2']);
  });

  it('what was cut comes back whole when pasted at the end of the text', async () => {
    const h = await setup(TEXT, SPANNING);
    const cut = fireClipboard(h.editorEl, 'cut');
    await pause(80);
    await key('{Tab}'); // b:2 |
    firePaste(h.editorEl, cut.text);
    await pause(80);
    expect(h.api().getValue()).toBe('b:2 a:1 status:active');
    expect(boxTexts()).toEqual(['b:2', 'a:1', 'status:active']);
  });

  it('a cut of everything empties the input', async () => {
    const h = await setup(TEXT, { start: 0, end: TEXT.length });
    expect(fireClipboard(h.editorEl, 'cut').text).toBe(TEXT);
    await pause(80);
    expect(h.api().getValue()).toBe('');
  });

  it('inside one value both act on the selection as it is', async () => {
    const h = await setup(TEXT, { start: 12, end: 15 }); // status:a[cti]ve
    expect(fireClipboard(h.editorEl, 'cut').text).toBe('cti');
    await pause(80);
    expect(h.api().getValue()).toBe('a:1 status:ave b:2');
    firePaste(h.editorEl, 'bo');
    await pause(80);
    expect(h.api().getValue()).toBe('a:1 status:above b:2');
  });

  it('a cut on a box selected as a whole takes its value and leaves the frame', async () => {
    const h = await setup(TEXT, 11); // status:|active
    await key('{ArrowLeft}');
    expect(selectedBox()).toBe('status:active');
    expect(fireClipboard(h.editorEl, 'cut').text).toBe('active');
    await pause(80);
    expect(h.api().getValue()).toBe('a:1 status: b:2');
  });

  it('a copy takes the text as it is selected, and changes nothing', async () => {
    const h = await setup(TEXT, SPANNING);
    expect(fireClipboard(h.editorEl, 'copy').text).toBe('1 status:act');
    await pause(80);
    expect(sel(h)).toEqual(SPANNING);
    expect(h.changes).toEqual([]);
  });
});

describe('simple mode: wrap on space and normalising', () => {
  it('a space in a single value wraps it in hidden parens', async () => {
    const h = await setup('status:active a:1', 13);
    await key(' ');
    await key('x');
    expect(h.api().getValue()).toBe('status:(active x) a:1');
    expect(qa('.ei-box__value')[0].textContent).toBe('active x');
    expect(qa('.ei-box__paren').length).toBe(2);
  });

  it('an operator typed at the end of a wrapped value keeps the closing paren hidden', async () => {
    const h = await setup('', 0);
    await key('status:active');
    for (const k of [' ', 'O', 'R']) await key(k);
    // `(active OR)`: the paren closes the group, it is not a stray one shown in the value
    expect(h.api().getValue()).toBe('status:(active OR)');
    expect(sel(h)).toEqual(caret(17));
    expect(qa('.ei-box__value').map(el => el.textContent)).toEqual(['active OR']);
    const parens = qa('.ei-box__paren');
    expect(parens.map(el => el.textContent)).toEqual(['(', ')']);
    expect(parens.every(el => el.getBoundingClientRect().width === 0)).toBe(true);
    // The next word goes into the same box
    await key(' ');
    await key('lead');
    expect(h.api().getValue()).toBe('status:(active OR lead)');
    expect(qa('.ei-box__value').map(el => el.textContent)).toEqual(['active OR lead']);
  });

  it('strips the parens again when the caret leaves a box that did not need them', async () => {
    const h = await setup('status:active a:1', 13);
    await key(' ');
    expect(h.api().getValue()).toBe('status:(active ) a:1');
    await key('{Tab}');
    expect(h.api().getValue()).toBe('status:active a:1');
    expect(sel(h)).toEqual({ start: 16, end: 17 });
  });

  it('leaves a box alone that was not edited', async () => {
    const h = await setup('status:(active) a:1', 9);
    await key('{Tab}');
    expect(h.api().getValue()).toBe('status:(active) a:1');
    expect(h.changes).toEqual([]);
  });

  it('submits the normalised query and the editor takes the same text', async () => {
    const h = await setup('status:active', 13);
    await key(' ');
    expect(h.api().getValue()).toBe('status:(active )');
    await key('{Enter}');
    // Enter also sends the caret to the end of the text, after the space to type after
    expect(h.searches).toEqual(['status:active ']);
    expect(h.api().getValue()).toBe('status:active ');
    expect(sel(h)).toEqual(caret(14));
  });

  it('a search removes a filter that was never given a value, and searches what is left', async () => {
    const h = await setup('a:1 status:', 11); // a:1 status:|
    await key('{Enter}');
    expect(h.searches).toEqual(['a:1 ']);
    expect(h.api().getValue()).toBe('a:1 ');
    expect(boxTexts()).toEqual(['a:1']);
    expect(sel(h)).toEqual(caret(4));
    expect(h.changes).toEqual(['a:1 status: ', 'a:1 ']); // the space Enter adds, then the removal
    await key('{Control>}z{/Control}');
    expect(h.api().getValue()).toBe('a:1 status: ');
  });

  it('removes it from the middle and an emptied group too, and from api.submit()', async () => {
    const h = await setup('status: a:1 name:() b:2', 10);
    h.api().submit();
    await pause(80);
    expect(h.searches).toEqual(['a:1 b:2']);
    expect(h.api().getValue()).toBe('a:1 b:2');
    expect(sel(h)).toEqual(caret(2)); // a:|1, where it was
  });

  it('leaving a box with no value does not remove it', async () => {
    const h = await setup('a:1 status:', 11);
    await key('{Shift>}{Tab}{/Shift}');
    expect(sel(h)).toEqual({ start: 2, end: 3 });
    expect(h.api().getValue()).toBe('a:1 status:');
    expect(boxTexts()).toEqual(['a:1', 'status:']);
    expect(h.changes).toEqual([]);
  });

  it('strips them when the mode goes back to editor', async () => {
    const h = await setup('status:(active ) a:1', null);
    h.setProps({ mode: 'editor' });
    expect(await waitFor(() => h.api().getValue() === 'status:active a:1')).toBe(true);
    expect(h.changes).toEqual(['status:active a:1']);
  });
});

describe('simple mode: boxes.toSimple and boxes.toEditor', () => {
  /** `a` in the editor is `b` in the boxes; each call's argument is recorded. */
  function swap() {
    const calls: string[] = [];
    return {
      calls,
      boxes: {
        toSimple: (query: string) => { calls.push(`toSimple ${query}`); return query.replace(/a/g, 'b'); },
        toEditor: (query: string) => { calls.push(`toEditor ${query}`); return query.replace(/b/g, 'a'); },
      },
    };
  }

  it('toSimple rewrites the text when the mode goes to simple, as one change', async () => {
    const s = swap();
    const h = await setup('x:a y:a', null, { mode: 'editor', boxes: s.boxes });
    expect(s.calls).toEqual([]);
    h.setProps({ mode: 'simple' });
    expect(await waitFor(() => h.api().getValue() === 'x:b y:b')).toBe(true);
    await pause(60);
    expect(s.calls).toEqual(['toSimple x:a y:a']);
    expect(h.changes).toEqual(['x:b y:b']);
    expect(boxTexts()).toEqual(['x:b', 'y:b']);
    // A blurred input is not given the focus
    expect(document.activeElement).not.toBe(h.editorEl);
  });

  it('toEditor rewrites the text when the mode goes to editor, after the parens are stripped', async () => {
    const s = swap();
    const h = await setup('status:(lead ) x:b', null, { boxes: s.boxes });
    h.setProps({ mode: 'editor' });
    expect(await waitFor(() => h.api().getValue() === 'status:lead x:a')).toBe(true);
    await pause(60);
    expect(s.calls).toEqual(['toEditor status:lead x:b']);
    // The strip and the rewrite are one change
    expect(h.changes).toEqual(['status:lead x:a']);
    expect(boxTexts()).toEqual([]);
    expect(h.editorEl.textContent).toBe('status:lead x:a');
  });

  it('neither is called at mount, while typing or on submit', async () => {
    const s = swap();
    const h = await setup('x:a', 3, { boxes: s.boxes });
    await key('a');
    await key('{Enter}');
    expect(h.searches).toEqual(['x:aa ']);
    expect(h.api().getValue()).toBe('x:aa ');
    expect(s.calls).toEqual([]);
  });

  it('a focused input gets the caret at the end, and one undo step takes the rewrite back', async () => {
    const s = swap();
    const h = await setup('x:a y:a', 1, { mode: 'editor', boxes: s.boxes });
    h.setProps({ mode: 'simple' });
    expect(await waitFor(() => h.api().getValue() === 'x:b y:b')).toBe(true);
    await pause(60);
    expect(document.activeElement).toBe(h.editorEl);
    expect(sel(h)).toEqual(caret(7));
    await key('{Control>}z{/Control}');
    expect(h.api().getValue()).toBe('x:a y:a');
    expect(s.calls).toEqual(['toSimple x:a y:a']);
  });

  it('a function that returns the text as it came changes nothing', async () => {
    const calls: string[] = [];
    const same = (query: string) => { calls.push(query); return query; };
    const h = await setup('x:1 y:2', null, { mode: 'editor', boxes: { toSimple: same, toEditor: same } });
    h.setProps({ mode: 'simple' });
    expect(await waitFor(() => boxTexts().length === 2)).toBe(true);
    h.setProps({ mode: 'editor' });
    expect(await waitFor(() => boxTexts().length === 0)).toBe(true);
    await pause(60);
    expect(calls).toEqual(['x:1 y:2', 'x:1 y:2']);
    expect(h.changes).toEqual([]);
    expect(h.api().getValue()).toBe('x:1 y:2');
  });

  it('a round trip through both modes gives the text back', async () => {
    const s = swap();
    const h = await setup('x:a (a c)', null, { mode: 'editor', boxes: s.boxes });
    h.setProps({ mode: 'simple' });
    expect(await waitFor(() => h.api().getValue() === 'x:b (b c)')).toBe(true);
    h.setProps({ mode: 'editor' });
    expect(await waitFor(() => h.api().getValue() === 'x:a (a c)')).toBe(true);
    expect(h.changes).toEqual(['x:b (b c)', 'x:a (a c)']);
  });
});

describe('simple mode: Tab and focus', () => {
  it('Tab walks the value regions, then the end of the text, then leaves', async () => {
    const h = await setup('a:1 status:(x y) free', 2);
    await key('{Tab}');
    expect(sel(h)).toEqual({ start: 12, end: 15 });
    await key('{Tab}');
    expect(sel(h)).toEqual({ start: 17, end: 21 });
    await key('{Tab}');
    expect(h.api().getValue()).toBe('a:1 status:(x y) free ');
    expect(sel(h)).toEqual(caret(22));
    await key('{Tab}');
    expect(document.activeElement?.id).toBe('after');
  });

  it('Shift+Tab walks back and leaves from the first box', async () => {
    const h = await setup('a:1 status:(x y) ', 17);
    await key('{Shift>}{Tab}{/Shift}');
    expect(sel(h)).toEqual({ start: 12, end: 15 });
    await key('{Shift>}{Tab}{/Shift}');
    expect(sel(h)).toEqual({ start: 2, end: 3 });
    await key('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement?.id).toBe('before');
  });

  it('focus by Tab selects the first box’s value', async () => {
    const h = await setup('status:active a:1', null);
    q('#before')!.focus();
    await key('{Tab}', 200);
    expect(document.activeElement).toBe(h.editorEl);
    expect(sel(h)).toEqual({ start: 7, end: 13 });
  });

  it('focus by Shift+Tab and by api.focus() puts the caret at the end', async () => {
    const h = await setup('status:active a:1 ', null);
    q('#after')!.focus();
    await key('{Shift>}{Tab}{/Shift}', 200);
    expect(document.activeElement).toBe(h.editorEl);
    expect(sel(h)).toEqual(caret(18));
    q('#before')!.focus();
    h.api().focus();
    await pause(150);
    expect(sel(h)).toEqual(caret(18));
    expect(h.changes).toEqual([]);
  });

  it('a click past the last box goes to the end of the text, adding the space to type after', async () => {
    const h = await setup('a:1 status:active', 2);
    const last = qa('.ei-box')[1].getClientRects()[0];
    const e = h.editorEl.getBoundingClientRect();
    await userEvent.click(h.editorEl, { position: { x: last.right + 60 - e.left, y: last.top + last.height / 2 - e.top } });
    await pause(80);
    expect(h.api().getValue()).toBe('a:1 status:active ');
    expect(sel(h)).toEqual(caret(18));
    await key('b:2');
    expect(h.api().getValue()).toBe('a:1 status:active b:2');
    expect(boxTexts()).toEqual(['a:1', 'status:active', 'b:2']);
  });
});

describe('simple mode: taking a suggestion', () => {
  const LISTED: FieldConfig[] = [
    { name: 'is_vip', type: 'boolean' },
    { name: 'age', type: 'number' },
    { name: 'created', type: 'date' },
    { name: 'a', type: 'string' },
  ];
  const rows = () => qa('.ei-dropdown-item');
  /** Opens the calendar on the first box's value and clicks a day of the month shown. */
  async function pickDay(h: Harness, day: number) {
    await clickOn(h.editorEl, qa('.ei-box__value')[0], 0.9);
    expect(await waitFor(() => q('.ei-datepicker') !== null)).toBe(true);
    const cell = qa('.ei-datepicker-days .ei-datepicker-day').find(b => b.textContent === String(day) && b.style.opacity === '')!;
    h.changes.length = 0;
    await page.elementLocator(cell).click();
    await pause(250);
  }
  const highlighted = () => (q('.ei-dropdown-item--selected')?.textContent ?? '').replace(/boolean$/, '') || null;

  /** `typed` is typed at `selection`, so the list is the live one for that caret. */
  async function listed(value: string, selection: number, typed: string, props: Partial<ElasticInputProps> = {}): Promise<Harness> {
    const h = await setup(value, selection, { fields: LISTED, dropdown: { open: 'always' }, ...props });
    await key(typed, 150);
    h.changes.length = 0;
    return h;
  }

  it('Tab takes a highlighted value and sends the caret to the end of the text, in one change', async () => {
    const h = await listed('is_vip:tr is_vip:false', 9, 'u'); // is_vip:tru| is_vip:false
    expect(highlighted()).toBe('true');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('is_vip:true is_vip:false ');
    expect(h.changes).toEqual(['is_vip:true is_vip:false ']);
    expect(sel(h)).toEqual(caret(25));
    expect(activeBox()).toBeNull();
    expect(document.activeElement).toBe(h.editorEl);
    expect(highlighted()).toBeNull(); // the list for the next filter, nothing in it highlighted
    await key('{Tab}', 150);
    expect(document.activeElement?.id).toBe('after');
  });

  it('Tab on a value already typed in full goes to the end too, changing nothing', async () => {
    const h = await listed('is_vip:tru is_vip:false ', 10, 'e'); // is_vip:true| is_vip:false
    expect(highlighted()).toBe('true');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('is_vip:true is_vip:false ');
    expect(h.changes).toEqual([]); // the text was there already: only the caret moved
    expect(sel(h)).toEqual(caret(25));
    expect(rows().length).toBeGreaterThan(0); // the list for the next filter
    expect(highlighted()).toBeNull();
    await key('x');
    expect(h.api().getValue()).toBe('is_vip:true is_vip:false x');
  });

  it('in the last box the caret ends after the space, as it did', async () => {
    const h = await listed('a:1 is_vip:tru', 14, 'e');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('a:1 is_vip:true ');
    expect(h.changes).toEqual(['a:1 is_vip:true ']);
    expect(sel(h)).toEqual(caret(16));
  });

  it('a value taken inside a group leaves the box as well', async () => {
    const h = await listed('is_vip:(tru OR false) a:1', 11, 'e'); // is_vip:(true| OR false) a:1
    expect(highlighted()).toBe('true');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('is_vip:(true OR false) a:1 ');
    expect(sel(h)).toEqual(caret(27));
    expect(boxTexts()).toEqual(['is_vip:(true OR false)', 'a:1']);
  });

  it('a click on a row does the same', async () => {
    const h = await listed('is_vip: a:1', 7, 'f'); // is_vip:f| a:1
    expect(highlighted()).toBe('false');
    await userEvent.click(rows()[0]);
    await pause(150);
    expect(h.api().getValue()).toBe('is_vip:false a:1 ');
    expect(h.changes).toEqual(['is_vip:false a:1 ']);
    expect(sel(h)).toEqual(caret(17));
    expect(document.activeElement).toBe(h.editorEl);
  });

  it('Enter takes it, goes to the end and submits, in one change', async () => {
    const h = await listed('is_vip:tru a:1', 10, 'e');
    await key('{Enter}', 200);
    expect(h.api().getValue()).toBe('is_vip:true a:1 ');
    expect(h.changes).toEqual(['is_vip:true a:1 ']);
    expect(h.searches).toEqual(['is_vip:true a:1 ']);
    expect(sel(h)).toEqual(caret(16));
  });

  it('Enter on a value already typed in full only moves the caret, submits, and leaves no list open', async () => {
    const h = await listed('is_vip:tru a:1 ', 10, 'e');
    expect(highlighted()).toBe('true');
    await key('{Enter}', 200);
    expect(h.changes).toEqual([]);
    expect(h.searches).toEqual(['is_vip:true a:1 ']);
    expect(sel(h)).toEqual(caret(16));
    expect(rows().length).toBe(0);
  });

  it('the box left loses the parens it no longer needs, and the list opens for the next filter', async () => {
    const h = await listed('is_vip:(tru) a:1', 11, 'e'); // is_vip:(true|) a:1
    expect(highlighted()).toBe('true');
    await key('{Tab}', 200);
    expect(h.api().getValue()).toBe('is_vip:true a:1 ');
    expect(sel(h)).toEqual(caret(16));
    expect(rows().length).toBeGreaterThan(0);
    expect(highlighted()).toBeNull();
  });

  it('a field name is taken where it is: the caret stays in its empty value', async () => {
    const h = await listed('a:1 ', 4, 'is_v');
    expect(highlighted()).toBe('is_vip');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('a:1 is_vip:');
    expect(sel(h)).toEqual(caret(11));
  });

  it('a date picked from the calendar goes to the end of the text too, in one change', async () => {
    const h = await setup('created:2024-01-01 a:1', null, { fields: LISTED, dropdown: { open: 'always' } });
    await pickDay(h, 15);
    expect(h.api().getValue()).toBe('created:2024-01-15 a:1 ');
    expect(h.changes).toEqual(['created:2024-01-15 a:1 ']);
    expect(sel(h)).toEqual(caret(23));
    expect(activeBox()).toBeNull();
    expect(q('.ei-datepicker')).toBeNull();
    expect(document.activeElement).toBe(h.editorEl);
  });

  it('the same date picked over itself only moves the caret', async () => {
    const h = await setup('created:2024-01-15 a:1 ', null, { fields: LISTED, dropdown: { open: 'always' } });
    await pickDay(h, 15);
    expect(h.api().getValue()).toBe('created:2024-01-15 a:1 ');
    expect(h.changes).toEqual([]);
    expect(sel(h)).toEqual(caret(23));
    expect(q('.ei-datepicker')).toBeNull();
  });

  it('Shift+Tab takes nothing: what was typed stays, and it walks back', async () => {
    const h = await listed('a:1 is_vip:', 11, 't'); // a:1 is_vip:t|
    expect(highlighted()).toBe('true');
    await key('{Shift>}{Tab}{/Shift}', 150);
    expect(h.api().getValue()).toBe('a:1 is_vip:t');
    expect(sel(h)).toEqual({ start: 2, end: 3 });
    await key('{Shift>}{Tab}{/Shift}', 150);
    expect(document.activeElement?.id).toBe('before');
    expect(h.api().getValue()).toBe('a:1 is_vip:t');
  });

  describe('the list where the next filter is typed, with autoSelect: \'always\'', () => {
    const ALWAYS: Partial<ElasticInputProps> = { fields: LISTED, dropdown: { open: 'always', autoSelect: 'always' } };
    /** `is_vip:true a:1 |`, reached by Tab from the last box, with its list open. */
    async function atTheEnd(): Promise<Harness> {
      const h = await setup('is_vip:true a:1', 15, ALWAYS);
      await key('{Tab}', 150);
      expect(h.api().getValue()).toBe('is_vip:true a:1 ');
      expect(sel(h)).toEqual(caret(16));
      expect(rows().length).toBeGreaterThan(0);
      return h;
    }

    it('has no row highlighted after a value is taken, so Tab leaves and takes nothing', async () => {
      const h = await listed('is_vip:tr is_vip:false', 9, 'u', ALWAYS);
      expect(highlighted()).toBe('true');
      await key('{Tab}', 150);
      expect(h.api().getValue()).toBe('is_vip:true is_vip:false ');
      expect(rows().length).toBeGreaterThan(0);
      expect(highlighted()).toBeNull();
      await key('{Tab}', 150);
      expect(document.activeElement?.id).toBe('after');
      expect(h.api().getValue()).toBe('is_vip:true is_vip:false ');
    });

    it('has none after Tab from the last box, and Enter searches the text as it is', async () => {
      const h = await atTheEnd();
      expect(highlighted()).toBeNull();
      await key('{Enter}', 150);
      expect(h.searches).toEqual(['is_vip:true a:1 ']);
      expect(h.api().getValue()).toBe('is_vip:true a:1 ');
    });

    it('a row highlighted with Down is still taken by Tab', async () => {
      const h = await atTheEnd();
      await key('{ArrowDown}');
      expect(highlighted()).toMatch(/^AND/);
      await key('{Tab}', 150);
      expect(h.api().getValue()).toBe('is_vip:true a:1 AND ');
      expect(document.activeElement).toBe(h.editorEl);
    });

    it('typing there highlights as the setting says', async () => {
      await atTheEnd();
      await key('is_v', 150);
      expect(highlighted()).toBe('is_vip');
    });

    it('an empty input has none either: Tab goes through it', async () => {
      const h = await setup('', null, ALWAYS);
      q('#before')!.focus();
      await key('{Tab}', 200);
      expect(document.activeElement).toBe(h.editorEl);
      expect(rows().length).toBeGreaterThan(0);
      expect(highlighted()).toBeNull();
      await key('{Tab}', 150);
      expect(document.activeElement?.id).toBe('after');
      expect(h.api().getValue()).toBe('');
    });

    it('the editor keeps its highlight there', async () => {
      await setup('is_vip:true a:1', 15, { ...ALWAYS, mode: 'editor' });
      await key(' ', 150);
      expect(rows().length).toBeGreaterThan(0);
      expect(highlighted()).not.toBeNull();
    });
  });

  it('Tab on a hint walks on to the next box', async () => {
    const h = await listed('age:4 a:1', 5, '2'); // age:42| a:1
    expect(q('.ei-dropdown-item--hint')).not.toBeNull();
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('age:42 a:1');
    expect(sel(h)).toEqual({ start: 9, end: 10 });
    expect(h.changes).toEqual([]);
  });
});

describe('simple mode: free text being typed at the end', () => {
  /** Whether the last box shows its ×. */
  const lastHasBadge = () => {
    const boxes = qa('.ei-box');
    const badge = boxes[boxes.length - 1]?.querySelector('.ei-box__remove');
    return !!badge && getComputedStyle(badge).display !== 'none';
  };
  const openBoxText = () => q('.ei-box--open')?.textContent ?? null;

  it('has no × while the caret is in it, and gets one when the caret leaves or the input blurs', async () => {
    const h = await setup('a:1 free', 8);
    expect(openBoxText()).toBe('free');
    expect(lastHasBadge()).toBe(false);
    h.api().setSelection(2, 2);
    expect(await waitFor(() => openBoxText() === null)).toBe(true);
    expect(lastHasBadge()).toBe(true);
    h.api().setSelection(6, 6);
    expect(await waitFor(() => openBoxText() === 'free')).toBe(true);
    q('#after')!.focus();
    expect(await waitFor(() => openBoxText() === null)).toBe(true);
    expect(lastHasBadge()).toBe(true);
    expect(h.changes).toEqual([]);
  });

  it('only the open word moves when its × goes: the boxes before it stay put', async () => {
    const h = await setup('a:1 free', 2);
    const left = (i: number) => qa('.ei-box__value')[i].getBoundingClientRect().left;
    const first = left(0);
    const boxed = left(1);
    h.api().setSelection(8, 8);
    expect(await waitFor(() => openBoxText() === 'free')).toBe(true);
    expect(left(1)).toBeLessThan(boxed);
    expect(left(0)).toBe(first);
  });

  it('a space makes it a box, and a second word is typed inside that box', async () => {
    const h = await setup('a:1 free', 8);
    await key(' ');
    expect(h.api().getValue()).toBe('a:1 free ');
    expect(openBoxText()).toBeNull();
    expect(lastHasBadge()).toBe(true);
    await key('x');
    expect(h.api().getValue()).toBe('a:1 free x');
    expect(boxTexts()).toEqual(['a:1', 'free x']);
    expect(openBoxText()).toBeNull();
    expect(lastHasBadge()).toBe(true);
  });

  it('a paren typed to start a group stays in view, and the group is a box once it is closed', async () => {
    const h = await setup('', 0);
    const paren = () => qa('.ei-box__paren');
    await key('(');
    expect(h.api().getValue()).toBe('(');
    expect(h.editorEl.textContent).toBe('(');
    expect(paren()).toEqual([]); // not a hidden one
    expect(qa('.ei-box')[0].getBoundingClientRect().width).toBeGreaterThan(3);
    expect(openBoxText()).toBe('(');
    expect(lastHasBadge()).toBe(false);
    await key('a b');
    expect(h.api().getValue()).toBe('(a b');
    expect(openBoxText()).toBe('(a b'); // still text being typed, through the space
    expect(lastHasBadge()).toBe(false);
    await key(')');
    expect(h.api().getValue()).toBe('(a b)');
    expect(paren().map(el => el.textContent)).toEqual(['(', ')']); // the frame now
    expect(paren().every(el => el.getBoundingClientRect().width === 0)).toBe(true);
    expect(qa('.ei-box__value').map(el => el.textContent)).toEqual(['a b']);
    expect(openBoxText()).toBeNull();
    expect(lastHasBadge()).toBe(true);
    expect(sel(h)).toEqual(caret(4)); // in the value, before the hidden paren
  });

  it('an unclosed group after a box is text too, and gets its × when the caret leaves it', async () => {
    const h = await setup('a:1 ', 4);
    await key('(b OR');
    expect(h.api().getValue()).toBe('a:1 (b OR');
    expect(boxTexts()).toEqual(['a:1', '(b']);
    expect(openBoxText()).toBe('(b');
    expect(lastHasBadge()).toBe(false);
    await key(' c');
    expect(openBoxText()).toBe('(b OR c');
    expect(lastHasBadge()).toBe(false);
    h.api().setSelection(2, 2);
    expect(await waitFor(() => openBoxText() === null)).toBe(true);
    expect(lastHasBadge()).toBe(true);
    expect(h.changes[h.changes.length - 1]).toBe('a:1 (b OR c');
  });

  it('a field’s group shows its unclosed paren in the value', async () => {
    const h = await setup('status:', 7);
    await key('(a');
    expect(h.api().getValue()).toBe('status:(a');
    expect(qa('.ei-box__paren')).toEqual([]);
    expect(qa('.ei-box__value').map(el => el.textContent)).toEqual(['(a']);
    await key(' b)');
    expect(h.api().getValue()).toBe('status:(a b)');
    expect(qa('.ei-box__value').map(el => el.textContent)).toEqual(['a b']);
  });

  it('is never selected as a whole: Left at its start changes nothing, and it does not move', async () => {
    const h = await setup('abc', 3);
    const left = () => qa('.ei-box__value')[0].getBoundingClientRect().left;
    const at = left();
    await key('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
    expect(sel(h)).toEqual(caret(0));
    expect(lastHasBadge()).toBe(false);
    await key('{ArrowLeft}'); // nowhere to go
    expect(sel(h)).toEqual(caret(0));
    expect(selectedBox()).toBeNull();
    expect(openBoxText()).toBe('abc');
    expect(lastHasBadge()).toBe(false);
    expect(left()).toBe(at);
    await key('{ArrowRight}');
    expect(sel(h)).toEqual(caret(1));
    expect(lastHasBadge()).toBe(false);
    expect(h.changes).toEqual([]);
  });

  it('is entered and left as text: the arrows go straight between it and the box before', async () => {
    const h = await setup('a:1 free', 4);
    expect(openBoxText()).toBe('free');
    await key('{ArrowLeft}');
    expect(sel(h)).toEqual(caret(3)); // the value end of the box before
    expect(selectedBox()).toBeNull();
    expect(lastHasBadge()).toBe(true); // the caret has left it: a box now
    await key('{ArrowRight}');
    expect(sel(h)).toEqual(caret(4));
    expect(selectedBox()).toBeNull();
    expect(openBoxText()).toBe('free');
    expect(lastHasBadge()).toBe(false);
  });

  it('free text of more than one word is a box, selected as a whole with its ×', async () => {
    const h = await setup('a:1 free words', 3);
    await key('{ArrowRight}');
    expect(selectedBox()).toBe('free words');
    expect(lastHasBadge()).toBe(true);
    await key('{ArrowRight}');
    expect(sel(h)).toEqual(caret(4));
    expect(lastHasBadge()).toBe(true);
    await key('{ArrowLeft}');
    expect(selectedBox()).toBe('free words');
  });

  it('Enter makes it a box, moves the caret on, and submits', async () => {
    const h = await setup('a:1 notAField', 13);
    await key('{Enter}');
    expect(h.api().getValue()).toBe('a:1 notAField ');
    expect(h.changes).toEqual(['a:1 notAField ']);
    expect(h.searches).toEqual(['a:1 notAField ']);
    expect(sel(h)).toEqual(caret(14));
    expect(openBoxText()).toBeNull();
    expect(lastHasBadge()).toBe(true);
    await key('{Enter}'); // nothing more to commit
    expect(h.searches).toEqual(['a:1 notAField ', 'a:1 notAField ']);
    expect(h.changes).toEqual(['a:1 notAField ']);
  });

  it('Enter in a filter’s value submits and sends the caret to the end of the text', async () => {
    const h = await setup('a:1 status:active b:2', 15);
    await key('{Enter}');
    expect(h.api().getValue()).toBe('a:1 status:active b:2 ');
    expect(h.changes).toEqual(['a:1 status:active b:2 ']);
    expect(h.searches).toEqual(['a:1 status:active b:2 ']);
    expect(sel(h)).toEqual(caret(22));
    expect(activeBox()).toBeNull();
    // the space is there now: nothing changes, the caret only moves
    h.api().setSelection(2, 2);
    await pause(60);
    h.changes.length = 0;
    await key('{Enter}');
    expect(h.changes).toEqual([]);
    expect(sel(h)).toEqual(caret(22));
    expect(h.searches.length).toBe(2);
  });

  it('Enter from a filter leaves free text at the end as a box and puts the caret after it', async () => {
    const h = await setup('a:1 status:active free', 2);
    await key('{Enter}');
    expect(h.api().getValue()).toBe('a:1 status:active free ');
    expect(sel(h)).toEqual(caret(23));
    expect(boxTexts()).toEqual(['a:1', 'status:active', 'free']);
    expect(openBoxText()).toBeNull();
    expect(lastHasBadge()).toBe(true);
  });

  it('Tab makes it a box and moves on; from the empty end Tab leaves', async () => {
    const h = await setup('a:1 notAField', 13);
    await key('{Tab}');
    expect(h.api().getValue()).toBe('a:1 notAField ');
    expect(sel(h)).toEqual(caret(14));
    expect(document.activeElement).toBe(h.editorEl);
    expect(h.searches).toEqual([]);
    await key('{Tab}');
    expect(document.activeElement?.id).toBe('after');
  });

  it('boxes.tabOnText: field makes it a field with the caret in its empty value', async () => {
    const h = await setup('a:1 notAField', 13, { boxes: { tabOnText: 'field' } });
    await key('{Tab}');
    expect(h.api().getValue()).toBe('a:1 notAField:');
    expect(sel(h)).toEqual(caret(14));
    expect(qa('.ei-box__label').map(el => el.textContent)).toEqual(['a:', 'notAField:']);
    await key('x');
    expect(h.api().getValue()).toBe('a:1 notAField:x');
    await key('{Tab}');
    expect(h.api().getValue()).toBe('a:1 notAField:x ');
    expect(sel(h)).toEqual(caret(16));
    await key('{Tab}');
    expect(document.activeElement?.id).toBe('after');
  });
});

describe('simple mode: the selected box', () => {
  /** Three points on the second box's top row of text, above a lowercase letter's ink: in its value, in its frame, and past the box. */
  const probes = () => {
    const box = qa('.ei-box')[1].getClientRects()[0];
    const value = qa('.ei-box__value')[1].getClientRects()[0];
    const label = qa('.ei-box__label')[1].getClientRects()[0];
    const y = value.top + 1.5;
    return [{ x: value.left + value.width / 2, y }, { x: label.left - 2, y }, { x: box.right + 30, y }];
  };

  it('shows the pill alone: the selection on its value paints no highlight of its own', async () => {
    const h = await setup('a:1 status:aaaa', 11);
    await key('{ArrowLeft}');
    expect(selectedBox()).toBe('status:aaaa');
    expect(sel(h)).toEqual({ start: 11, end: 15 }); // the selection is real
    const [inValue, inFrame, outside] = await coloursAt(h.editorEl, probes());
    expect(near(inFrame, outside)).toBe(false); // the pill is painted
    expect(near(inValue, inFrame)).toBe(true);  // and is all there is on the value
  });

  it('a value selected as text keeps the browser’s own highlight', async () => {
    const h = await setup('a:1 status:aaaa', { start: 11, end: 15 });
    expect(selectedBox()).toBeNull();
    const [inValue, inFrame, outside] = await coloursAt(h.editorEl, probes());
    expect(near(inFrame, outside)).toBe(true);  // no pill
    expect(near(inValue, outside)).toBe(false); // the highlight
  });
});

describe('simple mode: the × and its colour', () => {
  const GREY = [170, 170, 170];   // colors.boxRemove
  const DARK = [85, 85, 85];      // colors.boxActive
  const rgb = (colour: string) => (colour.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const badge = (n: number) => qa('.ei-box__remove')[n];
  const colourOf = (el: Element) => rgb(getComputedStyle(el).color);
  /** What is painted on the nth ×: on its disc clear of the cross, in the middle of the cross, and on the editor outside every box. */
  async function painted(editorEl: HTMLElement, n: number) {
    const r = badge(n).getBoundingClientRect();
    const e = editorEl.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const [disc, cross, outside] = await coloursAt(editorEl, [{ x: cx - r.width * 0.3, y: cy }, { x: cx, y: cy }, { x: e.right - 6, y: cy }]);
    return { disc, cross, outside };
  }

  it('is a disc in its CSS colour, with the cross cut out of it', async () => {
    const h = await setup('status:active name:jon', null);
    const style = getComputedStyle(badge(0));
    expect(rgb(style.color)).toEqual(GREY);
    expect(style.backgroundColor).toBe(style.color);
    const { disc, cross, outside } = await painted(h.editorEl, 0);
    expect(near(disc, GREY)).toBe(true);
    expect(near(cross, outside)).toBe(true); // the cross shows what is behind the ×
    expect(near(disc, outside)).toBe(false);
  });

  it('takes the active colour, as the label does, in the box the caret is in', async () => {
    const h = await setup('status:active name:jon', 9);
    expect(activeBox()).toBe('status:active');
    expect(colourOf(badge(0))).toEqual(DARK);
    expect(colourOf(qa('.ei-box__label')[0])).toEqual(DARK);
    expect(colourOf(badge(1))).toEqual(GREY);
    expect(near((await painted(h.editorEl, 0)).disc, DARK)).toBe(true);
    h.api().setSelection(20, 20);
    expect(await waitFor(() => activeBox() === 'name:jon')).toBe(true);
    expect(colourOf(badge(0))).toEqual(GREY);
    expect(colourOf(badge(1))).toEqual(DARK);
  });

  it('darkens to the active colour under the pointer, and the label does not', async () => {
    const h = await setup('status:active name:jon', 20);
    const label = colourOf(qa('.ei-box__label')[0]);
    expect(colourOf(badge(0))).toEqual(GREY);
    await userEvent.hover(badge(0));
    expect(await waitFor(() => badge(0).matches(':hover'))).toBe(true);
    expect(colourOf(badge(0))).toEqual(DARK);
    expect(near((await painted(h.editorEl, 0)).disc, DARK)).toBe(true);
    expect(colourOf(qa('.ei-box__label')[0])).toEqual(label);
    await userEvent.unhover(badge(0));
    expect(await waitFor(() => !badge(0).matches(':hover'))).toBe(true);
    expect(colourOf(badge(0))).toEqual(GREY);
  });

  it('the hover colour is the input’s own colors.boxActive', async () => {
    await setup('status:active name:jon', 20, { colors: { boxActive: 'rgb(10, 20, 30)' } });
    expect(colourOf(badge(0))).toEqual(GREY);
    await userEvent.hover(badge(0));
    expect(await waitFor(() => badge(0).matches(':hover'))).toBe(true);
    expect(colourOf(badge(0))).toEqual([10, 20, 30]);
    await userEvent.unhover(badge(0));
    expect(await waitFor(() => !badge(0).matches(':hover'))).toBe(true);
  });

  it('a stylesheet recolours it on hover, and with the label in the active box', async () => {
    const CRIMSON = [220, 20, 60];
    const TEAL = [0, 128, 128];
    const sheet = document.createElement('style');
    sheet.textContent = '.ei-box__remove:hover{color:rgb(220,20,60) !important}'
      + '.ei-box--active>.ei-box__remove,.ei-box--active>.ei-box__label{color:rgb(0,128,128) !important}';
    document.head.appendChild(sheet);
    try {
      const h = await setup('status:active name:jon', 20);
      expect(activeBox()).toBe('name:jon');
      expect(colourOf(badge(1))).toEqual(TEAL);
      expect(colourOf(qa('.ei-box__label')[1])).toEqual(TEAL);
      expect(near((await painted(h.editorEl, 1)).disc, TEAL)).toBe(true);
      expect(colourOf(badge(0))).toEqual(GREY);

      await userEvent.hover(badge(0));
      expect(await waitFor(() => badge(0).matches(':hover'))).toBe(true);
      expect(colourOf(badge(0))).toEqual(CRIMSON);
      const { disc, cross, outside } = await painted(h.editorEl, 0);
      expect(near(disc, CRIMSON)).toBe(true);
      expect(near(cross, outside)).toBe(true);
      await userEvent.unhover(badge(0));
      expect(await waitFor(() => !badge(0).matches(':hover'))).toBe(true);
      expect(colourOf(badge(0))).toEqual(GREY);
    } finally {
      sheet.remove();
    }
  });
});

describe('simple mode: squiggles', () => {
  it('an error on a field name underlines the name and not the box’s ×', async () => {
    await setup('a:1 nope:x', 2);
    expect(await waitFor(() => qa('.ei-squiggly').length > 0)).toBe(true);
    const badge = qa('.ei-box__remove')[1].getBoundingClientRect();
    const label = qa('.ei-box__label')[1].getBoundingClientRect();
    const rects = qa('.ei-squiggly').map(el => el.getBoundingClientRect());
    expect(rects.length).toBe(1);
    expect(rects[0].left).toBeGreaterThanOrEqual(badge.right);
    expect(Math.abs(rects[0].left - label.left)).toBeLessThan(2);
  });
});
