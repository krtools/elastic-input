import { describe, it, expect } from 'vitest';
import { wantsHighlight } from '../utils/autoSelect';
import { DropdownOpenContext } from '../types';

/**
 * dropdown.autoSelect decides whether the first suggestion is pre-highlighted
 * for a dropdown update (§7.10). A value-navigation landing never is.
 */

function ctx(over: Partial<DropdownOpenContext> & { partial?: string } = {}): DropdownOpenContext {
  const { partial = '', ...rest } = over;
  return {
    trigger: 'input',
    source: 'typing',
    context: { type: 'FIELD_VALUE', partial, fieldName: 'status' },
    tokens: [],
    suggestions: [],
    isOpen: false,
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    ...rest,
  };
}

describe('wantsHighlight', () => {
  it("'partial' (the default, alias false) highlights only once a partial has been typed", () => {
    for (const setting of [undefined, false, 'partial'] as const) {
      expect(wantsHighlight(setting, ctx({ partial: 'a' }))).toBe(true);
      expect(wantsHighlight(setting, ctx({ partial: '' }))).toBe(false);
      // A caret move onto a token has a partial too
      expect(wantsHighlight(setting, ctx({ partial: 'a', trigger: 'navigation', source: 'click' }))).toBe(true);
    }
  });

  it("'always' (alias true) highlights whatever the partial or cause", () => {
    for (const setting of [true, 'always'] as const) {
      expect(wantsHighlight(setting, ctx({ partial: '' }))).toBe(true);
      expect(wantsHighlight(setting, ctx({ partial: '', trigger: 'navigation', source: 'focus' }))).toBe(true);
      expect(wantsHighlight(setting, ctx({ partial: '', trigger: 'ctrlSpace', source: 'ctrlSpace' }))).toBe(true);
    }
  });

  it("'input' highlights only when typing caused the update", () => {
    expect(wantsHighlight('input', ctx({ partial: '' }))).toBe(true);
    expect(wantsHighlight('input', ctx({ partial: 'a', trigger: 'navigation', source: 'click' }))).toBe(false);
    expect(wantsHighlight('input', ctx({ partial: 'a', trigger: 'navigation', source: 'arrowKeys' }))).toBe(false);
    expect(wantsHighlight('input', ctx({ partial: '', trigger: 'ctrlSpace', source: 'ctrlSpace' }))).toBe(false);
  });

  it("'never' never highlights", () => {
    expect(wantsHighlight('never', ctx({ partial: 'a' }))).toBe(false);
    expect(wantsHighlight('never', ctx({ partial: '', trigger: 'ctrlSpace', source: 'api' }))).toBe(false);
  });

  it('a callback decides from the context', () => {
    const onlyClicks = (c: DropdownOpenContext) => c.source === 'click';
    expect(wantsHighlight(onlyClicks, ctx({ trigger: 'navigation', source: 'click' }))).toBe(true);
    expect(wantsHighlight(onlyClicks, ctx({ partial: 'a' }))).toBe(false);
  });

  it('a value-navigation landing never pre-highlights, whatever the setting', () => {
    const landing = ctx({ partial: '', trigger: 'navigation', source: 'valueNavigation' });
    for (const setting of [true, 'always', 'input', 'partial', () => true] as const) {
      expect(wantsHighlight(setting, landing)).toBe(false);
    }
  });
});
