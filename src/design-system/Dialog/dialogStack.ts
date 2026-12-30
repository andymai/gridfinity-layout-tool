import { useLayoutEffect, useSyncExternalStore, type RefObject } from 'react';

interface StackEntry {
  readonly id: string;
  /** Takes the keys pressed while nothing has the focus. */
  readonly content: HTMLElement | null;
}

const dialogStack: StackEntry[] = [];
const dialogStackListeners = new Set<() => void>();

function emitDialogStackChange() {
  dialogStackListeners.forEach((listener) => listener());
}

const stackIndex = (id: string): number => dialogStack.findIndex((entry) => entry.id === id);

/**
 * Registers a dialog as the new topmost entry of the module-level stack.
 * Exposed so non-Dialog overlays (e.g. BottomSheet) can participate.
 */
export function registerDialog(id: string, content: HTMLElement | null = null): void {
  if (!dialogStack.some((entry) => entry.id === id)) {
    dialogStack.push({ id, content });
    emitDialogStackChange();
  }
}

/**
 * Removes a dialog from the module-level stack.
 */
export function unregisterDialog(id: string): void {
  const index = stackIndex(id);
  if (index !== -1) {
    dialogStack.splice(index, 1);
    emitDialogStackChange();
  }
}

/**
 * Whether the given dialog is the topmost open dialog.
 */
export function isTopmostDialog(id: string): boolean {
  return dialogStack.at(-1)?.id === id;
}

/** Whether any dialog is open. */
export function isDialogOpen(): boolean {
  return dialogStack.length > 0;
}

export function isTopmostContent(content: HTMLElement): boolean {
  return dialogStack.at(-1)?.content === content;
}

export const DIALOG_MESSAGES = '[data-dialog-messages]';

export function isInMessages(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLElement && target.closest(DIALOG_MESSAGES) !== null;
}

function giveStrayKeyToDialog(e: KeyboardEvent): void {
  const content = dialogStack.at(-1)?.content;
  const isLost = e.target === document.body;
  if (!content || !(isLost || isInMessages(e.target))) return;
  e.stopImmediatePropagation();
  if (isLost) content.focus();
  if (!content.dispatchEvent(new KeyboardEvent(e.type, e))) e.preventDefault();
}

// On import, to run before the capture listeners that components add to the window.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', giveStrayKeyToDialog, true);
}

function subscribeToDialogStack(listener: () => void): () => void {
  dialogStackListeners.add(listener);
  return () => dialogStackListeners.delete(listener);
}

/**
 * Registers in the dialog stack while `active`, and returns the live stack
 * position. `depth` drives z-index layering; `isTopmost` gates Escape and
 * focus-trap behavior so nested dialogs don't fight over keyboard input.
 * `contentRef` gets the keys that are pressed while nothing has the focus.
 */
export function useDialogStack(
  id: string,
  active: boolean,
  contentRef?: RefObject<HTMLElement | null>
): { depth: number; isTopmost: boolean } {
  // useLayoutEffect so depth/isTopmost are correct on first paint when
  // multiple dialogs mount open together.
  useLayoutEffect(() => {
    if (!active) return;
    registerDialog(id, contentRef?.current);
    return () => unregisterDialog(id);
  }, [id, active, contentRef]);

  const index = useSyncExternalStore(subscribeToDialogStack, () => stackIndex(id));
  const stackSize = useSyncExternalStore(subscribeToDialogStack, () => dialogStack.length);

  return {
    depth: index === -1 ? 0 : index,
    isTopmost: index !== -1 && index === stackSize - 1,
  };
}
