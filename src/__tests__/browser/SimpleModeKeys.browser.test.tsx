/**
 * mode="simple": the query as boxes. The arrow keys, Home, End, Ctrl+A and Shift+Arrow; Tab and focus.
 * In comments `|` is the caret.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup } from './renderHelper';
import { pause, q, qa } from './helpers';
import { setup, key, sel, caret, boxTexts, selectedBox } from './simpleModeHelper';

afterEach(cleanup);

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
    await key('{Tab}'); // the landing is a frame after the focus: wait for the frame, not for a time
    expect(document.activeElement).toBe(h.editorEl);
    expect(sel(h)).toEqual({ start: 7, end: 13 });
  });

  it('focus by Shift+Tab and by api.focus() puts the caret at the end', async () => {
    const h = await setup('status:active a:1 ', null);
    q('#after')!.focus();
    await key('{Shift>}{Tab}{/Shift}');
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
