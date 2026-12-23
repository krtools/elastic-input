import { describe, it, expect } from 'vitest';
import { Lexer } from '../lexer/Lexer';
import { Parser } from '../parser/Parser';
import { Box, collectBoxes } from '../boxes/collectBoxes';
import { BoxKey, BoxKeyState, atFreeEnd, boxKeyAction, commitAction, endOfText, typeOver, typingEnd } from '../boxes/boxKeys';
import { boxAtOffset, coversAll, removeRange, snapOffset, snapSelection, widenSelection } from '../boxes/snap';

/**
 * Simple mode's caret and key rules. In the examples `|` is the caret, a pair
 * of `|` a selection, and `⟦…⟧` a box selected as a whole.
 */

const FEATURES = { savedSearches: true, historySearch: true };
const boxesOf = (text: string): Box[] => collectBoxes(new Parser(new Lexer(text, FEATURES).tokenize()).parse(), text);

interface Marked { text: string; start: number; end: number; boxSelected: boolean }

function unmark(marked: string): Marked {
  const boxSelected = marked.includes('⟦');
  const m = marked.replace('⟦', '|').replace('⟧', '|');
  const start = m.indexOf('|');
  const rest = m.slice(0, start) + m.slice(start + 1);
  const second = rest.indexOf('|', start);
  const text = second < 0 ? rest : rest.slice(0, second) + rest.slice(second + 1);
  return { text, start, end: second < 0 ? start : second, boxSelected };
}

const mark = (text: string, start: number, end: number, open = '|', close = '|') =>
  start === end
    ? `${text.slice(0, start)}|${text.slice(start)}`
    : `${text.slice(0, start)}${open}${text.slice(start, end)}${close}${text.slice(end)}`;

/** Presses a key on a marked query; the result as a marked query, `native` or `block`. */
function press(key: string | BoxKey, marked: string, extra: Partial<BoxKeyState> = {}): string {
  const { text, start, end, boxSelected } = unmark(marked);
  const boxes = boxesOf(text);
  const selectedBox = boxSelected ? boxes.find(b => b.value.start === start && b.value.end === end) ?? null : null;
  const action = boxKeyAction(typeof key === 'string' ? { key } : key, { boxes, text, start, end, selectedBox, ...extra });
  if (!action) return 'native';
  switch (action.type) {
    case 'block': return 'block';
    case 'edit': return mark(action.value, action.start, action.end);
    case 'select': {
      const s = action.box ? mark(text, action.start, action.end, '⟦', '⟧') : mark(text, action.start, action.end);
      return `${s}${action.box && action.start === action.end ? ' (box)' : ''}${action.landing ? ' (landing)' : ''}${action.backward ? ' (backward)' : ''}`;
    }
  }
}

describe('snapping', () => {
  const q = 'status:(a b) name:jon free';
  const boxes = boxesOf(q); // status [0,12) value [8,11); name [13,21) value [18,21); free [22,26)

  it('moves a caret in a frame to the nearer edge of the value region', () => {
    expect(snapOffset(boxes, 0)).toBe(8);   // before the label
    expect(snapOffset(boxes, 3)).toBe(8);   // inside the label
    expect(snapOffset(boxes, 7)).toBe(8);   // before the hidden (
    expect(snapOffset(boxes, 12)).toBe(11); // after the hidden )
    expect(snapOffset(boxes, 13)).toBe(18); // at the next box's start
  });

  it('leaves a caret in a value region or in free text where it is', () => {
    for (const offset of [8, 9, 11, 18, 21, 22, 26]) expect(snapOffset(boxes, offset)).toBe(offset);
    const spaced = boxesOf('a:1   b:2');
    expect(snapOffset(spaced, 4)).toBe(4);
    expect(snapOffset(spaced, 5)).toBe(5);
    expect(snapOffset(spaced, 6)).toBe(8);
    expect(snapOffset(boxesOf('a:1 OR b:2'), 5)).toBe(5);
  });

  it('clamps a selection inside one box to its value region', () => {
    expect(snapSelection(boxes, q, 2, 10)).toEqual({ start: 8, end: 10 });
    expect(snapSelection(boxes, q, 9, 12)).toEqual({ start: 9, end: 11 });
    expect(snapSelection(boxes, q, 0, 12)).toEqual({ start: 8, end: 11 });
  });

  it('turns a selection wholly in a frame (a double-clicked label) into the value', () => {
    expect(snapSelection(boxes, q, 0, 6)).toEqual({ start: 8, end: 11 });
    expect(snapSelection(boxes, q, 13, 17)).toEqual({ start: 18, end: 21 });
  });

  it('clamps a selection that takes the whitespace beside its one box along (a drag that overshoots)', () => {
    expect(snapSelection(boxes, q, 19, 22)).toEqual({ start: 19, end: 21 }); // past the value's end
    expect(snapSelection(boxes, q, 12, 20)).toEqual({ start: 18, end: 20 }); // from the space before the label
    expect(snapSelection(boxes, q, 12, 22)).toEqual({ start: 18, end: 21 }); // the box and both spaces
    expect(snapSelection(boxes, q, 12, 16)).toEqual({ start: 18, end: 21 }); // the space and part of the label
    const spaced = 'a:1   b:2 ';
    expect(snapSelection(boxesOf(spaced), spaced, 2, 5)).toEqual({ start: 2, end: 3 });
    expect(snapSelection(boxesOf(spaced), spaced, 4, 10)).toEqual({ start: 8, end: 9 });
  });

  it('leaves a selection across boxes alone', () => {
    expect(snapSelection(boxes, q, 3, 15)).toEqual({ start: 3, end: 15 });
    expect(snapSelection(boxes, q, 9, 24)).toEqual({ start: 9, end: 24 });
    expect(snapSelection(boxes, q, 11, 14)).toEqual({ start: 11, end: 14 }); // the hidden ), the space and the next label's first letter
  });

  it('leaves alone a selection that takes free text along with its one box, or no box at all', () => {
    const or = 'a:1 OR b:2';
    expect(snapSelection(boxesOf(or), or, 2, 5)).toEqual({ start: 2, end: 5 });
    expect(snapSelection(boxesOf(or), or, 5, 9)).toEqual({ start: 5, end: 9 });
    expect(snapSelection(boxesOf(or), or, 3, 4)).toEqual({ start: 3, end: 4 });
    expect(snapSelection(boxesOf(or), or, 4, 6)).toEqual({ start: 4, end: 6 });
  });

  it('finds the box whose value region holds an offset, edges included', () => {
    expect(boxAtOffset(boxes, 8)?.field).toBe('status');
    expect(boxAtOffset(boxes, 11)?.field).toBe('status');
    expect(boxAtOffset(boxes, 12)).toBeNull();
    expect(boxAtOffset(boxes, 3)).toBeNull();
  });
});

