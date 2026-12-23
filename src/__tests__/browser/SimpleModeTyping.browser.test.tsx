/**
 * mode="simple": the query as boxes. Wrap on space and normalising; free text being typed at the end.
 * In comments `|` is the caret.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup } from './renderHelper';
import { waitFor, pause, q, qa } from './helpers';
import { setup, key, sel, caret, boxTexts, selectedBox, activeBox } from './simpleModeHelper';

afterEach(cleanup);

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
