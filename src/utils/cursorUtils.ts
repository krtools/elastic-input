/**
 * Count character offset from the start of root to a specific DOM position,
 * treating <br> elements as single newline characters.
 */
export function countOffsetTo(root: Node, targetNode: Node, targetOffset: number): number {
  let count = 0;
  let found = false;

  function walk(node: Node): boolean {
    if (found) return true;

    if (node === targetNode) {
      if (node.nodeType === Node.TEXT_NODE) {
        count += targetOffset;
      } else {
        // Element node — walk children up to targetOffset
        for (let i = 0; i < targetOffset && i < node.childNodes.length; i++) {
          if (walk(node.childNodes[i])) return true;
        }
      }
      found = true;
      return true;
    }

    if (node.nodeType === Node.TEXT_NODE) {
      count += (node.textContent || '').length;
      return false;
    }

    if (node.nodeName === 'BR') {
      if (!(node as HTMLElement).hasAttribute?.('data-sentinel')) {
        count += 1;
      }
      return false;
    }

    for (let i = 0; i < node.childNodes.length; i++) {
      if (walk(node.childNodes[i])) return true;
    }
    return false;
  }

  walk(root);
  return count;
}

export function getCaretCharOffset(element: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;

  const range = sel.getRangeAt(0);
  return countOffsetTo(element, range.startContainer, range.startOffset);
}

export function getSelectionCharRange(element: HTMLElement): { start: number; end: number } {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return { start: 0, end: 0 };

  const range = sel.getRangeAt(0);
  const start = countOffsetTo(element, range.startContainer, range.startOffset);
  const end = countOffsetTo(element, range.endContainer, range.endOffset);

  return { start, end };
}

/** Who is told of each selection set on an element through the two setters below. */
const selectionWatchers = new WeakMap<HTMLElement, (start: number, end: number) => void>();

/**
 * Has `fn` called with every selection the setters below make on `element`
 * (null to stop). The editor remembers its selection this way, as it is set
 * and not an event later (useSelectionMemory).
 */
export function watchSelectionSets(element: HTMLElement, fn: ((start: number, end: number) => void) | null): void {
  if (fn) selectionWatchers.set(element, fn);
  else selectionWatchers.delete(element);
}

export function setCaretCharOffset(element: HTMLElement, offset: number): void {
  const sel = window.getSelection();
  if (!sel) return;

  const result = findNodeAtOffset(element, offset);
  if (!result) return;

  const range = document.createRange();
  range.setStart(result.node, result.offset);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  selectionWatchers.get(element)?.(offset, offset);
}

/**
 * Set a non-collapsed selection range by character offsets within a contentEditable
 * element. With `backward` the focus (the end a Shift+Arrow moves) is at `start`.
 */
export function setSelectionCharRange(element: HTMLElement, start: number, end: number, backward = false): void {
  if (start === end) {
    setCaretCharOffset(element, start);
    return;
  }
  const sel = window.getSelection();
  if (!sel) return;

  const startResult = findNodeAtOffset(element, start);
  const endResult = findNodeAtOffset(element, end);
  if (!startResult || !endResult) return;

  if (backward) {
    sel.setBaseAndExtent(endResult.node, endResult.offset, startResult.node, startResult.offset);
  } else {
    const range = document.createRange();
    range.setStart(startResult.node, startResult.offset);
    range.setEnd(endResult.node, endResult.offset);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  selectionWatchers.get(element)?.(start, end);
}

/**
 * Find the DOM node and offset corresponding to a character offset,
 * treating <br> elements as single newline characters.
 */
export function findNodeAtOffset(
  parent: Node,
  targetOffset: number
): { node: Node; offset: number } | null {
  // Simple mode: the start of a box's value region is inside that region, not
  // at the end of the label or hidden paren before it, nor before the ×
  const region = (parent as Element).querySelector?.(`[data-value-start="${targetOffset}"]`);
  if (region) {
    const first = document.createTreeWalker(region, NodeFilter.SHOW_TEXT).nextNode();
    return first ? { node: first, offset: 0 } : { node: region, offset: 0 };
  }

  let currentOffset = 0;

  function walk(node: Node): { node: Node; offset: number } | null {
    if (node.nodeType === Node.TEXT_NODE) {
      const len = (node.textContent || '').length;
      if (currentOffset + len >= targetOffset) {
        return { node, offset: targetOffset - currentOffset };
      }
      currentOffset += len;
      return null;
    }

    if (node.nodeName === 'BR') {
      // Skip sentinel <br> — it's not part of the text model
      if ((node as HTMLElement).hasAttribute?.('data-sentinel')) {
        return null;
      }
      if (currentOffset + 1 >= targetOffset) {
        // Position after the <br> — place cursor at start of next sibling
        const parentNode = node.parentNode;
        if (parentNode) {
          const idx = Array.from(parentNode.childNodes).indexOf(node as ChildNode);
          return { node: parentNode, offset: idx + 1 };
        }
      }
      currentOffset += 1;
      return null;
    }

    for (let i = 0; i < node.childNodes.length; i++) {
      const result = walk(node.childNodes[i]);
      if (result) return result;
    }

    return null;
  }

  const result = walk(parent);
  if (result) return result;

  // If we couldn't find the exact offset, place at the end
  const lastChild = getLastTextNode(parent);
  if (lastChild) {
    return { node: lastChild, offset: (lastChild.textContent || '').length };
  }

  return { node: parent, offset: 0 };
}

function getLastTextNode(node: Node): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return node;
  for (let i = node.childNodes.length - 1; i >= 0; i--) {
    const result = getLastTextNode(node.childNodes[i]);
    if (result) return result;
  }
  return null;
}

/**
 * The character offset in root nearest to a viewport point, or null when the
 * point is outside the box of root (browsers otherwise resolve a point beside
 * text to the nearest position in it) or over something else. Uses the
 * standard caretPositionFromPoint where it exists (Firefox has only that) and
 * the older caretRangeFromPoint otherwise (Safari has only that).
 */
export function offsetAtPoint(root: HTMLElement, x: number, y: number): number | null {
  const box = root.getBoundingClientRect();
  if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
  let node: Node | null = null;
  let offset = 0;
  if (typeof document.caretPositionFromPoint === 'function') {
    const pos = document.caretPositionFromPoint(x, y);
    if (pos) { node = pos.offsetNode; offset = pos.offset; }
  } else if (typeof document.caretRangeFromPoint === 'function') {
    const range = document.caretRangeFromPoint(x, y);
    if (range) { node = range.startContainer; offset = range.startOffset; }
  }
  if (!node || !root.contains(node)) return null;
  return countOffsetTo(root, node, offset);
}