describe('boxKeyAction: Shift+Arrow', () => {
  const left = { key: 'ArrowLeft', shift: true };
  const right = { key: 'ArrowRight', shift: true };

  it('is the browser\'s inside a value, as far as its edge', () => {
    expect(press(left, 'status:a|ct|ive', { focus: 8 })).toBe('native');
    expect(press(right, 'status:act|ive')).toBe('native');
    expect(press(left, 'free wo|rds here')).toBe('native');
  });

  it('at the value\'s edge selects the box as a whole', () => {
    expect(press(left, 'a:1 status:|active')).toBe('a:1 status:⟦active⟧');
    expect(press(right, 'status:active| a:1')).toBe('status:⟦active⟧ a:1');
    expect(press(right, 'status:(a b|) a:1')).toBe('status:(⟦a b⟧) a:1');
    expect(press(left, 'status:|act|ive', { focus: 7 })).toBe('status:⟦active⟧');
    expect(press(right, 'status:act|ive|', { focus: 13 })).toBe('status:⟦active⟧');
    expect(press(left, 'a:1 |free words| b:2', { focus: 4 })).toBe('a:1 ⟦free words⟧ b:2');
  });

  it('then takes a box more at each press', () => {
    expect(press(left, 'a:1 status:⟦active⟧ name:jon')).toBe('|a:1 status:active| name:jon (backward)');
    expect(press(right, 'a:1 status:⟦active⟧ name:jon')).toBe('a:1 |status:active name:jon|');
    expect(press(left, 'a:1 |status:active name:jon|', { focus: 4 })).toBe('|a:1 status:active name:jon| (backward)');
    expect(press(right, '|a:1 status:(x y)| name:jon')).toBe('|a:1 status:(x y) name:jon|');
  });

  it('and gives one up when the moving end comes back, down to one box as a whole', () => {
    expect(press(left, '|a:1 status:active name:jon|')).toBe('|a:1 status:active| name:jon');
    expect(press(left, '|a:1 status:active| name:jon')).toBe('a:⟦1⟧ status:active name:jon');
    expect(press(right, '|a:1 status:active name:jon|', { focus: 0 })).toBe('a:1 |status:active name:jon| (backward)');
    expect(press(right, 'a:1 |status:active name:jon|', { focus: 4 })).toBe('a:1 status:active name:⟦jon⟧');
  });

  it('stops where there is nothing more to take', () => {
    expect(press(left, 'a:⟦1⟧ b:2')).toBe('block');
    expect(press(right, 'a:1 b:⟦2⟧')).toBe('block');
    expect(press(left, '|a:1 b:2|', { focus: 0 })).toBe('block');
    expect(press(right, '|a:1 b:2| ')).toBe('block');
  });

  it('moves a selection the mouse left across boxes by boxes too, whatever it half covers', () => {
    // st|atus:active name:j|on, as the browser drew it
    expect(press(left, 'a:1 st|atus:active name:j|on')).toBe('a:1 status:⟦active⟧ name:jon');
    expect(press(right, 'a:1 st|atus:active name:j|on b:2')).toBe('a:1 |status:active name:jon| b:2');
    expect(press(left, 'a:1 st|atus:active name:j|on', { focus: 6 })).toBe('a:1 |status:active name:jon| (backward)');
  });

  it('crosses free text between boxes a character at a time', () => {
    expect(press(right, 'a:⟦1⟧ OR b:2')).toBe('|a:1 O|R b:2');
    expect(press(right, '|a:1 O|R b:2')).toBe('native');
    expect(press(right, '|a:1 OR| b:2')).toBe('|a:1 OR b:2|');
    expect(press(left, '|a:1 OR b:2|')).toBe('|a:1 OR| b:2');
    expect(press(left, '|a:1 OR| b:2')).toBe('native');
    expect(press(left, '|a:1 O|R b:2')).toBe('a:⟦1⟧ OR b:2');
  });

  it('from free text takes the box beside it, the space between them skipped', () => {
    expect(press(right, 'a:1 O|R b:2')).toBe('native');
    expect(press(left, 'a:1 O|R b:2')).toBe('native');
    expect(press(right, 'a:1 OR| b:2')).toBe('a:1 OR b:⟦2⟧');
    expect(press(left, 'a:1 |OR b:2')).toBe('a:⟦1⟧ OR b:2');
    expect(press(left, 'a:1 |O|R b:2', { focus: 4 })).toBe('|a:1 O|R b:2 (backward)');
    expect(press(left, 'a:1 status:active |')).toBe('a:1 status:⟦active⟧ ');
  });

  it('a box with an empty value has no stop of its own: its neighbour is taken with it', () => {
    expect(press(left, 'a:1 status:| b:2')).toBe('|a:1 status:| b:2 (backward)');
    expect(press(right, 'a:1 status:| b:2')).toBe('a:1 |status: b:2|');
    expect(press(left, '|a:1 status:| b:2')).toBe('a:⟦1⟧ status: b:2');
  });

  it('the word being typed is text: it is not taken, and nothing is taken from it', () => {
    expect(press(left, 'a:1 |abc')).toBe('block');
    expect(press(right, 'a:1 abc|')).toBe('block');
    expect(press(left, 'a:1 a|bc')).toBe('native');
    expect(press(right, 'a:⟦1⟧ abc')).toBe('block');
    expect(press(right, 'a:1 (b c|')).toBe('block');
    expect(press(left, 'a:1 (b| c')).toBe('native');
  });

  it('never leaves half a frame selected, always moves, and ends', () => {
    const queries = [
      'a:1 status:active name:jon', 'a:1 OR status:(x y) AND -b:2', 'free words a:1 more "a phrase" b:2 end',
      'status: a:1 name:() b:2', '(a b) status:(x y)^2 c', 'a:1  b:2   ', 'a:1 b:2 typing',
    ];
    for (const text of queries) {
      const boxes = boxesOf(text);
      for (const first of [left, right]) {
        for (let at = 0; at <= text.length; at++) {
          if (snapOffset(boxes, at) !== at) continue;
          let st: { start: number; end: number; focus: number; selectedBox: Box | null } = { start: at, end: at, focus: at, selectedBox: null };
          const seen = new Set<string>();
          // Out with one key, then back with the other
          for (const k of [first, first === left ? right : left]) {
            for (let n = 0; n < text.length * 2 + 4; n++) {
              const where = `${JSON.stringify(text)} from ${at}, ${k.key} #${n}: ${mark(text, st.start, st.end)}`;
              const action = boxKeyAction(k, { boxes, text, ...st });
              if (action && action.type === 'block') break;
              if (!action) {
                const dir = k === left ? -1 : 1;
                const anchor = st.focus === st.start ? st.end : st.start;
                const focus = st.focus + dir;
                expect(focus >= 0 && focus <= text.length, where).toBe(true);
                st = { start: Math.min(anchor, focus), end: Math.max(anchor, focus), focus, selectedBox: null };
              } else {
                expect(action.type, where).toBe('select');
                if (action.type !== 'select') break;
                st = { start: action.start, end: action.end, focus: action.backward ? action.start : action.end, selectedBox: action.box ?? null };
              }
              for (const b of boxes) {
                const untouched = b.end <= st.start || b.start >= st.end;
                const whole = b.start >= st.start && b.end <= st.end;
                const inValue = st.start >= b.value.start && st.end <= b.value.end;
                expect(untouched || whole || inValue, where + ' -> ' + mark(text, st.start, st.end)).toBe(true);
              }
              const id = `${k.key} ${st.start} ${st.end} ${st.focus} ${st.selectedBox ? 'box' : ''}`;
              expect(seen.has(id), where + ' repeats').toBe(false);
              seen.add(id);
              expect(n, where + ' never ends').toBeLessThan(text.length * 2 + 3);
            }
          }
        }
      }
    }
  });
});

