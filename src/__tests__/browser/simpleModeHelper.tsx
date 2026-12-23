/**
 * Shared by the simple mode browser tests (SimpleMode*.browser.test.tsx): the
 * harness, key and click helpers, and reads of the boxes on screen.
 */
import { expect } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import * as React from 'react';
import { ElasticInput } from '../../components/ElasticInput';
import { ElasticInputAPI, ElasticInputProps, FieldConfig } from '../../types';
import { renderInto } from './renderHelper';
import { waitFor, pause, nextFrame, q, qa } from './helpers';

export const FIELDS: FieldConfig[] = [
  { name: 'status', type: 'string' },
  { name: 'name', type: 'string' },
  { name: 'a', type: 'string' },
  { name: 'b', type: 'string' },
];

export interface Harness {
  api: () => ElasticInputAPI;
  editorEl: HTMLElement;
  changes: string[];
  searches: string[];
  setProps: (p: Partial<ElasticInputProps>) => void;
}

/** The input between two buttons, in simple mode, with its value and selection set. */
export async function setup(value: string, selection: number | { start: number; end: number } | null, props: Partial<ElasticInputProps> = {}): Promise<Harness> {
  const handle: { api: ElasticInputAPI | null; setProps: (p: Partial<ElasticInputProps>) => void } = { api: null, setProps: () => {} };
  const changes: string[] = [];
  const searches: string[] = [];
  function Wrapper() {
    const [extra, setExtra] = React.useState<Partial<ElasticInputProps>>({});
    handle.setProps = p => setExtra(prev => ({ ...prev, ...p }));
    return React.createElement('div', { style: { width: 520, padding: 20 } },
      React.createElement('button', { id: 'before' }, 'before'),
      React.createElement(ElasticInput, {
        fields: FIELDS,
        mode: 'simple',
        dropdown: { open: 'manual' },
        defaultValue: value,
        onChange: (v: string) => { changes.push(v); },
        onSearch: (v: string) => { searches.push(v); },
        ...props,
        ...extra,
        inputRef: (a: ElasticInputAPI) => { handle.api = a; },
      } as ElasticInputProps),
      React.createElement('button', { id: 'after' }, 'after'),
    );
  }
  renderInto(React.createElement(Wrapper));
  const editorEl = q('.ei-editor')!;
  expect(await waitFor(() => handle.api?.getValue() === value)).toBe(true);
  if (selection !== null) {
    // Not a click: one past the last box would add the space to type after
    const sel = typeof selection === 'number' ? { start: selection, end: selection } : selection;
    handle.api!.setSelection(sel.start, sel.end);
    await nextFrame();
  }
  changes.length = 0;
  return { api: () => handle.api!, editorEl, changes, searches, setProps: p => handle.setProps(p) };
}

/** Presses keys, then waits a frame for what they set off, or `wait` ms when given. */
export const key = async (keys: string, wait?: number) => { await userEvent.keyboard(keys); await (wait === undefined ? nextFrame() : pause(wait)); };
export const sel = (h: Harness) => h.api().getSelection();
export const caret = (n: number) => ({ start: n, end: n });
export const boxTexts = () => qa('.ei-box').map(el => el.textContent);
export const selectedBox = () => q('.ei-box--selected')?.textContent ?? null;
export const activeBox = () => q('.ei-box--active')?.textContent ?? null;

/** A real click at a fraction of an element's first line box. */
export async function clickOn(editorEl: HTMLElement, el: Element, fx = 0.5, dx = 0) {
  const r = el.getClientRects()[0];
  const e = editorEl.getBoundingClientRect();
  await userEvent.click(editorEl, { position: { x: r.left + r.width * fx + dx - e.left, y: r.top + r.height / 2 - e.top } });
  await pause(80);
}

/** The colours painted at viewport points, read from a screenshot of the editor. */
export async function coloursAt(editorEl: HTMLElement, points: { x: number; y: number }[]): Promise<number[][]> {
  // Not saved, the screenshot comes back as the base64 string itself
  const shot = await page.screenshot({ element: editorEl, base64: true, save: false }) as string | { base64: string };
  const img = new Image();
  img.src = `data:image/png;base64,${typeof shot === 'string' ? shot : shot.base64}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const r = editorEl.getBoundingClientRect();
  const scale = img.width / r.width;
  return points.map(p => Array.from(ctx.getImageData(Math.round((p.x - r.left) * scale), Math.round((p.y - r.top) * scale), 1, 1).data.slice(0, 3)));
}
export const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 8);
