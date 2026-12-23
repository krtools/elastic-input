import { describe, it, expect } from 'vitest';
import { stripRedundantParens } from '../utils/stripRedundantParens';

/** `stripRedundantParens`: the matrix of parens that go and parens that stay. */

const same = (q: string) => expect(stripRedundantParens(q)).toBe(q);

describe('stripRedundantParens', () => {
  it('unwraps a field group of one term', () => {
    expect(stripRedundantParens('status:(active)')).toBe('status:active');
    expect(stripRedundantParens('status:("a phrase")')).toBe('status:"a phrase"');
    expect(stripRedundantParens('name:("jon smith"~2) x')).toBe('name:"jon smith"~2 x');
    expect(stripRedundantParens('a:1 status:(act*) b:2')).toBe('a:1 status:act* b:2');
  });

  it('takes the whitespace just inside the parens with them', () => {
    expect(stripRedundantParens('status:(active )')).toBe('status:active');
    expect(stripRedundantParens('status:( active)')).toBe('status:active');
    expect(stripRedundantParens('status:(active ) name:jon')).toBe('status:active name:jon');
  });

  it('removes doubled parens, keeping the inner group and its boost', () => {
    expect(stripRedundantParens('status:((a b))')).toBe('status:(a b)');
    expect(stripRedundantParens('((a b))')).toBe('(a b)');
    expect(stripRedundantParens('status:((a b)^3)')).toBe('status:(a b)^3');
    expect(stripRedundantParens('status:(((a)))')).toBe('status:a');
    expect(stripRedundantParens('status:( (a b) )')).toBe('status:(a b)');
  });

  it('unwraps a plain group of one operand', () => {
    expect(stripRedundantParens('(a)')).toBe('a');
    expect(stripRedundantParens('(x:1)')).toBe('x:1');
    expect(stripRedundantParens('(x:1) (y:2)')).toBe('x:1 y:2');
    expect(stripRedundantParens('-(a)')).toBe('-a');
    expect(stripRedundantParens('NOT (x:1)')).toBe('NOT x:1');
    expect(stripRedundantParens('status:(a (b))')).toBe('status:(a b)');
  });

  it('keeps grouping that means something', () => {
    same('(a b)');
    same('status:(a b)');
    same('status:(a OR b)');
    same('x:1 (a OR b) y:2');
    same('status:(-a)');
    same('status:(NOT a)');
  });

  it('keeps an empty group', () => {
    same('status:()');
    same('()');
    same('status:( )');
  });

  it('keeps a group that carries a boost', () => {
    same('status:(a)^2');
    same('(a)^2');
    same('status:(a b)^2');
  });

  it('never joins the contents onto a neighbour', () => {
    same('(a)b');
    same('status:(a)b');
  });

  it('returns a query with a syntax error unchanged', () => {
    same('status:(active');
    same('(a) AND');
    same('status:(a) )');
    same('"unclosed (a)');
  });

  it('returns a query without parens, or an empty one, unchanged', () => {
    same('status:active name:jon');
    same('');
    same('   ');
  });
});
