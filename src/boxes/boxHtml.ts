import { Token } from '../lexer/tokens';
import { ColorConfig } from '../types';
import { Box } from './collectBoxes';

/**
 * Simple mode's part of the highlighter: the wrapper around each box's token
 * spans, and the marks for the box the caret is in and the selected box.
 *
 * What the markup has to get right, found by measuring in Chromium, Firefox
 * and WebKit:
 * - A hidden paren is zero font size, so it keeps its text and its place in
 *   the offsets (`display: none` makes Chromium type on the wrong side of it),
 *   and not editable, or Chromium draws the caret after it with no height.
 * - The × is out of the flow, in the wrapper's left padding. In the flow it
 *   is a line-break opportunity that leaves it alone at the end of a line.
 * - The wrapper is inline, so a long box wraps like text.
 */

export const BOX_CLASS = 'ei-box';
export const BOX_ACTIVE_CLASS = 'ei-box--active';
export const BOX_SELECTED_CLASS = 'ei-box--selected';
export const BOX_OPEN_CLASS = 'ei-box--open';
export const BOX_REMOVE_CLASS = 'ei-box__remove';
export const BOX_LABEL_CLASS = 'ei-box__label';
export const BOX_VALUE_CLASS = 'ei-box__value';
export const BOX_PAREN_CLASS = 'ei-box__paren';

/**
 * The two rules inline styles cannot make, put in the document once.
 * - A box selected as a whole shows its pill alone. The selection on its
 *   value is real (copy and typing act on it) but its highlight is as tall as
 *   the line where the pill is as tall as the text, and another colour.
 * - The × darkens under the pointer. Its inline colour reads `--ei-x`, set
 *   here from the hover colour the × carries (`--ei-h`), so nothing is
 *   `!important` and an app's rule on its `color` still wins.
 */
export const BOX_RULES = `.${BOX_SELECTED_CLASS}::selection,.${BOX_SELECTED_CLASS} ::selection{background-color:transparent}`
  + `.${BOX_REMOVE_CLASS}:hover{--ei-x:var(--ei-h)}`;

/** Inline CSS and colours for the parts of a box, from the merged colour config. */
export interface BoxCss {
  box: string;
  remove: string;
  label: string;
  paren: string;
  /** The ×'s `color` outside the active box: the hover colour while the pointer is on it. */
  removeColor: string;
  labelColor: string;
  activeColor: string;
  selectedBg: string;
}

// A disc with a cross cut out of it, as a mask: the × adds no character to the
// editor's text, and its colour is its `color`, which a stylesheet can set.
const BADGE_SVG = `<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 10 10'><mask id='m'><rect width='10' height='10' fill='#fff'/><path d='M3.2 3.2l3.6 3.6M6.8 3.2l-3.6 3.6' stroke='#000' stroke-width='1.3' stroke-linecap='round'/></mask><circle cx='5' cy='5' r='5' mask='url(#m)'/></svg>`;
// Fully percent-encoded: it sits unquoted in `url()`, in a quoted style attribute
export const BADGE_MASK = `url(data:image/svg+xml,${encodeURIComponent(BADGE_SVG).replace(/['()]/g, c => '%' + c.charCodeAt(0).toString(16))})`;

/** The room the × takes at the left of a box. */
const PAD = '1.3em';

export function buildBoxCss(colors: Required<ColorConfig>): BoxCss {
  // The mask is written once, in a custom property; `-webkit-mask` is for the browsers
  // that came before the unprefixed shorthand
  const mask = 'var(--ei-mask) center/1em 1em no-repeat';
  const removeColor = `var(--ei-x,${colors.boxRemove})`;
  return {
    box: `position:relative;padding-left:${PAD};border-radius:3px;`,
    remove: `position:absolute;left:0;top:0;width:1em;height:1.2em;--ei-h:${colors.boxActive};color:${removeColor};background-color:currentColor;--ei-mask:${BADGE_MASK};-webkit-mask:${mask};mask:${mask};cursor:pointer;`,
    label: `color:${colors.boxLabel};font-weight:700;margin-right:0.25em;`,
    paren: 'font-size:0;',
    removeColor,
    labelColor: colors.boxLabel,
    activeColor: colors.boxActive,
    selectedBg: colors.boxSelected,
  };
}

