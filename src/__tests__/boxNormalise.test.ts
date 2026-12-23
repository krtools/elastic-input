import { describe, it, expect } from 'vitest';
import { modeSwitchText, normalise, searchText } from '../boxes/normalise';
import { collectBoxes } from '../boxes/collectBoxes';
import { Lexer } from '../lexer/Lexer';
import { Parser } from '../parser/Parser';

/** Simple mode's rewrites of the text: the paren normaliser and the change of mode. */

// The example from the design: `a` in the editor is `b` in the boxes
const swap = {
  toSimple: (q: string) => q.replace(/a/g, 'b'),
  toEditor: (q: string) => q.replace(/b/g, 'a'),
};

describe('normalise', () => {
  it('strips the redundant parens and maps the offset through the cuts', () => {
    expect(normalise('status:(active ) x', 18)).toEqual({ value: 'status:active x', offset: 15 });
    expect(normalise('status:(active ) x', 10)).toEqual({ value: 'status:active x', offset: 9 });
  });

  it('is null when there is nothing to strip', () => {
    expect(normalise('status:(a b) x', 3)).toBeNull();
    expect(normalise('', 0)).toBeNull();
  });
});

describe('searchText: what a search goes out with', () => {
  /** The rewrite of `marked`, with `|` the caret, marked the same way; null when nothing changes. */
  const search = (marked: string): string | null => {
    const offset = marked.indexOf('|');
    const text = marked.replace('|', '');
    const r = searchText(text, offset, collectBoxes(new Parser(new Lexer(text).tokenize()).parse(), text));
    return r && r.value.slice(0, r.offset) + '|' + r.value.slice(r.offset);
  };

  it('removes a filter that was never given a value, with the space after it', () => {
    expect(search('a:1 status: |')).toBe('a:1 |');
    expect(search('status: a:1 |')).toBe('a:1 |');
    expect(search('-status: a:|1')).toBe('a:|1');
    expect(search('status: |')).toBe('|');
  });

  it('at the end of the text it takes the space before it', () => {
    expect(search('a:1 status:|')).toBe('a:1|');
    expect(search('a:|1 status: b:')).toBe('a:|1');
  });

  it('removes an emptied group, with a field or without', () => {
    expect(search('a:1 status:() b:2 |')).toBe('a:1 b:2 |');
    expect(search('() a:1 |')).toBe('a:1 |');
    expect(search('status:( ) a:1 |')).toBe('a:1 |');
  });

  it('leaves the operators around a removal to the user', () => {
    expect(search('a:1 OR status: |')).toBe('a:1 OR |');
    expect(search('status: AND a:1 |')).toBe('AND a:1 |');
  });

  it('strips the redundant parens in the same rewrite', () => {
    expect(search('status:(active ) b: |')).toBe('status:active |');
    expect(search('status:(active ) x|')).toBe('status:active x|');
  });

  it('keeps a value that has anything in it, and free text', () => {
    expect(search('status:"" a:1 |')).toBeNull();
    expect(search('a:1 status:>|')).toBeNull();
    expect(search('a:1 status:(|')).toBeNull();
    expect(search('status: x|')).toBeNull(); // `status: x` is `status:x` to the parser
    expect(search('a:1 word |')).toBeNull();
    expect(search('|')).toBeNull();
  });
});

describe('modeSwitchText', () => {
  it('entering simple mode applies toSimple, with the caret at the end', () => {
    expect(modeSwitchText('x:a y:a', 2, true, swap)).toEqual({ value: 'x:b y:b', offset: 7 });
  });

  it('leaving simple mode applies toEditor', () => {
    expect(modeSwitchText('x:b y:b', 2, false, swap)).toEqual({ value: 'x:a y:a', offset: 7 });
  });

  it('gives toEditor the text with its redundant parens already stripped', () => {
    const seen: string[] = [];
    const toEditor = (q: string) => { seen.push(q); return q + ' z'; };
    expect(modeSwitchText('status:(active ) x', 0, false, { toEditor })).toEqual({ value: 'status:active x z', offset: 17 });
    expect(seen).toEqual(['status:active x']);
  });

  it('does not strip parens on the way into simple mode', () => {
    const seen: string[] = [];
    const toSimple = (q: string) => { seen.push(q); return q; };
    expect(modeSwitchText('status:(active) x', 0, true, { toSimple })).toBeNull();
    expect(seen).toEqual(['status:(active) x']);
  });

  it('without the functions, leaving strips the parens and entering changes nothing', () => {
    expect(modeSwitchText('status:(active ) x', 18, false)).toEqual({ value: 'status:active x', offset: 15 });
    expect(modeSwitchText('status:(active ) x', 18, false, {})).toEqual({ value: 'status:active x', offset: 15 });
    expect(modeSwitchText('status:(active ) x', 18, true)).toBeNull();
    expect(modeSwitchText('status:active', 3, false)).toBeNull();
  });

  it('keeps the caret’s place when toEditor returns what it was given', () => {
    expect(modeSwitchText('status:(active ) x', 18, false, { toEditor: q => q })).toEqual({ value: 'status:active x', offset: 15 });
  });

  it('is null when the functions return the text as it is', () => {
    expect(modeSwitchText('x:c', 1, true, swap)).toBeNull();
    expect(modeSwitchText('x:c', 1, false, swap)).toBeNull();
    // toEditor putting back what the strip took is no change either
    expect(modeSwitchText('x:(c)', 1, false, { toEditor: () => 'x:(c)' })).toBeNull();
  });

  it('calls each function once, and only its own direction', () => {
    let simple = 0;
    let editor = 0;
    const config = { toSimple: (q: string) => { simple++; return q; }, toEditor: (q: string) => { editor++; return q; } };
    modeSwitchText('x:1', 0, true, config);
    expect([simple, editor]).toEqual([1, 0]);
    modeSwitchText('x:1', 0, false, config);
    expect([simple, editor]).toEqual([1, 1]);
  });
});
