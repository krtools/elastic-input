import { Box, isFramed, openBox, trailingTerms } from './collectBoxes';
import { boxAtOffset, boxOfSelection, removeRange, widenSelection } from './snap';

/**
 * Simple mode: what a key does where the caret or selection meets a box's
 * edge, its frame, or more than one box. Everything else is the editor's own
 * handling (null). Pure function — no DOM or React.
 *
 * Left and Right walk one line of stops, so each undoes the other: the
 * positions in a value, and before each value the box selected as a whole.
 * The word being typed at the end of the text is not a box yet (the open
 * box), so it has no such stop: it is entered and left as text.
 */

export interface BoxKey {
  key: string;
  shift?: boolean;
  /** Ctrl or Cmd. */
  ctrl?: boolean;
  alt?: boolean;
}

export interface BoxKeyState {
  boxes: Box[];
  text: string;
  start: number;
  end: number;
  /** The end of the selection that Shift+Arrow moves; defaults to `end`. */
  focus?: number;
  /** The box selected as a whole (by an arrow), as opposed to its value selected as text. */
  selectedBox?: Box | null;
  /** `'field'`: Tab makes the free text being typed at the end a field name. */
  tabOnText?: 'box' | 'field';
}

export type BoxAction =
  /** Move the caret or select. `box`: the selection is that box as a whole. `landing`: a Tab stop, which opens the value's suggestions. */
  | { type: 'select'; start: number; end: number; backward?: boolean; box?: Box; landing?: boolean }
  /** Replace the text. `typed`: by a character, so the suggestions follow as for any keystroke. */
  | { type: 'edit'; value: string; start: number; end: number; typed?: boolean }
  /** Swallow the key. */
  | { type: 'block' };

const caret = (offset: number): BoxAction => ({ type: 'select', start: offset, end: offset });
const selectBox = (box: Box): BoxAction => ({ type: 'select', ...box.value, box });
/** Whether `box` can be selected as a whole: not an empty value, and not the word being typed. */
const hasBoxStop = (s: BoxKeyState, box: Box): boolean =>
  box.value.end > box.value.start && openBox(s.boxes, s.text, box.value.start) !== box;
