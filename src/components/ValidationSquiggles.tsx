import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { ValidationError, isErrorDeferred } from '../validation/Validator';
import { ColorConfig, StyleConfig } from '../types';
import { cx } from '../utils/cx';
import { getVisibleViewport } from '../utils/viewport';

interface ValidationSquigglesProps {
  errors: ValidationError[];
  editorRef: HTMLDivElement | null;
  cursorOffset: number;
  colors: Required<ColorConfig>;
  styles: Required<StyleConfig>;
  containerRef?: HTMLDivElement | null;
  /** Custom class names for squiggly and tooltip elements. */
  classNames?: {
    squiggly?: string;
    tooltip?: string;
  };
}

interface SquigglyRect {
  left: number;
  top: number;
  width: number;
  height: number;
  error: ValidationError;
}

// Max errors to measure — avoids DOM-measuring hundreds of squigglies
const MAX_VISIBLE_ERRORS = 30;
// Debounce delay for DOM measurements during active input
const MEASURE_DEBOUNCE_MS = 150;

function findPositionAtOffset(
  parent: Node,
  targetOffset: number
): { node: Node; offset: number } | null {
  let currentOffset = 0;

  const walk = (node: Node): { node: Node; offset: number } | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      const len = (node.textContent || '').length;
      if (currentOffset + len >= targetOffset) {
        return { node, offset: targetOffset - currentOffset };
      }
      currentOffset += len;
      return null;
    }
    if (node.nodeName === 'BR') {
      if (currentOffset + 1 >= targetOffset) {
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
  };

  return walk(parent);
}

function getOffsetRects(
  editor: HTMLElement,
  start: number,
  end: number
): { left: number; top: number; width: number; height: number }[] {
  const startPos = findPositionAtOffset(editor, start);
  const endPos = findPositionAtOffset(editor, end);

  if (!startPos || !endPos) return [];

  const range = document.createRange();
  range.setStart(startPos.node, startPos.offset);
  range.setEnd(endPos.node, endPos.offset);

  const editorRect = editor.getBoundingClientRect();

  // Measure the text alone, one text node at a time (one rect per line each).
  // The range's own rects also take in the elements it covers that are not
  // text: in simple mode a box's ×, which would get an underline of its own.
  // In the editor's content space (its box plus its scroll offsets), so the
  // rects stay valid as it scrolls
  const results: { left: number; top: number; width: number; height: number }[] = [];
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const part = document.createRange();
  let inside = false;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!range.intersectsNode(node)) {
      if (inside) break;
      continue;
    }
    inside = true;
    part.setStart(node, node === range.startContainer ? range.startOffset : 0);
    part.setEnd(node, node === range.endContainer ? range.endOffset : node.length);
    const clientRects = part.getClientRects();
    for (let i = 0; i < clientRects.length; i++) {
      const r = clientRects[i];
      if (r.width < 1) continue; // skip zero-width rects
      results.push({
        left: r.left - editorRect.left + editor.scrollLeft,
        top: r.top - editorRect.top + editor.scrollTop,
        width: Math.max(r.width, 6),
        height: r.height,
      });
    }
  }

  return results;
}

function measureSquigglyRects(
  errors: ValidationError[],
  editorRef: HTMLDivElement | null,
  cursorOffset: number,
  keep: ValidationError | null = null,
): SquigglyRect[] {
  if (!editorRef || errors.length === 0) return [];

  const rects: SquigglyRect[] = [];
  let measured = 0;

  for (const error of errors) {
    if (measured >= MAX_VISIBLE_ERRORS) break;

    // A tapped-open error stays shown even with the caret inside it
    if (error !== keep && isErrorDeferred(error, cursorOffset)) {
      continue;
    }

    const lineRects = getOffsetRects(editorRef, error.start, error.end);
    for (const pos of lineRects) {
      rects.push({
        left: pos.left,
        top: pos.top,
        width: pos.width,
        height: pos.height,
        error,
      });
    }
    measured++;
  }

  return rects;
}

// Estimated tooltip height for flip calculation (padding + font + border)
const TOOLTIP_HEIGHT_ESTIMATE = 28;
const TOOLTIP_GAP = 4;
// Android draws a caret handle this far below the caret after a tap
const HANDLE_CLEARANCE = 24;

function squigglyBgForColor(hexColor: string) {
  const encoded = hexColor.replace('#', '%23');
  return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='4' viewBox='0 0 8 4'%3E%3Cpath d='M0 2 Q2 0 4 2 Q6 4 8 2' stroke='${encoded}' fill='none' stroke-width='0.8'/%3E%3C/svg%3E")`;
}

