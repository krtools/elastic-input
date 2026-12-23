import { ASTNode, FieldGroupNode, GroupNode } from '../parser/ast';
import type { CharRange } from '../utils/valueNavigation';

/**
 * Simple mode: the query as a flat list of boxes. A box is a top-level
 * operand of the root boolean chain, with runs of bare terms merged into one.
 * Explicit operators and the whitespace between operands are not in any box.
 *
 * Pure function — no DOM or React.
 */

export type BoxKind = 'filter' | 'group' | 'terms' | 'other' | 'error';

export interface Box {
  /** `filter`: field and one value or range. `group`: parens, with or without a field. `terms`: a run of bare terms. */
  kind: BoxKind;
  field?: string;
  start: number;
  end: number;
  /** The editable part. The rest of `[start, end)` is the frame: prefix, label and colon, group parens. */
  value: CharRange;
  /** The group parens of the frame: in the text, not shown. */
  hidden: CharRange[];
  /** A filter with one `field:value`: a space typed in it would end the value. */
  single?: boolean;
  /** A run of bare terms: where its last term starts. */
  tail?: number;
  /** A group whose `(` has no `)` yet: the paren stays in the value, to be seen and closed. */
  unclosed?: boolean;
}

/** Whether the box has a frame: anything in it that is not its value region. */
export const isFramed = (box: Box): boolean => box.value.start > box.start || box.value.end < box.end;

export function collectBoxes(ast: ASTNode | null, text: string): Box[] {
  const out: Box[] = [];
  const add = (node: ASTNode): void => {
    if (node.type === 'BooleanExpr') {
      add(node.left);
      add(node.right);
      return;
    }
    const box = boxOf(node, text);
    if (box.kind === 'terms') box.tail = box.start;
    const prev = out[out.length - 1];
    if (prev && prev.kind === 'terms' && box.kind === 'terms' && /^\s+$/.test(text.slice(prev.end, box.start))) {
      prev.end = prev.value.end = box.end;
      prev.tail = box.start;
      return;
    }
    out.push(box);
  };
  if (ast) add(ast);
  return out;
}

/** The run of bare terms that ends the text, when the selection is inside it: the free text being typed. */
export function trailingTerms(boxes: Box[], text: string, start: number, end = start): Box | null {
  const last = boxes[boxes.length - 1];
  return last && last.kind === 'terms' && start >= last.start && end <= last.end && text.slice(last.end).trim() === '' ? last : null;
}

/**
 * The **open** box, the text being typed at the end: one bare term, or a group
 * whose `(` is not closed yet. It is drawn without its × until the caret
 * leaves it, by a space or any other way.
 */
export function openBox(boxes: Box[], text: string, start: number, end = start): Box | null {
  const terms = trailingTerms(boxes, text, start, end);
  if (terms) return terms.tail === terms.start ? terms : null;
  // Whatever follows an unclosed `(` is in the group, so the caret is in it from its start on
  const last = boxes[boxes.length - 1];
  return last && last.unclosed && !isFramed(last) && start >= last.start ? last : null;
}

function boxOf(node: ASTNode, text: string): Box {
  const whole = (kind: BoxKind): Box => ({ kind, start: node.start, end: node.end, value: { start: node.start, end: node.end }, hidden: [] });
  switch (node.type) {
    case 'FieldValue': {
      let start = node.valueStart - (node.quoted ? 1 : 0);
      if (node.operator !== ':') {
        // A comparison operator is typed as part of the value, so it stays editable
        let i = start;
        while (i > node.start && /\s/.test(text[i - 1])) i--;
        if (text.slice(i - node.operator.length, i) === node.operator) start = i - node.operator.length;
      }
      const box: Box = { kind: 'filter', field: node.field, start: node.start, end: node.end, value: { start, end: node.end }, hidden: [] };
      if (node.operator === ':') box.single = true;
      return box;
    }
    case 'Range': {
      if (node.field === undefined) return whole('other');
      let open = node.start;
      while (open < node.end && text[open] !== '[' && text[open] !== '{') open++;
      return { kind: 'filter', field: node.field, start: node.start, end: node.end, value: { start: open, end: node.end }, hidden: [] };
    }
    case 'FieldGroup':
    case 'Group':
      return groupBox(node, text);
    case 'Not': {
      // A prefix joins the frame of a box that has one; on a bare term it is part of what was typed
      const inner = boxOf(node.expression, text);
      return inner.kind === 'filter' || inner.kind === 'group' ? { ...inner, start: node.start } : whole(inner.kind);
    }
    case 'BareTerm':
      return whole('terms');
    case 'Error':
      return whole('error');
    default:
      return whole('other');
  }
}

function groupBox(node: FieldGroupNode | GroupNode, text: string): Box {
  const open = text.indexOf('(', node.start);
  const e = node.expression;
  // The group's own `)` is the last one after its contents: only whitespace, an operator with
  // nothing after it (`(a OR)`) and a boost can be around it. A `)` further in closes a nested group.
  const close = text.lastIndexOf(')', node.end - 1);
  const closed = close >= Math.max(open + 1, e.end);
  const base = { kind: 'group' as const, field: node.type === 'FieldGroup' ? node.field : undefined, start: node.start, end: node.end };
  // A modifier on the `)` keeps the parens visible, and in the value
  if (closed && close < node.end - 1) return { ...base, value: { start: open, end: node.end }, hidden: [] };
  // So does a `(` with no `)` yet: it is text being typed, and its error needs somewhere to show
  if (!closed) return { ...base, value: { start: open, end: node.end }, hidden: [], unclosed: true };
  return { ...base, value: { start: open + 1, end: close }, hidden: [{ start: open, end: open + 1 }, { start: close, end: close + 1 }] };
}
