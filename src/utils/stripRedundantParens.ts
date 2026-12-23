import { Lexer } from '../lexer/Lexer';
import { Parser } from '../parser/Parser';
import { ASTNode, FieldGroupNode, GroupNode } from '../parser/ast';

/**
 * Removes parentheses that group nothing: around a single term of a field
 * group (`status:(active)` → `status:active`), doubled parens
 * (`status:((a b))` → `status:(a b)`) and a plain group of one operand
 * (`(x:1)` → `x:1`). Whitespace just inside removed parens goes with them.
 * Grouping that means something is kept, as are empty groups and groups with
 * a boost. A query with a syntax error is returned unchanged.
 *
 * Pure function — string in, string out.
 */
export function stripRedundantParens(query: string): string {
  const cuts = redundantParenCuts(query);
  let out = '';
  let at = 0;
  for (const [start, end] of cuts) {
    out += query.slice(at, start);
    at = end;
  }
  return out + query.slice(at);
}

/** The `[start, end)` ranges `stripRedundantParens` removes, in order. */
export function redundantParenCuts(query: string): [number, number][] {
  const parser = new Parser(new Lexer(query, { savedSearches: true, historySearch: true }).tokenize());
  const ast = parser.parse();
  if (!ast || parser.getErrors().length > 0) return [];

  const cuts: [number, number][] = [];
  const visit = (node: ASTNode): void => {
    switch (node.type) {
      case 'BooleanExpr':
        visit(node.left);
        visit(node.right);
        return;
      case 'Not':
        visit(node.expression);
        return;
      case 'FieldGroup':
      case 'Group': {
        const e = node.expression;
        const open = query.indexOf('(', node.start);
        if (isRedundant(node, query, open)) cuts.push([open, e.start], [e.end, node.end]);
        visit(e);
        return;
      }
    }
  };
  visit(ast);
  return cuts.sort((a, b) => a[0] - b[0]);
}

function isRedundant(node: FieldGroupNode | GroupNode, query: string, open: number): boolean {
  const e = node.expression;
  // Its own closing paren, with nothing after it: a boost stays with its group
  if (node.boost !== undefined || query[node.end - 1] !== ')' || node.end - 1 < e.end) return false;
  if (e.type === 'BareTerm' && e.end === e.start) return false; // an empty group
  const single = node.type === 'FieldGroup'
    ? e.type === 'BareTerm' || e.type === 'Group'
    : e.type !== 'BooleanExpr' && e.type !== 'Error';
  if (!single) return false;
  // Never join the contents onto a neighbour
  const before = open > 0 ? query[open - 1] : ' ';
  const after = node.end < query.length ? query[node.end] : ' ';
  return /[\s(:+\-!]/.test(before) && /[\s)]/.test(after);
}
