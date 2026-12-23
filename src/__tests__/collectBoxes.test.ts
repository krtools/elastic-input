import { describe, it, expect } from 'vitest';
import { Lexer } from '../lexer/Lexer';
import { Parser } from '../parser/Parser';
import { Box, collectBoxes, openBox, trailingTerms } from '../boxes/collectBoxes';

/**
 * Simple mode's boxes: which spans of a query are boxes, and each box's
 * frame, value region and hidden parens.
 */

const FEATURES = { savedSearches: true, historySearch: true };

function boxes(text: string): Box[] {
  const tokens = new Lexer(text, FEATURES).tokenize();
  return collectBoxes(new Parser(tokens).parse(), text);
}

/**
 * The query with its boxes marked: `[…]` a box, `{…}` its value region,
 * `⟨…⟩` a hidden paren. `status:(a b) x` reads `[status:⟨(⟩{a b}⟨)⟩] [{x}]`.
 */
function marked(text: string): string {
  let out = '';
  let at = 0;
  for (const b of boxes(text)) {
    out += text.slice(at, b.start) + '[';
    for (let i = b.start; i <= b.end; i++) {
      if (i === b.value.start) out += '{';
      if (i === b.value.end) out += '}';
      if (i === b.end) break;
      out += b.hidden.some(h => i >= h.start && i < h.end) ? `⟨${text[i]}⟩` : text[i];
    }
    out += ']';
    at = b.end;
  }
  return out + text.slice(at);
}

