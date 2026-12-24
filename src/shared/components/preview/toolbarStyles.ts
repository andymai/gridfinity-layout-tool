export const TOOLBAR_ON =
  'rounded-md bg-content/15 text-content ring-1 ring-inset ring-content-tertiary hover:bg-content/20 hover:text-content';
export const TOOLBAR_OFF = 'text-content-secondary hover:bg-surface-hover hover:text-content';

/**
 * For a fitted toolbar and its wrapper at the smallest form: it scrolls sideways when
 * even that is too wide. Only there, because the fit measures the other forms at full width.
 */
export const TOOLBAR_SCROLL = {
  wrapper: 'min-w-0',
  bar: 'overflow-x-auto [scrollbar-width:none] *:shrink-0',
} as const;
