import { Box, isFramed } from './collectBoxes';

/**
 * Simple mode: where a caret or selection may rest. A caret never rests in a
 * frame (label, prefix, hidden paren); a selection inside one box stays in its
 * value region. Pure functions — no DOM or React.
 */

export interface Sel { start: number; end: number }

/** The box whose value region holds `offset`, edges included. */
export function boxAtOffset(boxes: Box[], offset: number): Box | null {
  return boxes.find(b => offset >= b.value.start && offset <= b.value.end) ?? null;
}

/** The box whose value region holds the whole selection. */
export function boxOfSelection(boxes: Box[], start: number, end: number): Box | null {
  return boxes.find(b => start >= b.value.start && end <= b.value.end) ?? null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

/** A caret in a frame moves to the nearer edge of that box's value region. */
export function snapOffset(boxes: Box[], offset: number): number {
  if (boxAtOffset(boxes, offset)) return offset;
  const box = boxes.find(b => offset >= b.start && offset <= b.end);
  return box ? clamp(offset, box.value.start, box.value.end) : offset;
}

/**
 * Snaps a caret out of a frame and clamps a selection that touches one box to
 * its value region, the whitespace beside the box included (a drag that
 * overshoots the value at either end); a selection that lies wholly in a frame
 * (a double-clicked label) becomes the value. A selection across boxes is left
 * alone: it is widened when the pointer is released on it, or when something
 * destructive is done with it.
 */
export function snapSelection(boxes: Box[], text: string, start: number, end: number): Sel {
  if (start === end) {
    const offset = snapOffset(boxes, start);
    return { start: offset, end: offset };
  }
  const touched = boxes.filter(b => b.end > start && b.start < end);
  const box = touched[0];
  if (touched.length !== 1 || text.slice(start, Math.max(start, box.start)).trim() || text.slice(Math.min(end, box.end), end).trim()) {
    return { start, end };
  }
  const s = clamp(start, box.value.start, box.value.end);
  const e = clamp(end, box.value.start, box.value.end);
  return s === e ? { ...box.value } : { start: s, end: e };
}

/** Whether a selection takes everything but whitespace at the ends: a select all. */
export function coversAll(text: string, start: number, end: number): boolean {
  return start < end && !text.slice(0, start).trim() && !text.slice(end).trim();
}

/**
 * The selection grown to take whole every framed box it only partly covers,
 * so deleting or replacing it never leaves half a frame. A selection inside
 * one value region is returned as is.
 */
export function widenSelection(boxes: Box[], start: number, end: number): Sel {
  let s = start;
  let e = end;
  for (const b of boxes) {
    if (b.end <= start || b.start >= end || !isFramed(b)) continue;
    if (start >= b.value.start && end <= b.value.end) continue;
    s = Math.min(s, b.start);
    e = Math.max(e, b.end);
  }
  return { start: s, end: e };
}

/**
 * Deletes `[from, to)` (whole boxes) with one adjacent run of whitespace: the
 * run after it, or, at the end of the text, the run before it when a box
 * precedes that. Operators around the removal are left to the user.
 */
export function removeRange(text: string, boxes: Box[], from: number, to: number): { value: string; offset: number } {
  let start = from;
  let end = to;
  if (end < text.length && /\s/.test(text[end])) {
    while (end < text.length && /\s/.test(text[end])) end++;
  } else if (end === text.length) {
    let before = start;
    while (before > 0 && /\s/.test(text[before - 1])) before--;
    if (boxes.some(b => b.end === before)) start = before;
  }
  return { value: text.slice(0, start) + text.slice(end), offset: start };
}