describe('text put in over a selection', () => {
  const over = (marked: string, data: string): string => {
    const { text, start, end } = unmark(marked);
    const action = typeOver({ boxes: boxesOf(text), text, start, end }, data);
    return action && action.type === 'edit' ? mark(action.value, action.start, action.end) : 'native';
  };

  it('replaces the whole boxes a selection across boxes covers, whatever its length', () => {
    expect(over('a:1 st|atus:active name:j|on b:2', 'x')).toBe('a:1 x| b:2');
    expect(over('a:1 st|atus:active name:j|on b:2', ' job ')).toBe('a:1  job | b:2');
    expect(over('|a:1 status:(x y)|', 'z')).toBe('z|');
    expect(over('a:|1 O|R b:2', 'word')).toBe('word|R b:2');
  });

  it('is the browser’s for a caret and for a selection in one value', () => {
    expect(over('a:1 status:act|ive', 'x')).toBe('native');
    expect(over('a:1 status:|act|ive', 'job ')).toBe('native');
    expect(over('a:1 status:(|x y|)', 'x')).toBe('native');
  });
});

describe('coversAll: a select all', () => {
  it('is everything but whitespace at the ends', () => {
    expect(coversAll('status:active', 0, 13)).toBe(true);
    expect(coversAll('status:active ', 0, 13)).toBe(true);
    expect(coversAll(' status:active ', 1, 15)).toBe(true);
    expect(coversAll('a:1 b:2', 0, 7)).toBe(true);
  });

  it('is not a value, a part, or a caret', () => {
    expect(coversAll('status:active', 7, 13)).toBe(false);
    expect(coversAll('a:1 b:2', 0, 3)).toBe(false);
    expect(coversAll('a:1 b:2', 4, 7)).toBe(false);
    expect(coversAll('', 0, 0)).toBe(false);
    expect(coversAll('abc', 3, 3)).toBe(false);
  });
});

