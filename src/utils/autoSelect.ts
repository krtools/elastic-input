import { AutoSelectProp, DropdownOpenContext } from '../types';

/**
 * Whether the first suggestion is pre-highlighted for a dropdown update
 * (`dropdown.autoSelect`, §7.10). A value-navigation landing never is,
 * whatever the setting: Tab must keep moving to the next value.
 */
export function wantsHighlight(autoSelect: AutoSelectProp | undefined, ctx: DropdownOpenContext): boolean {
  if (ctx.source === 'valueNavigation') return false;
  if (typeof autoSelect === 'function') return autoSelect(ctx);
  const preset = autoSelect === true ? 'always' : autoSelect || 'partial';
  switch (preset) {
    case 'always': return true;
    case 'never': return false;
    case 'input': return ctx.trigger === 'input';
    default: return ctx.context.partial.length > 0;
  }
}