export interface BoxRender {
  list: Box[];
  css: BoxCss;
  /** The box the caret is in. */
  active?: Box | null;
  /** The open box (`openBox`): drawn without its ×. */
  open?: Box | null;
}

export type FramePart = 'label' | 'paren' | null;

const isHiddenAt = (box: Box, offset: number): boolean =>
  box.hidden.some(h => offset >= h.start && offset < h.end);

/** The box each token is in, by token index. */
export function boxesByToken(tokens: Token[], list: Box[]): (Box | undefined)[] {
  const out = new Array<Box | undefined>(tokens.length);
  let b = 0;
  for (let i = 0; i < tokens.length; i++) {
    const start = tokens[i].start;
    while (b < list.length && list[b].end <= start) b++;
    if (b < list.length && start >= list[b].start) out[i] = list[b];
  }
  return out;
}

export function framePart(box: Box | undefined, token: Token): FramePart {
  if (!box) return null;
  if (isHiddenAt(box, token.start)) return 'paren';
  return token.start < box.value.start ? 'label' : null;
}

/** Joins the per-token HTML, wrapping each box's tokens: ×, label, hidden paren, value, hidden paren. */
export function wrapBoxes(tokens: Token[], parts: string[], owner: (Box | undefined)[], render: BoxRender): string {
  const { css } = render;
  let html = '';
  let i = 0;
  while (i < tokens.length) {
    const box = owner[i];
    if (!box) { html += parts[i++]; continue; }
    let label = '', open = '', value = '', close = '';
    for (; i < tokens.length && owner[i] === box; i++) {
      const start = tokens[i].start;
      if (isHiddenAt(box, start)) { if (start < box.value.start) open += parts[i]; else close += parts[i]; }
      else if (start < box.value.start) label += parts[i];
      else value += parts[i];
    }
    const active = box === render.active;
    const isOpen = box === render.open;
    html += `<span class="${BOX_CLASS}${active ? ' ' + BOX_ACTIVE_CLASS : ''}${isOpen ? ' ' + BOX_OPEN_CLASS : ''}" data-box-start="${box.start}" style="${css.box}${isOpen ? 'padding-left:0;' : ''}">`
      + `<span class="${BOX_REMOVE_CLASS}" contenteditable="false" style="${css.remove}${active ? `color:${css.activeColor};` : ''}${isOpen ? 'display:none;' : ''}"></span>`
      + (label ? `<span class="${BOX_LABEL_CLASS}" style="${css.label}${active ? `color:${css.activeColor};` : ''}">${label}</span>` : '')
      + open
      // Always present, so an empty value still has a place for the caret
      + `<span class="${BOX_VALUE_CLASS}" data-value-start="${box.value.start}">${value}</span>`
      + close
      + '</span>';
  }
  return html;
}

/**
 * Marks the box the caret is in, the selected box and the open box (each by
 * its start offset, or null), in place: a rebuild would collapse the
 * selection that makes a box selected, and a blurred editor cannot be rebuilt
 * without losing the caret it returns to.
 */
export function syncBoxMarks(editor: HTMLElement, css: BoxCss, active: number | null, selected: number | null, open: number | null = null): void {
  editor.querySelectorAll<HTMLElement>('.' + BOX_CLASS).forEach(el => {
    const start = Number(el.dataset.boxStart);
    const isActive = start === active;
    const isSelected = start === selected;
    const isOpen = start === open;
    const remove = el.firstElementChild as HTMLElement | null;
    if (el.classList.contains(BOX_OPEN_CLASS) !== isOpen) {
      el.classList.toggle(BOX_OPEN_CLASS, isOpen);
      el.style.paddingLeft = isOpen ? '0' : PAD;
      if (remove) remove.style.display = isOpen ? 'none' : '';
    }
    if (el.classList.contains(BOX_ACTIVE_CLASS) !== isActive) {
      el.classList.toggle(BOX_ACTIVE_CLASS, isActive);
      if (remove) remove.style.color = isActive ? css.activeColor : css.removeColor;
      const label = el.querySelector<HTMLElement>('.' + BOX_LABEL_CLASS);
      if (label) label.style.color = isActive ? css.activeColor : css.labelColor;
    }
    if (el.classList.contains(BOX_SELECTED_CLASS) !== isSelected) {
      el.classList.toggle(BOX_SELECTED_CLASS, isSelected);
      el.style.backgroundColor = isSelected ? css.selectedBg : '';
    }
  });
}