describe('widening and removal', () => {
  it('widens a selection to whole framed boxes it partly covers', () => {
    const q = 'status:(a b) name:jon free';
    const boxes = boxesOf(q);
    expect(widenSelection(boxes, 9, 19)).toEqual({ start: 0, end: 21 });
    expect(widenSelection(boxes, 3, 9)).toEqual({ start: 0, end: 12 });
    expect(widenSelection(boxes, 19, 24)).toEqual({ start: 13, end: 24 }); // the bare terms need no widening
  });

  it('leaves a selection inside one value region as it is', () => {
    const boxes = boxesOf('status:(a b) name:jon');
    expect(widenSelection(boxes, 8, 11)).toEqual({ start: 8, end: 11 });
    expect(widenSelection(boxes, 19, 20)).toEqual({ start: 19, end: 20 });
  });

  it('removes the whitespace after a removed box, or before it at the end of the text', () => {
    const rm = (q: string, from: number, to: number) => removeRange(q, boxesOf(q), from, to);
    expect(rm('a:1 b:2 c:3', 4, 7)).toEqual({ value: 'a:1 c:3', offset: 4 });
    expect(rm('a:1 b:2 c:3', 0, 3)).toEqual({ value: 'b:2 c:3', offset: 0 });
    expect(rm('a:1 b:2', 4, 7)).toEqual({ value: 'a:1', offset: 3 });
    expect(rm('a:1 b:2 ', 4, 7)).toEqual({ value: 'a:1 ', offset: 4 });
    expect(rm('a:1', 0, 3)).toEqual({ value: '', offset: 0 });
  });

  it('leaves operators around a removal to the user', () => {
    const rm = (q: string, from: number, to: number) => removeRange(q, boxesOf(q), from, to);
    expect(rm('a:1 OR b:2', 7, 10)).toEqual({ value: 'a:1 OR ', offset: 7 });
    expect(rm('a:1 OR b:2', 0, 3)).toEqual({ value: 'OR b:2', offset: 0 });
  });
});

