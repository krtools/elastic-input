/**
 * mode="simple": the query as boxes. The pointer released over a selection, on-screen keyboards and touch.
 * In comments `|` is the caret.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { commands, page } from 'vitest/browser';
import { FieldConfig } from '../../types';
import { cleanup } from './renderHelper';
import { waitFor, pause, q, qa, fireClipboard, pointAt, MouseStep } from './helpers';
import { setup, key, sel, caret, boxTexts, selectedBox, activeBox } from './simpleModeHelper';

afterEach(cleanup);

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
