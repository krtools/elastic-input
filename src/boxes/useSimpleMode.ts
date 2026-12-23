import * as React from 'react';
import { ASTNode } from '../parser/ast';
import { countOffsetTo, getSelectionCharRange, offsetAtPoint, setSelectionCharRange } from '../utils/cursorUtils';
import { redundantParenCuts } from '../utils/stripRedundantParens';
import { Box, collectBoxes, isFramed, openBox } from './collectBoxes';
import { ensureStyle } from '../utils/domUtils';
import { BOX_CLASS, BOX_REMOVE_CLASS, BOX_RULES, BoxCss, syncBoxMarks } from './boxHtml';
import { BoxAction, BoxKeyState, boxKeyAction, commitAction, endOfText, typeOver, typingEnd } from './boxKeys';
import { applyCuts, modeSwitchText, searchText, shiftThrough } from './normalise';
import { Sel, boxOfSelection, coversAll, removeRange, snapSelection, widenSelection } from './snap';
import type { BoxesConfig, ElasticInputProps } from '../types';

/**
 * Simple mode's wiring: everything ElasticInput needs from the boxes beyond
 * rendering them. The editor runs underneath unchanged; this steps in where
 * the caret or selection meets a frame, a boundary or more than one box.
 */

export interface SimpleModeDeps {
  /** The box CSS; null when the mode is off. */
  css: BoxCss | null;
  editorRef: React.RefObject<HTMLDivElement | null>;
  getText: () => string;
  getAst: () => ASTNode | null;
  isComposing: () => boolean;
  /** True while the editor holds input that has not been processed yet. */
  hasUnprocessedInput: () => boolean;
  /** Replaces the text as one undo entry, caret at `caret`. `typing`: refresh the suggestions as for a keystroke; otherwise `then` runs a frame later. */
  applyEdit: (value: string, caret: number, typing: boolean, then?: () => void) => void;
  /** Replaces a text rewritten as a whole. A blurred editor gets no caret. */
  replaceText: (value: string, caret: number) => void;
  closeList: () => void;
  /** The selection was moved by a box rule: `'landing'` a Tab stop, `'edit'` the caret after an edit, `'click'` a press released with no click event to follow. */
  onSelection: (start: number, end: number, how: 'move' | 'landing' | 'edit' | 'click') => void;
  /** The `onSearch` prop. */
  onSearch?: ElasticInputProps['onSearch'];
  /** The `boxes` prop. */
  config?: BoxesConfig;
}

/** The caret a rewrite of the whole text carries along: 0 when the editor is not focused. */
function caretIn(editor: HTMLElement | null): number {
  return editor && document.activeElement === editor ? getSelectionCharRange(editor).start : 0;
}

/** The end of the selection that moves: where the pointer was released, or what Shift+Arrow extends. */
function focusOffset(editor: HTMLElement, fallback: number): number {
  const dom = window.getSelection();
  return dom && dom.focusNode ? countOffsetTo(editor, dom.focusNode, dom.focusOffset) : fallback;
}