describe('boxKeyAction: arrows', () => {
  it('Left at a value start selects the box; Left again goes to the previous box’s value end', () => {
    expect(press('ArrowLeft', 'a:1 status:|active')).toBe('a:1 status:⟦active⟧');
    expect(press('ArrowLeft', 'a:1 status:⟦active⟧')).toBe('a:1| status:active');
    expect(press('ArrowLeft', 'a:(x y) status:⟦active⟧')).toBe('a:(x y|) status:active');
  });

  it('Left on the first box, selected, has nowhere to go', () => {
    expect(press('ArrowLeft', 'status:⟦active⟧ a:1')).toBe('block');
  });

  it('Right at a value end selects the next box; Right again puts the caret at its value start', () => {
    expect(press('ArrowRight', 'a:1| status:active')).toBe('a:1 status:⟦active⟧');
    expect(press('ArrowRight', 'a:(x y|) status:active')).toBe('a:(x y) status:⟦active⟧');
    expect(press('ArrowRight', 'a:1 status:⟦active⟧')).toBe('a:1 status:|active');
    expect(press('ArrowRight', 'a:1 status:(⟦x y⟧)')).toBe('a:1 status:(|x y)');
  });

  it('the selected box is one stop between two values, the same in both directions', () => {
    const forward = ['field1:value| field2:value2', 'field1:value field2:⟦value2⟧', 'field1:value field2:|value2'];
    expect(press('ArrowRight', forward[0])).toBe(forward[1]);
    expect(press('ArrowRight', forward[1])).toBe(forward[2]);
    expect(press('ArrowLeft', forward[2])).toBe(forward[1]);
    expect(press('ArrowLeft', forward[1])).toBe(forward[0]);
  });

  it('steps over a box with an empty value without selecting it', () => {
    expect(press('ArrowRight', 'a:1| status:() x')).toBe('a:1 status:(|) x');
    expect(press('ArrowLeft', 'a:1 status:(|) x')).toBe('a:1| status:() x');
    expect(press('ArrowRight', 'a:1 status:(|) x y')).toBe('a:1 status:() ⟦x y⟧');
    expect(press('ArrowLeft', 'status:(|) x')).toBe('block');
  });

  it('the word being typed at the end has no stop where it is selected as a whole', () => {
    expect(press('ArrowLeft', '|abc')).toBe('block');
    expect(press('ArrowLeft', 'a:1 |abc')).toBe('a:1| abc');
    expect(press('ArrowRight', 'a:1| abc')).toBe('a:1 |abc');
    expect(press('ArrowLeft', 'a:1 OR |abc')).toBe('a:1 OR| abc');
    expect(press('ArrowRight', 'a:1 OR| abc')).toBe('a:1 OR |abc');
    expect(press('ArrowRight', 'a:1 status:(|) x')).toBe('a:1 status:() |x');
    // a space after it changes nothing: the caret in the word still opens it
    expect(press('ArrowLeft', 'a:1 |abc ')).toBe('a:1| abc ');
    expect(press('ArrowRight', 'a:1| abc ')).toBe('a:1 |abc ');
  });

  it('a group whose paren is not closed yet is text being typed too', () => {
    expect(press('ArrowLeft', '|(a b')).toBe('block');
    expect(press('ArrowLeft', 'a:1 |(b c')).toBe('a:1| (b c');
    expect(press('ArrowRight', 'a:1| (b c')).toBe('a:1 |(b c');
    expect(press('ArrowLeft', 'a:1 (|b c')).toBe('native'); // the paren is a character of the value
    // closed, it is a box with a stop of its own
    expect(press('ArrowRight', 'a:1| (b c)')).toBe('a:1 (⟦b c⟧)');
    expect(press('ArrowLeft', 'a:1 (|b c)')).toBe('a:1 (⟦b c⟧)');
  });

  it('free text that is a box keeps that stop: more than one word, or not at the end', () => {
    expect(press('ArrowLeft', 'a:1 |abc def')).toBe('a:1 ⟦abc def⟧');
    expect(press('ArrowRight', 'a:1| abc def')).toBe('a:1 ⟦abc def⟧');
    expect(press('ArrowLeft', '|abc a:1')).toBe('⟦abc⟧ a:1');
    expect(press('ArrowRight', 'a:1| abc b:2')).toBe('a:1 ⟦abc⟧ b:2');
  });

  it('stops in free text between boxes when there is any', () => {
    expect(press('ArrowRight', 'a:1| OR b:2')).toBe('a:1 |OR b:2');
    expect(press('ArrowLeft', 'a:1 OR b:⟦2⟧')).toBe('a:1 OR| b:2');
  });

  it('from free text, Right selects the box ahead and Left goes to the value end of the box behind', () => {
    expect(press('ArrowRight', 'a:1 OR| b:2')).toBe('a:1 OR b:⟦2⟧');
    expect(press('ArrowRight', 'a:1 OR| b:() x')).toBe('a:1 OR b:(|) x');
    expect(press('ArrowLeft', 'a:1 |OR b:2')).toBe('a:1| OR b:2');
    expect(press('ArrowLeft', 'a:1 |')).toBe('a:1| ');
    expect(press('ArrowLeft', 'a:(x y) |')).toBe('a:(x y|) ');
    expect(press('ArrowRight', 'a:1 O|R b:2')).toBe('native');
    expect(press('ArrowLeft', 'a:1 O|R b:2')).toBe('native');
    expect(press('ArrowRight', 'a:1 |')).toBe('native');
  });

  it('Right past the last box goes to the end of the text, adding the space to type after', () => {
    expect(press('ArrowRight', 'status:active| ')).toBe('status:active |');
    expect(press('ArrowRight', 'status:active|')).toBe('status:active |');
    expect(press('ArrowRight', 'status:(a b|)')).toBe('status:(a b) |');
    expect(press('ArrowRight', 'a:1 free words|')).toBe('native');
  });

  it('is native inside a value and in free text', () => {
    expect(press('ArrowLeft', 'status:act|ive')).toBe('native');
    expect(press('ArrowRight', 'status:act|ive')).toBe('native');
    expect(press('ArrowLeft', 'free wo|rds')).toBe('native');
    expect(press('ArrowLeft', 'status:|act|ive')).toBe('native');
  });


  it('Home and End go to the edges of the value region', () => {
    expect(press('Home', 'a:1 status:act|ive x')).toBe('a:1 status:|active x');
    expect(press('End', 'a:1 status:act|ive x')).toBe('a:1 status:active| x');
    expect(press('End', 'status:(a| b) x')).toBe('status:(a b|) x');
    expect(press({ key: 'Home', shift: true }, 'status:act|ive')).toBe('status:|act|ive (backward)');
    expect(press({ key: 'End', shift: true }, 'status:act|ive')).toBe('status:act|ive|');
    expect(press('Home', 'a:1  | b:2')).toBe('native');
  });
});

