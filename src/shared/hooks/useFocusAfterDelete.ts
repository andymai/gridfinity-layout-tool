import { useCallback, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

/**
 * Keeps the focus in a dialog when a delete takes away the row that has it.
 *
 * When the item is gone and the focus fell to the page body, the hook focuses the
 * `role="option"` at `focusedIndex`, or the last one when the list is shorter. With no option
 * left, it focuses the first enabled button of the dialog. Moving the focus is its only side
 * effect, and it has nothing to clean up.
 *
 * @param listRef - An element around the options, inside a `role="dialog"` element.
 * @param items - The listed items. The hook waits until the deleted id is not in them.
 * @param focusedIndex - The index, among the options on the screen, of the row that had the focus.
 * @returns A stable `(deletedId) => void`. Call it before the item leaves `items`, or in the
 *   same update. A second call before then replaces the first.
 */
export function useFocusAfterDelete<Id extends string>(
  listRef: RefObject<HTMLElement | null>,
  items: readonly { readonly id: Id }[],
  focusedIndex: number
): (deletedId: Id) => void {
  const deletedRef = useRef<Id | null>(null);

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