export function ValidationSquiggles({ errors, editorRef, cursorOffset, colors, styles, containerRef, classNames }: ValidationSquigglesProps) {
  // One state object so a mousemove renders once (two setStates in a native
  // listener are not batched in React 16 and ran the clamp twice per move)
  // `pinned`: opened by a tap (no hover on touch) — stays until the next tap or edit
  const [hover, setHover] = React.useState<{ error: ValidationError; x: number; clientY: number; pinned?: boolean } | null>(null);
  const pinnedError = hover?.pinned ? hover.error : null;
  const mousePos = hover ?? { x: 0, clientY: 0 };
  const prevErrorsRef = React.useRef(errors);
  const [rects, setRects] = React.useState<SquigglyRect[]>([]);
  const rectsRef = React.useRef<SquigglyRect[]>([]);
  const tooltipRef = React.useRef<HTMLDivElement | null>(null);
  const measureTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // The rects are in the editor's content space; the layer shows them shifted by its scroll
  const [scroll, setScroll] = React.useState({ top: 0, left: 0 });
  React.useEffect(() => {
    if (!editorRef) return;
    const onScroll = () => setScroll(prev =>
      prev.top === editorRef.scrollTop && prev.left === editorRef.scrollLeft ? prev : { top: editorRef.scrollTop, left: editorRef.scrollLeft });
    editorRef.addEventListener('scroll', onScroll);
    return () => editorRef.removeEventListener('scroll', onScroll);
  }, [editorRef]);

  // Debounce DOM measurements: schedule after a pause in input changes
  React.useEffect(() => {
    if (measureTimerRef.current) clearTimeout(measureTimerRef.current);

    // If errors cleared, update immediately (no DOM measurement needed)
    if (errors.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- rects derive from DOM measurement, not props; clearing synchronously avoids a one-debounce-tick stale squiggle
      setRects([]);
      rectsRef.current = [];
      setHover(null);
      return;
    }

    // An edit (new errors) dismisses a tapped-open tooltip; a caret move does
    // not — the tap itself moves the caret into the error
    if (prevErrorsRef.current !== errors) {
      prevErrorsRef.current = errors;
      setHover(prev => (prev?.pinned ? null : prev));
    }
    measureTimerRef.current = setTimeout(() => {
      const measured = measureSquigglyRects(errors, editorRef, cursorOffset, pinnedError);
      setRects(measured);
      rectsRef.current = measured;
    }, MEASURE_DEBOUNCE_MS);

    return () => {
      if (measureTimerRef.current) clearTimeout(measureTimerRef.current);
    };
  }, [errors, editorRef, cursorOffset, pinnedError]);

  // Track mouse position at the container level to detect hover over error text
  // without blocking clicks on the editor
  React.useEffect(() => {
    const container = containerRef;
    if (!container || !editorRef) return;

    // Which error (if any) is under a viewport point; `slop` widens the hit
    // area below the text for fingers
    const hitTest = (clientX: number, clientY: number, slop: number) => {
      const editorRect = editorRef.getBoundingClientRect();
      // Content space, like the rects
      const mx = clientX - editorRect.left + editorRef.scrollLeft;
      const my = clientY - editorRect.top + editorRef.scrollTop;
      for (let i = 0; i < rectsRef.current.length; i++) {
        const r = rectsRef.current[i];
        // Hit test against the text area + wave area below it
        if (mx >= r.left && mx <= r.left + r.width &&
            my >= r.top - (slop > 6 ? 8 : 0) && my <= r.top + r.height + slop) {
          return { error: r.error, x: mx };
        }
      }
      return null;
    };

    let lastTouchAt = 0;
    const handleMouseMove = (e: MouseEvent) => {
      // Compatibility mouse events after a tap must not undo the tapped state
      if (Date.now() - lastTouchAt < 800) return;
      const hit = hitTest(e.clientX, e.clientY, 6);
      setHover(hit ? { error: hit.error, x: hit.x, clientY: e.clientY } : null);
    };

    const handleMouseLeave = () => {
      setHover(prev => (prev?.pinned ? prev : null));
    };

    // Touch/pen: a tap on an error pins its tooltip; a tap anywhere else closes it
    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
      lastTouchAt = Date.now();
      const hit = container.contains(e.target as Node) ? hitTest(e.clientX, e.clientY, 14) : null;
      setHover(hit ? { error: hit.error, x: hit.x, clientY: e.clientY, pinned: true } : null);
    };

    const controller = new AbortController();
    container.addEventListener('mousemove', handleMouseMove, { signal: controller.signal });
    container.addEventListener('mouseleave', handleMouseLeave, { signal: controller.signal });
    document.addEventListener('pointerdown', handlePointerDown, { capture: true, signal: controller.signal });
    return () => controller.abort();
  }, [containerRef, editorRef]);

  // Clamp the tooltip inside the viewport before paint. offsetWidth is layout
  // width (unaffected by any transform), so the clamp is computed from the
  // intended `left` each time rather than from a previously shifted box.
  React.useLayoutEffect(() => {
    const el = tooltipRef.current;
    if (!el || !hover) return;
    const intended = parseFloat(el.style.left) || 0;
    const vp = getVisibleViewport();
    const maxLeft = vp.left + vp.width - 8 - el.offsetWidth;
    const clamped = Math.max(8, Math.min(intended, maxLeft));
    if (clamped !== intended) el.style.left = `${clamped}px`;
  });

  if (rects.length === 0) return null;

  // A line scrolled out of the box has no squiggle and no tooltip
  const visibleHeight = editorRef?.clientHeight ?? Infinity;
  const inView = (r: SquigglyRect) => r.top + r.height - scroll.top > 0 && r.top - scroll.top < visibleHeight;

  const hoveredRect = hover ? rects.find(r => r.error === hover.error) ?? null : null;

  return (
    <>
      {/* Clipped to the editor's box, like the text */}
      <div
        className="ei-squiggles"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', zIndex: 1, pointerEvents: 'none' }}
      >
        {rects.map((r, i) => {
          if (!inView(r)) return null;
          const isWarning = r.error.severity === 'warning';
          const squigglyColor = isWarning ? colors.warning : colors.error;
          const svgBg = squigglyBgForColor(squigglyColor);
          const waveTop = r.top + r.height - 2 - scroll.top;

          return (
            <div
              key={`wave-${i}`}
              className={cx('ei-squiggly', isWarning ? 'ei-squiggly--warning' : 'ei-squiggly--error', classNames?.squiggly)}
              style={{
                position: 'absolute',
                left: `${r.left - scroll.left}px`,
                top: `${waveTop}px`,
                width: `${r.width}px`,
                height: '4px',
                backgroundImage: svgBg,
                backgroundRepeat: 'repeat-x',
                backgroundPosition: 'left top',
                backgroundSize: 'auto 4px',
              }}
            />
          );
        })}
      </div>
      {hoveredRect != null && inView(hoveredRect) && (() => {
        const isWarning = hoveredRect.error.severity === 'warning';
        const squigglyColor = isWarning ? colors.warning : colors.error;
        // Convert content coords to viewport-fixed for the portal
        const editorRect = editorRef?.getBoundingClientRect();
        const fixedLeft = (editorRect?.left ?? 0) + mousePos.x - scroll.left;
        const waveBottomFixed = (editorRect?.top ?? 0) + hoveredRect.top - scroll.top + hoveredRect.height + 2;
        const lineTopFixed = (editorRect?.top ?? 0) + hoveredRect.top - scroll.top;
        const vp = getVisibleViewport();
        const spaceBelow = vp.top + vp.height - mousePos.clientY;
        const spaceAbove = lineTopFixed - vp.top;
        // Tapped open: prefer above the line — the finger and the caret handle
        // sit right below the tap point; below only when there is no room above
        const pinned = !!hover?.pinned;
        const needsFlip = pinned
          ? spaceAbove >= TOOLTIP_HEIGHT_ESTIMATE + TOOLTIP_GAP
          : spaceBelow < TOOLTIP_HEIGHT_ESTIMATE + 20;
        const belowGap = pinned ? TOOLTIP_GAP + HANDLE_CLEARANCE : TOOLTIP_GAP;
        const fixedTop = needsFlip
          ? lineTopFixed - TOOLTIP_HEIGHT_ESTIMATE - TOOLTIP_GAP
          : waveBottomFixed + belowGap;
        return ReactDOM.createPortal(
          <div
            ref={tooltipRef}
            className={cx('ei-tooltip', classNames?.tooltip)}
            style={{
              position: 'fixed',
              top: `${fixedTop}px`,
              left: `${fixedLeft}px`,
              zIndex: styles.dropdownZIndex,
              backgroundColor: colors.background,
              color: squigglyColor,
              border: `1px solid ${squigglyColor}`,
              borderRadius: '4px',
              padding: '4px 8px',
              fontSize: '12px',
              fontFamily: styles.fontFamily,
              lineHeight: '1.4',
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
              userSelect: 'none',
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
              maxWidth: '90vw',
            }}
          >
            {hoveredRect.error.message}
          </div>,
          document.body
        );
      })()}
    </>
  );
}