export function useSimpleMode(deps: SimpleModeDeps) {
  const d = React.useRef(deps);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref pattern: the handlers below stay stable and read the current callbacks
  d.current = deps;
  const enabled = deps.css !== null;

  /** The box selected as a whole, by its start offset. */
  const selectedRef = React.useRef<number | null>(null);
  /** The box the caret is in, with its text when the caret entered: an edited box is normalised on leaving. */
  const activeRef = React.useRef<{ start: number; text: string } | null>(null);
  const pointerDownRef = React.useRef(false);
  /** A press that began in the editor, and whether its click has come. */
  const pressRef = React.useRef<{ clicked: boolean } | null>(null);
  /** The selection a key rule made, on its text: not snapped while it stands (everything selected in a one-box input is not that box's value). */
  const keptRef = React.useRef<(Sel & { text: string }) | null>(null);

  const boxesNow = React.useCallback((): Box[] => collectBoxes(d.current.getAst(), d.current.getText()), []);

  /**
   * After any change of selection: snap it out of frames, drop a stale box
   * selection, normalise the box the caret has left, and update the marks.
   * `'release'`, the pointer let go: a selection across boxes also grows to
   * whole boxes, which is what a key would act on. Returns the selection as it
   * ends up.
   */
  const settle = React.useCallback((snap: boolean | 'release' = true): Sel | null => {
    const editor = d.current.editorRef.current;
    const css = d.current.css;
    if (!editor || !css) return null;
    let sel: Sel = getSelectionCharRange(editor);
    let boxes = boxesNow();
    const kept = keptRef.current;
    if (kept && (kept.start !== sel.start || kept.end !== sel.end || kept.text !== d.current.getText())) keptRef.current = null;
    // Everything selected, other than by a press (the browser's Select all, the API), is not one box's value
    const all = snap === true && coversAll(d.current.getText(), sel.start, sel.end);
    if (snap && !keptRef.current && !all) {
      let to = snapSelection(boxes, d.current.getText(), sel.start, sel.end);
      if (snap === 'release' && to.start !== to.end) to = widenSelection(boxes, to.start, to.end);
      if (to.start !== sel.start || to.end !== sel.end) {
        // The moving end stays the moving end, so Shift+Arrow goes on from it
        const backward = sel.start !== sel.end && focusOffset(editor, sel.end) === sel.start;
        sel = to;
        setSelectionCharRange(editor, sel.start, sel.end, backward);
      }
    }
    const selected = boxes.find(b => b.start === selectedRef.current);
    if (!selected || selected.value.start !== sel.start || selected.value.end !== sel.end) selectedRef.current = null;

    let active = boxOfSelection(boxes, sel.start, sel.end);
    const was = activeRef.current;
    if (was && was.start !== active?.start) {
      // Left a box. If it was edited, strip the parens it no longer needs.
      const text = d.current.getText();
      const left = boxes.find(b => b.start === was.start);
      const cuts = left && text.slice(left.start, left.end) !== was.text
        ? redundantParenCuts(text).filter(([s, e]) => s >= left.start && e <= left.end)
        : [];
      if (cuts.length > 0) {
        sel = { start: shiftThrough(cuts, sel.start), end: shiftThrough(cuts, sel.end) };
        const selectedStart = selectedRef.current === null ? null : shiftThrough(cuts, selectedRef.current);
        activeRef.current = null;
        d.current.applyEdit(applyCuts(text, cuts), sel.start, false);
        if (sel.end !== sel.start) setSelectionCharRange(editor, sel.start, sel.end);
        selectedRef.current = selectedStart;
        boxes = boxesNow();
        active = boxOfSelection(boxes, sel.start, sel.end);
      }
    }
    if (!was || was.start !== active?.start) {
      activeRef.current = active ? { start: active.start, text: d.current.getText().slice(active.start, active.end) } : null;
    }
    // A box selected as a whole is never the open one: it shows its × and the pill
    const open = selectedRef.current === null ? openBox(boxes, d.current.getText(), sel.start, sel.end) : null;
    syncBoxMarks(editor, css, active ? active.start : null, selectedRef.current, open ? open.start : null);
    return sel;
  }, [boxesNow]);

  const run = React.useCallback((action: BoxAction, e?: { preventDefault: () => void }): void => {
    const editor = d.current.editorRef.current;
    if (!editor) return;
    e?.preventDefault();
    if (action.type === 'block') return;
    if (action.type === 'edit') {
      selectedRef.current = null;
      d.current.applyEdit(action.value, action.start, action.typed || action.value.length > d.current.getText().length);
      // A removal can leave the caret at the start of the box that followed
      const at = settle();
      if (at && at.start !== action.start) d.current.onSelection(at.start, at.end, 'edit');
      return;
    }
    setSelectionCharRange(editor, action.start, action.end, action.backward);
    selectedRef.current = action.box ? action.box.start : null;
    keptRef.current = action.start === action.end ? null : { start: action.start, end: action.end, text: d.current.getText() };
    const sel = settle(false) ?? action;
    d.current.onSelection(sel.start, sel.end, action.landing ? 'landing' : 'move');
  }, [settle]);

  /** What the key rules go by, as things stand. Null when the mode is off or a composition is on. */
  const keyState = React.useCallback((): BoxKeyState | null => {
    const editor = d.current.editorRef.current;
    if (!editor || !d.current.css || d.current.isComposing()) return null;
    const sel = getSelectionCharRange(editor);
    const boxes = boxesNow();
    return {
      boxes, text: d.current.getText(), start: sel.start, end: sel.end, focus: focusOffset(editor, sel.end),
      selectedBox: boxes.find(b => b.start === selectedRef.current) ?? null,
      tabOnText: d.current.config?.tabOnText,
    };
  }, [boxesNow]);

  /**
   * A key in the editor. `keys` limits which keys this call may take. True
   * when the key was handled here.
   */
  const keyDown = React.useCallback((e: React.KeyboardEvent, keys: 'tab' | 'homeEnd' | 'other'): boolean => {
    const group = e.key === 'Tab' ? 'tab' : e.key === 'Home' || e.key === 'End' ? 'homeEnd' : 'other';
    if (group !== keys) return false;
    const state = keyState();
    const action = state && boxKeyAction({ key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey }, state);
    if (!action) return false;
    run(action, e);
    return true;
  }, [keyState, run]);

  /**
   * Enter, about to submit: the caret goes to the end of the text, leaving
   * what it was in as a box. No suggestions open for it. True when it moved.
   */
  const commit = React.useCallback((): boolean => {
    const editor = d.current.editorRef.current;
    if (!editor || !d.current.css || document.activeElement !== editor) return false;
    const sel = getSelectionCharRange(editor);
    const action = commitAction(d.current.getText(), sel.start, sel.end);
    if (!action || action.type === 'block') return false;
    selectedRef.current = null;
    if (action.type === 'edit') d.current.applyEdit(action.value, action.start, false);
    else setSelectionCharRange(editor, action.start, action.end);
    // Leaving an edited box strips its redundant parens, which moves the end
    const at = settle() ?? action;
    d.current.onSelection(at.start, at.end, 'edit');
    return true;
  }, [settle]);

  /**
   * A value taken from the list or the calendar is done with: the same edit
   * sends the caret to the end of `text`, where the next filter is typed.
   * `then` gets the text and the caret once they have settled (the box left
   * may lose its parens). False when the mode is off.
   */
  const accept = React.useCallback((text: string, then: (value: string, caret: number) => void): boolean => {
    if (!d.current.css) return false;
    const settled = () => { const value = d.current.getText(); then(value, value.length); };
    const end = typingEnd(text);
    if (end.value === d.current.getText() && commit()) {
      // The text is already what the accept leaves: only the caret moved
      d.current.closeList();
      settled();
    } else {
      d.current.applyEdit(end.value, end.caret, false, settled);
      // The box left is normalised now, not at the next selection event
      if (document.activeElement === d.current.editorRef.current) settle();
    }
    return true;
  }, [commit, settle]);

  /**
   * `onSearch` in simple mode: the query goes out without the boxes that were
   * never given a value and with its redundant parens stripped, and the editor
   * takes the same text, so getValue() is what onSearch received. Enter first
   * sends the caret to the end of the text (`commit`).
   */
  const search = deps.onSearch;
  const onSearch = React.useMemo<ElasticInputProps['onSearch']>(() => {
    if (!search || !enabled) return search;
    return (query, ast, event) => {
      if (query !== d.current.getText()) { search(query, ast, event); return; }
      const committed = !!event && 'key' in event && event.key === 'Enter' && commit();
      const n = searchText(d.current.getText(), caretIn(d.current.editorRef.current), boxesNow());
      if (n) d.current.replaceText(n.value, n.offset);
      if (committed || n) search(d.current.getText(), d.current.getAst(), event);
      else search(query, ast, event);
    };
  }, [search, enabled, commit, boxesNow]);

  /**
   * A press in the editor. On a box's × the caret stays where it is (the click
   * removes the box); a triple-click on a box selects its value region. True
   * when the press was handled here.
   */
  const mouseDown = React.useCallback((e: React.MouseEvent): boolean => {
    const editor = d.current.editorRef.current;
    if (!editor || !d.current.css) return false;
    if ((e.target as Element).closest?.('.' + BOX_REMOVE_CLASS)) {
      e.preventDefault();
      return true;
    }
    if (e.detail !== 3) return false;
    const at = offsetAtPoint(editor, e.clientX, e.clientY);
    const box = at === null ? undefined : boxesNow().find(b => at >= b.start && at <= b.end);
    if (!box) return false;
    e.preventDefault();
    editor.focus();
    setSelectionCharRange(editor, box.value.start, box.value.end);
    return true;
  }, [boxesNow]);

  /**
   * The pointer released at (`x`, `y`) after a press in the editor: past the
   * end of the last box the caret goes to the end of the text; anywhere else
   * the caret or selection is snapped, and one across boxes grows to whole
   * boxes. True when it went to the end of the text.
   */
  const released = React.useCallback((x: number, y: number): boolean => {
    const editor = d.current.editorRef.current;
    if (!editor || !d.current.css) return false;
    const text = d.current.getText();
    const sel = getSelectionCharRange(editor);
    if (sel.start === sel.end && sel.start === text.length && !/\s$/.test(text)) {
      // To the right of or below the last box: the place to type the next filter
      const boxes = boxesNow();
      const last = boxes[boxes.length - 1];
      const rects = last && last.end === text.length && isFramed(last)
        ? editor.querySelector(`.${BOX_CLASS}[data-box-start="${last.start}"]`)?.getClientRects()
        : undefined;
      const rect = rects && rects[rects.length - 1];
      if (rect && (x > rect.right + 4 || y > rect.bottom)) {
        run(endOfText(text));
        return true;
      }
    }
    settle('release');
    return false;
  }, [boxesNow, run, settle]);

  /**
   * A click in the editor: on a × it removes the box; anywhere else it is the
   * release of a press. True when the click was fully handled here.
   */
  const click = React.useCallback((e: React.MouseEvent): boolean => {
    const editor = d.current.editorRef.current;
    if (!editor || !d.current.css) return false;
    if (pressRef.current) pressRef.current.clicked = true;
    const text = d.current.getText();
    const badge = (e.target as Element).closest?.('.' + BOX_REMOVE_CLASS);
    if (badge) {
      const start = Number(badge.closest<HTMLElement>('.' + BOX_CLASS)?.dataset.boxStart);
      const boxes = collectBoxes(d.current.getAst(), text);
      const box = boxes.find(b => b.start === start);
      if (box) {
        const r = removeRange(text, boxes, box.start, box.end);
        run({ type: 'edit', value: r.value, start: r.offset, end: r.offset });
      }
      return true;
    }
    return released(e.clientX, e.clientY);
  }, [run, released]);

  /**
   * Cut and paste on a selection that spans boxes act on whole boxes, as
   * deletion and typing do: it is grown before the copy or the insertion.
   * With `remove`, the cut's deletion: the boxes go as Backspace takes them.
   * False when the selection lies in one value, and is left to the editor.
   */
  const widen = React.useCallback((remove = false): boolean => {
    const editor = d.current.editorRef.current;
    if (!editor || !d.current.css) return false;
    const sel = getSelectionCharRange(editor);
    const boxes = boxesNow();
    if (sel.start === sel.end || boxOfSelection(boxes, sel.start, sel.end)) return false;
    const w = widenSelection(boxes, sel.start, sel.end);
    if (remove) {
      const r = removeRange(d.current.getText(), boxes, w.start, w.end);
      run({ type: 'edit', value: r.value, start: r.offset, end: r.offset });
    } else if (w.start !== sel.start || w.end !== sel.end) {
      setSelectionCharRange(editor, w.start, w.end);
    }
    return true;
  }, [boxesNow, run]);

  /** Focus arriving by Tab selects the first box's value; by Shift+Tab or `api.focus()` the caret goes to the end. */
  const focusLanding = React.useCallback((how: 'tab' | 'end'): void => {
    const editor = d.current.editorRef.current;
    if (!editor || !d.current.css) return;
    const text = d.current.getText();
    const first = how === 'tab' ? collectBoxes(d.current.getAst(), text)[0] : undefined;
    if (first) setSelectionCharRange(editor, first.value.start, first.value.end);
    else setSelectionCharRange(editor, text.length, text.length);
    settle();
  }, [settle]);

  // Snap as the selection moves (arrow keys), and when the pointer is released
  React.useEffect(() => {
    if (!enabled) return;
    ensureStyle('elastic-input-boxes', BOX_RULES);
    let timer = 0;
    const onSelectionChange = () => {
      const editor = d.current.editorRef.current;
      if (!editor || document.activeElement !== editor || pointerDownRef.current || d.current.isComposing()) return;
      settle();
    };
    const down = (e: PointerEvent) => {
      pointerDownRef.current = true;
      keptRef.current = null;
      const editor = d.current.editorRef.current;
      const target = e.target instanceof Element ? e.target : null;
      // The primary button only, and a press on a × moves no caret
      pressRef.current = e.button === 0 && editor && target && editor.contains(target) && !target.closest('.' + BOX_REMOVE_CLASS) ? { clicked: false } : null;
    };
    const cancel = () => {
      pointerDownRef.current = false;
      const press = pressRef.current;
      pressRef.current = null;
      if (!press) return;
      // A long press on a touch screen ends here, with no release and no click,
      // and has selected a word by then: a label's, when it was on a label
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const editor = d.current.editorRef.current;
        if (!editor || document.activeElement !== editor || d.current.isComposing()) return;
        const was = getSelectionCharRange(editor);
        const sel = settle();
        if (sel && (sel.start !== was.start || sel.end !== was.end)) d.current.onSelection(sel.start, sel.end, 'click');
      }, 0);
    };
    // An on-screen keyboard names no key in its keydown (`Unidentified`), so the
    // rules for a typed character and for deletion are applied from here, where
    // the browser says what is about to happen and can be stopped. A hardware
    // key that a rule took at keydown never gets this far.
    const beforeInput = (e: InputEvent) => {
      const state = e.cancelable && !e.isComposing ? keyState() : null;
      if (!state) return;
      const data = e.inputType === 'insertText' ? e.data ?? '' : '';
      const action = data.length > 1 ? typeOver(state, data) // a word from the keyboard's own suggestions
        : data ? boxKeyAction({ key: data }, state)
        : e.inputType === 'deleteContentBackward' ? boxKeyAction({ key: 'Backspace' }, state)
        : e.inputType === 'deleteContentForward' ? boxKeyAction({ key: 'Delete' }, state)
        : null;
      if (action) run(action, e);
    };
    const input = d.current.editorRef.current;
    input?.addEventListener('beforeinput', beforeInput);
    const up = (e: PointerEvent) => {
      pointerDownRef.current = false;
      const press = pressRef.current;
      if (!press) return;
      // The release is not left to the click: none comes when the press ends
      // outside the editor, or when the content was rebuilt under it, as it is
      // a frame after the press that gave the editor focus. Once the browser
      // has finished with the release, and the click, if any, has been handled.
      const { clientX, clientY } = e;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const editor = d.current.editorRef.current;
        if (pressRef.current === press) pressRef.current = null;
        if (press.clicked || !editor || document.activeElement !== editor || d.current.isComposing()) return;
        if (released(clientX, clientY)) return;
        const sel = getSelectionCharRange(editor);
        d.current.onSelection(sel.start, sel.end, 'click');
      }, 0);
    };
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', cancel, true);
    return () => {
      window.clearTimeout(timer);
      input?.removeEventListener('beforeinput', beforeInput);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', cancel, true);
      selectedRef.current = null;
      activeRef.current = null;
      pressRef.current = null;
      keptRef.current = null;
    };
  }, [enabled, settle, released, keyState, run]);

  // A change of mode rewrites the text: leaving simple mode strips the redundant
  // parens, and `boxes.toSimple` / `boxes.toEditor` translate between the two
  const wasEnabled = React.useRef(enabled);
  React.useEffect(() => {
    const was = wasEnabled.current;
    wasEnabled.current = enabled;
    if (was === enabled || d.current.hasUnprocessedInput()) return;
    const n = modeSwitchText(d.current.getText(), caretIn(d.current.editorRef.current), enabled, d.current.config);
    if (n) d.current.replaceText(n.value, n.offset);
  }, [enabled]);

  return { enabled, keyDown, mouseDown, click, focusLanding, accept, onSearch, widen };
}