describe('collectBoxes', () => {
  it('makes one box per top-level operand, in document order', () => {
    expect(marked('status:active name:jon')).toBe('[status:{active}] [name:{jon}]');
    expect(boxes('status:active name:jon').map(b => [b.kind, b.field, b.start, b.end])).toEqual([
      ['filter', 'status', 0, 13],
      ['filter', 'name', 14, 22],
    ]);
  });

  it('leaves explicit operators and whitespace outside the boxes', () => {
    expect(marked('status:active OR status:lead')).toBe('[status:{active}] OR [status:{lead}]');
    expect(marked('x:1 && y:2 || z')).toBe('[x:{1}] && [y:{2}] || [{z}]');
    expect(marked('a:1 OR b:2 c:3')).toBe('[a:{1}] OR [b:{2}] [c:{3}]');
  });

  it('puts the label and colon in the frame and the value, quotes and modifiers in the value region', () => {
    expect(marked('name:"jon smith"~2')).toBe('[name:{"jon smith"~2}]');
    expect(marked('name:jon^3')).toBe('[name:{jon^3}]');
    expect(boxes('name:"jon smith"~2')[0].value).toEqual({ start: 5, end: 18 });
  });

  it('keeps a comparison operator in the value region', () => {
    expect(marked('price:>=30')).toBe('[price:{>=30}]');
    expect(marked('price:>= 30')).toBe('[price:{>= 30}]');
    expect(marked('price:>')).toBe('[price:{>}]');
  });

  it('keeps whitespace after the colon in the frame', () => {
    expect(marked('status: active')).toBe('[status: {active}]');
  });

  it('gives a filter with nothing typed an empty value region', () => {
    expect(marked('status:')).toBe('[status:{}]');
    expect(boxes('status:')[0].value).toEqual({ start: 7, end: 7 });
    expect(marked('status: ')).toBe('[status:{}] ');
  });

  it('takes a range as the value of its filter', () => {
    expect(marked('created:[2024 TO 2025]')).toBe('[created:{[2024 TO 2025]}]');
    expect(marked('created:{1 TO 5}')).toBe('[created:{{1 TO 5}}]');
    expect(boxes('created:[2024 TO 2025]')[0]).toMatchObject({ kind: 'filter', field: 'created' });
  });

  it('hides the parens of a field group', () => {
    expect(marked('status:(active lead)')).toBe('[status:⟨(⟩{active lead}⟨)⟩]');
    expect(boxes('status:(active lead)')[0]).toMatchObject({
      kind: 'group', field: 'status', value: { start: 8, end: 19 },
      hidden: [{ start: 7, end: 8 }, { start: 19, end: 20 }],
    });
    expect(marked('status:( a )')).toBe('[status:⟨(⟩{ a }⟨)⟩]');
  });

  it('makes a plain group one box with hidden parens', () => {
    expect(marked('filter1:abc (some free text "a phrase") filter2:def'))
      .toBe('[filter1:{abc}] [⟨(⟩{some free text "a phrase"}⟨)⟩] [filter2:{def}]');
    expect(marked('(a -b x:y)')).toBe('[⟨(⟩{a -b x:y}⟨)⟩]');
    expect(boxes('(a -b x:y)')[0]).toMatchObject({ kind: 'group', field: undefined });
  });

  it('keeps the parens visible, and in the value, when the group carries a modifier', () => {
    expect(marked('status:(a b)^2')).toBe('[status:{(a b)^2}]');
    expect(marked('(a b)^2')).toBe('[{(a b)^2}]');
    expect(marked('(a b)^')).toBe('[{(a b)^}]');
    expect(marked('status:(a b )^2')).toBe('[status:{(a b )^2}]');
  });

  it('hides only the outer parens of doubled parens', () => {
    expect(marked('status:((a b)^3)')).toBe('[status:⟨(⟩{(a b)^3}⟨)⟩]');
    expect(marked('status:((a b))')).toBe('[status:⟨(⟩{(a b)}⟨)⟩]');
  });

  it('gives an empty group an empty value region between its hidden parens', () => {
    expect(marked('status:()')).toBe('[status:⟨(⟩{}⟨)⟩]');
    expect(marked('()')).toBe('[⟨(⟩{}⟨)⟩]');
  });

  it('keeps the paren of an unclosed group in the value, and does not take a nested group’s paren for its own', () => {
    expect(marked('status:(a b')).toBe('[status:{(a b}]');
    expect(marked('status:(')).toBe('[status:{(}]');
    expect(marked('status:((a b)')).toBe('[status:{((a b)}]');
    expect(marked('(a b')).toBe('[{(a b}]');
    expect(marked('(')).toBe('[{(}]');
    expect(marked('x (')).toBe('[{x}] [{(}]');
    // Nor a paren inside a phrase, or an escaped one
    expect(marked('("a)"')).toBe('[{("a)"}]');
    expect(marked('(a\\)')).toBe('[{(a\\)}]');
    // Closed, the parens are the frame again
    expect(marked('(a b)')).toBe('[⟨(⟩{a b}⟨)⟩]');
    expect(boxes('(a b').map(b => b.unclosed)).toEqual([true]);
    expect(boxes('(a b)').map(b => b.unclosed)).toEqual([undefined]);
  });

  it('hides the closing paren of a group that ends in an operator', () => {
    // What typing `status:active OR` passes through: the space wraps the value
    expect(marked('status:(active OR)')).toBe('[status:⟨(⟩{active OR}⟨)⟩]');
    expect(marked('status:(active OR )')).toBe('[status:⟨(⟩{active OR }⟨)⟩]');
    expect(marked('status:(active AND) x')).toBe('[status:⟨(⟩{active AND}⟨)⟩] [{x}]');
    expect(marked('(a NOT)')).toBe('[⟨(⟩{a NOT}⟨)⟩]');
    expect(marked('status:(OR)')).toBe('[status:⟨(⟩{OR}⟨)⟩]');
    expect(marked('(a (b OR) c)')).toBe('[⟨(⟩{a (b OR) c}⟨)⟩]');
    expect(marked('(a OR)^2')).toBe('[{(a OR)^2}]');
  });

  it('puts a negation prefix in the frame of a filter or group', () => {
    expect(marked('-status:active')).toBe('[-status:{active}]');
    expect(marked('NOT status:active x')).toBe('[NOT status:{active}] [{x}]');
    expect(marked('-status:(a b)')).toBe('[-status:⟨(⟩{a b}⟨)⟩]');
    expect(marked('-(a b)')).toBe('[-⟨(⟩{a b}⟨)⟩]');
    expect(marked('+status:active')).toBe('[+status:{active}]');
    expect(boxes('-status:active')[0]).toMatchObject({ kind: 'filter', field: 'status', start: 0, value: { start: 8, end: 14 } });
  });

  it('merges a run of bare terms into one box, prefixes, phrases and modifiers included', () => {
    expect(marked('free words here')).toBe('[{free words here}]');
    expect(marked('a -b "c d"~2 e')).toBe('[{a -b "c d"~2 e}]');
    expect(marked('a NOT b')).toBe('[{a NOT b}]');
    expect(boxes('free words here')[0]).toMatchObject({ kind: 'terms', start: 0, end: 15, value: { start: 0, end: 15 }, hidden: [] });
  });

  it('ends a run of terms at anything that is not a term or whitespace', () => {
    expect(marked('status:active some words name:jon')).toBe('[status:{active}] [{some words}] [name:{jon}]');
    expect(marked('a AND b')).toBe('[{a}] AND [{b}]');
    expect(marked('a b OR c')).toBe('[{a b}] OR [{c}]');
    expect(marked('a ) b')).toBe('[{a}] ) [{b}]');
  });

  it('boxes saved searches, history references, regexes and bare ranges whole', () => {
    expect(marked('#saved !hist /re/ [1 TO 5]')).toBe('[{#saved}] [{!hist}] [{/re/}] [{[1 TO 5]}]');
    expect(boxes('#saved !hist /re/ [1 TO 5]').map(b => b.kind)).toEqual(['other', 'other', 'other', 'other']);
    expect(marked('-#saved')).toBe('[{-#saved}]');
  });

  it('leaves text the parser dropped (a stray paren, a dangling operator) unboxed', () => {
    expect(marked('status:active )')).toBe('[status:{active}] )');
    expect(marked('x:1 AND')).toBe('[x:{1}] AND');
    expect(marked('AND a')).toBe('AND [{a}]');
  });

  it('boxes an error operand whole', () => {
    expect(marked('NOT NOT a')).toBe('[{NOT NOT}] [{a}]');
    expect(boxes('NOT NOT a')[0].kind).toBe('error');
  });

  it('returns nothing for an empty or blank query', () => {
    expect(boxes('')).toEqual([]);
    expect(boxes('   ')).toEqual([]);
    expect(collectBoxes(null, '')).toEqual([]);
  });

  it('records where the last term of a run starts', () => {
    expect(boxes('a:1 foo')[1].tail).toBe(4);
    expect(boxes('error "two words" last')[0].tail).toBe(18);
    expect(boxes('-foo bar')[0].tail).toBe(5);
    expect(boxes('NOT foo')[0].tail).toBe(0);
    expect(boxes('a:1')[0].tail).toBeUndefined();
  });

  it('finds the free text being typed: a run of bare terms that ends the text, with the selection in it', () => {
    const at = (text: string, start: number, end = start) => trailingTerms(boxes(text), text, start, end)?.start ?? null;
    expect(at('a:1 some words', 14)).toBe(4);
    expect(at('a:1 some words', 4)).toBe(4);
    expect(at('a:1 some words  ', 9, 14)).toBe(4);
    expect(at('a:1 some words ', 15)).toBeNull();  // after the space: the text is a box now
    expect(at('a:1 some words', 3)).toBeNull();
    expect(at('some words a:1', 4)).toBeNull();
    expect(at('a:1 status:active', 17)).toBeNull();
    expect(at('', 0)).toBeNull();
  });

  it('the open box is one bare term at the end of the text with the caret in it', () => {
    const open = (text: string, start: number, end = start) => openBox(boxes(text), text, start, end)?.start ?? null;
    expect(open('a:1 foo', 7)).toBe(4);
    expect(open('a:1 foo', 4)).toBe(4);
    expect(open('a:1 foo', 5, 7)).toBe(4);
    expect(open('foo', 0)).toBe(0);
    expect(open('a:1 "two words"', 10)).toBe(4);
    expect(open('a:1 foo ', 8)).toBeNull();   // the caret has left it
    expect(open('a:1 foo', 3)).toBeNull();
    expect(open('a:1 foo', -1)).toBeNull();   // blurred
    expect(open('a:1 foo bar', 11)).toBeNull(); // a second word is typed inside the box
    expect(open('foo a:1', 3)).toBeNull();
  });

  it('a group whose paren is not closed yet is open too, from its paren to the end of the text', () => {
    const open = (text: string, start: number, end = start) => openBox(boxes(text), text, start, end)?.start ?? null;
    expect(open('(', 1)).toBe(0);
    expect(open('(', 0)).toBe(0);
    expect(open('a:1 (b c', 8)).toBe(4);
    expect(open('a:1 (b c', 5)).toBe(4);
    expect(open('a:1 (b ', 7)).toBe(4);     // after a space: still in the group
    expect(open('a:1 (b OR', 9)).toBe(4);   // after an operator the parser sets aside
    expect(open('a:1 (b c', 3)).toBeNull(); // the caret is in the box before
    expect(open('a:1 (b c', -1)).toBeNull(); // blurred
    expect(open('a:1 (b c)', 8)).toBeNull(); // closed: a box
    expect(open('a:1 (b c) ', 10)).toBeNull();
    expect(open('status:(a b', 11)).toBeNull(); // a field's group has its label and ×
  });

  it('never overlaps boxes and keeps every value region and hidden paren inside its box', () => {
    const q = '-a:1 (b c) d e f:(g h)^2 i:[1 TO 2] OR j:"k l"~3 #m /n/ o:( p:';
    const list = boxes(q);
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      expect(b.start).toBeLessThanOrEqual(b.value.start);
      expect(b.value.start).toBeLessThanOrEqual(b.value.end);
      expect(b.value.end).toBeLessThanOrEqual(b.end);
      for (const h of b.hidden) {
        expect(h.start).toBeGreaterThanOrEqual(b.start);
        expect(h.end).toBeLessThanOrEqual(b.end);
        expect(h.end <= b.value.start || h.start >= b.value.end).toBe(true);
      }
      if (i > 0) expect(b.start).toBeGreaterThanOrEqual(list[i - 1].end);
    }
  });
});
