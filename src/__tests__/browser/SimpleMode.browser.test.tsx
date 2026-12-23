/**
 * mode="simple": the query as boxes. Rendering, where the caret may be, removal, cut and paste, the mode switch, the selected box, the × and squiggles.
 * In comments `|` is the caret.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { userEvent } from 'vitest/browser';
import { cleanup } from './renderHelper';
import { waitFor, pause, qa, fireClipboard, firePaste } from './helpers';
import { setup, key, sel, caret, boxTexts, selectedBox, activeBox, clickOn, coloursAt, near } from './simpleModeHelper';

afterEach(cleanup);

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
