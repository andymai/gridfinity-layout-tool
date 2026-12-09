/**
 * The narrowest phones have no room for Redo beside Ask AI. Put PHONE_ACTIONS
 * on the row that holds both buttons, and REDO_GIVES_WAY on Redo. The rule
 * reads the DOM, so Redo stays where Ask AI does not show.
 */
export const PHONE_ACTIONS = 'group/actions';
export const REDO_GIVES_WAY = 'max-[359px]:group-has-[[data-ask-ai-button]]/actions:hidden';
