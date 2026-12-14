import { ASTNode } from '../parser/ast';
import { Lexer, LexerOptions } from '../lexer/Lexer';
import { TokenType } from '../lexer/tokens';
import { ValueNavigationOptions } from '../types';
export type { ValueNavigationOptions };

/**
 * Tab / Shift+Tab between values (§14): the query's values as an ordered list
 * of stops, and which stop a Tab from the current selection lands on.
 *
 * A stop is a value, not a clause: `value1` in `filter1:value1`, a bare term,
 * the contents of `filter3:(…)`, each bound of a range, a `#saved` or `!history`
 * reference, a regex pattern. Groups and negation are walked into; an error
 * node is skipped. `filter:` with nothing typed is a zero-width stop after the
 * colon, so Tab can land in an unfilled filter.
 *
 * Pure function — no DOM or React.
 */

export interface CharRange { start: number; end: number }

export type ValueStopKind = 'value' | 'group' | 'term' | 'terms' | 'bound' | 'ref' | 'regex';

export interface ValueStop {
  kind: ValueStopKind;
  /** The field the value belongs to, when it has one. */
  field?: string;
  /** The value text itself: inside quotes, parens or brackets, before any `~`/`^` modifier. */
  inner: CharRange;
  /** Everything that applies to the value: quotes, parens, brackets and modifiers. */
  outer: CharRange;
  /** What a landing selects: `inner` or `outer`, per `select`. */
  start: number;
  end: number;
}

export function collectValueStops(ast: ASTNode | null, text: string, options: ValueNavigationOptions = {}): ValueStop[] {
  if (!ast) return [];
  const whole = options.select === 'whole';
  const raw: Omit<ValueStop, 'start' | 'end'>[] = [];
  walk(ast, text, whole, raw);
  const stops = raw.map(s => ({ ...s, ...(whole ? s.outer : s.inner) }));
  return options.contiguousTerms ? mergeTerms(stops, text) : stops;
}

function walk(node: ASTNode, text: string, whole: boolean, out: Omit<ValueStop, 'start' | 'end'>[]): void {
  switch (node.type) {
    case 'BooleanExpr':
      walk(node.left, text, whole, out);
      walk(node.right, text, whole, out);
      return;
    case 'Group':
    case 'Not':
      walk(node.expression, text, whole, out);
      return;
    case 'FieldValue': {
      const inner = { start: node.valueStart, end: node.valueEnd };
      const outer = node.valueStart === node.valueEnd ? inner : { start: node.valueStart - (node.quoted ? 1 : 0), end: node.end };
      out.push({ kind: 'value', field: node.field, inner, outer });
      return;
    }
    case 'FieldGroup': {
      const open = text.indexOf('(', node.start);
      const e = node.expression;
      const inner = e.type === 'Error' ? { start: open + 1, end: open + 1 } : { start: e.start, end: e.end };
      out.push({ kind: 'group', field: node.field, inner, outer: { start: open, end: node.end } });
      return;
    }
    case 'BareTerm': {
      const start = node.start + (node.quoted ? 1 : 0);
      out.push({ kind: 'term', inner: { start, end: start + node.value.length }, outer: { start: node.start, end: node.end } });
      return;
    }
    case 'SavedSearch':
    case 'HistoryRef':
      out.push({ kind: 'ref', inner: { start: node.start + 1, end: node.end }, outer: { start: node.start, end: node.end } });
      return;
    case 'Regex': {
      const slash = text.indexOf('/', node.start);
      const closed = node.end - 1 > slash && text[node.end - 1] === '/';
      out.push({ kind: 'regex', inner: { start: slash + 1, end: closed ? node.end - 1 : node.end }, outer: { start: slash, end: node.end } });
      return;
    }
    case 'Range': {
      if (whole) {
        let open = node.start;
        while (open < node.end && text[open] !== '[' && text[open] !== '{') open++;
        out.push({ kind: 'bound', field: node.field, inner: { start: open + 1, end: node.end - 1 }, outer: { start: open, end: node.end } });
        return;
      }
      const bound = (start: number, end: number, quoted: boolean) => ({
        kind: 'bound' as const, field: node.field,
        inner: quoted ? { start: start + 1, end: Math.max(start + 1, end - 1) } : { start, end },
        outer: { start, end },
      });
      out.push(bound(node.lowerStart, node.lowerEnd, node.lowerQuoted));
      out.push(bound(node.upperStart, node.upperEnd, node.upperQuoted));
      return;
    }
    case 'Error':
      return;
  }
}

/** Runs of bare terms with only whitespace between them become one `terms` stop, quotes and modifiers included. */
function mergeTerms(stops: ValueStop[], text: string): ValueStop[] {
  const out: ValueStop[] = [];
  for (const stop of stops) {
    const prev = out[out.length - 1];
    if (prev && stop.kind === 'term' && (prev.kind === 'term' || prev.kind === 'terms')
        && /^\s+$/.test(text.slice(prev.outer.end, stop.outer.start))) {
      const range = { start: prev.outer.start, end: stop.outer.end };
      out[out.length - 1] = { kind: 'terms', inner: range, outer: range, ...range };
      continue;
    }
    out.push(stop);
  }
  return out;
}

/**
 * The stop a Tab (`forward`) or Shift+Tab (`backward`) lands on from the
 * current selection, or null when there is none that way (focus then leaves).
 * Tab takes the first stop ending after the selection, Shift+Tab the last
 * starting before it, so a caret inside a value selects that value first and
 * an exactly selected stop moves on. A selection holding whole stops (select
 * all, a drag) goes to its first or last one.
 */
export function findValueStop(stops: ValueStop[], selStart: number, selEnd: number, direction: 'forward' | 'backward'): ValueStop | null {
  const forward = direction === 'forward';
  const isSelected = (s: ValueStop) => s.start === selStart && s.end === selEnd;
  if (selEnd > selStart) {
    const inside = stops.filter(s => s.start >= selStart && s.end <= selEnd && !isSelected(s));
    if (inside.length > 0) return forward ? inside[0] : inside[inside.length - 1];
  }
  if (forward) return stops.find(s => s.end > selEnd && !isSelected(s)) ?? null;
  for (let i = stops.length - 1; i >= 0; i--) {
    if (stops[i].start < selStart && !isSelected(stops[i])) return stops[i];
  }
  return null;
}

/**
 * The `end` stop: where a Tab with no value ahead goes. The end of the text,
 * with the space that separates the next term added when missing. Null when
 * the caret is already at an empty end, so focus leaves, or when the text
 * ends in an unclosed quote, regex or range, which would take the space into
 * itself.
 */
export function findEndStop(text: string, selStart: number, selEnd: number, lexerOptions?: LexerOptions): { value: string; caret: number } | null {
  const atEnd = selStart === selEnd && !/\S/.test(text.slice(selEnd)) && (selEnd === 0 || /\s/.test(text[selEnd - 1]));
  if (atEnd) return null;
  const value = /\s$/.test(text) ? text : text + ' ';
  const tokens = new Lexer(value, lexerOptions).tokenize();
  return tokens[tokens.length - 1].type === TokenType.WHITESPACE ? { value, caret: value.length } : null;
}
