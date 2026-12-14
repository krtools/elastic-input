import { describe, it, expect } from 'vitest';
import { Lexer } from '../lexer/Lexer';
import { Parser } from '../parser/Parser';
import { collectValueStops, findEndStop, findValueStop, ValueNavigationOptions, ValueStop } from '../utils/valueNavigation';

/**
 * Value stops for Tab / Shift+Tab between values (§14): which spans count as
 * values, what `select` and `contiguousTerms` do, and which stop a Tab from a
 * given selection lands on.
 */

const FEATURES = { savedSearches: true, historySearch: true };

function stops(text: string, options?: ValueNavigationOptions): ValueStop[] {
  const tokens = new Lexer(text, FEATURES).tokenize();
  return collectValueStops(new Parser(tokens).parse(), text, options);
}
const slices = (text: string, options?: ValueNavigationOptions) =>
  stops(text, options).map(s => text.slice(s.start, s.end));

const EXAMPLE = 'filter1:value1 standaloneValue filter2:value2 filter3:(value3a value3b) ';

describe('collectValueStops', () => {
  it('lists values, bare terms and group contents in document order', () => {
    expect(slices(EXAMPLE)).toEqual(['value1', 'standaloneValue', 'value2', 'value3a value3b']);
    expect(stops(EXAMPLE).map(s => s.kind)).toEqual(['value', 'term', 'value', 'group']);
    expect(stops(EXAMPLE).map(s => s.field)).toEqual(['filter1', undefined, 'filter2', 'filter3']);
  });

  it("'value' lands inside quotes, parens and brackets and before modifiers", () => {
    const q = 'name:"jon smith"~2 f:(a b)^2 r:[1 TO "ten"] #saved !hist /re/ "q"^3 >5';
    expect(slices(q)).toEqual(['jon smith', 'a b', '1', 'ten', 'saved', 'hist', 're', 'q', '>5']);
  });

  it("'whole' takes everything that applies to the value, and a range as one stop", () => {
    const q = 'name:"jon smith"~2 f:(a b)^2 r:[1 TO "ten"] #saved !hist /re/ "q"^3';
    expect(slices(q, { select: 'whole' })).toEqual(['"jon smith"~2', '(a b)^2', '[1 TO "ten"]', '#saved', '!hist', '/re/', '"q"^3']);
  });

  it('walks into groups and negation, which are not stops themselves', () => {
    expect(slices('-a:1 NOT (b:2 OR c:3) -d:4')).toEqual(['1', '2', '3', '4']);
    expect(slices('-a:1 NOT (b:2 OR c:3) -d:4', { select: 'whole' })).toEqual(['1', '2', '3', '4']);
  });

  it('gives an unfilled filter a zero-width stop after the colon', () => {
    const s = stops('a:1 b:');
    expect(s.map(x => [x.start, x.end])).toEqual([[2, 3], [6, 6]]);
    expect(stops('a:1 b:', { select: 'whole' }).map(x => [x.start, x.end])).toEqual([[2, 3], [6, 6]]);
  });

  it('skips error nodes and yields nothing for an empty query', () => {
    expect(slices('')).toEqual([]);
    expect(slices('a:1 )')).toEqual(['1']);
  });

  it('contiguousTerms merges bare terms separated by whitespace only', () => {
    const q = 'a:1 standalone value b:2 "x y" z AND w';
    expect(slices(q)).toEqual(['1', 'standalone', 'value', '2', 'x y', 'z', 'w']);
    expect(slices(q, { contiguousTerms: true })).toEqual(['1', 'standalone value', '2', '"x y" z', 'w']);
    expect(stops(q, { contiguousTerms: true }).map(s => s.kind)).toEqual(['value', 'terms', 'value', 'terms', 'term']);
  });
});

