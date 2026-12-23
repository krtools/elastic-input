/**
 * mode="simple": the query as boxes. Taking a value from the list, and the list where the next filter is typed.
 * In comments `|` is the caret.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { ElasticInputProps, FieldConfig } from '../../types';
import { cleanup } from './renderHelper';
import { waitFor, pause, q, qa } from './helpers';
import { Harness, setup, key, sel, caret, boxTexts, activeBox, clickOn } from './simpleModeHelper';

afterEach(cleanup);

describe('simple mode: taking a suggestion', () => {
  const LISTED: FieldConfig[] = [
    { name: 'is_vip', type: 'boolean' },
    { name: 'age', type: 'number' },
    { name: 'created', type: 'date' },
    { name: 'a', type: 'string' },
  ];
  const rows = () => qa('.ei-dropdown-item');
  /** Opens the calendar on the first box's value and clicks a day of the month shown. */
  async function pickDay(h: Harness, day: number) {
    await clickOn(h.editorEl, qa('.ei-box__value')[0], 0.9);
    expect(await waitFor(() => q('.ei-datepicker') !== null)).toBe(true);
    const cell = qa('.ei-datepicker-days .ei-datepicker-day').find(b => b.textContent === String(day) && b.style.opacity === '')!;
    h.changes.length = 0;
    await page.elementLocator(cell).click();
    await pause(250);
  }
  const highlighted = () => (q('.ei-dropdown-item--selected')?.textContent ?? '').replace(/boolean$/, '') || null;

  /** `typed` is typed at `selection`, so the list is the live one for that caret. */
  async function listed(value: string, selection: number, typed: string, props: Partial<ElasticInputProps> = {}): Promise<Harness> {
    const h = await setup(value, selection, { fields: LISTED, dropdown: { open: 'always' }, ...props });
    await key(typed, 150);
    h.changes.length = 0;
    return h;
  }

  it('Tab takes a highlighted value and sends the caret to the end of the text, in one change', async () => {
    const h = await listed('is_vip:tr is_vip:false', 9, 'u'); // is_vip:tru| is_vip:false
    expect(highlighted()).toBe('true');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('is_vip:true is_vip:false ');
    expect(h.changes).toEqual(['is_vip:true is_vip:false ']);
    expect(sel(h)).toEqual(caret(25));
    expect(activeBox()).toBeNull();
    expect(document.activeElement).toBe(h.editorEl);
    expect(highlighted()).toBeNull(); // the list for the next filter, nothing in it highlighted
    await key('{Tab}', 150);
    expect(document.activeElement?.id).toBe('after');
  });

  it('Tab on a value already typed in full goes to the end too, changing nothing', async () => {
    const h = await listed('is_vip:tru is_vip:false ', 10, 'e'); // is_vip:true| is_vip:false
    expect(highlighted()).toBe('true');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('is_vip:true is_vip:false ');
    expect(h.changes).toEqual([]); // the text was there already: only the caret moved
    expect(sel(h)).toEqual(caret(25));
    expect(rows().length).toBeGreaterThan(0); // the list for the next filter
    expect(highlighted()).toBeNull();
    await key('x');
    expect(h.api().getValue()).toBe('is_vip:true is_vip:false x');
  });

  it('in the last box the caret ends after the space, as it did', async () => {
    const h = await listed('a:1 is_vip:tru', 14, 'e');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('a:1 is_vip:true ');
    expect(h.changes).toEqual(['a:1 is_vip:true ']);
    expect(sel(h)).toEqual(caret(16));
  });

  it('a value taken inside a group leaves the box as well', async () => {
    const h = await listed('is_vip:(tru OR false) a:1', 11, 'e'); // is_vip:(true| OR false) a:1
    expect(highlighted()).toBe('true');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('is_vip:(true OR false) a:1 ');
    expect(sel(h)).toEqual(caret(27));
    expect(boxTexts()).toEqual(['is_vip:(true OR false)', 'a:1']);
  });

  it('a click on a row does the same', async () => {
    const h = await listed('is_vip: a:1', 7, 'f'); // is_vip:f| a:1
    expect(highlighted()).toBe('false');
    await userEvent.click(rows()[0]);
    await pause(150);
    expect(h.api().getValue()).toBe('is_vip:false a:1 ');
    expect(h.changes).toEqual(['is_vip:false a:1 ']);
    expect(sel(h)).toEqual(caret(17));
    expect(document.activeElement).toBe(h.editorEl);
  });

  it('Enter takes it, goes to the end and submits, in one change', async () => {
    const h = await listed('is_vip:tru a:1', 10, 'e');
    await key('{Enter}', 200);
    expect(h.api().getValue()).toBe('is_vip:true a:1 ');
    expect(h.changes).toEqual(['is_vip:true a:1 ']);
    expect(h.searches).toEqual(['is_vip:true a:1 ']);
    expect(sel(h)).toEqual(caret(16));
  });

  it('Enter on a value already typed in full only moves the caret, submits, and leaves no list open', async () => {
    const h = await listed('is_vip:tru a:1 ', 10, 'e');
    expect(highlighted()).toBe('true');
    await key('{Enter}', 200);
    expect(h.changes).toEqual([]);
    expect(h.searches).toEqual(['is_vip:true a:1 ']);
    expect(sel(h)).toEqual(caret(16));
    expect(rows().length).toBe(0);
  });

  it('the box left loses the parens it no longer needs, and the list opens for the next filter', async () => {
    const h = await listed('is_vip:(tru) a:1', 11, 'e'); // is_vip:(true|) a:1
    expect(highlighted()).toBe('true');
    await key('{Tab}', 200);
    expect(h.api().getValue()).toBe('is_vip:true a:1 ');
    expect(sel(h)).toEqual(caret(16));
    expect(rows().length).toBeGreaterThan(0);
    expect(highlighted()).toBeNull();
  });

  it('a field name is taken where it is: the caret stays in its empty value', async () => {
    const h = await listed('a:1 ', 4, 'is_v');
    expect(highlighted()).toBe('is_vip');
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('a:1 is_vip:');
    expect(sel(h)).toEqual(caret(11));
  });

  it('a date picked from the calendar goes to the end of the text too, in one change', async () => {
    const h = await setup('created:2024-01-01 a:1', null, { fields: LISTED, dropdown: { open: 'always' } });
    await pickDay(h, 15);
    expect(h.api().getValue()).toBe('created:2024-01-15 a:1 ');
    expect(h.changes).toEqual(['created:2024-01-15 a:1 ']);
    expect(sel(h)).toEqual(caret(23));
    expect(activeBox()).toBeNull();
    expect(q('.ei-datepicker')).toBeNull();
    expect(document.activeElement).toBe(h.editorEl);
  });

  it('the same date picked over itself only moves the caret', async () => {
    const h = await setup('created:2024-01-15 a:1 ', null, { fields: LISTED, dropdown: { open: 'always' } });
    await pickDay(h, 15);
    expect(h.api().getValue()).toBe('created:2024-01-15 a:1 ');
    expect(h.changes).toEqual([]);
    expect(sel(h)).toEqual(caret(23));
    expect(q('.ei-datepicker')).toBeNull();
  });

  it('Shift+Tab takes nothing: what was typed stays, and it walks back', async () => {
    const h = await listed('a:1 is_vip:', 11, 't'); // a:1 is_vip:t|
    expect(highlighted()).toBe('true');
    await key('{Shift>}{Tab}{/Shift}', 150);
    expect(h.api().getValue()).toBe('a:1 is_vip:t');
    expect(sel(h)).toEqual({ start: 2, end: 3 });
    await key('{Shift>}{Tab}{/Shift}', 150);
    expect(document.activeElement?.id).toBe('before');
    expect(h.api().getValue()).toBe('a:1 is_vip:t');
  });

  describe('the list where the next filter is typed, with autoSelect: \'always\'', () => {
    const ALWAYS: Partial<ElasticInputProps> = { fields: LISTED, dropdown: { open: 'always', autoSelect: 'always' } };
    /** `is_vip:true a:1 |`, reached by Tab from the last box, with its list open. */
    async function atTheEnd(): Promise<Harness> {
      const h = await setup('is_vip:true a:1', 15, ALWAYS);
      await key('{Tab}', 150);
      expect(h.api().getValue()).toBe('is_vip:true a:1 ');
      expect(sel(h)).toEqual(caret(16));
      expect(rows().length).toBeGreaterThan(0);
      return h;
    }

    it('has no row highlighted after a value is taken, so Tab leaves and takes nothing', async () => {
      const h = await listed('is_vip:tr is_vip:false', 9, 'u', ALWAYS);
      expect(highlighted()).toBe('true');
      await key('{Tab}', 150);
      expect(h.api().getValue()).toBe('is_vip:true is_vip:false ');
      expect(rows().length).toBeGreaterThan(0);
      expect(highlighted()).toBeNull();
      await key('{Tab}', 150);
      expect(document.activeElement?.id).toBe('after');
      expect(h.api().getValue()).toBe('is_vip:true is_vip:false ');
    });

    it('has none after Tab from the last box, and Enter searches the text as it is', async () => {
      const h = await atTheEnd();
      expect(highlighted()).toBeNull();
      await key('{Enter}', 150);
      expect(h.searches).toEqual(['is_vip:true a:1 ']);
      expect(h.api().getValue()).toBe('is_vip:true a:1 ');
    });

    it('a row highlighted with Down is still taken by Tab', async () => {
      const h = await atTheEnd();
      await key('{ArrowDown}');
      expect(highlighted()).toMatch(/^AND/);
      await key('{Tab}', 150);
      expect(h.api().getValue()).toBe('is_vip:true a:1 AND ');
      expect(document.activeElement).toBe(h.editorEl);
    });

    it('typing there highlights as the setting says', async () => {
      await atTheEnd();
      await key('is_v', 150);
      expect(highlighted()).toBe('is_vip');
    });

    it('an empty input has none either: Tab goes through it', async () => {
      const h = await setup('', null, ALWAYS);
      q('#before')!.focus();
      await key('{Tab}', 200);
      expect(document.activeElement).toBe(h.editorEl);
      expect(rows().length).toBeGreaterThan(0);
      expect(highlighted()).toBeNull();
      await key('{Tab}', 150);
      expect(document.activeElement?.id).toBe('after');
      expect(h.api().getValue()).toBe('');
    });

    it('the editor keeps its highlight there', async () => {
      await setup('is_vip:true a:1', 15, { ...ALWAYS, mode: 'editor' });
      await key(' ', 150);
      expect(rows().length).toBeGreaterThan(0);
      expect(highlighted()).not.toBeNull();
    });
  });

  it('Tab on a hint walks on to the next box', async () => {
    const h = await listed('age:4 a:1', 5, '2'); // age:42| a:1
    expect(q('.ei-dropdown-item--hint')).not.toBeNull();
    await key('{Tab}', 150);
    expect(h.api().getValue()).toBe('age:42 a:1');
    expect(sel(h)).toEqual({ start: 9, end: 10 });
    expect(h.changes).toEqual([]);
  });
});