/** Arriving at `box` from its left: selected as a whole first, when it can be. */
const enter = (s: BoxKeyState, box: Box): BoxAction => hasBoxStop(s, box) ? selectBox(box) : caret(box.value.start);
const isBlank = (s: string) => s.trim() === '';
/** A bare term that can be a field name: no syntax characters. */
const FIELD_NAME = /^[^\s"()[\]{}:\\^~*?/<>=]+$/;

/** Removes `box`; the caret goes to `offset`, or to where the box was. */
function removeBox(s: BoxKeyState, box: Box, offset?: number): BoxAction {
  const r = removeRange(s.text, s.boxes, box.start, box.end);
  const at = offset ?? r.offset;
  return { type: 'edit', value: r.value, start: at, end: at };
}

/**
 * The end of the text with nothing being typed there: where the next filter
 * goes. Tab leaves the input from it, and no suggestion is highlighted there.
 */
export function atFreeEnd(text: string, start: number, end = start): boolean {
  return start === end && start === text.length && (text === '' || /\s$/.test(text));
}

/** The text with the space to type the next filter after, added when there is none, and the caret past it. */
export function typingEnd(text: string): { value: string; caret: number } {
  const value = atFreeEnd(text, text.length) ? text : text + ' ';
  return { value, caret: value.length };
}

/** The end of the text as a place to type the next filter: after a space, added when there is none. */
export function endOfText(text: string): BoxAction {
  const { value, caret: at } = typingEnd(text);
  return value === text ? caret(at) : { type: 'edit', value, start: at, end: at };
}

/**
 * Enter, wherever the caret is: it goes to the end of the text, the place to
 * type the next filter, and what it was in is left as a box. Null when it is
 * there already.
 */
export function commitAction(text: string, start: number, end: number): BoxAction | null {
  return atFreeEnd(text, start, end) ? null : endOfText(text);
}

/** From `box`, one step left: the free text before it when there is any, else the previous box's value end. */
function stepLeft(s: BoxKeyState, box: Box): BoxAction | null {
  const prev = s.boxes[s.boxes.indexOf(box) - 1];
  const gapStart = prev ? prev.end : 0;
  const gap = s.text.slice(gapStart, box.start);
  if (!isBlank(gap)) return caret(gapStart + gap.trimEnd().length);
  return prev ? caret(prev.value.end) : null;
}

/** From `box`, one step right: the free text after it when there is any, else the next box, selected. */
function stepRight(s: BoxKeyState, box: Box): BoxAction | null {
  const next = s.boxes[s.boxes.indexOf(box) + 1];
  const gap = s.text.slice(box.end, next ? next.start : s.text.length);
  if (!isBlank(gap)) return caret(box.end + gap.length - gap.trimStart().length);
  if (next) return enter(s, next);
  // Past the last box. A box without a frame at the very end is itself the free text.
  return isFramed(box) || gap ? endOfText(s.text) : null;
}

const insideQuotes = (value: string, at: number): boolean => {
  let open = false;
  for (let i = 0; i < at; i++) {
    if (value[i] === '\\') i++;
    else if (value[i] === '"') open = !open;
  }
  return open;
};

/**
 * Text put in over a selection across boxes replaces the whole boxes it
 * covers. Not left to the browser, which keeps half a frame, and a hidden
 * paren that the selection ends in. Null for a caret or a selection in one value.
 */
export function typeOver(s: BoxKeyState, data: string): BoxAction | null {
  if (s.start === s.end || boxOfSelection(s.boxes, s.start, s.end)) return null;
  const w = widenSelection(s.boxes, s.start, s.end);
  const at = w.start + data.length;
  return { type: 'edit', value: s.text.slice(0, w.start) + data + s.text.slice(w.end), start: at, end: at, typed: true };
}

export function boxKeyAction(k: BoxKey, s: BoxKeyState): BoxAction | null {
  const { boxes, text, start, end } = s;
  const collapsed = start === end;
  const selectedBox = s.selectedBox ?? null;
  const here = collapsed ? boxAtOffset(boxes, start) : null;
  const within = boxOfSelection(boxes, start, end);

  if (k.alt) return null;

  if (k.ctrl) {
    if (k.key.toLowerCase() !== 'a' || k.shift) return null;
    // The value, then everything
    const valueFirst = within && within.value.end > within.value.start && !(start === within.value.start && end === within.value.end);
    return valueFirst ? { type: 'select', ...within.value } : { type: 'select', start: 0, end: text.length };
  }

  switch (k.key) {
    case 'ArrowLeft': {
      if (k.shift) return shiftArrow(s, -1);
      if (selectedBox) return stepLeft(s, selectedBox) ?? { type: 'block' };
      if (!collapsed) return null;
      if (!here) {
        // Free text right after a box: into its value, at the end
        const prev = lastBefore(boxes, start);
        return prev && isBlank(text.slice(prev.end, start)) ? caret(prev.value.end) : null;
      }
      if (start !== here.value.start) return null;
      return hasBoxStop(s, here) ? selectBox(here) : stepLeft(s, here) ?? { type: 'block' };
    }
    case 'ArrowRight': {
      if (k.shift) return shiftArrow(s, 1);
      // The selected box is the stop before its value
      if (selectedBox) return caret(selectedBox.value.start);
      if (!collapsed) return null;
      if (!here) {
        // Free text right before a box
        const next = boxes.find(b => b.start >= start);
        return next && isBlank(text.slice(start, next.start)) ? enter(s, next) : null;
      }
      if (start !== here.value.end) return null;
      return stepRight(s, here);
    }
    case 'Home':
    case 'End': {
      const focus = s.focus ?? end;
      const anchor = focus === start ? end : start;
      const box = boxAtOffset(boxes, anchor);
      if (!box) return null;
      const target = k.key === 'Home' ? box.value.start : box.value.end;
      if (!k.shift) return caret(target);
      return { type: 'select', start: Math.min(anchor, target), end: Math.max(anchor, target), backward: target < anchor };
    }
    case 'Backspace': {
      if (selectedBox) return removeBox(s, selectedBox, stepLeftOffset(s, selectedBox));
      if (!collapsed) return within ? null : removeWidened(s);
      if (!here || start !== here.value.start) return null;
      if (!isFramed(here)) {
        // Free text after a box: back into that box, deleting nothing
        const prev = boxes[boxes.indexOf(here) - 1];
        return prev && isBlank(text.slice(prev.end, here.start)) ? caret(prev.value.end) : null;
      }
      return removeBox(s, here, stepLeftOffset(s, here));
    }
    case 'Delete': {
      if (selectedBox) return removeBox(s, selectedBox);
      if (!collapsed) return within ? null : removeWidened(s);
      if (!here || start !== here.value.end) return null;
      const next = boxes[boxes.indexOf(here) + 1];
      if (next && isBlank(text.slice(here.end, next.start))) return removeBox(s, next, start);
      // Only the hidden paren is ahead
      return here.end > here.value.end ? { type: 'block' } : null;
    }
    case 'Tab': {
      if (k.shift) {
        const from = within ?? selectedBox;
        const prev = from ? boxes[boxes.indexOf(from) - 1] : lastBefore(boxes, start);
        return prev ? { type: 'select', ...prev.value, landing: true } : null;
      }
      const from = within ?? selectedBox;
      const next = from ? boxes[boxes.indexOf(from) + 1] : boxes.find(b => b.start >= end);
      if (next) return { type: 'select', ...next.value, landing: true };
      if (s.tabOnText === 'field' && collapsed) {
        // The word being typed becomes a field, with the caret in its empty value
        const run = trailingTerms(boxes, text, start);
        const word = run ? run.tail ?? run.start : 0;
        if (run && start >= word && FIELD_NAME.test(text.slice(word, run.end))) {
          return { type: 'edit', value: `${text.slice(0, run.end)}:${text.slice(run.end)}`, start: run.end + 1, end: run.end + 1 };
        }
      }
      // After the last box: the end of the text, then out (never held at the end)
      return from && !atFreeEnd(text, start, end) ? endOfText(text) : null;
    }
  }

  // Typing
  if (k.key.length !== 1) return null;
  const over = typeOver(s, k.key);
  if (over) return over;
  if (k.key === ' ' && within?.single && within.value.end > within.value.start) {
    // Wrap on space: the value becomes a group, so the next word stays in the field
    const v = text.slice(within.value.start, within.value.end);
    const a = start - within.value.start;
    const b = end - within.value.start;
    if (insideQuotes(v, a) || (a > 0 && v[a - 1] === '\\')) return null;
    const at = within.value.start + a + 2;
    return {
      type: 'edit',
      value: `${text.slice(0, within.value.start)}(${v.slice(0, a)} ${v.slice(b)})${text.slice(within.value.end)}`,
      start: at, end: at,
    };
  }
  return null;
}

function lastBefore(boxes: Box[], offset: number): Box | undefined {
  for (let i = boxes.length - 1; i >= 0; i--) if (boxes[i].end <= offset) return boxes[i];
  return undefined;
}

/** Where the caret goes after `box` is removed with Backspace: the previous box's value end, when the two are neighbours. */
function stepLeftOffset(s: BoxKeyState, box: Box): number | undefined {
  const step = stepLeft(s, box);
  return step && step.type === 'select' ? step.start : undefined;
}

function removeWidened(s: BoxKeyState): BoxAction {
  const w = widenSelection(s.boxes, s.start, s.end);
  const r = removeRange(s.text, s.boxes, w.start, w.end);
  return { type: 'edit', value: r.value, start: r.offset, end: r.offset };
}

/**
 * Shift+Arrow. Inside a value it is the browser's, a character at a time, as
 * far as the value's edge. From there it takes boxes: first the box it is in,
 * as a whole, then one more at each press. With several selected, the end that
 * moves takes or gives up a box. Free text between boxes (an `OR`) is crossed
 * a character at a time. The word being typed is text, never taken as a box.
 */
function shiftArrow(s: BoxKeyState, dir: -1 | 1): BoxAction | null {
  const { boxes, text, start, end } = s;
  const isOpen = (b: Box) => openBox(boxes, text, b.value.start) === b;
  let focus = s.focus ?? end;
  let anchor = focus === start ? end : start;
  const picked = s.selectedBox ?? null;
  const box = picked ?? boxOfSelection(boxes, start, end);
  if (box) {
    if (!picked) {
      if (focus !== (dir < 0 ? box.value.start : box.value.end)) return null;
      if (isOpen(box)) return { type: 'block' };
      if (hasBoxStop(s, box)) return selectBox(box);
    }
    // From a box as a whole: its neighbour on that side
    anchor = dir < 0 ? box.end : box.start;
    focus = dir < 0 ? box.start : box.end;
  }
  const real = boxes.filter(b => !isOpen(b));
  const isSpace = (i: number) => /\s/.test(text[i]);
  // A character of the text between boxes
  const free = (i: number) => i >= 0 && i < text.length && !isSpace(i) && !boxes.some(b => i >= b.start && i < b.end);
  const trim = (lo: number, hi: number): [number, number] => {
    while (lo < hi && isSpace(lo)) lo++;
    while (hi > lo && isSpace(hi - 1)) hi--;
    return [lo, hi];
  };
  const [curLo, curHi] = box ? [box.start, box.end] : trim(start, end);
  // The focus goes to the next edge of a box, or the next place in free text, that changes what is selected
  for (let to = focus + dir; to >= 0 && to <= text.length; to += dir) {
    if (!real.some(b => b.start === to || b.end === to) && !free(to - 1) && !free(to)) continue;
    const from = Math.min(anchor, to);
    const upTo = Math.max(anchor, to);
    const w = from < upTo ? widenSelection(boxes, from, upTo) : { start: from, end: upTo };
    const [lo, hi] = trim(w.start, w.end);
    // Nothing new, or only the space before the next box
    if ((lo === curLo && hi === curHi) || (lo === hi && from < upTo)) continue;
    const only = real.find(b => b.start === lo && b.end === hi);
    if (only) return hasBoxStop(s, only) ? selectBox(only) : caret(only.value.start);
    // One character of free text: the browser's own step
    if (to === focus + dir && !box && w.start === from && w.end === upTo) return null;
    return lo === hi ? caret(lo) : { type: 'select', start: lo, end: hi, backward: to < anchor };
  }
  return { type: 'block' };
}
