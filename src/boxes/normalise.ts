import type { BoxesConfig } from '../types';
import { redundantParenCuts } from '../utils/stripRedundantParens';
import { Box, isFramed } from './collectBoxes';
import { removeRange } from './snap';

/**
 * Simple mode: the rewrites of the text that are not an edit by the user.
 * Pure functions — no DOM or React.
 */

/** A rewritten text, and where the caret goes in it. */
export interface Rewrite {
  value: string;
  offset: number;
}

/** Maps an offset through the removal of `cuts`. */
export function shiftThrough(cuts: [number, number][], offset: number): number {
  let out = offset;
  for (const [start, end] of cuts) {
    if (offset >= end) out -= end - start;
    else if (offset > start) out -= offset - start;
  }
  return out;
}

export function applyCuts(text: string, cuts: [number, number][]): string {
  let out = '';
  let at = 0;
  for (const [start, end] of cuts) {
    out += text.slice(at, start);
    at = end;
  }
  return out + text.slice(at);
}

/** `text` with every redundant paren stripped, and where `offset` lands in it. Null when it has none. */
export function normalise(text: string, offset: number): Rewrite | null {
  const cuts = redundantParenCuts(text);
  return cuts.length > 0 ? { value: applyCuts(text, cuts), offset: shiftThrough(cuts, offset) } : null;
}

/**
 * The text a search goes out with: the boxes with nothing in their value are
 * removed (a filter never given one, `status:`, or an emptied group), then the
 * redundant parens are stripped. Null when that leaves the text as it is.
 */
export function searchText(text: string, offset: number, boxes: Box[]): Rewrite | null {
  let out: Rewrite = { value: text, offset };
  // Last first, so the offsets of the boxes before a removal stay good
  for (let i = boxes.length - 1; i >= 0; i--) {
    const box = boxes[i];
    if (!isFramed(box) || text.slice(box.value.start, box.value.end).trim()) continue;
    const r = removeRange(out.value, boxes, box.start, box.end);
    out = { value: r.value, offset: shiftThrough([[r.offset, r.offset + out.value.length - r.value.length]], out.offset) };
  }
  out = normalise(out.value, out.offset) ?? out;
  return out.value === text ? null : out;
}

/**
 * The text a change of mode leaves; null when it leaves it as it is.
 * Entering simple mode is the app's `toSimple`. Leaving it strips the
 * redundant parens, then the app's `toEditor` rewrites the result. The caret
 * keeps its place through the strip; a rewrite by the app sends it to the end,
 * as an arbitrary rewrite has no place to map it to.
 */
export function modeSwitchText(
  text: string,
  offset: number,
  toSimple: boolean,
  config?: Pick<BoxesConfig, 'toSimple' | 'toEditor'>,
): Rewrite | null {
  const stripped = toSimple ? null : normalise(text, offset);
  const before = stripped ? stripped.value : text;
  const fn = toSimple ? config?.toSimple : config?.toEditor;
  const value = fn ? fn(before) : before;
  if (value === text) return null;
  return stripped && value === before ? stripped : { value, offset: value.length };
}
