import * as React from 'react';
import { getSelectionCharRange, setSelectionCharRange, watchSelectionSets } from './cursorUtils';

interface Remembered { start: number; end: number; value: string }

/** Whether the page's selection lies inside `editor`. */
function selectionIn(editor: HTMLElement): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  return editor.contains(range.startContainer) && editor.contains(range.endContainer);
}

/**
 * The editor's last selection, for the engine that drops it.
 *
 * Chromium and Firefox keep the selection of a contentEditable that loses the
 * focus, and a focus by script or keyboard returns to it. WebKit clears it
 * before the blur event and starts such a focus at offset 0. Remembering it
 * here lets the editor read and refocus the same in all three. Where the
 * browser still has the selection, nothing here acts.
 */
export function useSelectionMemory(editorRef: React.RefObject<HTMLElement | null>, valueRef: React.RefObject<string>) {
  /** The last selection the editor had, with the text it was made in. */
  const memory = React.useRef<Remembered | null>(null);
  const pressed = React.useRef(false);

  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const remember = (start: number, end: number) => {
      memory.current = { start, end, value: valueRef.current ?? '' };
    };
    // What the component sets itself is known at once: a blur can follow in the same task
    watchSelectionSets(editor, remember);
    // What the user does is read back. selectionchange comes a task later; by
    // then a blurred WebKit editor has no selection, and the last one stays.
    const read = () => {
      if (document.activeElement !== editor || !selectionIn(editor)) return;
      const sel = getSelectionCharRange(editor);
      remember(sel.start, sel.end);
    };
    document.addEventListener('selectionchange', read);
    // Before the page's own key and mouse handlers, which may move the focus
    document.addEventListener('keyup', read, true);
    document.addEventListener('mouseup', read, true);
    return () => {
      watchSelectionSets(editor, null);
      document.removeEventListener('selectionchange', read);
      document.removeEventListener('keyup', read, true);
      document.removeEventListener('mouseup', read, true);
    };
  }, [editorRef, valueRef]);

  return React.useMemo(() => {
    /** The remembered selection, while the text is the one it was made in. */
    const recall = (): { start: number; end: number } | null => {
      const m = memory.current;
      return m && m.value === valueRef.current ? { start: m.start, end: m.end } : null;
    };
    return {
      recall,
      /** A press in the component: the focus it brings takes its caret from the pointer. */
      press: (): void => {
        pressed.current = true;
        setTimeout(() => { pressed.current = false; }, 0);
      },
      /** The editor has gained the focus: puts back a selection the browser dropped. */
      restore: (): void => {
        const editor = editorRef.current;
        const m = recall();
        if (!editor || !m || pressed.current || selectionIn(editor)) return;
        setSelectionCharRange(editor, m.start, m.end);
      },
    };
  }, [editorRef, valueRef]);
}