describe('boxKeyAction: Left undoes Right', () => {
  interface Stop { start: number; end: number; box: number | null }

  /** One arrow press, with the browser's own one-character move where the rules leave the key alone. */
  function step(text: string, boxes: Box[], at: Stop, dir: -1 | 1): Stop {
    const selectedBox = at.box === null ? null : boxes.find(b => b.start === at.box) ?? null;
    const action = boxKeyAction({ key: dir < 0 ? 'ArrowLeft' : 'ArrowRight' }, { boxes, text, start: at.start, end: at.end, selectedBox });
    if (!action) {
      const offset = snapOffset(boxes, Math.min(Math.max(at.start + dir, 0), text.length));
      return { start: offset, end: offset, box: null };
    }
    if (action.type === 'block') return at;
    if (action.type !== 'select') throw new Error(`unexpected ${action.type}`);
    return { start: action.start, end: action.end, box: action.box ? action.box.start : null };
  }

  /** Every stop from the end of the text to the far left, then back again. */
  function walk(text: string): { left: string[]; right: string[] } {
    const boxes = boxesOf(text);
    const show = (s: Stop) => s.box === null ? mark(text, s.start, s.end) : mark(text, s.start, s.end, '⟦', '⟧');
    const go = (from: Stop, dir: -1 | 1): { stops: string[]; last: Stop } => {
      const stops = [show(from)];
      let at = from;
      for (let i = 0; i < 200; i++) {
        const next = step(text, boxes, at, dir);
        if (show(next) === show(at)) break;
        stops.push(show(next));
        at = next;
      }
      return { stops, last: at };
    };
    const left = go({ start: text.length, end: text.length, box: null }, -1);
    return { left: left.stops, right: go(left.last, 1).stops };
  }

  // Each ends with the space to type after, so no step edits the text
  const queries = [
    'field1:value field2:value2 ',
    'a:1 status:(x y) b:2 ',
    'a:1 OR b:2 ',
    'a:1 s:() b:2 ',
    '(a b) -c:d x:[1 TO 2] ',
    'free words a:1 more ',
    'a:1  b:2   c:3 ',
    'a:1 foo ',
  ];

  for (const text of queries) {
    it(`walks "${text}" to the left and back through the same stops`, () => {
      const { left, right } = walk(text);
      expect(right).toEqual([...left].reverse());
      expect(left.length).toBeGreaterThan(text.replace(/\s/g, '').length / 2);
    });
  }

  it('stops at each box selected as a whole, once, on the way', () => {
    expect(walk('a:1 OR b:2 ').right).toEqual([
      'a:⟦1⟧ OR b:2 ', 'a:|1 OR b:2 ', 'a:1| OR b:2 ', 'a:1 |OR b:2 ', 'a:1 O|R b:2 ', 'a:1 OR| b:2 ',
      'a:1 OR b:⟦2⟧ ', 'a:1 OR b:|2 ', 'a:1 OR b:2| ', 'a:1 OR b:2 |',
    ]);
  });

  it('walks straight into and out of the word being typed', () => {
    expect(walk('a:1 foo ').right).toEqual([
      'a:⟦1⟧ foo ', 'a:|1 foo ', 'a:1| foo ', 'a:1 |foo ', 'a:1 f|oo ', 'a:1 fo|o ', 'a:1 foo| ', 'a:1 foo |',
    ]);
  });
});

describe('boxKeyAction: Ctrl+A', () => {
  const ctrlA = { key: 'a', ctrl: true };
  it('selects the value, then everything', () => {
    expect(press(ctrlA, 'a:1 status:act|ive')).toBe('a:1 status:|active|');
    expect(press(ctrlA, 'a:1 status:|active|')).toBe('|a:1 status:active|');
    expect(press(ctrlA, '(some |free text) x')).toBe('(|some free text|) x');
  });

  it('selects everything from free text or an empty value', () => {
    expect(press(ctrlA, 'a:1 |')).toBe('|a:1 |');
    expect(press(ctrlA, 'status:|')).toBe('|status:|');
  });
});

describe('boxKeyAction: Backspace and Delete', () => {
  it('Backspace at a value start removes the box and goes to the previous box’s value end', () => {
    expect(press('Backspace', 'a:1 status:|active b:2')).toBe('a:1| b:2');
    expect(press('Backspace', 'a:1 status:(|x y) b:2')).toBe('a:1| b:2');
    expect(press('Backspace', 'status:|active b:2')).toBe('|b:2');
    expect(press('Backspace', 'a:1 status:|')).toBe('a:1|');
  });

  it('Backspace at the start of free text after a box goes back into the box, deleting nothing', () => {
    expect(press('Backspace', 'a:1 |free words')).toBe('a:1| free words');
    expect(press('Backspace', 'a:(x y) |free')).toBe('a:(x y|) free');
    expect(press('Backspace', '|free words')).toBe('native');
  });

  it('Backspace and Delete remove a box selected as a whole', () => {
    expect(press('Backspace', 'a:1 status:⟦active⟧ b:2')).toBe('a:1| b:2');
    expect(press('Delete', 'a:1 status:⟦active⟧ b:2')).toBe('a:1 |b:2');
  });

  it('Backspace and Delete on a value selected as text are native: the frame stays', () => {
    expect(press('Backspace', 'a:1 status:|active| b:2')).toBe('native');
    expect(press('Delete', '(|some free text|) x')).toBe('native');
    expect(press('Backspace', 'status:a|ct|ive')).toBe('native');
  });

  it('Delete at a value end removes the next box', () => {
    expect(press('Delete', 'a:1| status:active b:2')).toBe('a:1| b:2');
    expect(press('Delete', 'a:(x y|) b:2')).toBe('a:(x y|)');
    expect(press('Delete', 'a:1| b:2')).toBe('a:1|');
  });

  it('Delete at the end of the last box never takes the hidden paren', () => {
    expect(press('Delete', 'a:(x y|)')).toBe('block');
    expect(press('Delete', 'a:(x y|) ')).toBe('block');
    expect(press('Delete', 'a:1|')).toBe('native');
  });

  it('removes whole boxes when a selection spans a frame', () => {
    expect(press('Backspace', 'a:1 sta|tus:(x y) name:j|on b:2')).toBe('a:1 |b:2');
    expect(press('Delete', 'st|atus:act|ive b:2')).toBe('|b:2');
    expect(press('Backspace', 'a:1 f|ree wo|rds')).toBe('native');
  });
});