describe('findValueStop', () => {
  const all = stops(EXAMPLE);
  const at = (s: ValueStop | null) => (s ? EXAMPLE.slice(s.start, s.end) : null);
  const walk = (from: [number, number], direction: 'forward' | 'backward') => {
    const out: (string | null)[] = [];
    let sel = from;
    for (let i = 0; i < 6; i++) {
      const s = findValueStop(all, sel[0], sel[1], direction);
      out.push(at(s));
      if (!s) break;
      sel = [s.start, s.end];
    }
    return out;
  };

  it('Shift+Tab from the end walks back through the values, then has nowhere to go', () => {
    expect(walk([EXAMPLE.length, EXAMPLE.length], 'backward'))
      .toEqual(['value3a value3b', 'value2', 'standaloneValue', 'value1', null]);
  });

  it('Tab from the start walks forward, then has nowhere to go', () => {
    expect(walk([0, 0], 'forward')).toEqual(['value1', 'standaloneValue', 'value2', 'value3a value3b', null]);
  });

  it('a caret inside a value selects that value first, in either direction', () => {
    const inValue2 = EXAMPLE.indexOf('value2') + 3;
    expect(at(findValueStop(all, inValue2, inValue2, 'forward'))).toBe('value2');
    expect(at(findValueStop(all, inValue2, inValue2, 'backward'))).toBe('value2');
  });

  it('a selection holding stops goes to its first or last one', () => {
    expect(at(findValueStop(all, 0, EXAMPLE.length, 'forward'))).toBe('value1');
    expect(at(findValueStop(all, 0, EXAMPLE.length, 'backward'))).toBe('value3a value3b');
    const from = EXAMPLE.indexOf('standaloneValue');
    const to = EXAMPLE.indexOf('value2') + 6;
    expect(at(findValueStop(all, from, to, 'forward'))).toBe('standaloneValue');
    expect(at(findValueStop(all, from, to, 'backward'))).toBe('value2');
  });

  it('lands on a zero-width stop and moves on from it', () => {
    const text = 'a:1 b: c:3';
    const s = stops(text);
    const first = findValueStop(s, 3, 3, 'forward')!;
    expect([first.start, first.end]).toEqual([6, 6]);
    const next = findValueStop(s, 6, 6, 'forward')!;
    expect(text.slice(next.start, next.end)).toBe('3');
    const back = findValueStop(s, 6, 6, 'backward')!;
    expect(text.slice(back.start, back.end)).toBe('1');
  });

  it('returns null without stops', () => {
    expect(findValueStop([], 0, 0, 'forward')).toBeNull();
  });
});

describe('findEndStop', () => {
  it('goes to the end of the text, adding the space when it is missing', () => {
    expect(findEndStop('a:1 b:2', 6, 7)).toEqual({ value: 'a:1 b:2 ', caret: 8 }); // the last value selected
    expect(findEndStop('a:1 b:2', 7, 7)).toEqual({ value: 'a:1 b:2 ', caret: 8 }); // the caret right after it
  });

  it('uses the space that is already there', () => {
    expect(findEndStop('a:1 b:2 ', 6, 7)).toEqual({ value: 'a:1 b:2 ', caret: 8 });
    expect(findEndStop('a:1 b:2\n', 7, 7)).toEqual({ value: 'a:1 b:2\n', caret: 8 });
  });

  it('returns null from an empty end, so focus leaves', () => {
    expect(findEndStop('a:1 b:2 ', 8, 8)).toBeNull();
    expect(findEndStop('a:1   ', 5, 5)).toBeNull(); // anywhere in the trailing whitespace
    expect(findEndStop('', 0, 0)).toBeNull();
    expect(findEndStop('  ', 0, 0)).toBeNull();
  });

  it('returns null when an unclosed quote, regex or range would take the space', () => {
    expect(findEndStop('a:"foo', 3, 6)).toBeNull();
    expect(findEndStop('a:"foo ', 3, 6)).toBeNull();
    expect(findEndStop('a:/re', 5, 5)).toBeNull();
    expect(findEndStop('a:[1 TO', 7, 7)).toBeNull();
  });

  it('an unclosed group still has an end', () => {
    expect(findEndStop('a:(x y', 6, 6)).toEqual({ value: 'a:(x y ', caret: 7 });
  });
});
