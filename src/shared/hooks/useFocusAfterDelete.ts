import { useCallback, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

/**
 * Keeps the focus in a dialog when a delete takes away the row that has it.
 *
 * Call the returned function with the id of the deleted item, before or after it leaves
 * `items`. When the item is gone and the focus fell to the page body, the hook focuses the
 * `role="option"` at `focusedIndex` in `listRef`, or the last one when the list is shorter.
 * With no option left, it focuses the first button of the dialog. It changes no other state.
 */
export function useFocusAfterDelete(
  listRef: RefObject<HTMLElement | null>,
  items: readonly { readonly id: string }[],
  focusedIndex: number
): (deletedId: string) => void {
  const deletedRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    const deletedId = deletedRef.current;
    if (deletedId === null || items.some(({ id }) => id === deletedId)) return;
    deletedRef.current = null;
    const list = listRef.current;
    if (!list || document.activeElement !== document.body) return;
    const rows = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]'));
    const target =
      rows.at(Math.min(focusedIndex, rows.length - 1)) ??
      list.closest('[role="dialog"]')?.querySelector<HTMLElement>('button:not([disabled])');
    target?.focus();
  }, [listRef, items, focusedIndex]);

  return useCallback((deletedId) => {
    deletedRef.current = deletedId;
  }, []);
}
