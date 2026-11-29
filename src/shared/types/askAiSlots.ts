import type { ComponentType, ReactNode } from 'react';

/**
 * Ask AI parts that the shell hands each tool's page, because one feature
 * cannot import another. The page places them; the shell owns them.
 */
export interface AskAiSlots {
  /** The Ask AI toggle for the page's header: labelled, or an icon on a phone. */
  readonly AskAiButton?: ComponentType<{ readonly iconOnly?: boolean }>;
  /** Where the desktop dock sits: the right end of the page's main row, under its header. */
  readonly askAiDock?: ReactNode;
}