describe('boxKeyAction: typing', () => {
  it('a space in a single value wraps the value in parens first', () => {
    expect(press(' ', 'status:act|ive')).toBe('status:(act |ive)');
    expect(press(' ', 'a:1 status:active| b:2')).toBe('a:1 status:(active |) b:2');
    expect(press(' ', 'status:"a b"~2|')).toBe('status:("a b"~2 |)');
    expect(press(' ', '-status:a|ctive|')).toBe('-status:(a |)');
  });

  it('a space is native inside quotes, after a backslash, in a group, a range, a comparison or free text', () => {
    expect(press(' ', 'status:"jon|smith"')).toBe('native');
    expect(press(' ', 'status:jon\\|smith')).toBe('native');
    expect(press(' ', 'status:(a|b)')).toBe('native');
    expect(press(' ', 'created:[1|TO 2]')).toBe('native');
    expect(press(' ', 'price:>3|0')).toBe('native');
    expect(press(' ', 'free|words')).toBe('native');
    expect(press(' ', 'status:|')).toBe('native');
  });

  it('typing over a selection that spans a frame replaces whole boxes', () => {
    expect(press('x', 'a:1 sta|tus:(x y) name:j|on b:2')).toBe('a:1 x| b:2');
    expect(press('x', '|a:1 status:(x y)|')).toBe('x|'); // the hidden paren the selection ends in goes too
    expect(press('(', '|a:1 b:2|')).toBe('(|');
    expect(press('x', 'a:|1 O|R b:2')).toBe('x|R b:2');
    expect(press('x', 'a:1 status:|active| b:2')).toBe('native');
    expect(press('x', 'a:1 f|ree wo|rds')).toBe('native');
  });

  it('leaves other keys and modified keys alone', () => {
    expect(press('x', 'status:act|ive')).toBe('native');
    expect(press('Enter', 'status:act|ive')).toBe('native');
    expect(press({ key: 'ArrowLeft', alt: true }, 'a:1 status:|active')).toBe('native');
    expect(press({ key: 'ArrowLeft', ctrl: true }, 'a:1 status:|active')).toBe('native');
  });
});

