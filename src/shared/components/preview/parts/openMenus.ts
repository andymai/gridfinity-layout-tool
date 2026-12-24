import { useEffect } from 'react';
import { useLatestRef } from '@/shared/hooks/useLatestRef';

const POPOVER = '[data-popover]';

const popovers = (): readonly HTMLElement[] => [...document.querySelectorAll<HTMLElement>(POPOVER)];

/**
 * Where a popover ends up, by its own style. While it opens, its bounds are
 * smaller, and with reduced motion its offsets are a frame behind.
 */
const settledBox = ({ style, offsetWidth, offsetHeight }: HTMLElement): DOMRect =>
  new DOMRect(parseFloat(style.left), parseFloat(style.top), offsetWidth, offsetHeight);

/** The open menus of the view's bars. They stand at the end of the page, over the view. */
export const openMenuBoxes = (): readonly DOMRect[] =>
  popovers()
    .filter((el) => el.querySelector('[data-at-right]'))
    .map(settledBox);

/** Calls `onChange` when a popover opens, moves, has another size or closes. */
export function useOpenMenus(onChange: () => void): void {
  const change = useLatestRef(onChange);
  useEffect(() => {
    const tell = (): void => change.current();
    const sizes = new ResizeObserver(tell);
    const popoversIn = (nodes: Iterable<Node>): readonly HTMLElement[] =>
      [...nodes].filter(
        (node): node is HTMLElement => node instanceof HTMLElement && node.matches(POPOVER)
      );
    const watch = (nodes: Iterable<Node>): void => {
      for (const popover of popoversIn(nodes)) {
        sizes.observe(popover);
        // A popover opens in the corner of the page, and moves to its button after that.
        page.observe(popover, { attributes: true, attributeFilter: ['style'] });
      }
    };
    const page = new MutationObserver((changes) => {
      for (const { addedNodes, removedNodes } of changes) {
        watch(addedNodes);
        for (const popover of popoversIn(removedNodes)) sizes.unobserve(popover);
      }
      if (
        changes.some(({ type, removedNodes }) => type === 'attributes' || removedNodes.length > 0)
      )
        tell();
    });
    page.observe(document.body, { childList: true });
    watch(popovers());
    return () => {
      sizes.disconnect();
      page.disconnect();
    };
  }, [change]);
}