describe('boxKeyAction: Tab', () => {
  const shiftTab = { key: 'Tab', shift: true };
  it('walks the value regions, then the end of the text, then leaves', () => {
    expect(press('Tab', 'a:|1 status:(x y) free ')).toBe('a:1 status:(|x y|) free  (landing)');
    expect(press('Tab', 'a:1 status:(|x y|) free ')).toBe('a:1 status:(x y) |free|  (landing)');
    expect(press('Tab', 'a:1 status:(x y) |free| ')).toBe('a:1 status:(x y) free |');
    expect(press('Tab', 'a:1 status:(x y) free |')).toBe('native');
  });

  it('adds the space to type after when the text ends with a box', () => {
    expect(press('Tab', 'a:1 status:act|ive')).toBe('a:1 status:active |');
    expect(press('Tab', 'a:1 status:(x| y)')).toBe('a:1 status:(x y) |');
    expect(endOfText('')).toEqual({ type: 'select', start: 0, end: 0 });
  });

  it('lands on an empty value as a caret', () => {
    expect(press('Tab', 'a:|1 status:() x')).toBe('a:1 status:(|) x (landing)');
  });

  it('Shift+Tab walks back and leaves from the first box', () => {
    expect(press(shiftTab, 'a:1 status:(x y) free |')).toBe('a:1 status:(x y) |free|  (landing)');
    expect(press(shiftTab, 'a:1 status:(x| y) free')).toBe('a:|1| status:(x y) free (landing)');
    expect(press(shiftTab, 'a:|1 status:(x y)')).toBe('native');
  });

  it('from free text between boxes goes to the nearest box that way', () => {
    expect(press('Tab', 'a:1 O|R b:2')).toBe('a:1 OR b:|2| (landing)');
    expect(press(shiftTab, 'a:1 O|R b:2')).toBe('a:|1| OR b:2 (landing)');
  });

  it('leaves at once from an empty input', () => {
    expect(press('Tab', '|')).toBe('native');
    expect(press(shiftTab, '|')).toBe('native');
  });

  it('on free text being typed at the end, moves on to the end of the text; from an empty end it leaves', () => {
    expect(press('Tab', 'a:1 notAField|')).toBe('a:1 notAField |');
    expect(press('Tab', 'notA|Field')).toBe('notAField |');
    expect(press('Tab', 'a:1 notAField |')).toBe('native');
    expect(press(shiftTab, 'a:1 notAField|')).toBe('a:|1| notAField (landing)');
  });

  it('tabOnText: field makes the word being typed a field with an empty value', () => {
    const field = { tabOnText: 'field' as const };
    expect(press('Tab', 'a:1 notAField|', field)).toBe('a:1 notAField:|');
    expect(press('Tab', 'notA|Field', field)).toBe('notAField:|');
    expect(press('Tab', 'some words notAField|', field)).toBe('some words notAField:|');
    expect(press('Tab', '-notAField|', field)).toBe('-notAField:|');
    // then on to the end of the text, and out
    expect(press('Tab', 'a:1 notAField:|', field)).toBe('a:1 notAField: |');
    expect(press('Tab', 'a:1 notAField: |', field)).toBe('native');
  });

  it('tabOnText: field leaves other text as a box', () => {
    const field = { tabOnText: 'field' as const };
    expect(press('Tab', 'a:1 "a phrase"|', field)).toBe('a:1 "a phrase" |');
    expect(press('Tab', 'a:1 wild*|', field)).toBe('a:1 wild* |');
    expect(press('Tab', 'some wo|rds here', field)).toBe('some words here |');
    expect(press('Tab', 'a:1 |word|', field)).toBe('a:1 word |'); // a Tab landing walks on
    expect(press('Tab', 'a:|1 word', field)).toBe('a:1 |word| (landing)');
    expect(press('Tab', 'a:1 word |', field)).toBe('native');
  });

  it('is never held at the end of the text', () => {
    expect(press('Tab', 'status:(a |')).toBe('native');
    expect(press('Tab', 'status:"a |')).toBe('native'); // an unclosed quote takes the space into the value
  });
});

describe('typingEnd: where a value taken from the list leaves the caret', () => {
  it('adds the space to type after when there is none', () => {
    expect(typingEnd('a:1 status:active')).toEqual({ value: 'a:1 status:active ', caret: 18 });
    expect(typingEnd('status:(a OR b)')).toEqual({ value: 'status:(a OR b) ', caret: 16 });
  });

  it('leaves text that ends with whitespace, and an empty text, as they are', () => {
    expect(typingEnd('a:1 status:active ')).toEqual({ value: 'a:1 status:active ', caret: 18 });
    expect(typingEnd('a:1\n')).toEqual({ value: 'a:1\n', caret: 4 });
    expect(typingEnd('')).toEqual({ value: '', caret: 0 });
  });
});

describe('atFreeEnd: the end of the text with nothing being typed there', () => {
  const free = (marked: string): boolean => {
    const { text, start, end } = unmark(marked);
    return atFreeEnd(text, start, end);
  };

  it('is a caret after the last whitespace, or in an empty text', () => {
    expect(free('a:1 status:active |')).toBe(true);
    expect(free('a:1\n|')).toBe(true);
    expect(free('|')).toBe(true);
  });

  it('is not a caret in a value or a word, an empty value included', () => {
    expect(free('a:1 status:active|')).toBe(false);
    expect(free('a:1 status:|')).toBe(false);
    expect(free('a:1 wor|')).toBe(false);
  });

  it('is not a caret before the end, nor a selection that reaches it', () => {
    expect(free('a:1 | ')).toBe(false);
    expect(free('a:1 |word |')).toBe(false);
  });
});

describe('commitAction: Enter sends the caret to the end of the text', () => {
  const commit = (marked: string): string => {
    const { text, start, end } = unmark(marked);
    const action = commitAction(text, start, end);
    if (!action) return 'none';
    return action.type === 'edit' || action.type === 'select' ? mark(action.type === 'edit' ? action.value : text, action.start, action.end) : action.type;
  };

  it('from free text being typed, adding the space when there is none', () => {
    expect(commit('a:1 notAField|')).toBe('a:1 notAField |');
    expect(commit('some wo|rds')).toBe('some words |');
    expect(commit('wo|rd  ')).toBe('word  |');
  });

  it('from a filter’s value, the last one or not, past free text that is already there', () => {
    expect(commit('a:1 status:act|ive')).toBe('a:1 status:active |');
    expect(commit('a:|1 status:(x y)')).toBe('a:1 status:(x y) |');
    expect(commit('a:|1 status:active ')).toBe('a:1 status:active |');
    expect(commit('a:|1 free words')).toBe('a:1 free words |');
    expect(commit('a:1 |status:active| b:2')).toBe('a:1 status:active b:2 |');
  });

  it('does nothing when the caret is at the end already', () => {
    expect(commit('a:1 word |')).toBe('none');
    expect(commit('|')).toBe('none');
    expect(commit('a:1 |word |')).toBe('a:1 word |'); // a selection that reaches the end still collapses
  });
});
